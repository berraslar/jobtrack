import type { PulseBucket, PulseStats, PulseStep } from '@jobtrack/shared';
import { sql } from 'drizzle-orm';
import type { Tx } from '../../db/client.js';

// FR-27 (ADR-0013). Kendi başvurusu ve rızası RLS altında okunur; başkalarının verisine yalnızca
// toplam döndüren job_pulse() ile dokunulur.

export interface OwnPulseTarget {
  jobKey: string | null;
  step: PulseStep | null;
  since: PulseBucket | null;
}

/** Kendi başvurusu: ilan anahtarı ve "senin durumun". Başkasının başvurusu RLS'de görünmez (null). */
export async function getOwnTarget(
  tx: Tx,
  applicationId: string,
  now: Date,
): Promise<OwnPulseTarget | null> {
  const rows = await tx.execute<{
    job_key: string | null;
    step: PulseStep | null;
    since: PulseBucket | null;
  }>(sql`
    SELECT a.job_key,
      CASE WHEN pulse_step_of(a.current_stage) = 'test_received' AND a.test_completed_at IS NOT NULL
        THEN 'test_completed' ELSE pulse_step_of(a.current_stage) END AS step,
      pulse_bucket(${now.toISOString()}::timestamptz - greatest(
        (SELECT max(h.changed_at) FROM stage_history h WHERE h.application_id = a.id),
        a.test_completed_at)) AS since
    FROM applications a WHERE a.id = ${applicationId}`);
  const row = rows[0];
  return row ? { jobKey: row.job_key, step: row.step, since: row.since } : null;
}

export async function isOptedIn(tx: Tx, userId: string): Promise<boolean> {
  const rows = await tx.execute<{ opted: boolean }>(
    sql`SELECT pulse_opt_in_at IS NOT NULL AS opted FROM users WHERE id = ${userId}`,
  );
  return rows[0]?.opted ?? false;
}

/** 3'ten az katılımcıda null. */
export async function jobPulse(tx: Tx, jobKey: string, now: Date): Promise<PulseStats | null> {
  const rows = await tx.execute<{ pulse: PulseStats | null }>(
    sql`SELECT job_pulse(${jobKey}, ${now.toISOString()}::timestamptz) AS pulse`,
  );
  return rows[0]?.pulse ?? null;
}
