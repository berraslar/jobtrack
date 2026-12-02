import { useId } from 'react';
import { useI18n } from '../i18n';
import { LINK } from './ui';

/**
 * FR-28: "Kullanım Koşulları ve Aydınlatma Metni'ni okudum". Bağlantılar yeni sekmede açılır; formdaki
 * bilgiler kaybolmaz. Onay sunucuda da zorunludur.
 */
export function TermsCheckbox({ error }: { error?: string | undefined }) {
  const { t } = useI18n();
  const a = t.legal.accept;
  const id = useId();
  const errorId = useId();
  const link = (path: string, text: string) => (
    <a href={path} target="_blank" rel="noopener" className={`font-medium ${LINK}`}>
      {text}
      <span className="sr-only"> {a.newTab}</span>
    </a>
  );
  return (
    <div>
      <div className="flex items-start gap-3">
        <input
          id={id}
          name="acceptTerms"
          type="checkbox"
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className="mt-0.5 size-5 shrink-0 accent-lilac-solid"
        />
        <label htmlFor={id} className="text-sm">
          {a.before}
          {link('/kullanim-kosullari', a.terms)}
          {a.middle}
          {link('/kvkk', a.kvkk)}
          {a.after}
        </label>
      </div>
      {error && (
        <p id={errorId} className="mt-1 text-xs font-semibold text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
