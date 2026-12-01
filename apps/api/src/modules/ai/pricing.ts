import type { CallUsage } from './provider.js';

// FR-26: Gemini API ücretli katman (Standard) fiyatları, 1M token başına USD. Kaynak:
// https://aistudio.google.com/docs/pricing (2026-12-01). Düşünme token'ları çıktı fiyatından
// ücretlendirilir. Ücretsiz katmanda gerçek ödeme 0'dır; bu tablo "ücretli olsaydı" tahminidir ve
// ücretli katmana geçişte değişmez. Fiyat değişirse yeni bir satır (yeni `from` tarihiyle) eklenir.

interface Price {
  model: string;
  /** Bu fiyatın geçerli olduğu ilk an (UTC). */
  from: string;
  input: number;
  output: number;
}

export const PRICES: readonly Price[] = [
  { model: 'gemini:gemini-4-hydrogen', from: '2026-01-01', input: 1.5, output: 7.5 },
  { model: 'gemini:gemini-3.8-flash', from: '2026-01-01', input: 0.75, output: 3.75 },
  { model: 'gemini:gemini-3.8-flash', from: '2027-01-01', input: 1.5, output: 7.5 },
  { model: 'gemini:gemini-3.6-flash', from: '2026-01-01', input: 0.75, output: 3.75 },
  { model: 'gemini:gemini-3.6-flash', from: '2027-01-01', input: 1.5, output: 7.5 },
  // Ücretli katmanda seçilebilecek Pro sınıfı (≤200k token istem fiyatı).
  { model: 'gemini:gemini-3.1-pro-preview', from: '2026-01-01', input: 2, output: 12 },
  { model: 'gemini:gemini-4-carbon', from: '2026-12-01', input: 4, output: 20 },
];

/** Çağrının tahmini maliyeti (USD); fiyatı bilinmeyen modelde null. */
export function estimateCostUsd(usage: CallUsage, at: Date): number | null {
  const price = PRICES.filter((p) => p.model === usage.model && new Date(p.from) <= at).at(-1);
  if (!price) return null;
  const output = usage.outputTokens + usage.thinkingTokens;
  return (usage.inputTokens * price.input + output * price.output) / 1_000_000;
}
