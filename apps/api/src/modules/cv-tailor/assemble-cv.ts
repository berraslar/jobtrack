import type { JobAnalysis, TailorOutput } from '@jobtrack/shared';

// FR-24: uyarlanmış CV'nin Markdown'ını sunucu kurar. Ana CV'den ad, iletişim satırları ve aşağıdaki
// bölümler (eğitim, sertifikalar, diller, etkinlikler) aynen alınır; başlıkları ilanın dilinde
// yazılır. Özet, deneyim, projeler ve beceriler yalnızca modelin alanlarından gelir. Ana CV'nin
// diğer bölümleri eklenmez: aksi hâlde içerik tekrar eder ve iki dil karışır.

/**
 * Aynen kalan bölümler, uyarlanmış CV'deki sırasıyla. Başlık iki küçültmeyle denenir: Türkçe
 * yerelde "EDUCATION" → "educatıon" (noktasız ı), yerelsiz küçültmede "EĞİTİM" → "eği̇ti̇m" olur.
 * Diller tam başlıkla eşleşir: "Programming Languages" bir beceri bölümüdür.
 */
const KEPT = [
  { pattern: /eğitim|öğrenim|education/, tr: 'Eğitim', en: 'Education' },
  { pattern: /sertifika|belge|certific|licen[cs]e/, tr: 'Sertifikalar', en: 'Certifications' },
  {
    pattern: /^(?:yabancı )?dil(?:ler)?$|^(?:foreign )?languages?$|^language skills$/,
    tr: 'Diller',
    en: 'Languages',
  },
  {
    pattern: /etkinlik|aktivite|faaliyet|activit|extracurricular/,
    tr: 'Etkinlikler',
    en: 'Activities',
  },
] as const;

type Kept = (typeof KEPT)[number];

export interface MasterSections {
  /** "## " ilk bölümden önceki her şey: ad ve iletişim satırları. */
  header: string;
  /** Aynen kalan bölümlerin gövdeleri (başlıksız), KEPT sırasıyla; başlık sonra yazılır. */
  kept: { section: Kept; body: string }[];
}

function keptOf(heading: string): Kept | undefined {
  const names = [heading.trim().toLocaleLowerCase('tr'), heading.trim().toLowerCase()];
  return KEPT.find(({ pattern }) => names.some((name) => pattern.test(name)));
}

export function splitMasterCv(markdown: string): MasterSections {
  const lines = markdown.replace(/\r\n?/g, '\n').trim().split('\n');
  const first = lines.findIndex((line) => line.startsWith('## '));
  if (first === -1) {
    // Bölüm başlığı yoksa yalnızca ilk boş satıra kadarki kısım (ad ve iletişim) başlıktır.
    const blank = lines.findIndex((line) => line.trim() === '');
    return { header: lines.slice(0, blank === -1 ? 1 : blank).join('\n'), kept: [] };
  }
  const bodies = new Map<Kept, string[]>();
  let current: string[] | undefined;
  for (const line of lines.slice(first)) {
    if (line.startsWith('## ')) {
      const section = keptOf(line.slice(3));
      current = section && (bodies.get(section) ?? []);
      if (section && current) bodies.set(section, current);
    } else current?.push(line);
  }
  return {
    header: lines.slice(0, first).join('\n').trim(),
    kept: KEPT.flatMap((section) => {
      const body = (bodies.get(section) ?? []).join('\n').trim();
      return body ? [{ section, body }] : [];
    }),
  };
}

const HEADINGS = {
  tr: {
    summary: 'Özet',
    experience: 'Deneyim',
    projects: 'Projeler',
    skills: 'Beceriler',
  },
  en: {
    summary: 'Summary',
    experience: 'Experience',
    projects: 'Projects',
    skills: 'Skills',
  },
} as const;

/** PDF'ten kalan madde işaretleri ("•", "▪", "-") model metnine sızarsa temizlenir. */
const bullet = (text: string) => `- ${text.replace(/^[\s•▪·◦*-]+/u, '').trim()}`;

/** Tarihin hemen ardından gelen süre: " (1 ay)", ", 2 ay", " · 6 months". Sabit, sınırlı desen. */
const TRAILING_DURATION =
  /^[\s,·|–(-]{1,4}\d{1,2}(?:[.,]\d)?\+?\s?(?:yıl|yil|ay|hafta|years?|yrs?|months?|mos?|weeks?)\)?(?!\p{L})/iu;

/**
 * Model bir tarihi Ana CV'deki süresi olmadan yazdıysa (Ana CV "Ağustos 2025 (1 ay)", model
 * "Ağustos 2025") süre Ana CV'deki hâliyle birebir geri eklenir. Maskeli metinler karşılaştırılır.
 */
export function keepDurations(output: TailorOutput, maskedMaster: string): TailorOutput {
  const deneyim = output.deneyim.map((role) => {
    const date = role.tarih.trim();
    if (
      !date ||
      /\d\s?(?:yıl|yil|ay|hafta|years?|yrs?|months?|mos?|weeks?)(?![\p{L}])/iu.test(date)
    ) {
      return role;
    }
    for (let at = maskedMaster.indexOf(date); at !== -1; at = maskedMaster.indexOf(date, at + 1)) {
      const duration = TRAILING_DURATION.exec(maskedMaster.slice(at + date.length))?.[0];
      if (duration) return { ...role, tarih: `${date}${duration.trimEnd()}` };
    }
    return role;
  });
  return { ...output, deneyim };
}

/** Modelin yazdığı bölümler (maskeli yer tutucularla); kişisel bilgiler sonra geri yerleştirilir. */
export function renderTailoredSections(
  output: TailorOutput,
  language: JobAnalysis['language'],
): string {
  const h = language === 'en' ? HEADINGS.en : HEADINGS.tr;
  const parts = [`## ${h.summary}\n${output.ozet.trim()}`];
  if (output.deneyim.length > 0) {
    const roles = output.deneyim.map((role) => {
      const title = [role.baslik, role.sirket].filter(Boolean).join(' — ');
      // Tarih birebir korunur; kendi parantezini içeriyorsa ("… (2 ay)") iç içe parantez açılmaz.
      const dates = role.tarih.includes('(') ? ` · ${role.tarih}` : ` (${role.tarih})`;
      const heading = `### ${title}${role.tarih ? dates : ''}`;
      return [heading, ...role.maddeler.map(bullet)].join('\n');
    });
    parts.push(`## ${h.experience}\n${roles.join('\n\n')}`);
  }
  if (output.projeler.length > 0) {
    const projects = output.projeler.map((p) =>
      [`### ${p.ad}`, ...p.maddeler.map(bullet)].join('\n'),
    );
    parts.push(`## ${h.projects}\n${projects.join('\n\n')}`);
  }
  if (output.beceriler.length > 0) parts.push(`## ${h.skills}\n${output.beceriler.join(', ')}`);
  return parts.join('\n\n');
}

/** Ad ve iletişim, modelin bölümleri, Ana CV'den aynen kalan bölümler (başlıkları ilanın dilinde). */
export function assembleCv(
  master: MasterSections,
  tailoredSections: string,
  language: JobAnalysis['language'],
): string {
  const kept = master.kept.map(
    ({ section, body }) => `## ${language === 'en' ? section.en : section.tr}\n${body}`,
  );
  return [master.header, tailoredSections, ...kept].filter(Boolean).join('\n\n');
}

/** Tek sayfa isteğinde modelin yazacağı bölümlere kalan karakter bütçesi. */
export function remainingBudget(master: MasterSections, total: number): number {
  const fixed = [master.header, ...master.kept.map((k) => k.body)].join('\n\n').length;
  return Math.max(800, total - fixed);
}
