import { accessSync, constants, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

/** ADR-0014: sunucu kayıtlarının saklama süresi (gün). */
const LOG_RETENTION_DAYS = 30;

/**
 * ADR-0014: kayıtlar hem stdout'a (`docker compose logs api`) hem günlük dosyaya yazılır; o gün +
 * önceki 29 gün tutulur, eskisi kendiliğinden silinir.
 */
export function logTransport(logDir: string, level: string) {
  return {
    targets: [
      { target: 'pino/file', level, options: { destination: 1 } },
      {
        // pnpm'de pino hedefi fastify'ın konumundan arar; yol buradan çözülür.
        target: createRequire(import.meta.url).resolve('pino-roll'),
        level,
        options: {
          file: `${logDir}/api`,
          frequency: 'daily',
          dateFormat: 'yyyy-MM-dd',
          extension: '.log',
          limit: { count: LOG_RETENTION_DAYS - 1 },
          mkdir: true,
        },
      },
    ],
  };
}

/** Kayıt dizini yazılabilir değilse hata kodunu (ör. EACCES) döner; yazılabilirse null. */
export function logDirProblem(logDir: string): string | null {
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- yönetici ayarı LOG_DIR
    mkdirSync(logDir, { recursive: true });
    accessSync(logDir, constants.W_OK);
    return null;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code ?? 'UNKNOWN';
  }
}
