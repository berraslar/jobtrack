import {
  jobAnalysisSchema,
  tailorOutputSchema,
  type JobAnalysis,
  type TailorOutput,
} from '@jobtrack/shared';
import type { ZodType } from 'zod';
import {
  ANALYZE_INSTRUCTION,
  ANALYZE_SCHEMA,
  TAILOR_SCHEMA,
  analyzePrompt,
  tailorInstruction,
  tailorPrompt,
} from './prompt.js';
import {
  type AnalyzeInput,
  type CallUsage,
  aiInvalidResponse,
  aiModelNotFound,
  aiRateLimited,
  aiRejected,
  aiUnavailable,
  type CvTailorProvider,
  type TailorInput,
  type UsageSink,
} from './provider.js';

// ADR-0010 (4. ve 5. madde): Gemini generateContent çağrısı.
// - Adres yapılandırmadan gelir, kullanıcı girdisinden gelmez (SSRF yok, A01).
// - Anahtar URL'de değil `x-goog-api-key` başlığında gider; adres loglansa da sızmaz (A02, A04).
// - 503 / 500 / zaman aşımı / ağ hatasında beklemeden sıradaki yedek modele geçilir; yedek
//   kalmayınca ya da 429 / RESOURCE_EXHAUSTED'da üstel geri çekilmeyle yeniden denenir (A10).
// - FR-24: iki aşama. İlan analizi kolay bir çıkarımdır: düşünme "low". Uyarlama "medium": "low"
//   ilanı yüzeysel çözümlüyordu. Ölçüm (2026-12-01, hydrogen): low ~12 sn, medium ~24 sn, high
//   ~31 sn; istek zaman aşımı buna göre 60 sn.
// - Şemaya uymayan yanıt aynı modelle bir kez daha istenir; yine uymazsa kullanıcıya anlaşılır hata.
// - FR-26: her yanıtın token kullanımı (usageMetadata), yanıt geçersiz olsa da raporlanır.
// - İstek ve yanıt gövdeleri hiçbir yerde loglanmaz (A09).

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

export interface GeminiOptions {
  apiKey: string;
  model: string;
  /** Ana model yoğunken (503) ya da yanıt vermezken sırayla denenen modeller. */
  fallbackModels?: string[];
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  now?: () => number;
  maxAttempts?: number;
  /** Tek bir isteğin zaman aşımı. */
  requestTimeoutMs?: number;
  /** Tüm denemelerin toplam süresi. */
  deadlineMs?: number;
  /** Bundan uzun bir bekleme önerilirse beklenmez, kullanıcıya sınır mesajı döner. */
  maxWaitMs?: number;
}

/** Yoğun ya da yanıt vermeyen model bu süre boyunca atlanır (son model hiç atlanmaz). */
const BUSY_COOLDOWN_MS = 60_000;

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Google hata gövdesi (google.rpc.Status). Yalnızca kullandığımız alanlar. */
interface GoogleError {
  error?: {
    status?: string;
    details?: { '@type'?: string; retryDelay?: string }[];
  };
}

interface GenerateResponse {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
  };
}

/** Bir aşamanın çağrı ayarları. */
interface Stage<T> {
  name: CallUsage['stage'];
  instruction: string;
  prompt: string;
  schema: object;
  validator: ZodType<T>;
  thinkingLevel: 'low' | 'medium' | 'high';
  /** Tek isteğin zaman aşımı: analiz ~7 sn, uyarlama ~25 sn sürer (2026-12-01 ölçümü). */
  timeoutMs: number;
}

const tokens = (value: number | undefined) =>
  Number.isInteger(value) && (value ?? 0) > 0 ? (value ?? 0) : 0;

/** "30s", "1.5s" → milisaniye. */
function retryDelayMs(body: GoogleError): number | undefined {
  const info = body.error?.details?.find((d) => d['@type']?.endsWith('google.rpc.RetryInfo'));
  const delay = info?.retryDelay;
  if (!delay?.endsWith('s')) return undefined;
  const seconds = Number(delay.slice(0, -1));
  if (!Number.isFinite(seconds) || seconds < 0) return undefined;
  return Math.round(seconds * 1000);
}

async function readJson<T>(res: Response): Promise<T | undefined> {
  try {
    return (await res.json()) as T;
  } catch {
    return undefined;
  }
}

export class GeminiProvider implements CvTailorProvider {
  readonly model: string;
  private readonly fetch: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;
  private readonly now: () => number;

  private readonly models: string[];
  /**
   * Yakın zamanda 503/500 veren ya da yanıt vermeyen modeller: soğuma bitene kadar (BUSY_COOLDOWN_MS)
   * atlanır. Böylece 2. aşama ve aynı dakikadaki diğer istekler aynı modelde yeniden beklemez.
   */
  private readonly busyUntil = new Map<string, number>();

  constructor(private readonly options: GeminiOptions) {
    this.models = [...new Set([options.model, ...(options.fallbackModels ?? [])])];
    this.model = `gemini:${options.model}`;
    this.fetch = options.fetch ?? fetch;
    this.sleep = options.sleep ?? defaultSleep;
    this.random = options.random ?? Math.random;
    this.now = options.now ?? Date.now;
  }

  analyze(input: AnalyzeInput, onUsage: UsageSink): Promise<JobAnalysis> {
    return this.generate(
      {
        name: 'analyze',
        instruction: ANALYZE_INSTRUCTION,
        prompt: analyzePrompt(input),
        schema: ANALYZE_SCHEMA,
        validator: jobAnalysisSchema,
        thinkingLevel: 'low',
        timeoutMs: 25_000,
      },
      onUsage,
    );
  }

  tailor(input: TailorInput, onUsage: UsageSink): Promise<TailorOutput> {
    return this.generate(
      {
        name: 'tailor',
        instruction: tailorInstruction(input),
        prompt: tailorPrompt(input),
        schema: TAILOR_SCHEMA,
        validator: tailorOutputSchema,
        thinkingLevel: 'medium',
        timeoutMs: 60_000,
      },
      onUsage,
    );
  }

  private request<T>(model: string, stage: Stage<T>) {
    return {
      url: `${ENDPOINT}/${encodeURIComponent(model)}:generateContent`,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: stage.instruction }] },
        contents: [{ role: 'user', parts: [{ text: stage.prompt }] }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
          responseSchema: stage.schema,
          thinkingConfig: { thinkingLevel: stage.thinkingLevel },
        },
      }),
    };
  }

  private async generate<T>(stage: Stage<T>, onUsage: UsageSink): Promise<T> {
    const maxAttempts = this.options.maxAttempts ?? 3;
    const deadline = this.now() + (this.options.deadlineMs ?? 110_000);
    const maxWait = this.options.maxWaitMs ?? 20_000;
    let index = 0;
    let invalidRetried = false;
    const markBusy = (model: string) => this.busyUntil.set(model, this.now() + BUSY_COOLDOWN_MS);

    /** Yedek kalmayınca son modelde yapılan deneme sayısı (geri çekilme bunun üzerinden). */
    let attempt = 0;
    for (;;) {
      const remaining = deadline - this.now();
      if (remaining <= 0) throw aiUnavailable();
      const model = this.models.at(index) ?? this.options.model;
      const hasFallback = index < this.models.length - 1;
      // Soğumadaki model hiç denenmeden atlanır; yedek kalmadıysa yine denenir.
      if (hasFallback && (this.busyUntil.get(model) ?? 0) > this.now()) {
        index++;
        continue;
      }
      const { url, body } = this.request(model, stage);
      let res: Response;
      try {
        res = await this.fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': this.options.apiKey },
          body,
          redirect: 'error',
          signal: AbortSignal.timeout(
            Math.min(this.options.requestTimeoutMs ?? stage.timeoutMs, remaining),
          ),
        });
      } catch {
        // Zaman aşımı ya da ağ hatası: yedek model varsa ona geçilir.
        if (!hasFallback) throw aiUnavailable();
        markBusy(model);
        index++;
        continue;
      }

      if (res.ok) {
        const response = await readJson<GenerateResponse>(res);
        const usage = response?.usageMetadata;
        onUsage({
          stage: stage.name,
          model: `gemini:${model}`,
          fallback: index > 0,
          inputTokens: tokens(usage?.promptTokenCount),
          outputTokens: tokens(usage?.candidatesTokenCount),
          thinkingTokens: tokens(usage?.thoughtsTokenCount),
        });
        const parsed = this.parse(response, stage.validator);
        if (parsed !== undefined) return parsed;
        if (invalidRetried) throw aiInvalidResponse();
        invalidRetried = true;
        continue;
      }

      const error = (await readJson<GoogleError>(res)) ?? {};
      const exhausted = res.status === 429 || error.error?.status === 'RESOURCE_EXHAUSTED';
      const retryable = exhausted || res.status === 503 || res.status === 500;
      if (!retryable) {
        if (res.status === 404) throw aiModelNotFound();
        if (res.status === 400 || res.status === 401 || res.status === 403) throw aiRejected();
        throw aiUnavailable();
      }
      // Model yoğun (503/500/429): beklemeden sıradaki modele geçilir (kotalar model başınadır).
      if (hasFallback) {
        if (!exhausted) markBusy(model);
        index++;
        continue;
      }
      attempt++;
      if (attempt >= maxAttempts) {
        throw exhausted ? aiRateLimited() : aiUnavailable();
      }

      // Üstel bekleme (1 s, 2 s, 4 s…) + rastgele sapma; sağlayıcı süre önerdiyse o kullanılır.
      const wait =
        retryDelayMs(error) ?? 1000 * 2 ** (attempt - 1) + Math.round(this.random() * 250);
      if (wait > maxWait || this.now() + wait >= deadline) {
        throw exhausted ? aiRateLimited() : aiUnavailable();
      }
      await this.sleep(wait);
    }
  }

  /** Yanıt güvenilmeyen girdidir: şemadan geçmeyen her şey reddedilir (undefined). */
  private parse<T>(response: GenerateResponse | undefined, validator: ZodType<T>): T | undefined {
    if (!response || response.promptFeedback?.blockReason) return undefined;
    const candidate = response.candidates?.[0];
    if (candidate?.finishReason && candidate.finishReason !== 'STOP') return undefined;
    const text = candidate?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    try {
      const parsed = validator.safeParse(JSON.parse(text));
      return parsed.success ? parsed.data : undefined;
    } catch {
      return undefined;
    }
  }
}
