import type { Metadata, Viewport } from "next";
import { Figtree, JetBrains_Mono } from "next/font/google";
import "./globals.css";

// EduPilot Design System — Figtree (display + body, direction « colorée et
// vivante », cf. docs/design/directions/direction-approved.md) et JetBrains Mono.
// Figtree n'est chargé qu'UNE seule fois sous --font-body ; les alias
// --font-display / --font-eduflow-body / --font-ui sont dérivés en CSS
// (cf. globals.css) pour éviter trois téléchargements de la même police.
const figtree = Figtree({
    subsets: ["latin"],
    variable: "--font-body",
    weight: ["400", "500", "600", "700"],
    display: "swap",
});

const eduflowMono = JetBrains_Mono({
    subsets: ["latin"],
    variable: "--font-eduflow-mono",
    weight: ["400", "500"],
    display: "swap",
});

import { SessionProvider } from "@/components/providers/session-provider";
import { SchoolProvider } from "@/components/providers/school-provider";
import { SWRProvider } from "@/components/providers/swr-provider";
import { CookieBanner } from "@/components/gdpr/CookieBanner";
import { SkipToContent } from "@/components/a11y/skip-to-content";
import { WebVitalsReporter } from "@/components/performance/WebVitalsReporter";
import { ServiceWorkerRegister } from "@/components/pwa/ServiceWorkerRegister";
import { Toaster as SonnerToaster } from "sonner";
import { siteUrl } from "@/lib/seo/site-url";
import { COOKIE_CONSENT_BOOT_SCRIPT } from "@/lib/gdpr/consent";

// Rendu dynamique forcé : indispensable pour la CSP à nonce par requête
// (cf. src/proxy.ts). Un nonce ne peut pas s'appliquer à du HTML prérendu
// statiquement. L'app étant authentifiée (pages majoritairement dynamiques),
// le coût de cache est marginal.
export const dynamic = "force-dynamic";

export const viewport: Viewport = {
    width: "device-width",
    initialScale: 1,
    themeColor: "hsl(32, 95%, 52%)",
};

export const metadata: Metadata = {
    // Base des URL absolues (Open Graph, canonique) : l'adresse de production déclarée.
    metadataBase: siteUrl(),
    title: {
        default: "EduPilot",
        template: "%s — EduPilot",
    },
    description: "Système de Gestion Scolaire Intelligent pour les établissements du Bénin",
    icons: {
        icon: [
            { url: "/favicon.svg", type: "image/svg+xml" },
        ],
        // iOS n'accepte qu'un PNG pour l'icône d'écran d'accueil (application
        // installée = condition des notifications push sur iPhone)
        apple: [
            { url: "/apple-touch-icon.png", type: "image/png", sizes: "180x180" },
        ],
        shortcut: "/favicon.svg",
    },
    manifest: "/manifest.json",
    openGraph: {
        title: "EduPilot",
        description: "Système de Gestion Scolaire Intelligent pour les établissements du Bénin",
        url: "/",
        siteName: "EduPilot",
        locale: "fr_FR",
        type: "website",
    },
    twitter: {
        card: "summary_large_image",
        title: "EduPilot",
        description: "Système de Gestion Scolaire Intelligent pour les établissements du Bénin",
    },
};

import { cookies, headers } from "next/headers";
import { auth } from "@/lib/auth";
import { THEME_BOOT_SCRIPT } from "@/lib/theme";

export default async function RootLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    // Nonce CSP de la requête (src/proxy.ts) : seul un script porteur du nonce s'exécute.
    const nonce = (await headers()).get("x-nonce") ?? undefined;
    const session = await auth();
    // Année et période choisies : lues ici pour que serveur et navigateur rendent la même chose (#418)
    const cookieStore = await cookies();
    const initialYearId = cookieStore.get("edupilot_year_id")?.value ?? null;
    const initialPeriodId = cookieStore.get("edupilot_period_id")?.value ?? null;
    return (
        // suppressHydrationWarning : la classe « dark » est posée par le script
        // de démarrage avant l'hydratation (thème mémorisé, sans éclair).
        <html lang="fr" className={`${figtree.variable} ${eduflowMono.variable}`} suppressHydrationWarning>
            <head>
                <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
                <script nonce={nonce} dangerouslySetInnerHTML={{ __html: COOKIE_CONSENT_BOOT_SCRIPT }} />
            </head>
            <body className="font-body antialiased">
                <SkipToContent />
                <SessionProvider session={session}>
                    <SWRProvider>
                        <SchoolProvider initialYearId={initialYearId} initialPeriodId={initialPeriodId}>
                            {/* Pas d'id « main-content » ici : il doublonnait celui de <main>
                                (tableau de bord) et le lien d'évitement menait en haut de page. */}
                            <div id="app-root">
                                {children}
                            </div>
                            <WebVitalsReporter />
                            <CookieBanner />
                            <SonnerToaster position="top-right" richColors closeButton />
                            <ServiceWorkerRegister />
                        </SchoolProvider>
                    </SWRProvider>
                </SessionProvider>
            </body>
        </html>
    );
}
