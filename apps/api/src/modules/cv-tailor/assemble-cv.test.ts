import type { TailorOutput } from '@jobtrack/shared';
import { describe, expect, it } from 'vitest';
import {
  assembleCv,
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
  it('Ana CV’den yalnızca başlığı ve eğitimi ayırır', () => {
    const master = splitMasterCv(MASTER);
    expect(master).toEqual({
      header: '# Ayşe Yılmaz\nayse@example.com | +90 532 000 00 00',
      education: 'Örnek Üniversitesi, Bilgisayar Mühendisliği, 2022 - 2026\nGNO: 3.21/4.00',
    });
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

## CERTIFICATIONS
CyberStart 2.0

## LANGUAGES
Turkish — Native`;
    const master = splitMasterCv(english);
    expect(master.education).toBe('Işık University — B.Sc. in Software Engineering | 2021 – 2026');
    const cv = assembleCv(master, renderTailoredSections(OUTPUT, 'tr'), 'tr');
    for (const leftover of ['WORK EXPERIENCE', 'SKILLS', 'CERTIFICATIONS', 'LANGUAGES', 'Agile']) {
      expect(cv).not.toContain(leftover);
    }
    expect(cv).toContain('## Eğitim\nIşık University');
    expect(cv.match(/^## /gm)).toEqual(['## ', '## ', '## ', '## ']);
    expect(assembleCv(master, '## Summary\nx', 'en')).toContain('## Education\n');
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

  it('sonuç: başlık, modelin bölümleri, eğitim; eski özet, beceriler ve diller eklenmez', () => {
    const master = splitMasterCv(MASTER);
    const cv = assembleCv(master, renderTailoredSections(OUTPUT, 'tr'), 'tr');
    expect(cv.startsWith('# Ayşe Yılmaz\nayse@example.com')).toBe(true);
    expect(cv.indexOf('## Özet')).toBeLessThan(cv.indexOf('## Eğitim'));
    expect(cv).toContain('GNO: 3.21/4.00');
    expect(cv).not.toContain('Çalışkan');
    expect(cv.match(/## Beceriler/g)).toHaveLength(1);
    expect(cv).not.toContain('## Diller');
    expect(
      cv.endsWith(
        '## Eğitim\nÖrnek Üniversitesi, Bilgisayar Mühendisliği, 2022 - 2026\nGNO: 3.21/4.00',
      ),
    ).toBe(true);
  });

  it('bölüm başlığı olmayan Ana CV’de yalnızca ilk paragraf başlıktır', () => {
    expect(splitMasterCv('# Ad\niletişim\n\nserbest metin\n- madde')).toEqual({
      header: '# Ad\niletişim',
      education: '',
    });
  });

  it('tek sayfa bütçesinden sabit bölümler düşülür; alt sınır 800', () => {
    const master = splitMasterCv(MASTER);
    const fixed = [master.header, master.education].join('\n\n').length;
    expect(remainingBudget(master, 2200)).toBe(2200 - fixed);
    expect(remainingBudget(master, 100)).toBe(800);
  });
});
