// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PAGE_CONTENT_HEIGHT_MM, PAGE_CONTENT_WIDTH_MM } from './lib/one-page';

// FR-24: PDF'te tarayıcının başlık/altbilgisi (tarih, sayfa başlığı, adres, sayfa no) çıkmasın.
// Tarayıcı bunları @page kenar boşluğuna basar; boşluk sıfırsa basacak yer kalmaz.

// eslint-disable-next-line security/detect-non-literal-fs-filename -- depodaki sabit stil dosyası
const css = readFileSync(new URL('index.css', import.meta.url), 'utf8');

describe('CV yazdırma biçimi (FR-24)', () => {
  it('@page kenar boşluğu sıfır; boşluk yazdırma alanının iç boşluğunda', () => {
    expect(css).toMatch(/@page\s*\{\s*margin:\s*0;\s*\}/);
    const area = /\.print-area\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(area).toMatch(/padding:\s*16mm 14mm;/);
    // Tek sayfa ölçümü (lib/one-page.ts) aynı boşluklarla A4'ten hesaplanır.
    expect(PAGE_CONTENT_WIDTH_MM).toBe(210 - 2 * 14);
    expect(PAGE_CONTENT_HEIGHT_MM).toBe(297 - 2 * 16);
  });
});
