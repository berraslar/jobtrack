import { describe, expect, it } from 'vitest';
import {
  jobDescriptionUpdateSchema,
  masterCvUpdateSchema,
  jobAnalysisSchema,
  tailorOutputSchema,
  tailorRequestSchema,
} from './cv-tailor.js';

describe('Ana CV ve ilan metni şemaları (FR-23)', () => {
  it('Ana CV Markdown boşluklarını korur ve 30.000 karakterle sınırlıdır', () => {
    expect(masterCvUpdateSchema.parse({ markdown: '# Ad\n\n- madde  \n' }).markdown).toBe(
      '# Ad\n\n- madde  \n',
    );
    expect(masterCvUpdateSchema.safeParse({ markdown: 'a'.repeat(30_001) }).success).toBe(false);
    expect(masterCvUpdateSchema.safeParse({ markdown: 'x', extra: 1 }).success).toBe(false);
  });

  it('boş ilan metni null olur; 20.000 karakter sınırı', () => {
    expect(jobDescriptionUpdateSchema.parse({ jobDescription: '  \n ' })).toEqual({
      jobDescription: null,
    });
    expect(jobDescriptionUpdateSchema.parse({ jobDescription: null })).toEqual({
      jobDescription: null,
    });
    expect(
      jobDescriptionUpdateSchema.safeParse({ jobDescription: 'a'.repeat(20_001) }).success,
    ).toBe(false);
  });
});

describe('yapay zekâ yanıt şemaları (FR-24, ADR-0010)', () => {
  const analysis = {
    positionTitle: 'Junior Geliştirici',
    requiredSkills: ['React'],
    preferredSkills: ['Docker'],
    keywords: ['REST API'],
    responsibilities: ['Arayüz geliştirmek'],
    seniority: 'junior',
    language: 'tr',
  };
  const output = {
    ozet: 'React ile web arayüzleri geliştiren bilgisayar mühendisliği öğrencisi.',
    deneyim: [{ baslik: 'Stajyer', sirket: 'Acme', tarih: '2025', maddeler: ['Geliştirdim.'] }],
    projeler: [{ ad: 'Kütüphane', maddeler: ['Tasarladım.'] }],
    beceriler: ['React'],
    eslesen_beceriler: ['React'],
    eksik_beceriler: ['Docker'],
    uyum_puani: 80,
    uyum_aciklamasi: 'Zorunlu becerilerin çoğu var.',
    degisiklikler: ['React öne alındı.'],
  };

  it('ilan analizini ve uyarlama çıktısını kabul eder', () => {
    expect(jobAnalysisSchema.parse(analysis)).toEqual(analysis);
    expect(tailorOutputSchema.parse(output)).toEqual(output);
  });

  it.each([
    ['bilinmeyen dil', { ...analysis, language: 'de' }],
    ['bilinmeyen kıdem', { ...analysis, seniority: 'guru' }],
    ['tanımsız alan', { ...analysis, note: 'x' }],
    ['çok uzun beceri', { ...analysis, requiredSkills: ['x'.repeat(121)] }],
  ])('ilan analizinde reddeder: %s', (_label, value) => {
    expect(jobAnalysisSchema.safeParse(value).success).toBe(false);
  });

  it.each([
    ['skor 0–100 dışı', { ...output, uyum_puani: -1 }],
    ['skor tamsayı değil', { ...output, uyum_puani: 3.2 }],
    ['skor metin', { ...output, uyum_puani: '80' }],
    ['boş özet', { ...output, ozet: '  ' }],
    ['tanımsız alan', { ...output, note: 'x' }],
    ['eksik alan', { ...output, eksik_beceriler: undefined }],
    ['deneyimde tanımsız alan', { ...output, deneyim: [{ ...output.deneyim[0], x: 1 }] }],
    ['çok fazla madde', { ...output, projeler: [{ ad: 'P', maddeler: Array(9).fill('x') }] }],
    ['çok fazla değişiklik', { ...output, degisiklikler: Array.from({ length: 21 }, () => 'x') }],
  ])('uyarlama çıktısında reddeder: %s', (_label, value) => {
    expect(tailorOutputSchema.safeParse(value).success).toBe(false);
  });

  it('tek sayfa varsayılan olarak kapalıdır', () => {
    expect(tailorRequestSchema.parse({ consent: true }).onePage).toBe(false);
  });
});
