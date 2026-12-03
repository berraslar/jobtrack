import { describe, expect, it } from 'vitest';
import { TAILOR_INSTRUCTION, tailorPrompt } from './prompt.js';

// FR-24: mezuniyet tarihi geçmiş aday özette "öğrenci" değil "mezun" olarak anılır; model bunu
// bugünün tarihiyle karşılaştırarak karar verir.

describe('uyarlama talimatı: öğrenci mi mezun mu (FR-24)', () => {
  it('talimat, geçmiş mezuniyet tarihinde "mezun" kullanmayı ister', () => {
    expect(TAILOR_INSTRUCTION).toContain("today's date");
    expect(TAILOR_INSTRUCTION).toMatch(/has passed, call the candidate a graduate \("mezun"/);
    expect(TAILOR_INSTRUCTION).toContain('never a student ("öğrencisi"');
  });

  it('istem bugünün tarihini taşır', () => {
    const prompt = tailorPrompt(
      {
        maskedCv: 'Işık University | 2021 – 2026',
        analysis: {
          positionTitle: 'x',
          requiredSkills: [],
          preferredSkills: [],
          keywords: [],
          responsibilities: [],
          seniority: 'junior',
          language: 'tr',
        },
        positionTitle: 'Yazılım Geliştirici',
        companyName: 'Acme',
      },
      new Date('2026-12-03T10:00:00Z'),
    );
    expect(prompt.split('\n')[0]).toBe("Today's date: 2026-12-03");
  });
});
