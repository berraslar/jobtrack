import nodemailer from 'nodemailer';
import type { Locale } from '@jobtrack/shared';

/** Giden e-posta. Yalnızca düz metin gönderilir (HTML yok: içerik enjeksiyonu yüzeyi yok). */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string | undefined;
  password: string | undefined;
  from: string;
}

/**
 * ADR-0007: standart SMTP (Gmail uygulama şifresi, Mailpit vb.). Bağlantı TLS ister; 465'te doğrudan
 * TLS, 587'de STARTTLS zorunludur. İçerik ve alıcı loglanmaz.
 */
export function createSmtpMailer(config: SmtpConfig): Mailer {
  const transport = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: !config.secure && config.port === 587,
    ...(config.user ? { auth: { user: config.user, pass: config.password ?? '' } } : {}),
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
    logger: false,
    debug: false,
  });
  return {
    async send(message) {
      await transport.sendMail({ from: config.from, ...message });
    },
  };
}

/** Logda alıcıyı tanınmaz kılar: `b***@gmail.com` (A09). */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  return at < 1 ? '***' : `${email[0]}***${email.slice(at)}`;
}

/**
 * Gönderim hatası loga yazılır; kod satırı transaction'la geri alındığından tek iz budur (A09).
 * Nodemailer'ın hata mesajı alıcı adresini ve sunucu yanıtını içerebilir: yalnızca kodlar
 * loglanır ve dışarı mesajsız bir hata atılır. İçerik (doğrulama kodu) hiç loglanmaz.
 */
export function logSendFailures(
  mailer: Mailer,
  log: { error: (obj: object, msg: string) => void },
): Mailer {
  return {
    async send(message) {
      try {
        await mailer.send(message);
      } catch (err) {
        const { code, responseCode, command } = (err ?? {}) as Record<string, unknown>;
        log.error(
          {
            to: maskEmail(message.to),
            code: typeof code === 'string' ? code : undefined,
            responseCode: typeof responseCode === 'number' ? responseCode : undefined,
            command: typeof command === 'string' ? command.split(' ', 1)[0] : undefined,
          },
          'e-posta gönderilemedi',
        );
        // Nedeni bilerek eklenmez: mesajı alıcı adresi içerebilir (A09).
        // eslint-disable-next-line preserve-caught-error
        throw new Error('E-posta gönderilemedi');
      }
    },
  };
}

export type EmailCodePurpose = 'login' | 'register' | 'account_delete';

const TEXT: Record<Locale, Record<EmailCodePurpose, { subject: string; intro: string }>> = {
  tr: {
    login: {
      subject: 'JobTrack doğrulama kodunuz',
      intro: 'JobTrack hesabınıza giriş için doğrulama kodunuz:',
    },
    register: {
      subject: 'JobTrack kayıt doğrulama kodunuz',
      intro: 'JobTrack hesabınızı oluşturmak için doğrulama kodunuz:',
    },
    account_delete: {
      subject: 'JobTrack hesap silme onay kodu',
      intro: 'JobTrack hesabınızı kalıcı olarak silmek için onay kodunuz:',
    },
  },
  en: {
    login: {
      subject: 'Your JobTrack verification code',
      intro: 'Your verification code for signing in to JobTrack:',
    },
    register: {
      subject: 'Your JobTrack sign-up code',
      intro: 'Your verification code for creating your JobTrack account:',
    },
    account_delete: {
      subject: 'JobTrack account deletion code',
      intro: 'Your code to permanently delete your JobTrack account:',
    },
  },
};

const FOOTER: Record<Locale, string> = {
  tr: 'Kod 2 dakika geçerlidir ve yalnızca bir kez kullanılabilir. Bu isteği siz yapmadıysanız bu e-postayı yok sayın ve parolanızı değiştirmeyi düşünün. JobTrack sizden bu kodu asla istemez; kimseyle paylaşmayın.',
  en: 'The code is valid for 2 minutes and can be used once. If you did not request this, ignore this email and consider changing your password. JobTrack will never ask you for this code; do not share it.',
};

export function emailCodeMessage(
  locale: Locale,
  purpose: EmailCodePurpose,
  to: string,
  code: string,
): MailMessage {
  const text = locale === 'en' ? TEXT.en : TEXT.tr;
  const parts =
    purpose === 'account_delete'
      ? text.account_delete
      : purpose === 'register'
        ? text.register
        : text.login;
  const footer = locale === 'en' ? FOOTER.en : FOOTER.tr;
  return {
    to,
    subject: parts.subject,
    text: `${parts.intro}\n\n    ${code}\n\n${footer}\n`,
  };
}

const ALREADY_REGISTERED: Record<Locale, { subject: string; text: string }> = {
  tr: {
    subject: 'JobTrack: bu adresle yeni kayıt denendi',
    text: 'Bu e-posta adresiyle bir JobTrack hesabı açılmak istendi, ancak bu adresin zaten bir hesabı var. Bu sizseniz kayıt yerine giriş yapın; parolanızı hatırlamıyorsanız sunucu yöneticisinden sıfırlamasını isteyin.\n\nBu isteği siz yapmadıysanız bir şey yapmanız gerekmez: hesabınızda hiçbir değişiklik yapılmadı.\n',
  },
  en: {
    subject: 'JobTrack: someone tried to sign up with this address',
    text: 'Someone tried to create a JobTrack account with this email address, but this address already has an account. If this was you, sign in instead; if you forgot your password, ask the server administrator to reset it.\n\nIf this was not you, you do not need to do anything: nothing in your account has changed.\n',
  },
};

/**
 * FR-01 (A07): kayıtlı bir adresle kayıt denendiğinde kod yerine gönderilir. Kayıt ucu her iki
 * durumda aynı yanıtı verir; hesabın var olduğunu yalnızca adresin sahibi öğrenir.
 */
export function alreadyRegisteredMessage(locale: Locale, to: string): MailMessage {
  const parts = locale === 'en' ? ALREADY_REGISTERED.en : ALREADY_REGISTERED.tr;
  return { to, subject: parts.subject, text: parts.text };
}
