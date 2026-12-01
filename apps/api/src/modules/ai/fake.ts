import type { JobAnalysis, TailorOutput } from '@jobtrack/shared';
import {
  aiInvalidResponse,
  type AnalyzeInput,
  type CallUsage,
  type CvTailorProvider,
  type TailorInput,
  type UsageSink,
} from './provider.js';

const MODEL = 'fake:deterministic';

/**
 * Testler için deterministik sağlayıcı (ADR-0010). Veri sunucudan çıkmaz; yalnızca NODE_ENV=test
 * iken seçilebilir. İlan metni `[[UYDUR]]` içerirse çıktıya Ana CV'de olmayan bir deneyim ve beceri
 * ekler (uydurma denetimini uçtan uca sınamak için); `[[HATA]]` içerirse kullanımı raporlayıp geçersiz
 * yanıt hatası verir (başarısız uyarlamanın kotadan düşmediğini sınamak için).
 */
export class FakeProvider implements CvTailorProvider {
  readonly analyzeCalls: AnalyzeInput[] = [];
  readonly calls: TailorInput[] = [];

  /** `model`: kullanımda raporlanan model; fiyatı bilinen bir ad maliyet hesabını sınar (FR-26). */
  constructor(readonly model: string = MODEL) {}

  private usage(stage: CallUsage['stage'], text: string): CallUsage {
    return {
      stage,
      model: this.model,
      fallback: false,
      inputTokens: Math.ceil(text.length / 4),
      outputTokens: 100,
      thinkingTokens: 50,
    };
  }

  analyze(input: AnalyzeInput, onUsage: UsageSink): Promise<JobAnalysis> {
    this.analyzeCalls.push(input);
    onUsage(this.usage('analyze', input.jobDescription));
    if (input.jobDescription.includes('[[HATA]]')) return Promise.reject(aiInvalidResponse());
    const skills = [
      ...new Set(
        input.jobDescription
          .split(/[^\p{L}\p{N}+#]+/u)
          .filter((word) => word.length >= 3 && /^\p{Lu}/u.test(word)),
      ),
    ].slice(0, 40);
    return Promise.resolve({
      positionTitle: input.positionTitle,
      requiredSkills: skills,
      preferredSkills: [],
      keywords: skills.slice(0, 25),
      responsibilities: [],
      seniority: 'unknown',
      language: /\b(the|and|with|you)\b/i.test(input.jobDescription) ? 'en' : 'tr',
    });
  }

  tailor(input: TailorInput, onUsage: UsageSink): Promise<TailorOutput> {
    this.calls.push(input);
    onUsage(this.usage('tailor', input.maskedCv));
    const cvWords = new Set(input.maskedCv.toLocaleLowerCase('tr').split(/[^\p{L}\p{N}+#]+/u));
    const wanted = input.analysis.requiredSkills;
    const matched = wanted.filter((s) => cvWords.has(s.toLocaleLowerCase('tr')));
    const missing = wanted.filter((s) => !matched.includes(s));
    const invent = wanted.includes('UYDUR');

    // "### Başlık — Şirket (tarih)" başlıklarını ve "- " maddelerini olduğu gibi geri verir.
    const deneyim: TailorOutput['deneyim'] = [];
    for (const line of input.maskedCv.split('\n')) {
      const heading = /^###\s+(.+?)\s+—\s+(.+?)\s+\((.+)\)\s*$/.exec(line);
      if (heading) {
        deneyim.push({
          baslik: heading[1] ?? '',
          sirket: heading[2] ?? '',
          tarih: heading[3] ?? '',
          maddeler: [],
        });
      } else if (line.startsWith('- ')) deneyim.at(-1)?.maddeler.push(line.slice(2).trim());
    }
    if (invent) {
      deneyim.push({
        baslik: 'Kıdemli Analist',
        sirket: 'Hayali Holding A.Ş.',
        tarih: '2015 – 2017, 2 yıl',
        maddeler: ['Ekibi yönettim.'],
      });
    }

    return Promise.resolve({
      ozet: 'Sahte sağlayıcı özeti.',
      deneyim,
      projeler: [],
      beceriler: invent ? [...matched, 'Kubernetes'] : matched,
      eslesen_beceriler: matched,
      eksik_beceriler: missing.slice(0, 30),
      uyum_puani: wanted.length === 0 ? 50 : Math.round((matched.length / wanted.length) * 100),
      uyum_aciklamasi: 'Sahte sağlayıcı açıklaması.',
      degisiklikler: ['Sahte sağlayıcı: maddeler olduğu gibi döndürüldü.'],
    });
  }
}
