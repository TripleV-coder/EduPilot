import type { Metadata } from "next";
import { PublicHeader } from "@/components/public/public-header";
import { verifyBulletinToken, type VerificationStatus } from "@/lib/bulletins/verification";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "Vérification d'un bulletin — EduPilot",
    robots: { index: false, follow: false },
};

const STATUS: Record<VerificationStatus, { title: string; text: string; color: string; background: string }> = {
    VALID: {
        title: "Bulletin authentique",
        text: "Ce bulletin a été signé par l'établissement et son contenu n'a pas changé depuis.",
        color: "var(--eduflow-success-700)",
        background: "var(--eduflow-success-50, #ecfdf5)",
    },
    MODIFIED: {
        title: "Bulletin modifié depuis la signature",
        text: "Le contenu de ce bulletin n'est plus celui qui a été signé. Demandez à l'établissement le bulletin à jour.",
        color: "var(--eduflow-danger-700)",
        background: "var(--eduflow-danger-50, #fef2f2)",
    },
    REPLACED: {
        title: "Bulletin remplacé",
        text: "Ce bulletin a été corrigé puis signé de nouveau. Demandez à l'établissement la dernière version.",
        color: "var(--eduflow-warning-700, #b45309)",
        background: "var(--eduflow-warning-50, #fffbeb)",
    },
};

function formatDate(iso: string) {
    return new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

export default async function VerifyBulletinPage({ params }: { params: Promise<{ token: string }> }) {
    const { token } = await params;
    const result = await verifyBulletinToken(decodeURIComponent(token));

    return (
        <div style={{ minHeight: "100vh", background: "var(--eduflow-surface-sunken)" }}>
            <PublicHeader />
            <main style={{ maxWidth: 560, margin: "0 auto", padding: "40px 20px 60px" }}>
                {!result ? (
                    <div role="alert" style={{ padding: 24, borderRadius: 16, background: "#fef2f2", color: "var(--eduflow-danger-700)" }}>
                        <h1 style={{ fontSize: 20, fontWeight: 800, margin: 0 }}>Code non reconnu</h1>
                        <p style={{ fontSize: 14, marginTop: 8 }}>
                            Ce code ne correspond à aucun bulletin signé par EduPilot. Le document présenté n&apos;est pas authentique.
                        </p>
                    </div>
                ) : (
                    <>
                        <div role="status" style={{ padding: 24, borderRadius: 16, background: STATUS[result.status].background, color: STATUS[result.status].color }}>
                            <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>{STATUS[result.status].title}</h1>
                            <p style={{ fontSize: 14, marginTop: 8 }}>{STATUS[result.status].text}</p>
                        </div>
                        <dl
                            style={{
                                marginTop: 20,
                                padding: 20,
                                borderRadius: 16,
                                background: "var(--eduflow-surface-card)",
                                border: "1px solid var(--eduflow-border-subtle)",
                                display: "grid",
                                gap: 12,
                                fontSize: 14,
                            }}
                        >
                            <Row label="Établissement" value={result.schoolName} />
                            {result.className ? <Row label="Classe" value={result.className} /> : null}
                            {result.periodName ? <Row label="Période" value={`${result.periodName}${result.academicYear ? ` · ${result.academicYear}` : ""}`} /> : null}
                            <Row label="Signé le" value={formatDate(result.signedAt)} />
                            <Row label="Signataire" value={result.signerFunction} />
                        </dl>
                        <p style={{ fontSize: 12, color: "var(--eduflow-text-tertiary)", marginTop: 16 }}>
                            Cette page ne montre aucune information sur l&apos;élève : seuls l&apos;authenticité et l&apos;état du bulletin sont vérifiés.
                        </p>
                    </>
                )}
            </main>
        </div>
    );
}

function Row({ label, value }: { label: string; value: string }) {
    return (
        <div>
            <dt style={{ fontSize: 12, color: "var(--eduflow-text-tertiary)", fontWeight: 600 }}>{label}</dt>
            <dd style={{ margin: 0, fontWeight: 700 }}>{value}</dd>
        </div>
    );
}
