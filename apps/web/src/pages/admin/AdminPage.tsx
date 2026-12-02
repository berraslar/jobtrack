import type { AiUsagePeriod } from '@jobtrack/shared';
import { Alert, Card, PageHeader } from '../../components/ui';
import { useI18n } from '../../i18n';
import { useAdminAiUsage, useAdminPulse } from '../../lib/queries';

// FR-26: yalnızca yöneticinin gördüğü yapay zekâ kullanım ve maliyet özeti. Yetki sunucudadır:
// yönetici olmayan için uç nokta 404 döner ve sayfa yalnızca hata gösterir.

type Row = keyof Omit<AiUsagePeriod, 'month'>;
const ROWS: Row[] = [
  'tailorings',
  'users',
  'calls',
  'inputTokens',
  'outputTokens',
  'thinkingTokens',
  'costUsd',
  'averageCostPerUserUsd',
];
const MONEY = new Set<Row>(['costUsd', 'averageCostPerUserUsd']);

export function AdminPage() {
  const { t, locale, errorMessage } = useI18n();
  const a = t.admin;
  const usage = useAdminAiUsage();
  const pulse = useAdminPulse();
  const intl = locale === 'tr' ? 'tr-TR' : 'en-GB';
  const count = new Intl.NumberFormat(intl);
  const usd = new Intl.NumberFormat(intl, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 4,
  });
  const month = (iso: string) =>
    new Intl.DateTimeFormat(intl, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
      new Date(`${iso}T00:00:00Z`),
    );
  const cell = (period: AiUsagePeriod, row: Row) =>
    MONEY.has(row) ? usd.format(period[row]) : count.format(period[row]);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={a.title} />
      {usage.isPending && <p role="status">{t.common.loading}</p>}
      {usage.isError && <Alert>{errorMessage(usage.error)}</Alert>}
      {usage.data && (
        <Card title={a.card}>
          <p className="mb-4 text-sm text-ink-muted">{a.note}</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-ink-muted">
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    {a.metric}
                  </th>
                  <th scope="col" className="py-2 pr-4 text-right font-semibold">
                    {a.thisMonth(month(usage.data.thisMonth.month))}
                  </th>
                  <th scope="col" className="py-2 text-right font-semibold">
                    {a.lastMonth(month(usage.data.lastMonth.month))}
                  </th>
                </tr>
              </thead>
              <tbody>
                {ROWS.map((row) => (
                  <tr key={row} className="border-b border-line last:border-0">
                    <th scope="row" className="py-2 pr-4 text-left font-medium">
                      {a.rows[row]}
                    </th>
                    <td className="py-2 pr-4 text-right tabular-nums">
                      {cell(usage.data.thisMonth, row)}
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {cell(usage.data.lastMonth, row)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {pulse.data && (
        <Card title={a.pulseCard}>
          <p className="text-sm">
            <span className="text-ink-muted">{a.pulseFlagged}: </span>
            <strong className="tabular-nums">{count.format(pulse.data.flaggedApplications)}</strong>
          </p>
          <p className="mt-1 text-xs text-ink-muted">{a.pulseFlaggedHint}</p>
        </Card>
      )}
    </div>
  );
}
