import type { Metadata } from "next";
import { lookupPublicReceipt, type PublicReceipt } from "@/lib/finance/receipt-verification";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "Vérification de reçu",
    description: "Vérification d'un reçu de paiement. Aucune donnée personnelle n'est affichée.",
    robots: { index: false, follow: false },
};

const formatFcfa = (amount: number) =>
    new Intl.NumberFormat("fr-BJ", { style: "currency", currency: "XOF", maximumFractionDigits: 0 }).format(amount);

const formatDate = (iso: string) =>
    new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

function heading(receipt: PublicReceipt): string {
    if (receipt.kind === "receipt") return "Reçu authentique";
    if (receipt.kind === "not-receipt") return "Pas un reçu confirmé";
    if (receipt.kind === "unavailable") return "Vérification indisponible";
    return "Code inconnu";
}

export default async function VerifierRecuPage({ params }: { params: Promise<{ token: string }> }) {
    const { token: raw } = await params;
    let token = raw;
    try {
        token = decodeURIComponent(raw);
    } catch {
        token = raw;
    }
    const receipt = await lookupPublicReceipt(token);

    return (
        <main
            id="main-content"
            className="eduflow-scope"
            style={{ minHeight: "100vh", background: "var(--eduflow-surface-page)", padding: "48px 16px" }}
        >
            <article
                style={{
                    maxWidth: 560,
                    margin: "0 auto",
                    background: "var(--eduflow-surface-card)",
                    borderRadius: "var(--eduflow-radius-card)",
                    border: "1px solid var(--eduflow-border-subtle)",
                    padding: 32,
                    color: "var(--eduflow-text-primary)",
                }}
            >
                <p style={{ margin: 0, fontSize: 13, letterSpacing: "0.04em", textTransform: "uppercase" }}>EduPilot</p>
                <h1 style={{ fontSize: 24, margin: "8px 0 16px" }}>{heading(receipt)}</h1>
                {receipt.kind === "receipt" ? (
                    <dl style={{ display: "grid", gridTemplateColumns: "8rem 1fr", gap: "8px 12px", margin: 0, wordBreak: "break-word" }}>
                        <dt>Établissement</dt>
                        <dd style={{ margin: 0 }}>{receipt.schoolName || "—"}</dd>
                        <dt>Frais</dt>
                        <dd style={{ margin: 0 }}>{receipt.feeLabel || "—"}</dd>
                        <dt>Montant</dt>
                        <dd style={{ margin: 0 }}>{formatFcfa(receipt.amount)}</dd>
                        <dt>Date</dt>
                        <dd style={{ margin: 0 }}>{receipt.paidAt ? formatDate(receipt.paidAt) : "—"}</dd>
                        <dt>Référence</dt>
                        <dd style={{ margin: 0 }}>{receipt.printedReference}</dd>
                        <dt>État</dt>
                        <dd style={{ margin: 0 }}>{receipt.statusLabel}</dd>
                    </dl>
                ) : (
                    <p role="status">
                        {receipt.kind === "not-receipt"
                            ? "Ce code ne correspond pas à un reçu de paiement confirmé."
                            : receipt.kind === "unavailable"
                              ? "La vérification est momentanément indisponible. Réessayez dans un moment."
                              : "Ce code ne correspond à aucun reçu."}
                    </p>
                )}
                <p style={{ marginTop: 24, marginBottom: 0, fontSize: 14, color: "var(--eduflow-text-secondary)" }}>
                    Cette page ne montre ni le nom de l&apos;élève, ni sa classe, ni son matricule, ni son téléphone.
                </p>
            </article>
        </main>
    );
}
