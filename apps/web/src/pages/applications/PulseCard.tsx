import type { JobPulse, PulseCell, PulseRate, PulseStats, PulseYou } from '@jobtrack/shared';
import { Link } from 'react-router';
import { Alert, Card, LINK } from '../../components/ui';
import { useI18n } from '../../i18n';
import { usePulse } from '../../lib/queries';

// FR-27 (ADR-0013): İlan Nabzı kartı. Sunucu yalnızca toplam döndürür; 1–2 kişilik hücreler "few".

type Messages = ReturnType<typeof useI18n>['t']['pulse'];

/** Hangi oran kullanıcının durumuyla karşılaştırılır. */
const RATE_FOR_STEP = {
  applied: 'respondedWithinWeek',
  test_received: 'interviewWithinWeekAfterTest',
  test_completed: 'interviewWithinWeekAfterTest',
  interview: 'offerAfterInterview',
} as const;

export function PulseCard({ applicationId }: { applicationId: string }) {
  const { t, errorMessage } = useI18n();
  const p = t.pulse;
  const pulse = usePulse(applicationId);
  return (
    <Card title={p.card}>
      {pulse.isPending && <p role="status">{t.common.loading}</p>}
      {pulse.isError && <Alert>{errorMessage(pulse.error)}</Alert>}
      {pulse.data && <PulseBody data={pulse.data} p={p} />}
    </Card>
  );
}

function PulseBody({ data, p }: { data: JobPulse; p: Messages }) {
  if (data.status === 'opt_in_required') {
    return (
      <p className="text-sm">
        {p.optIn}{' '}
        <Link to="/ayarlar" className={`font-medium ${LINK}`}>
          {p.optInLink}
        </Link>
      </p>
    );
  }
  if (data.status === 'no_link') return <p className="text-sm text-ink-muted">{p.noLink}</p>;
  if (data.status === 'not_enough') {
    return (
      <div className="flex flex-col gap-3">
        <You you={data.you} stats={null} p={p} />
        <p className="text-sm text-ink-muted">{p.notEnough}</p>
      </div>
    );
  }
  return <PulseStatsView stats={data.stats} you={data.you} p={p} />;
}

const cellText = (cell: PulseCell, p: Messages) => (cell === 'few' ? p.few : String(cell));

function Bars({
  items,
  total,
  p,
}: {
  items: { key: string; label: string; cell: PulseCell }[];
  total: number;
  p: Messages;
}) {
  return (
    <ul className="flex flex-col gap-1.5">
      {items.map((item) => {
        // "few" gerçek sayıyı belli etmeyen kısa, sabit bir çubuktur.
        const width = item.cell === 'few' ? 6 : (100 * item.cell) / total;
        return (
          <li
            key={item.key}
            className="grid grid-cols-[9.5rem_1fr_4.5rem] items-center gap-3 text-sm"
          >
            <span className="truncate text-ink-muted">{item.label}</span>
            <span aria-hidden className="h-2.5 overflow-hidden rounded-full bg-surface-muted">
              <span
                className={`block h-full rounded-full ${item.cell === 'few' ? 'bg-lilac-solid/40' : 'bg-lilac-solid'}`}
                style={{ width: `${String(width)}%` }}
              />
            </span>
            <span className="text-right font-semibold tabular-nums">
              {cellText(item.cell, p)}
              <span className="sr-only"> {p.people}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function PulseStatsView({ stats, you, p }: { stats: PulseStats; you: PulseYou; p: Messages }) {
  const steps = (Object.keys(p.steps) as (keyof PulseStats['steps'])[]).map((key) => ({
    key,
    label: p.steps[key],
    cell: stats.steps[key],
  }));
  const tests = (Object.keys(p.testTypes) as (keyof PulseStats['testTypes'])[])
    .map((key) => ({ key, label: p.testTypes[key], cell: stats.testTypes[key] }))
    .filter((item) => item.cell !== 0);
  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-ink-muted">
        {p.intro} <strong className="text-ink">{p.contributors(stats.contributors)}</strong>
      </p>
      <section aria-label={p.distribution}>
        <h3 className="mb-2 text-sm font-semibold">{p.distribution}</h3>
        <Bars items={steps} total={stats.contributors} p={p} />
      </section>
      {tests.length > 0 && (
        <section aria-label={p.testTypesTitle}>
          <h3 className="mb-2 text-sm font-semibold">{p.testTypesTitle}</h3>
          <Bars items={tests} total={stats.contributors} p={p} />
        </section>
      )}
      {stats.medianResponse && (
        <p className="text-sm">
          <span className="text-ink-muted">{p.median}: </span>
          <strong>{p.medianBuckets[stats.medianResponse]}</strong>
        </p>
      )}
      <You you={you} stats={stats} p={p} />
      <p className="text-xs text-ink-muted">{p.privacy}</p>
    </div>
  );
}

function rateText(label: string, rate: NonNullable<PulseRate>, p: Messages) {
  return `${label}: ${rate.percent === 'few' ? p.rateFew : `%${String(rate.percent)}`}`;
}

function You({ you, stats, p }: { you: PulseYou; stats: PulseStats | null; p: Messages }) {
  if (!you.step) return null;
  const rateKey =
    you.step in RATE_FOR_STEP ? RATE_FOR_STEP[you.step as keyof typeof RATE_FOR_STEP] : null;
  const rate = rateKey && stats ? stats.rates[rateKey] : null;
  return (
    <div className="rounded-lg bg-mint/60 px-4 py-3 text-sm">
      <p className="font-semibold">{p.you}</p>
      <p>
        {p.youSteps[you.step]}
        {you.since && <span className="text-ink-muted"> · {p.since[you.since]}</span>}
      </p>
      {rateKey && rate && <p className="mt-1">{rateText(p.rates[rateKey], rate, p)}</p>}
    </div>
  );
}
