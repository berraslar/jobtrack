import { z } from 'zod';

// FR-23, FR-24 (ADR-0010): Ana CV, ilan metni ve ilana göre uyarlanmış CV sürümleri.

export const MASTER_CV_MAX = 30_000;
export const JOB_DESCRIPTION_MAX = 20_000;

/**
 * FR-25: uyarlamaya gönderilebilecek en uzun metinler (maliyet sınırı). Kayıt sınırları (yukarıda)
 * daha geniştir; bu sınırlar yalnızca yapay zekâya gönderimde uygulanır.
 */
export const TAILOR_INPUT_MAX = { jobDescription: 8_000, masterCv: 15_000 } as const;

/** Markdown metni: boşluklar korunur (biçimin parçasıdır), yalnızca uzunluk sınırlanır. */
const markdown = (max: number, label: string) =>
  z.string().max(max, { error: `${label} en fazla ${String(max)} karakter olabilir.` });

// Ana CV (FR-23)

export const masterCvSchema = z.strictObject({
  markdown: z.string(),
  updatedAt: z.iso.datetime().nullable(),
});
export type MasterCv = z.infer<typeof masterCvSchema>;

export const masterCvUpdateSchema = z.strictObject({
  markdown: markdown(MASTER_CV_MAX, 'Ana CV'),
});
export type MasterCvUpdate = z.infer<typeof masterCvUpdateSchema>;

/** PDF'ten okunan Ana CV taslağı; kaydedilmez, kullanıcı onaylayınca PUT ile kaydedilir. */
export const masterCvImportSchema = z.strictObject({
  markdown: markdown(MASTER_CV_MAX, 'Ana CV'),
  method: z.enum(['text', 'ocr']),
});
export type MasterCvImport = z.infer<typeof masterCvImportSchema>;

// İlan metni (FR-23)

export const jobDescriptionSchema = z.strictObject({
  jobDescription: z.string().nullable(),
});
export type JobDescription = z.infer<typeof jobDescriptionSchema>;

/** Boş ya da yalnızca boşluk olan metin `null` olur (ilan metni yok). */
export const jobDescriptionUpdateSchema = z.strictObject({
  jobDescription: markdown(JOB_DESCRIPTION_MAX, 'İlan metni')
    .transform((value) => (value.trim() === '' ? null : value))
    .nullable(),
});
export type JobDescriptionUpdate = z.infer<typeof jobDescriptionUpdateSchema>;

// Yapay zekâ ile uyarlama (FR-24, ADR-0010)

export const TAILOR_LIMITS = {
  missingKeywords: 30,
  // İlan gereksinimleri cümle olabilir ("… bölümlerden mezun ya da son sınıf öğrencisi").
  keyword: 120,
  changes: 20,
  change: 300,
  extraMaskTerms: 20,
  extraMaskTerm: 120,
  skills: 40,
  items: 15,
  bullets: 8,
  bullet: 300,
  short: 120,
  summary: 800,
  explanation: 400,
} as const;

const text = (max: number) => z.string().trim().min(1).max(max);
const list = (max: number, itemMax: number) => z.array(text(itemMax)).max(max);

/**
 * 1. aşama: ilan analizi (FR-24). Model çıktısı güvenilmeyen girdidir: şemadan geçmeyen yanıt
 * reddedilir, tanımsız alan kabul edilmez.
 */
export const jobAnalysisSchema = z.strictObject({
  positionTitle: text(TAILOR_LIMITS.short),
  requiredSkills: list(TAILOR_LIMITS.skills, TAILOR_LIMITS.keyword),
  preferredSkills: list(TAILOR_LIMITS.skills, TAILOR_LIMITS.keyword),
  keywords: list(TAILOR_LIMITS.skills, TAILOR_LIMITS.keyword),
  responsibilities: list(TAILOR_LIMITS.items, TAILOR_LIMITS.bullet),
  seniority: z.enum(['intern', 'junior', 'mid', 'senior', 'lead', 'unknown']),
  language: z.enum(['tr', 'en']),
});
export type JobAnalysis = z.infer<typeof jobAnalysisSchema>;

/**
 * 2. aşama: modelin yazdığı CV parçaları (FR-24). Ad, iletişim ve eğitim modelden alınmaz; sunucu
 * bunları Ana CV'den aynen ekleyip Markdown'ı kendisi kurar.
 */
export const tailorOutputSchema = z.strictObject({
  ozet: text(TAILOR_LIMITS.summary),
  deneyim: z
    .array(
      z.strictObject({
        baslik: text(TAILOR_LIMITS.short),
        sirket: z.string().trim().max(TAILOR_LIMITS.short),
        tarih: z.string().trim().max(TAILOR_LIMITS.short),
        maddeler: list(TAILOR_LIMITS.bullets, TAILOR_LIMITS.bullet),
      }),
    )
    .max(TAILOR_LIMITS.items),
  projeler: z
    .array(
      z.strictObject({
        ad: text(TAILOR_LIMITS.short),
        maddeler: list(TAILOR_LIMITS.bullets, TAILOR_LIMITS.bullet),
      }),
    )
    .max(TAILOR_LIMITS.items),
  beceriler: list(TAILOR_LIMITS.skills, TAILOR_LIMITS.keyword),
  eslesen_beceriler: list(TAILOR_LIMITS.skills, TAILOR_LIMITS.keyword),
  eksik_beceriler: list(TAILOR_LIMITS.missingKeywords, TAILOR_LIMITS.keyword),
  uyum_puani: z.number().int().min(0).max(100),
  uyum_aciklamasi: text(TAILOR_LIMITS.explanation),
  degisiklikler: list(TAILOR_LIMITS.changes, TAILOR_LIMITS.change),
});
export type TailorOutput = z.infer<typeof tailorOutputSchema>;

/** Uyarlama isteği. Gönderim için her istekte açık onay gerekir (ADR-0010, 1. madde). */
export const tailorRequestSchema = z.strictObject({
  consent: z.literal(true, { error: 'Gönderim için onay vermeniz gerekiyor.' }),
  extraMaskTerms: z
    .array(z.string().trim().min(2).max(TAILOR_LIMITS.extraMaskTerm))
    .max(TAILOR_LIMITS.extraMaskTerms)
    .default([]),
  /** Uyarlanmış CV tek A4 sayfaya sığacak uzunlukta istenir (varsayılan kapalı). */
  onePage: z.boolean().default(false),
});
export type TailorRequest = z.input<typeof tailorRequestSchema>;

/** Ana CV'de olmayan tarih, süre, şirket adı, beceri ya da modelin uydurduğu yer tutucu. */
export const fabricationWarningSchema = z.strictObject({
  kind: z.enum(['date', 'duration', 'company', 'skill', 'placeholder']),
  text: z.string(),
});
export type FabricationWarning = z.infer<typeof fabricationWarningSchema>;

/** Uyarlama taslağı: kaydedilmez, kullanıcı inceleyip düzenler. */
export const tailorDraftSchema = z.strictObject({
  tailoredMarkdown: text(MASTER_CV_MAX),
  matchScore: z.number().int().min(0).max(100),
  matchExplanation: z.string(),
  matchedSkills: z.array(z.string()),
  /** İlanda istenen ama CV'de olmayan beceriler: kullanıcıya öneri, CV'ye eklenmez. */
  missingKeywords: z.array(z.string()),
  changes: z.array(z.string()),
  warnings: z.array(fabricationWarningSchema),
  /** Gönderimden önce maskelenen kişisel bilgi sayısı. */
  maskedCount: z.number().int().min(0),
  model: z.string(),
  /** Ana model yanıt vermediği için yedek modelle üretildi. */
  fallback: z.boolean(),
  language: jobAnalysisSchema.shape.language,
});
export type TailorDraft = z.infer<typeof tailorDraftSchema>;

// Kaydedilen sürümler (FR-24)

export const tailoredCvSchema = z.strictObject({
  id: z.uuid(),
  applicationId: z.uuid(),
  markdown: z.string(),
  matchScore: z.number().int().min(0).max(100).nullable(),
  missingKeywords: z.array(z.string()),
  changes: z.array(z.string()),
  model: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type TailoredCv = z.infer<typeof tailoredCvSchema>;

export const tailoredCvListSchema = z.strictObject({ tailoredCvs: z.array(tailoredCvSchema) });

export const tailoredCvCreateSchema = z.strictObject({
  markdown: z.string().trim().min(1, { error: 'CV boş olamaz.' }).max(MASTER_CV_MAX),
  matchScore: z.number().int().min(0).max(100).nullable().default(null),
  missingKeywords: list(TAILOR_LIMITS.missingKeywords, TAILOR_LIMITS.keyword).default([]),
  changes: list(TAILOR_LIMITS.changes, TAILOR_LIMITS.change).default([]),
  model: z.string().trim().max(100).nullable().default(null),
});
export type TailoredCvCreate = z.input<typeof tailoredCvCreateSchema>;
export type TailoredCvCreateParsed = z.output<typeof tailoredCvCreateSchema>;

export const tailoredCvUpdateSchema = z.strictObject({
  markdown: tailoredCvCreateSchema.shape.markdown,
});
export type TailoredCvUpdate = z.infer<typeof tailoredCvUpdateSchema>;

/** Arayüzün özelliği gösterip göstermeyeceği; anahtar ya da sağlayıcı ayrıntısı içermez. */
export const aiStatusSchema = z.strictObject({
  enabled: z.boolean(),
  model: z.string().nullable(),
});
export type AiStatus = z.infer<typeof aiStatusSchema>;

/** FR-25: bu ayki uyarlama hakkı (ay İstanbul saatine göre). */
export const aiQuotaSchema = z.strictObject({
  plan: z.enum(['free', 'premium']),
  used: z.number().int().min(0),
  limit: z.number().int().min(0),
});
export type AiQuota = z.infer<typeof aiQuotaSchema>;

/** FR-26: yönetici sayfası; yalnızca toplamlar (kullanıcı kimliği ya da içerik yok). */
export const aiUsagePeriodSchema = z.strictObject({
  /** Dönemin ilk günü (İstanbul), YYYY-MM-DD. */
  month: z.iso.date(),
  tailorings: z.number().int().min(0),
  users: z.number().int().min(0),
  calls: z.number().int().min(0),
  inputTokens: z.number().int().min(0),
  outputTokens: z.number().int().min(0),
  thinkingTokens: z.number().int().min(0),
  costUsd: z.number().min(0),
  averageCostPerUserUsd: z.number().min(0),
});
export type AiUsagePeriod = z.infer<typeof aiUsagePeriodSchema>;

export const adminAiUsageSchema = z.strictObject({
  thisMonth: aiUsagePeriodSchema,
  lastMonth: aiUsagePeriodSchema,
});
export type AdminAiUsage = z.infer<typeof adminAiUsageSchema>;
