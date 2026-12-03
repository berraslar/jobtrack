import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { LEGAL_VERSION, type MeResponse } from '@jobtrack/shared';
import { buildApp } from '../../app.js';
import { createDatabase, type Database } from '../../db/client.js';
import {
  lastEmailCode,
  startTestDatabase,
  TERMS,
  TestAgent,
  testConfig,
  type TestDatabase,
  testMailer,
} from '../../test/helpers.js';

// FR-28 (ADR-0014): kullanım onayı ve kayıt saklama.

const PASSWORD = 'cok-guvenli-parola-2026';

let testDb: TestDatabase;
let database: Database;
let admin: postgres.Sql;
let app: FastifyInstance;
let counter = 0;
const deps = () => ({ db: database.db, mailer: testMailer, isPwned: null, rateLimit: false });

beforeAll(async () => {
  testDb = await startTestDatabase();
  database = createDatabase(testDb.appUrl);
  admin = postgres(testDb.adminUrl, { max: 1, onnotice: () => undefined });
  app = buildApp(testConfig(), deps());
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await database.close();
  await admin.end();
  await testDb.stop();
});

const email = () => `yasal${String(++counter)}@example.com`;
const me = async (agent: TestAgent) =>
  (await agent.request('GET', '/api/auth/me')).json<MeResponse>();

describe('Kullanım Koşulları ve Aydınlatma Metni onayı (FR-28)', () => {
  it('onay olmadan ya da eski sürümle kayıt başlamaz', async () => {
    for (const body of [
      { email: email(), password: PASSWORD },
      { email: email(), password: PASSWORD, acceptTerms: false, termsVersion: LEGAL_VERSION },
      { email: email(), password: PASSWORD, acceptTerms: true, termsVersion: '2020-01-01' },
    ]) {
      const res = await new TestAgent(app).request('POST', '/api/auth/register', body);
      expect(res.statusCode).toBe(400);
    }
  });

  it('onay anı ve sürümü bekleyen kayda, doğrulanınca hesaba yazılır', async () => {
    const agent = new TestAgent(app);
    const address = email();
    const started = await agent.request('POST', '/api/auth/register', {
      ...TERMS,
      email: address,
      password: PASSWORD,
    });
    expect(started.statusCode).toBe(202);
    const [pending] = await admin`
      SELECT terms_accepted_at, terms_version FROM pending_registrations WHERE email = ${address}`;
    expect(pending?.terms_version).toBe(LEGAL_VERSION);
    expect(pending?.terms_accepted_at).toBeInstanceOf(Date);

    const verified = await agent.request('POST', '/api/auth/register/verify', {
      code: lastEmailCode(address),
    });
    expect(verified.statusCode).toBe(200);
    await agent.refreshCsrf();
    const [user] = await admin`
      SELECT terms_accepted_at, terms_version FROM users WHERE email = ${address}`;
    expect(user).toEqual({
      terms_accepted_at: pending?.terms_accepted_at as Date,
      terms_version: LEGAL_VERSION,
    });
    expect((await me(agent)).termsAccepted).toBe(true);

    const exported = await agent.request('GET', '/api/account/export?format=json');
    expect(exported.json<{ account: { termsVersion: string } }>().account.termsVersion).toBe(
      LEGAL_VERSION,
    );
  });

  it('sürümü güncel olmayan kullanıcı girişte yeniden onaylar', async () => {
    const agent = new TestAgent(app);
    const address = email();
    await agent.register(address, PASSWORD);
    // Mevcut kullanıcı ya da metin değişmiş: sürüm güncel değil.
    await admin`UPDATE users SET terms_version = NULL, terms_accepted_at = NULL WHERE email = ${address}`;
    expect((await me(agent)).termsAccepted).toBe(false);

    const wrong = await agent.request('POST', '/api/account/terms', {
      acceptTerms: true,
      termsVersion: '2020-01-01',
    });
    expect(wrong.statusCode).toBe(400);
    const ok = await agent.request('POST', '/api/account/terms', TERMS);
    expect(ok.statusCode).toBe(204);
    expect((await me(agent)).termsAccepted).toBe(true);
    const [user] = await admin`SELECT terms_accepted_at FROM users WHERE email = ${address}`;
    expect(Date.now() - (user?.terms_accepted_at as Date).getTime()).toBeLessThan(60_000);

    expect((await new TestAgent(app).request('POST', '/api/account/terms', TERMS)).statusCode).toBe(
      401,
    );
  });
});

describe('yeniden onay sunucuda zorunlu (FR-28)', () => {
  it('sürümü güncel olmayan kullanıcı yalnızca onay, çıkış, oturum bilgisi, dışa aktarma ve silmeyi kullanabilir', async () => {
    const agent = new TestAgent(app);
    const address = email();
    await agent.register(address, PASSWORD);
    expect((await agent.request('GET', '/api/applications')).statusCode).toBe(200);
    await admin`UPDATE users SET terms_version = '2020-01-01' WHERE email = ${address}`;

    // Muaf olmayan uçlar: okuma da yazma da 403.
    for (const [method, url, body] of [
      ['GET', '/api/applications', undefined],
      ['POST', '/api/applications', { companyName: 'Acme', positionTitle: 'X' }],
      ['GET', '/api/settings', undefined],
      ['PATCH', '/api/settings', { followUpDays: 7 }],
      ['GET', '/api/auth/sessions', undefined],
    ] as const) {
      const res = await agent.request(method, url, body);
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      expect(res.json<{ code: string }>().code).toBe('terms_reaccept_required');
    }

    // Muaf uçlar.
    expect((await agent.request('GET', '/api/auth/me')).json<MeResponse>().termsAccepted).toBe(
      false,
    );
    expect((await agent.request('GET', '/api/account/export?format=json')).statusCode).toBe(200);
    expect((await agent.request('POST', '/api/account/deletion-code', {})).statusCode).toBe(200);
    // Silme ucuna ulaşılır (403 değil); eksik gövde doğrulamada reddedilir.
    expect((await agent.request('DELETE', '/api/account', {})).statusCode).toBe(400);

    // Onaydan sonra her şey açılır.
    expect((await agent.request('POST', '/api/account/terms', TERMS)).statusCode).toBe(204);
    expect((await agent.request('GET', '/api/applications')).statusCode).toBe(200);

    // Çıkış da muaf.
    await admin`UPDATE users SET terms_version = NULL WHERE email = ${address}`;
    expect((await agent.request('POST', '/api/auth/logout', {})).statusCode).toBe(204);
  });
});

describe('güvenlik olay kayıtları 1 yıl saklanır (ADR-0014)', () => {
  it('1 yıldan eski kayıtlar API açılışında silinir; yenileri kalır', async () => {
    const agent = new TestAgent(app);
    const address = email();
    await agent.register(address, PASSWORD);
    await admin`
      INSERT INTO audit_log (user_id, event, created_at)
      SELECT id, 'login_failed', now() - interval '366 days' FROM users WHERE email = ${address}`;
    const count = async () =>
      (
        await admin`
          SELECT count(*) FILTER (WHERE a.created_at < now() - interval '365 days')::int AS old,
                 count(*) FILTER (WHERE a.created_at >= now() - interval '365 days')::int AS recent
          FROM audit_log a JOIN users u ON u.id = a.user_id WHERE u.email = ${address}`
      )[0];
    expect((await count())?.old).toBe(1);

    const restarted = buildApp(testConfig(), deps());
    await restarted.ready();
    await restarted.close();
    const after = await count();
    expect(after?.old).toBe(0);
    expect(after?.recent).toBeGreaterThan(0);
  });

  it('uygulama rolü audit_log satırı silemez; yalnızca dar fonksiyon siler', async () => {
    const appSql = postgres(testDb.appUrl, { max: 1, onnotice: () => undefined });
    try {
      await expect(appSql`DELETE FROM audit_log`).rejects.toThrow(/permission denied/);
    } finally {
      await appSql.end();
    }
  });
});

describe('sunucu kayıtları günlük dosyalara yazılır (ADR-0014)', () => {
  it('LOG_DIR verilince istek kaydı tarihli dosyaya düşer; sorgu dizesi yazılmaz', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'jobtrack-log-'));
    try {
      const logged = buildApp(testConfig({ LOG_DIR: dir, LOG_LEVEL: 'info' }), deps());
      await logged.ready();
      await logged.inject({ method: 'GET', url: '/api/health?q=gizli-arama' });
      await logged.close();
      // Kayıt ayrı bir işçi iş parçacığında yazılır.
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- mkdtemp ile açılan geçici dizin
      const list = () => readdir(dir);
      // Yük altında işçinin dosyayı açıp yazması 1 sn'yi aşabilir.
      await vi.waitFor(
        async () => {
          expect(await list()).toHaveLength(1);
        },
        { timeout: 10_000 },
      );
      const files = await list();
      expect(files).toEqual([expect.stringMatching(/^api\.\d{4}-\d{2}-\d{2}\.1\.log$/)]);
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- mkdtemp ile açılan geçici dizin
      const read = () => readFile(join(dir, files[0] ?? ''), 'utf8');
      await vi.waitFor(
        async () => {
          expect(await read()).toContain('"url":"/api/health"');
        },
        {
          timeout: 10_000,
        },
      );
      const text = await read();
      expect(text).not.toContain('gizli-arama');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('LOG_DIR mutlak yol olmalı', () => {
    expect(() => testConfig({ LOG_DIR: 'logs' })).toThrow();
  });
});
