import { z } from 'zod';

// FR-27 (ADR-0013): İlan Nabzı yanıtı. Yalnızca toplam: sayı, yüzde ve zaman aralığı; kimlik ve
// tarih yoktur. 1–2 kişilik hücre ve oranlar "few" ("az sayıda") olarak gelir.

export const PULSE_STEPS = [
  'applied',
  'test_received',
  'test_completed',
  'interview',
  'offer',
  'rejected',
  'no_response',
] as const;
export type PulseStep = (typeof PULSE_STEPS)[number];

export const PULSE_BUCKETS = [
  'this_week',
  'one_two_weeks',
  'two_four_weeks',
  'over_month',
] as const;
export type PulseBucket = (typeof PULSE_BUCKETS)[number];

/** 0, 3+ ya da "few" (1–2 kişi). */
export const pulseCellSchema = z.union([z.literal(0), z.number().int().min(3), z.literal('few')]);
export type PulseCell = z.infer<typeof pulseCellSchema>;

/** Tabanı en az 3 kişi; payı 1–2 kişiyse "few". Taban 3'ten azsa oran hiç gelmez (null). */
export const pulseRateSchema = z
  .strictObject({
    base: z.number().int().min(3),
    percent: z.union([z.number().int().min(0).max(100), z.literal('few')]),
  })
  .nullable();
export type PulseRate = z.infer<typeof pulseRateSchema>;

export const pulseStatsSchema = z.strictObject({
  contributors: z.number().int().min(3),
  steps: z.strictObject({
    applied: pulseCellSchema,
    testReceived: pulseCellSchema,
    testCompleted: pulseCellSchema,
    interview: pulseCellSchema,
    offer: pulseCellSchema,
    rejected: pulseCellSchema,
    noResponse: pulseCellSchema,
  }),
  testTypes: z.strictObject({
    english: pulseCellSchema,
    technical: pulseCellSchema,
    personality: pulseCellSchema,
    other: pulseCellSchema,
  }),
  /** İlk yanıta kadar geçen sürenin medyanı; en az 3 yanıt yoksa null. */
  medianResponse: z.enum(PULSE_BUCKETS).nullable(),
  rates: z.strictObject({
    respondedWithinWeek: pulseRateSchema,
    interviewWithinWeekAfterTest: pulseRateSchema,
    offerAfterInterview: pulseRateSchema,
  }),
});
export type PulseStats = z.infer<typeof pulseStatsSchema>;

/** Kullanıcının kendi başvurusu ("senin durumun"); yalnızca kendisine döner. */
export const pulseYouSchema = z.strictObject({
  step: z.enum(PULSE_STEPS).nullable(),
  since: z.enum(PULSE_BUCKETS).nullable(),
});
export type PulseYou = z.infer<typeof pulseYouSchema>;

export const jobPulseSchema = z.discriminatedUnion('status', [
  /** Göster-katıl: özelliği açmayan istatistik göremez. */
  z.strictObject({ status: z.literal('opt_in_required') }),
  /** Başvuruda eşleştirilebilir bir ilan bağlantısı yok. */
  z.strictObject({ status: z.literal('no_link') }),
  /** 3'ten az katılımcı: sayı da gösterilmez. */
  z.strictObject({ status: z.literal('not_enough'), you: pulseYouSchema }),
  z.strictObject({ status: z.literal('ok'), stats: pulseStatsSchema, you: pulseYouSchema }),
]);
export type JobPulse = z.infer<typeof jobPulseSchema>;

/** FR-27: yönetici sayfası; İlan Nabzı'ndan çıkarılan (işaretlenen) başvuru sayısı. */
export const adminPulseSchema = z.strictObject({
  flaggedApplications: z.number().int().min(0),
});
export type AdminPulse = z.infer<typeof adminPulseSchema>;
