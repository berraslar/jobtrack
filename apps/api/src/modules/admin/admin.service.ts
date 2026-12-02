import type { AdminAiUsage, AdminPulse, AiUsagePeriod } from '@jobtrack/shared';
import { withUserTx, type Db, type Tx } from '../../db/client.js';
import { isAdminUser } from '../../lib/admin.js';
import { notFound } from '../../lib/errors.js';
import { getUser } from '../auth/auth.repository.js';
import * as repo from './admin.repository.js';

/** FR-25: bu süreden eski bekleyen uyarlama yarıda kalmış sayılır. */
const PENDING_TTL_MS = 5 * 60_000;

export interface AdminServiceDeps {
  db: Db;
  adminEmails: readonly string[];
  now?: () => Date;
}

/** FR-26: yalnızca yöneticinin gördüğü yapay zekâ kullanım ve maliyet özeti. */
export class AdminService {
  private readonly now: () => Date;

  constructor(private readonly deps: AdminServiceDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  /** Yönetici olmayan için 404: sayfanın varlığı da belli olmaz (A01). */
  private async requireAdmin(tx: Tx, userId: string): Promise<void> {
    const user = await getUser(tx, userId);
    if (!user || !isAdminUser(user, this.deps.adminEmails)) throw notFound();
  }

  /** FR-27: İlan Nabzı'ndan çıkarılan başvuru sayısı. */
  pulse(userId: string): Promise<AdminPulse> {
    return withUserTx(this.deps.db, userId, async (tx) => {
      await this.requireAdmin(tx, userId);
      return { flaggedApplications: await repo.pulseFlaggedCount(tx) };
    });
  }

  aiUsage(userId: string): Promise<AdminAiUsage> {
    return withUserTx(this.deps.db, userId, async (tx) => {
      await this.requireAdmin(tx, userId);
      const now = this.now();
      await repo.expirePending(tx, new Date(now.getTime() - PENDING_TTL_MS));
      const period = (row: repo.UsageRow): AiUsagePeriod => ({
        ...row,
        costUsd: round(row.costUsd),
        averageCostPerUserUsd: row.users === 0 ? 0 : round(row.costUsd / row.users),
      });
      return {
        thisMonth: period(await repo.usageForMonth(tx, now, 0)),
        lastMonth: period(await repo.usageForMonth(tx, now, -1)),
      };
    });
  }
}

const round = (usd: number) => Math.round(usd * 1_000_000) / 1_000_000;
