import { z } from 'zod';

// FR-28 (ADR-0014): yasal metinlerin sürümü. Metin değişince artırılır; kabul edilen sürüm güncel
// olmayan kullanıcılardan girişte yeniden onay istenir.
export const LEGAL_VERSION = '2026-12-02';

/** "Kullanım Koşulları ve Aydınlatma Metni'ni okudum": gösterilen sürümle birlikte gönderilir. */
export const termsAcceptanceSchema = z.strictObject({
  acceptTerms: z.literal(true, {
    error: 'Kullanım Koşulları ve Aydınlatma Metni’ni okuduğunuzu onaylayın.',
  }),
  termsVersion: z.literal(LEGAL_VERSION, {
    error: 'Metinler güncellendi; sayfayı yenileyip tekrar deneyin.',
  }),
});
export type TermsAcceptance = z.infer<typeof termsAcceptanceSchema>;
