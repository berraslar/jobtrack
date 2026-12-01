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
  it('başlığı ve modelin yazmadığı bölümleri aynen ayırır', () => {
    const master = splitMasterCv(MASTER);
    expect(master.header).toBe('# Ayşe Yılmaz\nayse@example.com | +90 532 000 00 00');
    expect(master.verbatim).toEqual([
      '## Eğitim\nÖrnek Üniversitesi, Bilgisayar Mühendisliği, 2022 - 2026\nGNO: 3.21/4.00',
      '## Diller\nTürkçe, İngilizce (B2)',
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

  it('sonuç: başlık, modelin bölümleri, aynen kalan bölümler; eski özet ve beceriler tekrar etmez', () => {
    const master = splitMasterCv(MASTER);
    const cv = assembleCv(master, renderTailoredSections(OUTPUT, 'tr'));
    expect(cv.startsWith('# Ayşe Yılmaz\nayse@example.com')).toBe(true);
    expect(cv.indexOf('## Özet')).toBeLessThan(cv.indexOf('## Eğitim'));
    expect(cv).toContain('GNO: 3.21/4.00');
    expect(cv).not.toContain('Çalışkan');
    expect(cv.match(/## Beceriler/g)).toHaveLength(1);
  });

  it('bölüm başlığı olmayan Ana CV’de yalnızca ilk paragraf başlıktır', () => {
    expect(splitMasterCv('# Ad\niletişim\n\nserbest metin\n- madde')).toEqual({
      header: '# Ad\niletişim',
      verbatim: [],
    });
  });

  it('tek sayfa bütçesinden sabit bölümler düşülür; alt sınır 800', () => {
    const master = splitMasterCv(MASTER);
    const fixed = [master.header, ...master.verbatim].join('\n\n').length;
    expect(remainingBudget(master, 2200)).toBe(2200 - fixed);
    expect(remainingBudget(master, 100)).toBe(800);
  });
});
