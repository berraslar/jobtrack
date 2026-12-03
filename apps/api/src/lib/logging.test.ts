import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { logDirProblem, logTransport } from './log-transport.js';
import { logSendFailures, maskEmail } from './mailer.js';

// pino, fastify'ın bağımlılığıdır; pnpm'de oradan çözülür.
const pinoPath = createRequire(createRequire(import.meta.url).resolve('fastify')).resolve('pino');

describe('kayıt hedefleri (ADR-0014)', () => {
  it("aynı kaydı hem stdout'a hem günlük dosyaya yazar", () => {
    const dir = mkdtempSync(join(tmpdir(), 'jobtrack-log-'));
    // Transport ayrı bir worker'da fd 1'e yazar; stdout ancak alt süreçte yakalanır.
    const script = `const pino = require(${JSON.stringify(pinoPath)});
      pino({ level: 'info' }, pino.transport(${JSON.stringify(logTransport(dir, 'info'))}))
        .info({ ornek: 1 }, 'kayit-testi');`;
    const stdout = execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' });

    expect(stdout).toContain('"msg":"kayit-testi"');
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- mkdtemp ile açılan geçici dizin
    const files = readdirSync(dir).filter((name) => name.endsWith('.log'));
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^api\.\d{4}-\d{2}-\d{2}\.1\.log$/);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- mkdtemp ile açılan geçici dizin
    expect(readFileSync(join(dir, files[0] ?? ''), 'utf8')).toContain('"msg":"kayit-testi"');
  });

  it('yazılamayan dizini başlangıçta bildirir', () => {
    const dir = mkdtempSync(join(tmpdir(), 'jobtrack-log-'));
    expect(logDirProblem(join(dir, 'alt'))).toBeNull();
    const file = join(dir, 'dosya');
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- mkdtemp ile açılan geçici dizin
    writeFileSync(file, '');
    // Kök kullanıcıda da başarısız olur: dosyanın altında dizin açılamaz.
    expect(logDirProblem(join(file, 'alt'))).toBe('ENOTDIR');
  });
});

describe('e-posta gönderim hatası kaydı (A09)', () => {
  it('alıcıyı maskeler', () => {
    expect(maskEmail('berra@example.com')).toBe('b***@example.com');
    expect(maskEmail('bozuk')).toBe('***');
  });

  it('hatayı maskeli loglar; tam adres, kod ve sunucu yanıtı loga ve dışarıya sızmaz', async () => {
    const logs: string[] = [];
    const failing = {
      send: () =>
        Promise.reject(
          Object.assign(new Error('550 <ali@example.com> reddedildi'), {
            code: 'EENVELOPE',
            responseCode: 550,
            command: 'RCPT TO:<ali@example.com>',
          }),
        ),
    };
    const mailer = logSendFailures(failing, {
      error: (obj, msg) => logs.push(JSON.stringify({ ...obj, msg })),
    });

    const error = await mailer
      .send({ to: 'ali@example.com', subject: 'Kod', text: 'Kodunuz: 482913' })
      .catch((err: unknown) => err as Error);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('E-posta gönderilemedi');
    expect(logs).toHaveLength(1);
    expect(JSON.parse(logs[0] ?? '{}')).toEqual({
      to: 'a***@example.com',
      code: 'EENVELOPE',
      responseCode: 550,
      command: 'RCPT',
      msg: 'e-posta gönderilemedi',
    });
    expect(logs[0]).not.toContain('ali@example.com');
    expect(logs[0]).not.toContain('482913');
  });

  it('başarılı gönderimde loglamaz', async () => {
    const logs: unknown[] = [];
    const mailer = logSendFailures(
      { send: () => Promise.resolve() },
      { error: (o) => logs.push(o) },
    );
    await mailer.send({ to: 'ali@example.com', subject: 's', text: 't' });
    expect(logs).toEqual([]);
  });
});
