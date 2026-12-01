import { sql, type SQL } from 'drizzle-orm';

/** FR-25/FR-26: "bu ay" her zaman İstanbul saatine göredir (APP_TIMEZONE'dan bağımsız). */
export const QUOTA_TIME_ZONE = 'Europe/Istanbul';

/** `now` anının İstanbul saatindeki ayının başlangıcı (+`offset` ay), timestamptz olarak. */
export function monthStart(now: Date, offset = 0): SQL {
  return sql`((date_trunc('month', ${now.toISOString()}::timestamptz AT TIME ZONE ${QUOTA_TIME_ZONE}) + make_interval(months => ${offset})) AT TIME ZONE ${QUOTA_TIME_ZONE})`;
}
