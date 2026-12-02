import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { LEGAL_VERSION } from '@jobtrack/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { body, ME, mockApi, renderAt, unauthorized } from '../../test/utils';

// FR-28 (ADR-0014): yasal sayfalar, kayıt onayı ve yeniden onay.

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const PAGES = [
  ['/gizlilik', 'Gizlilik Politikası'],
  ['/kvkk', 'KVKK Aydınlatma Metni'],
  ['/kullanim-kosullari', 'Kullanım Koşulları'],
  ['/cerezler', 'Çerez Politikası'],
] as const;

describe('yasal sayfalar (FR-28)', () => {
  it.each(PAGES)(
    '%s oturum açmadan açılır; inceleme notu ve sürüm görünür',
    async (path, title) => {
      mockApi({ 'GET /api/auth/me': unauthorized });
      renderAt(path);
      expect(await screen.findByRole('heading', { level: 1, name: title })).toBeDefined();
      expect(screen.getByText(/Hukuki inceleme bekliyor/)).toBeDefined();
      expect(screen.getByText(`Sürüm: ${LEGAL_VERSION}`)).toBeDefined();
      const nav = screen.getByRole('navigation', { name: 'Yasal metinler' });
      expect(within(nav).getAllByRole('link')).toHaveLength(4);
    },
  );

  it('oturum açıkken de açılır (kendi yasal sayfasına yönlendirilmez)', async () => {
    mockApi({ 'GET /api/auth/me': () => Response.json(ME) });
    renderAt('/cerezler');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Çerez Politikası' }),
    ).toBeDefined();
    expect(screen.getByText(/__Host-session/)).toBeDefined();
  });

  it('İngilizce arayüzde metinlerin yalnızca Türkçe olduğu belirtilir', async () => {
    localStorage.setItem('jobtrack-locale', 'en');
    mockApi({ 'GET /api/auth/me': unauthorized });
    renderAt('/kvkk');
    expect(await screen.findByText(/These texts are available in Turkish only/)).toBeDefined();
    expect(screen.getByText('(Bu metinler yalnızca Türkçedir.)')).toBeDefined();
    expect(screen.getByText(/Pending legal review/)).toBeDefined();
  });

  it('giriş ekranının ve uygulamanın altında yasal bağlantılar var', async () => {
    mockApi({ 'GET /api/auth/me': unauthorized });
    renderAt('/giris');
    const nav = await screen.findByRole('navigation', { name: 'Yasal metinler' });
    expect(
      within(nav).getByRole('link', { name: 'KVKK Aydınlatma Metni' }).getAttribute('href'),
    ).toBe('/kvkk');
    cleanup();

    mockApi({
      'GET /api/auth/me': () => Response.json(ME),
      'GET /api/applications': () => Response.json({ applications: [] }),
      'GET /api/cv-versions': () => Response.json({ cvVersions: [] }),
    });
    renderAt('/');
    await screen.findByRole('heading', { name: 'Başvurular' });
    expect(screen.getByRole('navigation', { name: 'Yasal metinler' })).toBeDefined();
  });
});

describe('kayıt onayı ve yeniden onay (FR-28)', () => {
  it('onay ekranında dil yalnızca cihazda değişir; onaydan sonra hesaba işlenir', async () => {
    let accepted = false;
    let accountLocale: 'tr' | 'en' = 'tr';
    const calls = mockApi({
      'GET /api/auth/me': () =>
        Response.json({ ...ME, locale: accountLocale, termsAccepted: accepted }),
      'POST /api/account/terms': () => {
        accepted = true;
        return new Response(null, { status: 204 });
      },
      'PATCH /api/settings': () => {
        accountLocale = 'en';
        return Response.json({ followUpDays: 14, locale: 'en', pulseOptIn: false });
      },
      'GET /api/applications': () => Response.json({ applications: [] }),
      'GET /api/cv-versions': () => Response.json({ cvVersions: [] }),
    });
    renderAt('/');
    await screen.findByRole('heading', { name: 'Koşullar güncellendi' });

    fireEvent.change(screen.getByLabelText('Dil'), { target: { value: 'en' } });
    expect(await screen.findByRole('heading', { name: 'Terms updated' })).toBeDefined();
    expect(localStorage.getItem('jobtrack-locale')).toBe('en');
    // Ayarlar onaydan önce 403 döner: istek gönderilmez, uyarı da gösterilmez.
    expect(calls.some((c) => c.key === 'PATCH /api/settings')).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.click(screen.getByLabelText(/I have read the/));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and continue' }));
    expect(await screen.findByRole('heading', { name: 'Applications' })).toBeDefined();
    const keys = calls.map((c) => c.key);
    expect(keys.indexOf('PATCH /api/settings')).toBeGreaterThan(
      keys.indexOf('POST /api/account/terms'),
    );
    expect(body(calls.find((c) => c.key === 'PATCH /api/settings'))).toEqual({ locale: 'en' });
  });

  it('onay ekranından çıkış yapılabilir', async () => {
    let signedIn = true;
    const calls = mockApi({
      'GET /api/auth/me': () =>
        signedIn ? Response.json({ ...ME, termsAccepted: false }) : unauthorized(),
      'POST /api/auth/logout': () => {
        signedIn = false;
        return new Response(null, { status: 204 });
      },
    });
    renderAt('/');
    await screen.findByRole('heading', { name: 'Koşullar güncellendi' });
    fireEvent.click(screen.getByRole('button', { name: 'Çıkış yap' }));
    expect(await screen.findByRole('heading', { name: 'Giriş yap' })).toBeDefined();
    expect(calls.some((c) => c.key === 'POST /api/auth/logout')).toBe(true);
    expect(calls.some((c) => c.key === 'POST /api/account/terms')).toBe(false);
  });

  it('onay kutusu işaretlenmeden kayıt gönderilmez; bağlantılar yeni sekmede açılır', async () => {
    const calls = mockApi({ 'GET /api/auth/me': unauthorized });
    renderAt('/kayit');
    fireEvent.change(await screen.findByLabelText('E-posta'), { target: { value: 'a@b.co' } });
    fireEvent.change(screen.getByLabelText('Parola'), {
      target: { value: 'cok-guvenli-parola-2026' },
    });
    const terms = screen.getByRole('link', { name: /Kullanım Koşulları.*yeni sekmede/ });
    expect(terms.getAttribute('target')).toBe('_blank');
    fireEvent.click(screen.getByRole('button', { name: 'Hesap oluştur' }));
    expect(await screen.findByText(/okuduğunuzu onaylayın/)).toBeDefined();
    expect(calls.some((c) => c.key === 'POST /api/auth/register')).toBe(false);
  });

  it('kabul edilen sürüm güncel değilse girişte bir kez onay istenir', async () => {
    let accepted = false;
    const calls = mockApi({
      'GET /api/auth/me': () => Response.json({ ...ME, termsAccepted: accepted }),
      'POST /api/account/terms': () => {
        accepted = true;
        return new Response(null, { status: 204 });
      },
      'GET /api/applications': () => Response.json({ applications: [] }),
      'GET /api/cv-versions': () => Response.json({ cvVersions: [] }),
    });
    renderAt('/');
    expect(await screen.findByRole('heading', { name: 'Koşullar güncellendi' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Onayla ve devam et' }));
    expect(await screen.findByText(/okuduğunuzu onaylayın/)).toBeDefined();
    expect(calls.some((c) => c.key === 'POST /api/account/terms')).toBe(false);

    fireEvent.click(screen.getByLabelText(/okudum/));
    fireEvent.click(screen.getByRole('button', { name: 'Onayla ve devam et' }));
    expect(await screen.findByRole('heading', { name: 'Başvurular' })).toBeDefined();
    expect(body(calls.find((c) => c.key === 'POST /api/account/terms'))).toEqual({
      acceptTerms: true,
      termsVersion: LEGAL_VERSION,
    });
  });
});
