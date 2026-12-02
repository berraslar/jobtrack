import { sql } from 'drizzle-orm';
import type { Tx } from '../../db/client.js';
import { monthStart, QUOTA_TIME_ZONE } from '../../lib/quota-month.js';

// FR-26 (ADR-0012): yönetici özeti. RLS'i yalnızca dar kapsamlı SECURITY DEFINER fonksiyonlar
// aşar; ikisi de satır değil toplam döndürür ya da hiçbir şey döndürmez.

export interface UsageRow {
  month: string;
  tailorings: number;
  users: number;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  costUsd: number;
}

/** FR-27: İlan Nabzı'ndan çıkarılan (işaretlenen) başvuru sayısı. */
export async function pulseFlaggedCount(tx: Tx): Promise<number> {
  const rows = await tx.execute<{ n: string | number }>(sql`SELECT pulse_flagged_count() AS n`);
  return Number(rows[0]?.n ?? 0);
}

export async function expirePending(tx: Tx, before: Date): Promise<void> {
  await tx.execute(sql`SELECT ai_tailorings_expire_pending(${before.toISOString()}::timestamptz)`);
}

/** `now`a göre `offset` ayın (İstanbul saati) toplamları; 0 bu ay, -1 geçen ay. */
export async function usageForMonth(tx: Tx, now: Date, offset: number): Promise<UsageRow> {
  const from = monthStart(now, offset);
  const to = monthStart(now, offset + 1);
  const rows = await tx.execute<Record<string, string | number | null>>(sql`
    SELECT to_char(${from} AT TIME ZONE ${QUOTA_TIME_ZONE}, 'YYYY-MM-DD') AS month, s.*
    FROM ai_usage_summary(${from}, ${to}) s`);
  const row = rows[0] ?? {};
  const num = (value: string | number | null | undefined) => Number(value ?? 0);
  return {
    month: String(row.month),
    tailorings: num(row.tailorings),
    users: num(row.users),
    calls: num(row.calls),
    inputTokens: num(row.input_tokens),
    outputTokens: num(row.output_tokens),
    thinkingTokens: num(row.thinking_tokens),
    costUsd: num(row.cost_usd),
  };
}
