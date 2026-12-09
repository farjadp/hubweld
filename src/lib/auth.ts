import type { NextAuthOptions, User } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { verifyCredentials } from "@/lib/credentials";
import { clientIpFromHeaders, tooManyMessage } from "@/lib/rate-limit";
import { isRole } from "@/types/role";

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
      async authorize(credentials, req): Promise<User | null> {
        if (!credentials?.email || !credentials.password) return null;
        const headers = req?.headers;
        const ip = clientIpFromHeaders((name) => {
          const v = headers?.[name];
          return Array.isArray(v) ? v.join(",") : (v as string | undefined);
        });
        const result = await verifyCredentials(credentials.email, credentials.password, ip);
        // Surfaced to the sign-in page as `res.error`. Generic: it says nothing
        // about whether the email exists.
        if (result.status === "limited") throw new Error(tooManyMessage(result.retryAfterSec));
        if (result.status === "invalid") return null;

        const { user } = result;
        if (!isRole(user.role)) {
          console.error(`[auth] user ${user.id} has unknown role; sign-in rejected`);
          return null;
        }
        return { id: user.id, email: user.email, name: user.name, role: user.role };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id;
        session.user.role = token.role;
      }
      return session;
    },
  },
};
