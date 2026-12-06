"use client";

import { SessionProvider as NextAuthSessionProvider } from "next-auth/react";
import type { Session } from "next-auth";

/**
 * Session déjà lue par le serveur. Sans elle, `useSession()` reste « loading »
 * jusqu'à `/api/auth/session` : chaque page gardée affichait un spinner avant
 * même de demander ses données (PERF-01).
 */
export function SessionProvider({
    children,
    session,
}: {
    children: React.ReactNode;
    session?: Session | null;
}) {
    return <NextAuthSessionProvider session={session}>{children}</NextAuthSessionProvider>;
}
