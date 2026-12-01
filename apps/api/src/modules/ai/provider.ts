import type { JobAnalysis, TailorOutput } from '@jobtrack/shared';
import { AppError } from '../../lib/errors.js';

// ADR-0010: yapay zekâ sağlayıcısı bir arayüzün arkasındadır. Gemini bugünkü uygulamadır; Ollama
// gibi yerel bir sağlayıcı aynı arayüzle eklenir ve veri sunucudan çıkmaz.
// FR-24: uyarlama iki aşamalıdır: önce ilan analiz edilir, sonra CV bu analize göre uyarlanır.

/** 1. aşama girdisi: yalnızca ilan. */
export interface AnalyzeInput {
  jobDescription: string;
  positionTitle: string;
  companyName: string;
}

/** 2. aşama girdisi. Ana CV burada zaten maskelenmiştir; ilan metni değil analizi gider. */
export interface TailorInput {
  maskedCv: string;
  analysis: JobAnalysis;
  positionTitle: string;
  companyName: string;
  /** Tek sayfa istenmişse modelin yazacağı bölümlerin karakter bütçesi (ONE_PAGE_RULES). */
  lengthBudget?: number;
}

/** FR-26: her model çağrısının token kullanımı; yanıt geçersiz olsa da raporlanır. */
export interface CallUsage {
  stage: 'analyze' | 'tailor';
  /** Yanıtı gerçekten üreten model (örn. "gemini:gemini-4-hydrogen"). */
  model: string;
  /** Ana model yanıt vermediği için yedek model kullanıldı. */
  fallback: boolean;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
}

export type UsageSink = (usage: CallUsage) => void;

export interface CvTailorProvider {
  /** Arayüzde gösterilen ana model adı (örn. "gemini:gemini-4-hydrogen"). */
  readonly model: string;
  analyze(input: AnalyzeInput, onUsage: UsageSink): Promise<JobAnalysis>;
  tailor(input: TailorInput, onUsage: UsageSink): Promise<TailorOutput>;
}

// Kullanıcıya gösterilen hatalar: iç ayrıntı içermez (A10).
export const aiDisabled = () =>
  new AppError(
    503,
    'Yapay zekâ özelliği bu kurulumda kapalı. Açmak için README’deki adımları izleyin.',
    'ai_disabled',
  );
export const aiRateLimited = () =>
  new AppError(
    429,
    'Yapay zekâ servisinin ücretsiz kullanım sınırına ulaşıldı. Birkaç dakika sonra tekrar deneyin.',
    'ai_rate_limited',
  );
export const aiUnavailable = () =>
  new AppError(
    503,
    'Yapay zekâ servisine şu an ulaşılamıyor. Biraz sonra tekrar deneyin.',
    'ai_unavailable',
  );
export const aiRejected = () =>
  new AppError(
    503,
    'Yapay zekâ servisi isteği kabul etmedi. Sunucudaki API anahtarını kontrol edin.',
    'ai_rejected',
  );
export const aiModelNotFound = () =>
  new AppError(
    502,
    'Yapay zekâ modeli bulunamadı. Sunucudaki GEMINI_MODEL ayarını kontrol edin.',
    'ai_model_not_found',
  );
export const aiInvalidResponse = () =>
  new AppError(
    502,
    'Yapay zekâ beklenen biçimde yanıt vermedi. Tekrar deneyin.',
    'ai_invalid_response',
  );
