import type { JobAnalysis, TailorOutput } from '@jobtrack/shared';

// FR-24: uyarlanmış CV'nin Markdown'ını sunucu kurar. Ad, iletişim satırları ve modelin yazmadığı
// bölümler (eğitim, diller, sertifikalar…) Ana CV'den aynen alınır; model yalnızca özet, deneyim,
// projeler ve becerileri yazar. Böylece bu bölümler modelden hiç geçmeden korunur.

type Kind = 'summary' | 'experience' | 'projects' | 'skills' | 'verbatim';

/** Ana CV'deki "## " bölümünün başlığına göre modelin yeniden yazdığı bölüm mü, aynen mi kalır. */
const KINDS: [Exclude<Kind, 'verbatim'>, RegExp][] = [
  ['summary', /özet|hakkımda|profil|summary|profile|about|objective/],
  ['experience', /deneyim|tecrübe|iş geçmişi|experience|employment|work history/],
  ['projects', /proje|project/],
  ['skills', /beceri|yetenek|yetkinlik|teknik bilgi|skill|competenc|technolog/],
];

export interface MasterSections {
  /** "## " ilk bölümden önceki her şey: ad ve iletişim satırları. */
  header: string;
  /** Aynen korunacak bölümler, Ana CV'deki sırasıyla (başlıklarıyla birlikte). */
  verbatim: string[];
}

function kindOf(heading: string): Kind {
  const lower = heading.toLocaleLowerCase('tr');
  return KINDS.find(([, pattern]) => pattern.test(lower))?.[0] ?? 'verbatim';
}

export function splitMasterCv(markdown: string): MasterSections {
  const lines = markdown.replace(/\r\n?/g, '\n').trim().split('\n');
  const first = lines.findIndex((line) => line.startsWith('## '));
  if (first === -1) {
    // Bölüm başlığı yoksa yalnızca ilk boş satıra kadarki kısım (ad ve iletişim) başlıktır.
    const blank = lines.findIndex((line) => line.trim() === '');
    return { header: lines.slice(0, blank === -1 ? 1 : blank).join('\n'), verbatim: [] };
  }
  const verbatim: string[][] = [];
  let keep = false;
  for (const line of lines.slice(first)) {
    if (line.startsWith('## ')) {
      keep = kindOf(line.slice(3)) === 'verbatim';
      if (keep) verbatim.push([line]);
    } else if (keep) {
      verbatim.at(-1)?.push(line);
    }
  }
  return {
    header: lines.slice(0, first).join('\n').trim(),
    verbatim: verbatim.map((section) => section.join('\n').trim()),
  };
}

const HEADINGS = {
  tr: { summary: 'Özet', experience: 'Deneyim', projects: 'Projeler', skills: 'Beceriler' },
  en: { summary: 'Summary', experience: 'Experience', projects: 'Projects', skills: 'Skills' },
} as const;

/** PDF'ten kalan madde işaretleri ("•", "▪", "-") model metnine sızarsa temizlenir. */
const bullet = (text: string) => `- ${text.replace(/^[\s•▪·◦*-]+/u, '').trim()}`;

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

/** Başlık + modelin bölümleri + Ana CV'den aynen kalan bölümler. */
export function assembleCv(master: MasterSections, tailoredSections: string): string {
  return [master.header, tailoredSections, ...master.verbatim].filter(Boolean).join('\n\n');
}

/** Tek sayfa isteğinde modelin yazacağı bölümlere kalan karakter bütçesi. */
export function remainingBudget(master: MasterSections, total: number): number {
  const fixed = [master.header, ...master.verbatim].join('\n\n').length;
  return Math.max(800, total - fixed);
}
