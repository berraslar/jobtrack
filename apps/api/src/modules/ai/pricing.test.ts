import { describe, expect, it } from 'vitest';
import { PRICES, estimateCostUsd } from './pricing.js';
import type { CallUsage } from './provider.js';

// FR-26: tahmini maliyet; düşünme token'ları çıktı fiyatından.

const usage = (model: string): CallUsage => ({
  stage: 'tailor',
  model,
  fallback: false,
  inputTokens: 2_000,
  outputTokens: 1_000,
  thinkingTokens: 3_000,
});

describe('tahmini maliyet (FR-26)', () => {
  it('girdi ve çıktı+düşünme token’larını 1M başına fiyatla çarpar', () => {
    // 2000 × 1,5 + 4000 × 7,5 = 33.000 → 0,033 USD
    expect(estimateCostUsd(usage('gemini:gemini-4-hydrogen'), new Date('2026-12-01'))).toBeCloseTo(
      0.033,
      9,
    );
  });

  it('çağrı tarihindeki fiyatı kullanır', () => {
    const flash = usage('gemini:gemini-3.8-flash');
    expect(estimateCostUsd(flash, new Date('2026-12-31T23:59:59Z'))).toBeCloseTo(0.0165, 9);
    expect(estimateCostUsd(flash, new Date('2027-01-01T00:00:00Z'))).toBeCloseTo(0.033, 9);
  });

  it('fiyatı bilinmeyen modelde null döner', () => {
    expect(estimateCostUsd(usage('fake:deterministic'), new Date())).toBeNull();
  });

  it('her model için satırlar tarihe göre sıralıdır', () => {
    const byModel = new Map<string, string[]>();
    for (const p of PRICES) byModel.set(p.model, [...(byModel.get(p.model) ?? []), p.from]);
    for (const dates of byModel.values()) expect(dates).toEqual([...dates].sort());
  });
});
