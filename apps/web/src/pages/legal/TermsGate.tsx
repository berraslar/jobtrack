import { LEGAL_VERSION, termsAcceptanceSchema } from '@jobtrack/shared';
import { useState, type SubmitEvent } from 'react';
import { useNavigate } from 'react-router';
import { TermsCheckbox } from '../../components/TermsCheckbox';
import { Alert, Button } from '../../components/ui';
import { useI18n } from '../../i18n';
import { api } from '../../lib/api';
import { useMe, useRefreshMe, useSignedOut } from '../../lib/auth';
import { AuthLayout } from '../AuthLayout';

/** FR-28: kabul edilen metin sürümü güncel değilse girişte bir kez onay istenir. */
export function TermsGate() {
  const { t, locale, errorMessage, issueMessage } = useI18n();
  const me = useMe();
  const g = t.legal.gate;
  const refreshMe = useRefreshMe();
  const signOut = useSignedOut();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [pending, setPending] = useState(false);

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const checkbox = form.elements.namedItem('acceptTerms');
    const parsed = termsAcceptanceSchema.safeParse({
      acceptTerms: checkbox instanceof HTMLInputElement && checkbox.checked,
      termsVersion: LEGAL_VERSION,
    });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setFieldError(issue ? issueMessage(issue) : undefined);
      return;
    }
    setFieldError(undefined);
    setError(null);
    setPending(true);
    try {
      await api('/account/terms', { method: 'POST', body: parsed.data });
      // Onay ekranında seçilen dil yalnızca cihazdaydı; onaydan sonra hesaba da işlenir. Kaydedilemezse
      // onay geçerli kalır, giriş engellenmez.
      if (me.data && locale !== me.data.locale) {
        await api('/settings', { method: 'PATCH', body: { locale } }).catch(() => undefined);
      }
      await refreshMe();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  };

  // Onaylamak istemeyen kullanıcı çıkabilir (çıkış yeniden onaydan muaftır).
  const logout = async () => {
    setPending(true);
    try {
      await api('/auth/logout', { method: 'POST' });
    } finally {
      await signOut();
      setPending(false);
      void navigate('/giris');
    }
  };

  return (
    <AuthLayout>
      <h1 className="mb-3 text-[2rem] leading-tight font-bold tracking-[-0.035em]">{g.title}</h1>
      <p className="mb-6 text-sm text-ink-muted">{g.intro}</p>
      <form className="flex flex-col gap-4" noValidate onSubmit={(e) => void submit(e)}>
        {error && <Alert>{error}</Alert>}
        <TermsCheckbox error={fieldError} />
        <Button type="submit" disabled={pending}>
          {g.submit}
        </Button>
        <Button variant="secondary" disabled={pending} onClick={() => void logout()}>
          {t.nav.logout}
        </Button>
      </form>
    </AuthLayout>
  );
}
