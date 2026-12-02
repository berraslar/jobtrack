import type { FastifyInstance } from 'fastify';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  AdminPulse,
  ApplicationDetail,
  ApplicationStage,
  JobPulse,
  Settings,
} from '@jobtrack/shared';
import { buildApp } from '../../app.js';
import { createDatabase, type Database } from '../../db/client.js';
import {
  startTestDatabase,
  TestAgent,
  testConfig,
  type TestDatabase,
  testMailer,
} from '../../test/helpers.js';

// FR-27 (ADR-0013): İlan Nabzı. Gerçek PostgreSQL, roller ve RLS ile.

const PASSWORD = 'cok-guvenli-parola-2026';
const ADMIN_EMAIL = 'nabiz-yonetici@example.com';

let testDb: TestDatabase;
let database: Database;
let admin: postgres.Sql;
let app: FastifyInstance;
let counter = 0;

beforeAll(async () => {
  testDb = await startTestDatabase();
  database = createDatabase(testDb.appUrl);
  admin = postgres(testDb.adminUrl, { max: 1, onnotice: () => undefined });
  app = buildApp(testConfig({ ADMIN_EMAILS: ADMIN_EMAIL }), {
    db: database.db,
    mailer: testMailer,
    isPwned: null,
    rateLimit: false,
  });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await database.close();
  await admin.end();
  await testDb.stop();
});

async function user(optIn = true, email = `nabiz${String(++counter)}@example.com`) {
  const agent = new TestAgent(app);
  await agent.register(email, PASSWORD);
  if (optIn) await agent.request('PATCH', '/api/settings', { pulseOptIn: true });
  return { agent, email };
}

/** Bir aşamayı değiştirir ve o değişikliği `daysAgo` gün öncesine taşır (hızlı değişiklik işaretlenmesin). */
async function stage(agent: TestAgent, id: string, to: ApplicationStage, daysAgo: number) {
  const res = await agent.request('POST', `/api/applications/${id}/stage`, { stage: to });
  expect(res.statusCode).toBe(200);
  await admin`
    UPDATE stage_history SET changed_at = now() - make_interval(days => ${daysAgo})
    WHERE application_id = ${id} AND to_stage = ${to} AND changed_at > now() - interval '1 minute'`;
}

async function apply(agent: TestAgent, jobUrl: string | null, path: [ApplicationStage, number][]) {
  const res = await agent.request('POST', '/api/applications', {
    companyName: 'Acme',
    positionTitle: 'Geliştirici',
    ...(jobUrl ? { jobUrl } : {}),
  });
  if (res.statusCode !== 201) throw new Error(`oluşturma ${String(res.statusCode)}: ${res.body}`);
  const id = res.json<ApplicationDetail>().id;
  await admin`UPDATE stage_history SET changed_at = now() - interval '60 days' WHERE application_id = ${id}`;
  for (const [to, daysAgo] of path) await stage(agent, id, to, daysAgo);
  return id;
}

async function testDone(agent: TestAgent, id: string, daysAgo: number) {
  await agent.request('PATCH', `/api/applications/${id}`, { testCompleted: true });
  await admin`UPDATE applications SET test_completed_at = now() - make_interval(days => ${daysAgo}) WHERE id = ${id}`;
}

const pulse = async (agent: TestAgent, id: string) =>
  (await agent.request('GET', `/api/applications/${id}/pulse`)).json<JobPulse>();

let job = 1_000_000_000;
const linkedIn = () => String(++job);

describe('İlan Nabzı (FR-27)', () => {
  it('farklı bağlantı biçimleri aynı ilanda eşleşir; aşamalar, test türü ve oranlar toplanır', async () => {
    const id = linkedIn();
    const urls = [
      `https://www.linkedin.com/jobs/view/${id}/`,
      `https://tr.linkedin.com/jobs/view/backend-developer-at-acme-${id}?trk=public_jobs`,
      `https://www.linkedin.com/jobs/collections/recommended/?currentJobId=${id}&eBP=x`,
    ];
    const ids: { agent: TestAgent; app: string }[] = [];
    for (const url of urls) {
      const { agent } = await user();
      const app = await apply(agent, url, [
        ['applied', 20],
        ['screening', 15],
      ]);
      await agent.request('PATCH', `/api/applications/${app}`, { testType: 'english' });
      await testDone(agent, app, 14);
      ids.push({ agent, app });
    }
    // Biri mülakata çağrıldı (testten 3 gün sonra).
    const [first] = ids;
    if (!first) throw new Error('katılımcı yok');
    await stage(first.agent, first.app, 'final', 11);

    const result = await pulse(first.agent, first.app);
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.stats).toEqual({
      contributors: 3,
      steps: {
        applied: 3,
        testReceived: 3,
        testCompleted: 3,
        interview: 'few',
        offer: 0,
        rejected: 0,
        noResponse: 'few',
      },
      testTypes: { english: 3, technical: 0, personality: 0, other: 0 },
      medianResponse: 'this_week',
      rates: {
        respondedWithinWeek: { base: 3, percent: 100 },
        interviewWithinWeekAfterTest: { base: 3, percent: 'few' },
        offerAfterInterview: null,
      },
    });
    // Son değişiklik 11 gün önce (mülakat).
    expect(result.you).toEqual({ step: 'interview', since: 'one_two_weeks' });

    // Çıktıda kimlik ve e-posta yok.
    const raw = JSON.stringify(result);
    expect(raw).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    expect(raw).not.toContain('@');
  });

  it('3’ten az katılımcıda sayı da gösterilmez; bağlantısız başvuru katılmaz', async () => {
    const url = `https://www.kariyer.net/is-ilani/acme-gelistirici-${linkedIn()}`;
    const a = await user();
    const b = await user();
    const appA = await apply(a.agent, url, [['applied', 10]]);
    await apply(b.agent, `${url}?utm_source=x#basvur`, [['applied', 10]]);
    expect(await pulse(a.agent, appA)).toEqual({
      status: 'not_enough',
      you: { step: 'applied', since: 'one_two_weeks' },
    });

    const noLink = await apply(a.agent, null, [['applied', 10]]);
    expect(await pulse(a.agent, noLink)).toEqual({ status: 'no_link' });
  });

  it('göster-katıl: rıza vermeyen göremez ve sayılmaz; rıza geri alınınca katkı hemen çıkar', async () => {
    const url = `https://www.youthall.com/tr/acme/stajyer_${linkedIn()}/`;
    const people = [await user(), await user(), await user()];
    const apps: string[] = [];
    for (const p of people) apps.push(await apply(p.agent, url, [['applied', 9]]));
    const outsider = await user(false);
    const outsiderApp = await apply(outsider.agent, url, [['applied', 9]]);

    expect(await pulse(outsider.agent, outsiderApp)).toEqual({ status: 'opt_in_required' });
    const [p0, p1] = people;
    const [a0] = apps;
    if (!p0 || !p1 || !a0) throw new Error('katılımcı yok');
    expect((await pulse(p0.agent, a0)).status).toBe('ok');

    const off = await p1.agent.request('PATCH', '/api/settings', { pulseOptIn: false });
    expect(off.json<Settings>().pulseOptIn).toBe(false);
    expect((await pulse(p0.agent, a0)).status).toBe('not_enough');
  });

  it('rıza anı saklanır; yeniden açmak ilk anı değiştirmez', async () => {
    const { agent, email } = await user();
    const [first] = await admin`SELECT pulse_opt_in_at FROM users WHERE email = ${email}`;
    await agent.request('PATCH', '/api/settings', { pulseOptIn: true });
    const [again] = await admin`SELECT pulse_opt_in_at FROM users WHERE email = ${email}`;
    expect(first?.pulse_opt_in_at).toBeInstanceOf(Date);
    expect(again?.pulse_opt_in_at).toEqual(first?.pulse_opt_in_at);
    expect((await agent.request('GET', '/api/settings')).json<Settings>().pulseOptIn).toBe(true);
  });

  it('son 24 saatteki değişiklik sayılmaz; kişi başına tek katkı', async () => {
    const url = `https://www.linkedin.com/jobs/view/${linkedIn()}/`;
    const a = await user();
    const b = await user();
    const c = await user();
    const appA = await apply(a.agent, url, [['applied', 8]]);
    await apply(b.agent, url, [['applied', 8]]);
    // Aynı kişinin aynı ilana ikinci başvurusu ikinci katkı değildir.
    await apply(b.agent, url, [['applied', 7]]);
    // Bugünkü başvuru 24 saat dolmadan sayılmaz.
    await c.agent.request('POST', '/api/applications', {
      companyName: 'Acme',
      positionTitle: 'Geliştirici',
      jobUrl: url,
    });
    const created = await admin`
      SELECT a.id FROM applications a JOIN users u ON u.id = a.user_id WHERE u.email = ${c.email}`;
    const appC = created[0]?.id as string;
    await c.agent.request('POST', `/api/applications/${appC}/stage`, { stage: 'applied' });
    expect((await pulse(a.agent, appA)).status).toBe('not_enough');

    await admin`UPDATE stage_history SET changed_at = changed_at - interval '2 days' WHERE application_id = ${appC}`;
    const ok = await pulse(a.agent, appA);
    expect(ok.status === 'ok' && ok.stats.contributors).toBe(3);
  });

  it('60 saniyede 3 aşama değişikliği işaretlenir ve sayılmaz; sayı yalnızca yöneticiye görünür', async () => {
    const url = `https://www.linkedin.com/jobs/view/${linkedIn()}/`;
    const people = [await user(), await user(), await user()];
    const apps: string[] = [];
    for (const p of people) apps.push(await apply(p.agent, url, [['applied', 6]]));
    const [p0, p2] = [people[0], people[2]];
    const [a0, a2] = [apps[0], apps[2]];
    if (!p0 || !p2 || !a0 || !a2) throw new Error('katılımcı yok');
    expect((await pulse(p0.agent, a0)).status).toBe('ok');

    // Hızlı ileri geri: işaretlenir.
    for (const to of ['screening', 'final', 'offer'] as const) {
      await p2.agent.request('POST', `/api/applications/${a2}/stage`, { stage: to });
    }
    expect((await pulse(p0.agent, a0)).status).toBe('not_enough');

    const notAdmin = await p0.agent.request('GET', '/api/admin/pulse');
    expect(notAdmin.statusCode).toBe(404);
    const boss = await user(false, ADMIN_EMAIL);
    await admin`UPDATE users SET totp_enabled_at = now() WHERE email = ${ADMIN_EMAIL}`;
    const res = await boss.agent.request('GET', '/api/admin/pulse');
    expect(res.statusCode).toBe(200);
    expect(res.json<AdminPulse>().flaggedApplications).toBeGreaterThanOrEqual(1);
  });

  it('A kullanıcısı B’nin başvurusunun nabzını göremez (404); oturumsuz 401', async () => {
    const a = await user();
    const b = await user();
    const appB = await apply(b.agent, `https://www.linkedin.com/jobs/view/${linkedIn()}/`, [
      ['applied', 5],
    ]);
    expect((await a.agent.request('GET', `/api/applications/${appB}/pulse`)).statusCode).toBe(404);
    expect(
      (await new TestAgent(app).request('GET', `/api/applications/${appB}/pulse`)).statusCode,
    ).toBe(401);
    expect((await a.agent.request('GET', '/api/applications/x/pulse')).statusCode).toBe(400);
  });

  it('test tamamlandı zamanını sunucu yazar; istemci tarih veremez; dışa aktarımda yer alır', async () => {
    const { agent } = await user();
    const id = await apply(agent, null, [['applied', 3]]);
    const done = await agent.request('PATCH', `/api/applications/${id}`, {
      testCompleted: true,
      testType: 'technical',
    });
    const detail = done.json<ApplicationDetail>();
    expect(detail.testType).toBe('technical');
    expect(Date.now() - Date.parse(detail.testCompletedAt ?? '')).toBeLessThan(60_000);

    const forged = await agent.request('PATCH', `/api/applications/${id}`, {
      testCompletedAt: '2020-01-01T00:00:00.000Z',
    });
    expect(forged.statusCode).toBe(400);
    const undo = await agent.request('PATCH', `/api/applications/${id}`, { testCompleted: false });
    expect(undo.json<ApplicationDetail>().testCompletedAt).toBeNull();

    const exported = await agent.request('GET', '/api/account/export?format=json');
    const backup = exported.json<{ applications: { testType: string | null }[] }>();
    expect(backup.applications.map((a) => a.testType)).toContain('technical');
  });

  it('job_key yalnızca veritabanında türetilir; ilan numarası olmayan LinkedIn bağlantısı eşleşmez', async () => {
    const rows = await admin`
      SELECT job_key_of('https://www.kariyer.net/is-ilani/a-b-4580270?utm_source=x#basvur') AS kn,
             job_key_of('https://youthall.com/tr/code2work/program_11') AS yh,
             job_key_of('https://Careers.Example.com/Jobs/Dev/?utm_x=1&gh_jid=77#a') AS other,
             job_key_of('https://www.linkedin.com/feed/') AS li_none`;
    expect(rows[0]).toEqual({
      kn: 'kn:4580270',
      yh: 'yh:code2work/program_11',
      other: 'url:careers.example.com/jobs/dev?id=77',
      li_none: null,
    });
  });
});
