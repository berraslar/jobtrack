import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { Application, JobPulse } from '@jobtrack/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { application, body, ME, mockApi, renderAt } from '../../test/utils';

// FR-27 (ADR-0013): İlan Nabzı kartı, test denetimleri ve katılım ayarı.

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const detail = (a: Application) => ({ ...a, stageHistory: [], activities: [] });

function routes(app: Application, pulse: JobPulse) {
  return {
    'GET /api/auth/me': () => Response.json(ME),
    [`GET /api/applications/${app.id}`]: () => Response.json(detail(app)),
    [`GET /api/applications/${app.id}/pulse`]: () => Response.json(pulse),
    'GET /api/companies': () => Response.json({ companies: [] }),
    'GET /api/cv-versions': () => Response.json({ cvVersions: [] }),
  };
}

const OK: JobPulse = {
  status: 'ok',
  stats: {
    contributors: 12,
    steps: {
      applied: 12,
      testReceived: 4,
      testCompleted: 4,
      interview: 'few',
      offer: 0,
      rejected: 3,
      noResponse: 3,
    },
    testTypes: { english: 4, technical: 0, personality: 0, other: 0 },
    medianResponse: 'one_two_weeks',
    rates: {
      respondedWithinWeek: { base: 12, percent: 42 },
      interviewWithinWeekAfterTest: { base: 4, percent: 'few' },
      offerAfterInterview: null,
    },
  },
  you: { step: 'test_completed', since: 'this_week' },
};

describe('İlan Nabzı kartı (FR-27)', () => {
  it('aşama dağılımını, az sayıda hücreyi, test türünü, medyanı ve senin durumunu gösterir', async () => {
    const app = application({ currentStage: 'screening' });
    mockApi(routes(app, OK));
    renderAt(`/basvurular/${app.id}`);

    expect(await screen.findByText('Bu ilanı kaydeden 12 kişi')).toBeDefined();
    const bars = screen.getByRole('region', { name: 'Aşama dağılımı' });
    const interview = within(bars).getByText('Mülakata çağrıldı').closest('li');
    expect(interview?.textContent).toContain('az sayıda');
    expect(within(bars).getByText('Test geldi').closest('li')?.textContent).toContain('4');
    const tests = screen.getByRole('region', { name: 'Gelen testler' });
    expect(within(tests).getByText('İngilizce')).toBeDefined();
    // Hiç gelmeyen test türü gösterilmez.
    expect(within(tests).queryByText('Teknik')).toBeNull();
    expect(screen.getByText('1–2 hafta')).toBeDefined();
    expect(screen.getByText('Testi tamamladın')).toBeDefined();
    expect(
      screen.getByText(
        'Testi tamamlayanlar arasında 1 hafta içinde mülakata çağrılma oranı: az sayıda kişi',
      ),
    ).toBeDefined();
  });

  it('kapalıysa ayarlara yönlendirir; bağlantı yoksa ve katılım yetersizse bunu söyler', async () => {
    const app = application();
    mockApi(routes(app, { status: 'opt_in_required' }));
    renderAt(`/basvurular/${app.id}`);
    const link = await screen.findByRole('link', { name: 'Ayarlar’dan aç' });
    expect(link.getAttribute('href')).toBe('/ayarlar');
    cleanup();

    mockApi(routes(app, { status: 'no_link' }));
    renderAt(`/basvurular/${app.id}`);
    expect(
      await screen.findByText(/Eşleştirmek için başvuruya ilan bağlantısını ekle/),
    ).toBeDefined();
    cleanup();

    mockApi(
      routes(app, { status: 'not_enough', you: { step: 'applied', since: 'one_two_weeks' } }),
    );
    renderAt(`/basvurular/${app.id}`);
    expect(await screen.findByText(/Henüz yeterli katılım yok/)).toBeDefined();
    expect(screen.getByText('Başvurdun')).toBeDefined();
    // Sayı gösterilmez.
    expect(screen.queryByText(/Bu ilanı kaydeden/)).toBeNull();
  });

  it('test aşamasında test türü ve "Testi tamamladım" gönderilir; tarih sunucudan', async () => {
    const app = application({ currentStage: 'assignment' });
    const calls = mockApi({
      ...routes(app, { status: 'no_link' }),
      [`PATCH /api/applications/${app.id}`]: () =>
        Response.json(detail({ ...app, testType: 'english' })),
    });
    renderAt(`/basvurular/${app.id}`);

    fireEvent.change(await screen.findByLabelText('Test türü'), { target: { value: 'english' } });
    await vi.waitFor(() => {
      expect(body(calls.find((c) => c.key.startsWith('PATCH')))).toEqual({ testType: 'english' });
    });
    fireEvent.click(screen.getByLabelText('Testi tamamladım'));
    await vi.waitFor(() => {
      expect(body(calls.filter((c) => c.key.startsWith('PATCH')).at(1))).toEqual({
        testCompleted: true,
      });
    });
  });

  it('test aşaması dışında test denetimleri görünmez', async () => {
    const app = application({ currentStage: 'applied' });
    mockApi(routes(app, { status: 'no_link' }));
    renderAt(`/basvurular/${app.id}`);
    await screen.findByText(/Eşleştirmek için/);
    expect(screen.queryByLabelText('Test türü')).toBeNull();
  });
});

describe('İlan Nabzı ayarı ve yönetim (FR-27)', () => {
  it('katılım ayarlardan açılır', async () => {
    const calls = mockApi({
      'GET /api/auth/me': () => Response.json(ME),
      'GET /api/settings': () =>
        Response.json({ followUpDays: 14, locale: 'tr', pulseOptIn: false }),
      'PATCH /api/settings': () =>
        Response.json({ followUpDays: 14, locale: 'tr', pulseOptIn: true }),
      'GET /api/auth/sessions': () => Response.json({ sessions: [] }),
    });
    renderAt('/ayarlar');
    const toggle = await screen.findByLabelText('İlan Nabzı’na katıl');
    expect(toggle.getAttribute('aria-describedby')).toBe('pulse-opt-in-hint');
    fireEvent.click(toggle);
    await vi.waitFor(() => {
      expect(body(calls.find((c) => c.key === 'PATCH /api/settings'))).toEqual({
        pulseOptIn: true,
      });
    });
  });

  it('yönetici sayfası işaretlenen başvuru sayısını gösterir', async () => {
    mockApi({
      'GET /api/auth/me': () => Response.json({ ...ME, isAdmin: true }),
      'GET /api/admin/pulse': () => Response.json({ flaggedApplications: 7 }),
    });
    renderAt('/yonetim');
    const label = await screen.findByText(/İşaretlenen başvuru/);
    expect(label.closest('p')?.textContent).toContain('7');
  });
});
