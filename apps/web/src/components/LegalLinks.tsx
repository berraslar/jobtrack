import { Link } from 'react-router';
import { useI18n } from '../i18n';
import { FOCUS_RING } from './ui';

// FR-28: yasal metinlerin bağlantıları; tanıtım, giriş/kayıt, uygulama ve yasal sayfaların altında.

export const LEGAL_PAGES = [
  { key: 'privacy', path: '/gizlilik' },
  { key: 'kvkk', path: '/kvkk' },
  { key: 'terms', path: '/kullanim-kosullari' },
  { key: 'cookies', path: '/cerezler' },
] as const;
export type LegalPageKey = (typeof LEGAL_PAGES)[number]['key'];

export function LegalLinks({ className = '' }: { className?: string }) {
  const { t } = useI18n();
  return (
    <nav aria-label={t.legal.nav} className={className}>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
        {LEGAL_PAGES.map((page) => (
          <li key={page.key}>
            <Link
              to={page.path}
              // NFR-07 / WCAG 2.5.8: tıklama hedefi en az 24 px yüksekliğinde.
              className={`inline-flex min-h-6 items-center rounded-xs underline-offset-4 hover:text-ink hover:underline ${FOCUS_RING}`}
            >
              {t.legal.titles[page.key]}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
