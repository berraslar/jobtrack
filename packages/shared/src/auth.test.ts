import { describe, expect, it } from 'vitest';
import {
  loginRequestSchema,
  mfaVerifyRequestSchema,
  recoveryCodeSchema,
  registerRequestSchema,
} from './auth.js';
import { LEGAL_VERSION } from './legal.js';

describe('registerRequestSchema', () => {
  it('e-postayı küçük harfe çevirir ve kırpar', () => {
    const parsed = registerRequestSchema.parse({
      email: '  Berra@Example.COM ',
      password: 'uzun-bir-parola-123',
      acceptTerms: true,
      termsVersion: LEGAL_VERSION,
    });
    expect(parsed.email).toBe('berra@example.com');
  });

  it('kayıt, güncel metin sürümüyle Kullanım Koşulları onayı ister (FR-28)', () => {
    const base = { email: 'a@example.com', password: 'uzun-bir-parola-123' };
    expect(registerRequestSchema.safeParse(base).success).toBe(false);
    expect(
      registerRequestSchema.safeParse({ ...base, acceptTerms: false, termsVersion: LEGAL_VERSION })
        .success,
    ).toBe(false);
    expect(
      registerRequestSchema.safeParse({ ...base, acceptTerms: true, termsVersion: '2000-01-01' })
        .success,
    ).toBe(false);
  });

  it('12 karakterden kısa parolayı reddeder', () => {
    expect(registerRequestSchema.safeParse({ email: 'a@b.co', password: 'kisa' }).success).toBe(
      false,
    );
  });

  it('128 karakterden uzun parolayı reddeder', () => {
    const password = 'a'.repeat(129);
    expect(registerRequestSchema.safeParse({ email: 'a@b.co', password }).success).toBe(false);
  });

  it('tanımsız alanları reddeder (mass assignment)', () => {
    const result = registerRequestSchema.safeParse({
      email: 'a@b.co',
      password: 'uzun-bir-parola-123',
      isAdmin: true,
    });
    expect(result.success).toBe(false);
  });
});

describe('loginRequestSchema', () => {
  it('girişte kısa parolaya izin verir (eski parolalar kilitlenmesin)', () => {
    expect(loginRequestSchema.safeParse({ email: 'a@b.co', password: 'x' }).success).toBe(true);
  });
});

describe('mfaVerifyRequestSchema', () => {
  it('6 haneli kodu kabul eder', () => {
    expect(mfaVerifyRequestSchema.safeParse({ code: '123456' }).success).toBe(true);
  });

  it('kurtarma kodunu kabul eder', () => {
    expect(mfaVerifyRequestSchema.safeParse({ recoveryCode: 'ab3k9-x7m2q' }).success).toBe(true);
  });

  it('ikisi birden gönderilirse reddeder', () => {
    expect(
      mfaVerifyRequestSchema.safeParse({ code: '123456', recoveryCode: 'ab3k9-x7m2q' }).success,
    ).toBe(false);
  });
});

describe('recoveryCodeSchema', () => {
  it('tiresiz ve büyük harfli yazımı kabul eder', () => {
    expect(recoveryCodeSchema.parse('AB3K9X7M2Q')).toBe('ab3k9x7m2q');
  });
});
