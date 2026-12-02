import { expect, test } from '@playwright/test';
import { expectAccessible, expectNoHorizontalScroll } from './helpers';

// FR-28: yasal sayfalar oturumsuz açılır; erişilebilir (axe WCAG 2.2 AA); 360 px'te taşmaz.

test.describe('yasal sayfalar', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  for (const [path, title] of [
    ['/gizlilik', 'Gizlilik Politikası'],
    ['/kvkk', 'KVKK Aydınlatma Metni'],
    ['/kullanim-kosullari', 'Kullanım Koşulları'],
    ['/cerezler', 'Çerez Politikası'],
  ] as const) {
    test(`${title} oturumsuz açılır ve erişilebilir`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
      await expect(page.getByText(/Hukuki inceleme bekliyor/)).toBeVisible();
      await expectAccessible(page, title);
      await page.setViewportSize({ width: 360, height: 740 });
      await expectNoHorizontalScroll(page);
    });
  }
});
