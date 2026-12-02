import type { AdminAiUsage, AdminPulse } from '@jobtrack/shared';
import type { FastifyInstance } from 'fastify';
import { requireUserId } from '../../lib/http.js';
import type { AdminService } from './admin.service.js';

/** FR-26, FR-27: `/admin`. Tam oturum ister (varsayılan); yönetici değilse 404. */
export async function adminRoutes(app: FastifyInstance, opts: { service: AdminService }) {
  app.get('/ai-usage', async (request): Promise<AdminAiUsage> =>
    opts.service.aiUsage(requireUserId(request)),
  );

  // FR-27: İlan Nabzı'ndan çıkarılan (işaretlenen) başvuru sayısı.
  app.get('/pulse', async (request): Promise<AdminPulse> =>
    opts.service.pulse(requireUserId(request)),
  );
}
