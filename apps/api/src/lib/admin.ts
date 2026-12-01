/**
 * FR-26 (ADR-0012): yönetici, ADMIN_EMAILS listesindeki, e-postası doğrulanmış ve iki adımlı
 * doğrulaması açık kullanıcıdır. Rol veritabanında tutulmaz: veritabanına yazabilen biri kendini
 * yönetici yapamaz.
 */
export function isAdminUser(
  user: { email: string; emailVerifiedAt: Date | null; totpEnabledAt: Date | null },
  adminEmails: readonly string[],
): boolean {
  return (
    adminEmails.includes(user.email.toLowerCase()) &&
    user.emailVerifiedAt !== null &&
    user.totpEnabledAt !== null
  );
}
