import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ME, mockApi, renderAt } from '../../test/utils';

// FR-26: yalnızca yöneticinin gördüğü yapay zekâ kullanım ve maliyet özeti.

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const period = (month: string, costUsd: number) => ({
  month,
  tailorings: 12,
  users: 4,
  calls: 25,
  inputTokens: 48_000,
  outputTokens: 21_000,
  thinkingTokens: 30_500,
  costUsd,
  averageCostPerUserUsd: costUsd / 4,
});

describe('Yönetim (FR-26)', () => {
  it('yöneticiye bağlantıyı ve bu ay / geçen ay toplamlarını gösterir', async () => {
    mockApi({
      'GET /api/auth/me': () => Response.json({ ...ME, isAdmin: true }),
      'GET /api/admin/ai-usage': () =>
        Response.json({
          thisMonth: period('2026-12-01', 0.4512),
          lastMonth: period('2026-11-01', 0),
        }),
    });
    renderAt('/yonetim');
    const table = await screen.findByRole('table');
    expect(screen.getByRole('link', { name: 'Yönetim' })).toBeDefined();
    expect(within(table).getByRole('columnheader', { name: 'Bu ay (Aralık 2026)' })).toBeDefined();
    const cost = within(table).getByRole('row', { name: /Tahmini toplam maliyet/ });
    expect(cost.textContent).toContain('0,4512');
    expect(within(table).getByRole('row', { name: /Düşünme token/ }).textContent).toContain(
      '30.500',
    );
  });

  it('yönetici olmayana bağlantı gösterilmez; sayfa sunucunun 404’ünü gösterir', async () => {
    mockApi({ 'GET /api/auth/me': () => Response.json(ME) });
    renderAt('/yonetim');
    expect(await screen.findByRole('alert')).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Yönetim' })).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });
});
