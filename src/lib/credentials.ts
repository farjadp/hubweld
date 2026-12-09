import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { checkLimit, consume, recordHit, LIMITS } from "@/lib/rate-limit";

/**
 * One credential check for every sign-in path (web NextAuth provider and the
 * mobile /api/mobile/auth/login endpoint), so both get the same rules:
 *
 * - per-IP limit (LIMITS.loginIp): every attempt counts;
 * - per-email limit (LIMITS.login): only failures count, and both doors share
 *   one budget per email;
 * - unknown email, wrong password, banned and expired accounts all return
 *   "invalid" and all pay for one bcrypt compare, so neither the answer nor
 *   the timing says which emails exist.
 */

// bcrypt hash of a random string, compared against when the email is unknown
// so the request still spends the same time in bcrypt.
const DUMMY_HASH = "$2a$10$mNVkiFA.TagbqVqAoD7LP.o8vcDQpQkRC23a1mrvWo5PiyyD8umVq";

export type CredentialUser = { id: string; email: string; name: string; role: string };

export type CredentialResult =
  | { status: "ok"; user: CredentialUser }
  | { status: "invalid" }
  | { status: "limited"; retryAfterSec: number };

/**
 * Emails registered before normalisation may be stored mixed-case, so try the
 * address as typed (trimmed) first, then the lowercase form. SQLite has no
 * Prisma `mode: "insensitive"`, so no broader case folding.
 */
async function findUser(typed: string, normalized: string) {
  const exact = await prisma.user.findUnique({ where: { email: typed } });
  if (exact || typed === normalized) return exact;
  return prisma.user.findUnique({ where: { email: normalized } });
}

export async function verifyCredentials(rawEmail: string, password: string, ip: string): Promise<CredentialResult> {
  const typed = rawEmail.trim();
  const email = typed.toLowerCase();

  const ipCheck = await consume(`login-ip:${ip}`, LIMITS.loginIp);
  if (!ipCheck.ok) return { status: "limited", retryAfterSec: ipCheck.retryAfterSec };

  const emailKey = `login:${email}`;
  const emailCheck = await checkLimit(emailKey, LIMITS.login);
  if (!emailCheck.ok) return { status: "limited", retryAfterSec: emailCheck.retryAfterSec };

  const user = await findUser(typed, email);
  const passwordOk = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  const expired = !!user?.accessExpiresAt && user.accessExpiresAt < new Date();

  if (!user || !passwordOk || user.banned || expired) {
    await recordHit(emailKey, LIMITS.login);
    return { status: "invalid" };
  }
  return { status: "ok", user: { id: user.id, email: user.email, name: user.name, role: user.role } };
}
