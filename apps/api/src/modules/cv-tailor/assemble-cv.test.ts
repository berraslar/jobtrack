import type { TailorOutput } from '@jobtrack/shared';
import { describe, expect, it } from 'vitest';
import {
  assembleCv,
  keepDurations,
  remainingBudget,
  renderTailoredSections,
  splitMasterCv,
} from './assemble-cv.js';

// FR-24: ad, iletişim ve eğitim Ana CV'den aynen alınır; modelin bölümleri sunucuda kurulur.

const MASTER = `# Ayşe Yılmaz
ayse@example.com | +90 532 000 00 00

## Hakkımda
Çalışkan bir öğrenciyim.

## Deneyim
### Stajyer — Acme A.Ş. (Temmuz 2025 - Eylül 2025, 2 ay)
- • React ile ekran yaptım

## Eğitim
Örnek Üniversitesi, Bilgisayar Mühendisliği, 2022 - 2026
GNO: 3.21/4.00

## Beceriler
React, SQL

## Diller
Türkçe, İngilizce (B2)
`;

const OUTPUT: TailorOutput = {
  ozet: 'React ile arayüz geliştiren bilgisayar mühendisliği öğrencisi.',
  deneyim: [
    {
      baslik: 'Stajyer',
      sirket: 'Acme A.Ş.',
      tarih: 'Temmuz 2025 - Eylül 2025, 2 ay',
      maddeler: ['• React ile iç panel ekranları geliştirdim', 'Testler yazdım'],
    },
  ],
  projeler: [],
  beceriler: ['React', 'SQL'],
  eslesen_beceriler: ['React'],
  eksik_beceriler: ['Docker'],
  uyum_puani: 70,
  uyum_aciklamasi: 'x',
  degisiklikler: [],
};

describe('uyarlanmış CV birleştirme (FR-24)', () => {
  it('Ana CV’den başlığı ve aynen kalan bölümleri ayırır', () => {
    const master = splitMasterCv(MASTER);
    expect(master.header).toBe('# Ayşe Yılmaz\nayse@example.com | +90 532 000 00 00');
    expect(master.kept.map(({ section, body }) => [section.tr, body])).toEqual([
      ['Eğitim', 'Örnek Üniversitesi, Bilgisayar Mühendisliği, 2022 - 2026\nGNO: 3.21/4.00'],
      ['Diller', 'Türkçe, İngilizce (B2)'],
    ]);
  });

  it('büyük harfli İngilizce Ana CV’nin bölümleri tekrar etmez, tek dilde birleşir', () => {
    // "EXPERIENCE" Türkçe yerelde "experıence" olur; eski eşleştirme bu bölümleri aynen ekliyordu.
    const english = `# BERRA SALAR
Software Engineer | x@example.com

## PROFESSIONAL SUMMARY
Software Engineering graduate.

## WORK EXPERIENCE
Software Engineering Intern — FLO Group | August 2025
- • Built REST API integrations within an
- Agile team.

## EDUCATION
Işık University — B.Sc. in Software Engineering | 2021 – 2026

## SKILLS
Languages: C, Java

## Programming Languages
Python

## CERTIFICATIONS
CyberStart 2.0 — IBM SkillsBuild × Kodluyoruz (Completed, August 2026)

## LANGUAGES
Turkish — Native | English — Professional

## EXTRACURRICULAR ACTIVITIES
Photography Club Manager — Led the club for one year.`;
    const master = splitMasterCv(english);
    const cv = assembleCv(master, renderTailoredSections(OUTPUT, 'tr'), 'tr');
    for (const leftover of ['WORK EXPERIENCE', 'SKILLS', 'Programming', 'Agile', 'graduate']) {
      expect(cv).not.toContain(leftover);
    }
    // Başlıklar ilanın dilinde, gövdeler Ana CV'deki gibi birebir; model bunlara dokunmaz.
    expect(cv.split('## Beceriler\nReact, SQL\n\n')[1]).toBe(
      [
        '## Eğitim\nIşık University — B.Sc. in Software Engineering | 2021 – 2026',
        '## Sertifikalar\nCyberStart 2.0 — IBM SkillsBuild × Kodluyoruz (Completed, August 2026)',
        '## Diller\nTurkish — Native | English — Professional',
        '## Etkinlikler\nPhotography Club Manager — Led the club for one year.',
      ].join('\n\n'),
    );
    expect(cv.match(/^## .*/gm)).toEqual([
      '## Özet',
      '## Deneyim',
      '## Beceriler',
      '## Eğitim',
      '## Sertifikalar',
      '## Diller',
      '## Etkinlikler',
    ]);
    expect(assembleCv(master, '## Summary\nx', 'en').match(/^## .*/gm)).toEqual([
      '## Summary',
      '## Education',
      '## Certifications',
      '## Languages',
      '## Activities',
    ]);
  });

  it('modelin bölümlerini ilanın dilinde başlıklarla kurar; madde işaretlerini temizler', () => {
    const tr = renderTailoredSections(OUTPUT, 'tr');
    expect(tr).toContain('## Özet\nReact ile');
    expect(tr).toContain(
      '### Stajyer — Acme A.Ş. (Temmuz 2025 - Eylül 2025, 2 ay)\n- React ile iç panel ekranları geliştirdim\n- Testler yazdım',
    );
    expect(tr).not.toContain('•');
    expect(tr).toContain('## Beceriler\nReact, SQL');
    expect(tr).not.toContain('## Projeler');
    expect(renderTailoredSections(OUTPUT, 'en')).toContain('## Experience');
    const nested = renderTailoredSections(
      {
        ...OUTPUT,
        deneyim: [
          {
            baslik: 'Stajyer',
            sirket: 'Acme A.Ş.',
            tarih: 'Temmuz 2025 - Eylül 2025 (2 ay)',
            maddeler: [],
          },
        ],
      },
      'tr',
    );
    expect(nested).toContain('### Stajyer — Acme A.Ş. · Temmuz 2025 - Eylül 2025 (2 ay)\n');
  });

  it('sonuç: başlık, modelin bölümleri, aynen kalanlar; eski özet ve beceriler eklenmez', () => {
    const master = splitMasterCv(MASTER);
    const cv = assembleCv(master, renderTailoredSections(OUTPUT, 'tr'), 'tr');
    expect(cv.startsWith('# Ayşe Yılmaz\nayse@example.com')).toBe(true);
    expect(cv.indexOf('## Özet')).toBeLessThan(cv.indexOf('## Eğitim'));
    expect(cv).toContain('GNO: 3.21/4.00');
    expect(cv).not.toContain('Çalışkan');
    expect(cv.match(/## Beceriler/g)).toHaveLength(1);
    expect(
      cv.endsWith(
        '## Eğitim\nÖrnek Üniversitesi, Bilgisayar Mühendisliği, 2022 - 2026\nGNO: 3.21/4.00\n\n## Diller\nTürkçe, İngilizce (B2)',
      ),
    ).toBe(true);
  });

  it('bölüm başlığı olmayan Ana CV’de yalnızca ilk paragraf başlıktır', () => {
    expect(splitMasterCv('# Ad\niletişim\n\nserbest metin\n- madde')).toEqual({
      header: '# Ad\niletişim',
      kept: [],
    });
  });

  it('tek sayfa bütçesinden sabit bölümler düşülür; alt sınır 800', () => {
    const master = splitMasterCv(MASTER);
    const fixed = [master.header, ...master.kept.map((k) => k.body)].join('\n\n').length;
    expect(remainingBudget(master, 2200)).toBe(2200 - fixed);
    expect(remainingBudget(master, 100)).toBe(800);
  });

  it('model tarihin yanındaki süreyi düşürürse Ana CV’deki hâliyle geri eklenir', () => {
    const master = `## Deneyim
### Stajyer — FLO (Ağustos 2025 (1 ay))
### Stajyer — Şef | Haziran 2024 - Ağustos 2024, 3 months
### Gönüllü — Dernek (2023)
### Stajyer — Acme (Temmuz 2025 - Eylül 2025, 2 ay)`;
    const role = (tarih: string) => ({ baslik: 'Stajyer', sirket: 'X', tarih, maddeler: [] });
    const out = keepDurations(
      {
        ...OUTPUT,
        deneyim: [
          role('Ağustos 2025'),
          role('Haziran 2024 - Ağustos 2024'),
          role('2023'),
          role('Temmuz 2025 - Eylül 2025, 2 ay'),
          role(''),
        ],
      },
      master,
    );
    expect(out.deneyim.map((r) => r.tarih)).toEqual([
      'Ağustos 2025 (1 ay)',
      'Haziran 2024 - Ağustos 2024, 3 months',
      '2023',
      'Temmuz 2025 - Eylül 2025, 2 ay',
      '',
    ]);
    expect(renderTailoredSections(out, 'tr')).toContain('### Stajyer — X · Ağustos 2025 (1 ay)\n');
  });
});
