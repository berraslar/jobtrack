import {
  TAILOR_INPUT_MAX,
  type AiQuota,
  type JobDescription,
  type MasterCv,
  type MasterCvImport,
  type TailorDraft,
  type TailoredCv,
  type TailoredCvCreateParsed,
} from '@jobtrack/shared';
import { withUserTx, type Db } from '../../db/client.js';
import { AttemptLimiter } from '../../lib/attempt-limiter.js';
import { AppError, notFound } from '../../lib/errors.js';
import { assertPdf } from '../../lib/pdf.js';
import { checkFabrication, checkSkills } from '../ai/fabrication.js';
import { maskPii, restorePii } from '../ai/masking.js';
import { estimateCostUsd } from '../ai/pricing.js';
import { ONE_PAGE_CV_CHARS } from '../ai/prompt.js';
import {
  aiDisabled,
  type AnalyzeInput,
  type CallUsage,
  type CvTailorProvider,
} from '../ai/provider.js';
import { disabledExtractor, unreadable, type TextExtractor } from '../profile/cv-parser-client.js';
import { getProfile } from '../profile/profile.repository.js';
import {
  assembleCv,
  keepDurations,
  remainingBudget,
  renderTailoredSections,
  splitMasterCv,
} from './assemble-cv.js';
import { cvTextToMarkdown } from './cv-to-markdown.js';
import * as repo from './cv-tailor.repository.js';

export interface CvTailorServiceDeps {
  db: Db;
  /** ADR-0010: tanımsızsa yapay zekâ özelliği kapalıdır. */
  ai?: CvTailorProvider | null;
  /** ADR-0008: yalıtılmış CV ayrıştırıcısı; tanımsızsa PDF'ten Ana CV kapalıdır. */
  extractText?: TextExtractor;
  /** FR-25: plan başına aylık uyarlama hakkı (FREE_MONTHLY_LIMIT, PREMIUM_MONTHLY_LIMIT). */
  monthlyLimits?: { free: number; premium: number };
  now?: () => Date;
}

/** FR-25: bu süreden eski bekleyen uyarlama yarıda kalmış sayılır ("failed"). */
const PENDING_TTL_MS = 5 * 60_000;

const toMasterCv = (row: repo.MasterCvRow | null): MasterCv =>
  row
    ? { markdown: row.markdown, updatedAt: row.updatedAt.toISOString() }
    : { markdown: '', updatedAt: null };

export const toTailoredCv = (row: repo.TailoredCvRow): TailoredCv => ({
  id: row.id,
  applicationId: row.applicationId,
  markdown: row.markdown,
  matchScore: row.matchScore,
  missingKeywords: row.missingKeywords,
  changes: row.changes,
  model: row.model,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

const jobDescriptionMissing = () =>
  new AppError(422, 'Önce ilan metnini yapıştırıp kaydedin.', 'job_description_missing');
const masterCvMissing = () => new AppError(422, 'Önce Ana CV’nizi kaydedin.', 'master_cv_missing');
const tooManyTailorRequests = () =>
  new AppError(
    429,
    'Kısa sürede çok fazla uyarlama istendi. Bir dakika sonra tekrar deneyin.',
    'tailor_rate_limited',
  );
const quotaExceeded = (plan: 'free' | 'premium', premiumLimit: number) =>
  new AppError(
    429,
    plan === 'free'
      ? `Bu ayki uyarlama hakkın doldu. Premium'a geçerek ayda ${String(premiumLimit)} uyarlama yapabilirsin.`
      : 'Bu ayki uyarlama hakkın doldu. Hakkın yeni ayın başında yenilenir.',
    'tailor_quota_exceeded',
  );
const inputTooLong = (what: 'İlan metni' | 'Ana CV', max: number) =>
  new AppError(
    422,
    `${what} uyarlama için çok uzun: en fazla ${max.toLocaleString('tr-TR')} karakter gönderilebilir. Gereksiz kısımları çıkarıp tekrar deneyin.`,
    what === 'İlan metni' ? 'job_description_too_long' : 'master_cv_too_long',
  );

/** FR-23 (Ana CV, ilan metni) ve FR-24 (yapay zekâ ile uyarlama, sürümler). */
export class CvTailorService {
  private readonly now: () => Date;
  /** FR-25: kullanıcı başına dakikada 2 uyarlama isteği (kötüye kullanım ve maliyet). */
  private readonly limiter: AttemptLimiter;
  private readonly limits: { free: number; premium: number };

  constructor(private readonly deps: CvTailorServiceDeps) {
    this.now = deps.now ?? (() => new Date());
    this.limiter = new AttemptLimiter(2, 60_000, () => this.now().getTime());
    this.limits = deps.monthlyLimits ?? { free: 3, premium: 50 };
  }

  private limitFor(plan: 'free' | 'premium'): number {
    return plan === 'premium' ? this.limits.premium : this.limits.free;
  }

  /** FR-25: bu ayki uyarlama hakkı. */
  getQuota(userId: string): Promise<AiQuota> {
    return withUserTx(this.deps.db, userId, async (tx) => {
      const now = this.now();
      await repo.expireOwnPending(tx, new Date(now.getTime() - PENDING_TTL_MS));
      const plan = await repo.getPlan(tx, userId);
      return { plan, used: await repo.countMonthlyTailorings(tx, now), limit: this.limitFor(plan) };
    });
  }

  /**
   * FR-25: kota sunucuda, kilit altında ayrılır; eşzamanlı iki istek birlikte aşamaz. Başarısız
   * uyarlama sonradan "failed" olur ve hakkından düşmez.
   */
  private reserveTailoring(userId: string): Promise<string> {
    return withUserTx(this.deps.db, userId, async (tx) => {
      const now = this.now();
      await repo.lockUserTailorings(tx, userId);
      await repo.expireOwnPending(tx, new Date(now.getTime() - PENDING_TTL_MS));
      const plan = await repo.getPlan(tx, userId);
      if ((await repo.countMonthlyTailorings(tx, now)) >= this.limitFor(plan)) {
        throw quotaExceeded(plan, this.limits.premium);
      }
      return repo.insertTailoring(tx, userId, now);
    });
  }

  /** FR-26: çağrıların token kullanımı ve tahmini maliyeti; uyarlamanın sonucu. */
  private finishTailoring(
    userId: string,
    tailoringId: string,
    usages: CallUsage[],
    status: 'succeeded' | 'failed',
  ): Promise<void> {
    const now = this.now();
    return withUserTx(this.deps.db, userId, async (tx) => {
      await repo.insertCalls(
        tx,
        userId,
        tailoringId,
        usages.map((usage) => {
          const cost = estimateCostUsd(usage, now);
          return {
            stage: usage.stage,
            model: usage.model.slice(0, 100),
            fallback: usage.fallback,
            inputTokens: usage.inputTokens,
            outputTokens: usage.outputTokens,
            thinkingTokens: usage.thinkingTokens,
            costUsd: cost === null ? null : cost.toFixed(6),
            createdAt: now,
          };
        }),
      );
      await repo.finishTailoring(tx, tailoringId, status);
    });
  }

  get aiEnabled(): boolean {
    return Boolean(this.deps.ai);
  }

  getMasterCv(userId: string): Promise<MasterCv> {
    return withUserTx(this.deps.db, userId, async (tx) => toMasterCv(await repo.getMasterCv(tx)));
  }

  putMasterCv(userId: string, markdown: string): Promise<MasterCv> {
    return withUserTx(this.deps.db, userId, async (tx) =>
      toMasterCv(await repo.putMasterCv(tx, userId, markdown, this.now())),
    );
  }

  /**
   * FR-23: PDF CV'den Ana CV taslağı. Dosya ve metin saklanmaz, loglanmaz; kullanıcı taslağı
   * düzenleyip kaydedene kadar veritabanına hiçbir şey yazılmaz.
   */
  async importMasterCv(_userId: string, pdf: Buffer): Promise<MasterCvImport> {
    assertPdf(pdf);
    const { text, method } = await (this.deps.extractText ?? disabledExtractor)(pdf);
    const markdown = cvTextToMarkdown(text);
    if (!markdown) throw unreadable();
    return { markdown, method };
  }

  getJobDescription(userId: string, applicationId: string): Promise<JobDescription> {
    return withUserTx(this.deps.db, userId, async (tx) => {
      const row = await repo.getJobDescription(tx, applicationId);
      if (!row) throw notFound();
      return row;
    });
  }

  setJobDescription(
    userId: string,
    applicationId: string,
    jobDescription: string | null,
  ): Promise<JobDescription> {
    return withUserTx(this.deps.db, userId, async (tx) => {
      const row = await repo.setJobDescription(tx, applicationId, jobDescription);
      if (!row) throw notFound();
      return row;
    });
  }

  /**
   * FR-24: iki aşamalı uyarlama taslağı üretir; veritabanına yazmaz (ADR-0010). Önce ilan analiz
   * edilir, sonra maskelenmiş Ana CV bu analize göre uyarlanır. Model yalnızca özet, deneyim,
   * projeler ve becerileri yazar; Markdown'ı sunucu kurar, ad, iletişim ve eğitim Ana CV'den aynen
   * gelir. Kişisel bilgiler geri yerleştirilir ve çıktı uydurma denetiminden geçer. Onay (consent)
   * rotada doğrulanır.
   */
  async tailor(
    userId: string,
    applicationId: string,
    extraMaskTerms: string[],
    onePage = false,
  ): Promise<TailorDraft> {
    const ai = this.deps.ai;
    if (!ai) throw aiDisabled();

    // Veritabanı işi kısa bir transaction'da; sağlayıcı çağrısı transaction dışında yapılır.
    const { context, master, profile } = await withUserTx(this.deps.db, userId, async (tx) => ({
      context: await repo.getTailorContext(tx, applicationId),
      master: await repo.getMasterCv(tx),
      profile: await getProfile(tx),
    }));
    if (!context) throw notFound();
    if (!context.jobDescription?.trim()) throw jobDescriptionMissing();
    if (!master?.markdown.trim()) throw masterCvMissing();

    if (context.jobDescription.length > TAILOR_INPUT_MAX.jobDescription) {
      throw inputTooLong('İlan metni', TAILOR_INPUT_MAX.jobDescription);
    }
    if (master.markdown.length > TAILOR_INPUT_MAX.masterCv) {
      throw inputTooLong('Ana CV', TAILOR_INPUT_MAX.masterCv);
    }

    if (this.limiter.isBlocked(userId)) throw tooManyTailorRequests();
    this.limiter.fail(userId);
    const tailoringId = await this.reserveTailoring(userId);
    const usages: CallUsage[] = [];
    let status: 'succeeded' | 'failed' = 'failed';
    try {
      const draft = await this.runTailoring(ai, usages, {
        job: { ...context, jobDescription: context.jobDescription },
        masterCv: master.markdown,
        profile,
        extraMaskTerms,
        onePage,
      });
      status = 'succeeded';
      return draft;
    } finally {
      await this.finishTailoring(userId, tailoringId, usages, status);
    }
  }

  /** İki aşamalı çağrı ve çıktının kurulması; her çağrının kullanımı `usages`a eklenir. */
  private async runTailoring(
    ai: CvTailorProvider,
    usages: CallUsage[],
    input: {
      job: AnalyzeInput;
      masterCv: string;
      profile: Awaited<ReturnType<typeof getProfile>>;
      extraMaskTerms: string[];
      onePage: boolean;
    },
  ): Promise<TailorDraft> {
    const { job, masterCv, profile, extraMaskTerms, onePage } = input;
    const { masked, mapping } = maskPii(masterCv, {
      fullName: profile?.fullName,
      email: profile?.email,
      phone: profile?.phone,
      location: profile?.location,
      links: [profile?.website, profile?.linkedin, profile?.github],
      extraTerms: extraMaskTerms,
    });
    const sections = splitMasterCv(masterCv);

    const onUsage = (usage: CallUsage) => usages.push(usage);
    const analysis = await ai.analyze(job, onUsage);
    const output = await ai.tailor(
      {
        maskedCv: masked,
        analysis,
        positionTitle: job.positionTitle,
        companyName: job.companyName,
        ...(onePage ? { lengthBudget: remainingBudget(sections, ONE_PAGE_CV_CHARS) } : {}),
      },
      onUsage,
    );

    const restore = (text: string) => restorePii(text, mapping).text;
    const restoreAll = (items: string[]) => items.map(restore);
    const tailored = restorePii(
      renderTailoredSections(keepDurations(output, masked), analysis.language),
      mapping,
    );
    const matchedSkills = restoreAll(output.eslesen_beceriler);
    const warnings = [
      ...tailored.unknownPlaceholders.map((text) => ({ kind: 'placeholder' as const, text })),
      ...checkFabrication(tailored.text, {
        masterCv,
        knownCompanies: (profile?.experience ?? [])
          .map((e) => e.company)
          .filter((company): company is string => Boolean(company)),
      }),
      // Eşleşen beceriler ilanın ifadesiyle yazılır; yalnızca CV'nin beceri listesi denetlenir.
      ...checkSkills(restoreAll(output.beceriler), masterCv),
    ];
    const last = usages.at(-1);

    return {
      tailoredMarkdown: assembleCv(sections, tailored.text, analysis.language),
      matchScore: output.uyum_puani,
      matchExplanation: restore(output.uyum_aciklamasi),
      matchedSkills,
      missingKeywords: restoreAll(output.eksik_beceriler),
      changes: restoreAll(output.degisiklikler),
      warnings,
      maskedCount: mapping.size,
      model: last?.model ?? ai.model,
      fallback: usages.some((u) => u.fallback),
      language: analysis.language,
    };
  }

  listTailoredCvs(userId: string, applicationId: string): Promise<TailoredCv[]> {
    return withUserTx(this.deps.db, userId, async (tx) => {
      if (!(await repo.applicationExists(tx, applicationId))) throw notFound();
      return (await repo.listTailoredCvs(tx, applicationId)).map(toTailoredCv);
    });
  }

  createTailoredCv(
    userId: string,
    applicationId: string,
    input: TailoredCvCreateParsed,
  ): Promise<TailoredCv> {
    return withUserTx(this.deps.db, userId, async (tx) => {
      // Başvuru RLS altında aranır: başkasının başvurusuna sürüm iliştirilemez (404).
      if (!(await repo.applicationExists(tx, applicationId))) throw notFound();
      const row = await repo.insertTailoredCv(tx, { userId, applicationId, ...input }, this.now());
      return toTailoredCv(row);
    });
  }

  getTailoredCv(userId: string, id: string): Promise<TailoredCv> {
    return withUserTx(this.deps.db, userId, async (tx) => {
      const row = await repo.getTailoredCv(tx, id);
      if (!row) throw notFound();
      return toTailoredCv(row);
    });
  }

  updateTailoredCv(userId: string, id: string, markdown: string): Promise<TailoredCv> {
    return withUserTx(this.deps.db, userId, async (tx) => {
      const row = await repo.updateTailoredCv(tx, id, markdown, this.now());
      if (!row) throw notFound();
      return toTailoredCv(row);
    });
  }

  async deleteTailoredCv(userId: string, id: string): Promise<void> {
    const deleted = await withUserTx(this.deps.db, userId, (tx) => repo.deleteTailoredCv(tx, id));
    if (!deleted) throw notFound();
  }
}
