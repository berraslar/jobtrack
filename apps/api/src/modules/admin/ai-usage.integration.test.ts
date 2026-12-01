import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AdminAiUsage, AiQuota, MeResponse, TailorDraft } from '@jobtrack/shared';
import { buildApp } from '../../app.js';
import { createDatabase, type Database } from '../../db/client.js';
import { FakeProvider } from '../ai/fake.js';
import {
  startTestDatabase,
  TestAgent,
  testConfig,
  type TestDatabase,
  testMailer,
} from '../../test/helpers.js';

// FR-25: plan, aylık kota (İstanbul ayı), dakikada 2 istek, metin sınırları — hepsi sunucuda.
// FR-26: her çağrının token kullanımı ve tahmini maliyeti; yalnızca yöneticinin gördüğü toplamlar.

const PASSWORD = 'cok-guvenli-parola-2026';
const ADMIN_EMAIL = 'yonetici@example.com';
const MASTER = `# Ayşe Yılmaz

## Deneyim
### Veri Bilimci — Örnek Analitik A.Ş. (03/2021 – Halen)
- Python ile talep tahmini
`;
const JOB = 'Python, SQL ve Airflow bilen Veri Bilimci';
const QUOTA_MESSAGE =
  "Bu ayki uyarlama hakkın doldu. Premium'a geçerek ayda 50 uyarlama yapabilirsin.";

let testDb: TestDatabase;
let database: Database;
let admin: postgres.Sql;
let app: FastifyInstance;
let counter = 0;
// 31 Aralık 2026, 23:45 İstanbul (UTC+3): 15 dakika sonra İstanbul'da yeni ay başlar (UTC'de
// Aralık sürer). Saat, oturumun 30 dakikalık boşta kalma süresini aşmayacak kadar ileri alınır.
const START = new Date('2026-12-31T20:45:00Z');
let clock = START;
const minute = () => {
  clock = new Date(clock.getTime() + 61_000);
};

beforeAll(async () => {
  testDb = await startTestDatabase();
  database = createDatabase(testDb.appUrl);
  admin = postgres(testDb.adminUrl, { max: 1, onnotice: () => undefined });
  app = buildApp(testConfig({ ADMIN_EMAILS: ` ${ADMIN_EMAIL.toUpperCase()} ` }), {
    db: database.db,
    mailer: testMailer,
    isPwned: null,
    rateLimit: false,
    ai: new FakeProvider('gemini:gemini-4-hydrogen'),
    now: () => clock,
  });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await database.close();
  await admin.end();
  await testDb.stop();
});

async function ready(job = JOB, email = `kota${String(++counter)}@example.com`) {
  const agent = new TestAgent(app);
  await agent.register(email, PASSWORD);
  await agent.request('PUT', '/api/master-cv', { markdown: MASTER });
  const created = await agent.request('POST', '/api/applications', {
    companyName: 'Acme',
    positionTitle: 'Veri Bilimci',
  });
  const id = created.json<{ id: string }>().id;
  await agent.request('PUT', `/api/applications/${id}/job-description`, { jobDescription: job });
  const tailor = () => agent.request('POST', `/api/applications/${id}/tailor`, { consent: true });
  const quota = async () => (await agent.request('GET', '/api/ai/quota')).json<AiQuota>();
  return { agent, email, id, tailor, quota };
}

describe('aylık kota ve sınırlar (FR-25)', () => {
  it('ücretsiz plan ayda 3 uyarlama; dolunca anlaşılır 429; İstanbul’da yeni ay başlayınca sıfırlanır', async () => {
    const { tailor, quota } = await ready();
    expect(await quota()).toEqual({ plan: 'free', used: 0, limit: 3 });
    for (let i = 0; i < 3; i++) {
      minute();
      expect((await tailor()).statusCode).toBe(200);
    }
    expect(await quota()).toEqual({ plan: 'free', used: 3, limit: 3 });

    minute();
    const full = await tailor();
    expect(full.statusCode).toBe(429);
    expect(full.json<{ code: string; error: string }>()).toMatchObject({
      code: 'tailor_quota_exceeded',
      error: QUOTA_MESSAGE,
    });

    // 21:01 UTC = 1 Ocak 00:01 İstanbul: UTC'de hâlâ Aralık, kota yine de yeni aya geçer.
    clock = new Date('2026-12-31T21:01:00Z');
    try {
      expect(await quota()).toEqual({ plan: 'free', used: 0, limit: 3 });
      expect((await tailor()).statusCode).toBe(200);
    } finally {
      clock = START;
    }
  });

  it('premium plan ayda 50 uyarlama hakkı görür', async () => {
    const { email, quota } = await ready();
    await admin`UPDATE users SET plan = 'premium' WHERE email = ${email}`;
    expect(await quota()).toEqual({ plan: 'premium', used: 0, limit: 50 });
  });

  it('kullanıcı başına dakikada en fazla 2 istek', async () => {
    const { tailor } = await ready();
    minute();
    const codes = [(await tailor()).statusCode, (await tailor()).statusCode];
    const third = await tailor();
    expect([...codes, third.statusCode]).toEqual([200, 200, 429]);
    expect(third.json<{ code: string }>().code).toBe('tailor_rate_limited');
  });

  it('başarısız uyarlama haktan düşmez ama çağrının kullanımı kaydedilir', async () => {
    const { email, tailor, quota } = await ready(`${JOB} [[HATA]]`);
    minute();
    expect((await tailor()).statusCode).toBe(502);
    expect((await quota()).used).toBe(0);
    const rows = await admin`
      SELECT t.status, count(c.id)::int AS calls FROM ai_tailorings t
      JOIN users u ON u.id = t.user_id LEFT JOIN ai_calls c ON c.tailoring_id = t.id
      WHERE u.email = ${email} GROUP BY t.status`;
    expect(rows).toEqual([{ status: 'failed', calls: 1 }]);
  });

  it('5 dakikadan eski bekleyen kayıt "failed" olur ve sayılmaz', async () => {
    const { email, quota } = await ready();
    await admin`
      INSERT INTO ai_tailorings (user_id, status, created_at)
      SELECT id, 'pending', ${new Date(clock.getTime() - 6 * 60_000)} FROM users WHERE email = ${email}`;
    await admin`
      INSERT INTO ai_tailorings (user_id, status, created_at)
      SELECT id, 'pending', ${new Date(clock.getTime() - 60_000)} FROM users WHERE email = ${email}`;
    expect((await quota()).used).toBe(1);
    const statuses = await admin`
      SELECT t.status FROM ai_tailorings t JOIN users u ON u.id = t.user_id
      WHERE u.email = ${email} ORDER BY t.created_at`;
    expect(statuses.map((r) => r.status as string)).toEqual(['failed', 'pending']);
  });

  it('eşzamanlı iki istek son hakkı birlikte kullanamaz', async () => {
    const { tailor } = await ready();
    minute();
    await tailor();
    await tailor();
    minute();
    const codes = (await Promise.all([tailor(), tailor()])).map((r) => r.statusCode).sort();
    expect(codes).toEqual([200, 429]);
  });

  it('uzun ilan ya da Ana CV sağlayıcıya gönderilmez ve haktan düşmez', async () => {
    const { agent, id, tailor, quota } = await ready();
    await agent.request('PUT', `/api/applications/${id}/job-description`, {
      jobDescription: `Python ${'x'.repeat(8_000)}`,
    });
    minute();
    const longJob = await tailor();
    expect(longJob.statusCode).toBe(422);
    expect(longJob.json<{ code: string; error: string }>()).toMatchObject({
      code: 'job_description_too_long',
      error: expect.stringContaining('8.000') as string,
    });
    await agent.request('PUT', `/api/applications/${id}/job-description`, { jobDescription: JOB });
    await agent.request('PUT', '/api/master-cv', { markdown: `${MASTER}${'y'.repeat(15_000)}` });
    expect((await tailor()).json<{ code: string }>().code).toBe('master_cv_too_long');
    expect((await quota()).used).toBe(0);
  });

  it('kota oturum olmadan okunamaz', async () => {
    const res = await new TestAgent(app).request('GET', '/api/ai/quota');
    expect(res.statusCode).toBe(401);
  });
});

describe('maliyet takibi ve yönetici sayfası (FR-26)', () => {
  it('her aşamanın token kullanımı ve tahmini maliyeti kaydedilir', async () => {
    const { email, tailor } = await ready();
    minute();
    const draft = (await tailor()).json<TailorDraft>();
    expect(draft.model).toBe('gemini:gemini-4-hydrogen');
    const calls = await admin`
      SELECT c.stage, c.model, c.input_tokens, c.output_tokens, c.thinking_tokens,
             c.cost_usd::text AS cost
      FROM ai_calls c JOIN users u ON u.id = c.user_id
      WHERE u.email = ${email} ORDER BY c.stage`;
    expect(calls.map((c) => c.stage as string)).toEqual(['analyze', 'tailor']);
    for (const c of calls) {
      // hydrogen: girdi 1,5 $, çıktı+düşünme 7,5 $ / 1M token
      const expected = ((c.input_tokens as number) * 1.5 + 150 * 7.5) / 1_000_000;
      expect(Number(c.cost)).toBeCloseTo(expected, 6);
    }
  });

  it('yönetici olmayan için uç nokta yok (404); /me isAdmin false', async () => {
    const { agent } = await ready();
    expect((await agent.request('GET', '/api/admin/ai-usage')).statusCode).toBe(404);
    expect((await agent.request('GET', '/api/auth/me')).json<MeResponse>().isAdmin).toBe(false);
    expect((await new TestAgent(app).request('GET', '/api/admin/ai-usage')).statusCode).toBe(401);
  });

  it('listedeki e-posta iki adımlı doğrulama açık değilse yönetici sayılmaz', async () => {
    const { agent } = await ready(JOB, ADMIN_EMAIL);
    expect((await agent.request('GET', '/api/admin/ai-usage')).statusCode).toBe(404);

    await admin`UPDATE users SET totp_enabled_at = now() WHERE email = ${ADMIN_EMAIL}`;
    expect((await agent.request('GET', '/api/auth/me')).json<MeResponse>().isAdmin).toBe(true);

    // Bu ayın toplamları, doğrudan tablolardan hesaplananla aynı; geçen ay boş.
    const res = await agent.request('GET', '/api/admin/ai-usage');
    expect(res.statusCode).toBe(200);
    const usage = res.json<AdminAiUsage>();
    const [expected] = await admin`
      SELECT
        (SELECT count(*)::int FROM ai_tailorings WHERE status = 'succeeded'
           AND created_at >= '2026-12-01T00:00:00+03' AND created_at < '2027-01-01T00:00:00+03') AS tailorings,
        count(DISTINCT user_id)::int AS users,
        sum(input_tokens)::int AS input, sum(output_tokens)::int AS output,
        sum(thinking_tokens)::int AS thinking, sum(cost_usd)::float8 AS cost
      FROM ai_calls
      WHERE created_at >= '2026-12-01T00:00:00+03' AND created_at < '2027-01-01T00:00:00+03'`;
    expect(usage.thisMonth).toMatchObject({
      month: '2026-12-01',
      tailorings: expected?.tailorings as number,
      users: expected?.users as number,
      inputTokens: expected?.input as number,
      outputTokens: expected?.output as number,
      thinkingTokens: expected?.thinking as number,
    });
    expect(usage.thisMonth.tailorings).toBeGreaterThan(0);
    expect(usage.thisMonth.costUsd).toBeCloseTo(expected?.cost as number, 6);
    expect(usage.thisMonth.averageCostPerUserUsd).toBeCloseTo(
      (expected?.cost as number) / (expected?.users as number),
      6,
    );
    expect(usage.lastMonth).toMatchObject({ month: '2026-11-01', tailorings: 0, costUsd: 0 });
  });

  it('uygulama rolü diğer kullanıcıların kayıtlarını doğrudan okuyamaz (RLS)', async () => {
    // set_config olmadan: fail closed, hiç satır yok.
    const rows = await database.db.execute(sql`SELECT count(*)::int AS n FROM ai_calls`);
    expect(rows[0]).toEqual({ n: 0 });
  });
});
