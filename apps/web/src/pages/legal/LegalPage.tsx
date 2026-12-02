import { LEGAL_VERSION } from '@jobtrack/shared';
import { Link } from 'react-router';
import { LanguageSelect } from '../../components/LanguageSelect';
import { LegalLinks, type LegalPageKey } from '../../components/LegalLinks';
import { Alert, Aurora, FOCUS_RING, SHEET, Wordmark } from '../../components/ui';
import { useI18n } from '../../i18n';
import { tr } from '../../i18n/tr';
import cookies from '../../legal/cerezler.md?raw';
import privacy from '../../legal/gizlilik.md?raw';
import terms from '../../legal/kullanim-kosullari.md?raw';
import kvkk from '../../legal/kvkk.md?raw';
import { Markdown } from '../../lib/markdown';

// FR-28 (ADR-0014): giriş gerektirmeyen yasal sayfalar. Metinler yalnızca Türkçedir; güvenli
// Markdown okuyucusuyla gösterilir (HTML yok). Hukuki inceleme notu her sayfanın başındadır.

const SOURCES = { privacy, kvkk, terms, cookies } satisfies Record<LegalPageKey, string>;

const PROSE =
  'text-[0.9375rem] leading-relaxed [&_h1]:mb-4 [&_h1]:text-[2rem] [&_h1]:leading-tight [&_h1]:font-bold [&_h1]:tracking-[-0.035em] [&_h2]:mt-8 [&_h2]:mb-2 [&_h2]:text-lg [&_h2]:font-semibold [&_li]:mt-1 [&_p]:mt-3 [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:pl-5 [&_code]:rounded-xs [&_code]:bg-surface-muted [&_code]:px-1';

export function LegalPage({ page }: { page: LegalPageKey }) {
  const { t, locale } = useI18n();
  const l = t.legal;
  return (
    <main className="px-4 py-10">
      <Aurora />
      <div className="mx-auto w-full max-w-3xl">
        <div className="mb-5 flex items-center justify-between gap-2">
          <Link to="/" className={`rounded-md ${FOCUS_RING}`} aria-label={l.home}>
            <Wordmark />
          </Link>
          <LanguageSelect />
        </div>
        <div className={`${SHEET} px-6 pt-8 pb-9 sm:px-10`}>
          <div className="mb-6 flex flex-col gap-2">
            <Alert tone="warning">{l.pendingReview}</Alert>
            {locale !== 'tr' && (
              <p className="text-sm text-ink-muted">
                {l.turkishOnly} <span lang="tr">({tr.legal.turkishOnly})</span>
              </p>
            )}
          </div>
          <article lang="tr" className={PROSE}>
            <Markdown source={SOURCES[page]} />
          </article>
          <p className="mt-8 text-xs text-ink-muted">{l.version(LEGAL_VERSION)}</p>
        </div>
        <LegalLinks className="mt-6" />
      </div>
    </main>
  );
}
