import { pulseStatsSchema, type JobPulse } from '@jobtrack/shared';
import { withUserTx, type Db } from '../../db/client.js';
import { notFound } from '../../lib/errors.js';
import * as repo from './pulse.repository.js';

export interface PulseServiceDeps {
  db: Db;
  now?: () => Date;
}

/** FR-27: İlan Nabzı. İstatistik yalnızca kendi başvurusu üzerinden ve rıza vermişe gösterilir. */
export class PulseService {
  private readonly now: () => Date;

  constructor(private readonly deps: PulseServiceDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  forApplication(userId: string, applicationId: string): Promise<JobPulse> {
    return withUserTx(this.deps.db, userId, async (tx) => {
      const now = this.now();
      const target = await repo.getOwnTarget(tx, applicationId, now);
      if (!target) throw notFound();
      // Göster-katıl: rıza vermeyen başkalarının verisini göremez.
      if (!(await repo.isOptedIn(tx, userId))) return { status: 'opt_in_required' };
      if (!target.jobKey) return { status: 'no_link' };
      const you = { step: target.step, since: target.since };
      const stats = await repo.jobPulse(tx, target.jobKey, now);
      if (!stats) return { status: 'not_enough', you };
      // Veritabanı çıktısı da sözleşmeden geçer: beklenmeyen alan dışarı sızmaz.
      return { status: 'ok', stats: pulseStatsSchema.parse(stats), you };
    });
  }
}
