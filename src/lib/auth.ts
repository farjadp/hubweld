import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { checkLimit, recordHit, LIMITS } from "@/lib/rate-limit";

export const authOptions: NextAuthOptions = {
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials.password) return null;
        // Failed attempts per email, shared with the mobile sign-in, so a
        // password cannot be guessed at speed through either door.
        const limitKey = `login:${credentials.email.trim().toLowerCase()}`;
        if (!(await checkLimit(limitKey, LIMITS.login)).ok) return null;
        const user = await prisma.user.findUnique({ where: { email: credentials.email } });
        const usable = !!user && !user.banned && !(user.accessExpiresAt && user.accessExpiresAt < new Date());
        const ok = usable && (await bcrypt.compare(credentials.password, user!.passwordHash));
        if (!ok || !user) {
          await recordHit(limitKey, LIMITS.login);
          return null;
        }
        return { id: user.id, email: user.email, name: user.name, role: user.role } as any;
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = (user as any).id;
        token.role = (user as any).role;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as any).id = token.id;
        (session.user as any).role = token.role;
      }
      return session;
    },
  },
};
