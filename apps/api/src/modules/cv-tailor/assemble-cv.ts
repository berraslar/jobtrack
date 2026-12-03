import type { JobAnalysis, TailorOutput } from '@jobtrack/shared';

// FR-24: uyarlanmış CV'nin Markdown'ını sunucu kurar. Ana CV'den yalnızca ad, iletişim satırları ve
// eğitim bölümü aynen alınır; geri kalan her şey (özet, deneyim, projeler, beceriler) modelin
// yazdığı alanlardan, ilanın dilinde gelir. Ana CV'nin diğer bölümleri eklenmez: aksi hâlde içerik
// tekrar eder ve iki dil karışır.

/** Eğitim bölümünün başlığı. İki küçültme birlikte denenir: Türkçe yerelde "EDUCATION" →
 *  "educatıon" (noktasız ı) olur, yerelsiz küçültmede "EĞİTİM" → "eği̇ti̇m" olur. */
const EDUCATION = /eğitim|öğrenim|education/;

export interface MasterSections {
  /** "## " ilk bölümden önceki her şey: ad ve iletişim satırları. */
  header: string;
  /** Eğitim bölümlerinin gövdesi (başlıksız); başlık ilanın dilinde yeniden yazılır. */
  education: string;
}

const isEducation = (heading: string) =>
  EDUCATION.test(heading.toLocaleLowerCase('tr')) || EDUCATION.test(heading.toLowerCase());

export function splitMasterCv(markdown: string): MasterSections {
  const lines = markdown.replace(/\r\n?/g, '\n').trim().split('\n');
  const first = lines.findIndex((line) => line.startsWith('## '));
  if (first === -1) {
    // Bölüm başlığı yoksa yalnızca ilk boş satıra kadarki kısım (ad ve iletişim) başlıktır.
    const blank = lines.findIndex((line) => line.trim() === '');
    return { header: lines.slice(0, blank === -1 ? 1 : blank).join('\n'), education: '' };
  }
  const education: string[] = [];
  let keep = false;
  for (const line of lines.slice(first)) {
    if (line.startsWith('## ')) keep = isEducation(line.slice(3));
    else if (keep) education.push(line);
  }
  return {
    header: lines.slice(0, first).join('\n').trim(),
    education: education.join('\n').trim(),
  };
}

const HEADINGS = {
  tr: {
    summary: 'Özet',
    experience: 'Deneyim',
    projects: 'Projeler',
    skills: 'Beceriler',
    education: 'Eğitim',
  },
  en: {
    summary: 'Summary',
    experience: 'Experience',
    projects: 'Projects',
    skills: 'Skills',
    education: 'Education',
  },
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

/** Ad ve iletişim, modelin bölümleri, Ana CV'nin eğitim bölümü (başlığı ilanın dilinde). */
export function assembleCv(
  master: MasterSections,
  tailoredSections: string,
  language: JobAnalysis['language'],
): string {
  const education =
    master.education &&
    `## ${(language === 'en' ? HEADINGS.en : HEADINGS.tr).education}\n${master.education}`;
  return [master.header, tailoredSections, education].filter(Boolean).join('\n\n');
}

/** Tek sayfa isteğinde modelin yazacağı bölümlere kalan karakter bütçesi. */
export function remainingBudget(master: MasterSections, total: number): number {
  const fixed = [master.header, master.education].join('\n\n').length;
  return Math.max(800, total - fixed);
}
