import { idParamSchema, type JobPulse } from '@jobtrack/shared';
import type { FastifyInstance } from 'fastify';
import { requireUserId } from '../../lib/http.js';
import type { PulseService } from './pulse.service.js';

/** FR-27: `/applications/:id/pulse`. Tam oturum ister (varsayılan); başkasının başvurusu 404. */
export async function pulseRoutes(app: FastifyInstance, opts: { service: PulseService }) {
  app.get('/:id/pulse', async (request): Promise<JobPulse> => {
    const { id } = idParamSchema.parse(request.params);
    return opts.service.forApplication(requireUserId(request), id);
  });
}
