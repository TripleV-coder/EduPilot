import type { Metadata } from "next";
import Link from "next/link";
import { WifiOff } from "lucide-react";

import { OfflineKeptData } from "@/components/pwa/offline-kept-data";

export const metadata: Metadata = {
  title: "Hors ligne",
  robots: { index: false, follow: false },
};

// Prérendue au build : le service worker doit pouvoir la servir hors-ligne
export const dynamic = "force-static";

export default function OfflinePage() {
  return (
    <main id="main-content" className="min-h-dvh bg-background p-6">
      <div className="mx-auto w-full max-w-2xl">
        <div className="text-center">
          <div className="mx-auto w-16 h-16 rounded-card bg-muted flex items-center justify-center mb-6">
            <WifiOff className="h-8 w-8 text-muted-foreground" />
          </div>
          <h1 className="text-2xl font-bold mb-2">Vous êtes hors ligne</h1>
          <p className="text-muted-foreground mb-4">
            La connexion réseau a été interrompue. Cette page disparaîtra dès que la connexion reviendra.
          </p>
          <p className="text-sm text-muted-foreground mb-6">
            Pour le compte connecté sur cet appareil (parent ou élève), vous pouvez relire sans réseau : l&apos;emploi du temps, les notes,
            les devoirs, le solde et l&apos;historique des paiements, ainsi que les derniers bulletins consultés. Rien de médical n&apos;est
            gardé. Ces données sont effacées à la déconnexion et après 7 jours sans connexion. Payer, écrire un message ou modifier quoi que
            ce soit demande du réseau.
          </p>
          <Link
            href="/"
            className="inline-flex items-center justify-center rounded-lg bg-primary text-primary-foreground px-5 py-2.5 text-sm font-medium hover:bg-primary/90"
          >
            Réessayer
          </Link>
        </div>
        <div className="mt-10">
          <OfflineKeptData />
        </div>
      </div>
    </main>
  );
}
