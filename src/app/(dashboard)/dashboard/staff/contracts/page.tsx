"use client";

import { useMemo, useState } from "react";
import useSWR from "swr";
import { useSession } from "next-auth/react";
import { toast } from "sonner";

import { fetcher } from "@/lib/fetcher";
import { PageGuard } from "@/components/guard/page-guard";
import { PageHeader, PageShell } from "@/components/layout/page-shell";
import { PageEmpty, PageError, PageLoading } from "@/components/layout/page-states";
import { Badge, Button, Card, Icon } from "@/components/edu";
import { SignatureBlock } from "@/components/signatures/signature-block";
import { STAFF_MEMBER_ROLES } from "@/lib/staff/hr";
import { formatUserRoleLabel } from "@/lib/utils/role-label";

interface ContractSignature {
    id: string;
    signerId: string | null;
    signerName: string;
    signerRole: string;
    signedAt: string;
}

interface Contract {
    id: string;
    userId: string;
    title: string;
    body: string;
    createdAt: string;
    user: { firstName: string; lastName: string; role: string };
    createdBy: { firstName: string; lastName: string } | null;
    signatures: ContractSignature[];
}

interface ContractsResponse {
    contracts: Contract[];
}

interface StaffUser {
    id: string;
    firstName: string;
    lastName: string;
    role: string;
}

const HR_MANAGER_ROLES = ["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR"];

async function fetchAllStaff(url: string): Promise<{ data: StaffUser[] }> {
    const all: StaffUser[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 50; page++) {
        const res: { data: StaffUser[]; pagination?: { nextCursor: string | null } } = await fetcher(
            cursor ? `${url}&cursor=${encodeURIComponent(cursor)}` : url,
        );
        all.push(...res.data);
        cursor = res.pagination?.nextCursor ?? null;
        if (!cursor) break;
    }
    return { data: all };
}

function ContractsContent() {
    const { data: session } = useSession();
    const isManager = HR_MANAGER_ROLES.includes(session?.user?.role ?? "");
    const { data, error, isLoading, mutate } = useSWR<ContractsResponse>("/api/staff/contracts", fetcher);
    // Le personnel seulement, filtré par le serveur, toutes pages lues (une école peut compter plus de 100 comptes).
    const { data: usersData } = useSWR<{ data: StaffUser[] }>(
        isManager ? `/api/users?limit=100&role=${STAFF_MEMBER_ROLES.join(",")}` : null,
        fetchAllStaff,
    );

    const [title, setTitle] = useState("");
    const [body, setBody] = useState("");
    const [userId, setUserId] = useState("");
    const [submitting, setSubmitting] = useState(false);

    const staff = useMemo(
        () => (usersData?.data ?? []).filter((u) => STAFF_MEMBER_ROLES.includes(u.role as never)),
        [usersData],
    );

    async function createContract(e: React.FormEvent) {
        e.preventDefault();
        setSubmitting(true);
        try {
            const res = await fetch("/api/staff/contracts", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ userId, title, body }),
            });
            const payload = await res.json().catch(() => null);
            if (!res.ok) throw new Error(payload?.error || "Création impossible.");
            toast.success("Contrat créé : il peut être signé.");
            setTitle("");
            setBody("");
            setUserId("");
            await mutate();
        } catch (err) {
            toast.error(err instanceof Error && err.message ? err.message : "Création impossible.");
        } finally {
            setSubmitting(false);
        }
    }

    if (isLoading) return <PageLoading label="Chargement des contrats…" />;
    if (error) return <PageError error={error} message="Impossible de charger les contrats du personnel." />;

    const contracts = data?.contracts ?? [];

    return (
        <div className="space-y-5">
            {isManager ? (
                <Card padding={0}>
                    <div className="flex items-center gap-2 border-b px-5 py-4" style={{ borderColor: "var(--eduflow-border-subtle)" }}>
                        <Icon name="pencil" size={18} color="var(--brand-700)" />
                        <h2 className="eduflow-display" style={{ fontSize: 16, margin: 0 }}>Rédiger un contrat</h2>
                    </div>
                    <form onSubmit={createContract} className="grid gap-3 px-5 py-5">
                        <label className="flex flex-col gap-1">
                            <span style={labelStyle}>Membre du personnel</span>
                            <select
                                value={userId}
                                onChange={(e) => setUserId(e.target.value)}
                                style={fieldStyle}
                                required
                            >
                                <option value="">Choisir…</option>
                                {staff.map((u) => (
                                    <option key={u.id} value={u.id}>
                                        {u.firstName} {u.lastName} — {formatUserRoleLabel(u.role)}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className="flex flex-col gap-1">
                            <span style={labelStyle}>Titre du contrat</span>
                            <input
                                type="text"
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                                placeholder="Contrat de travail — année scolaire 2026-2027"
                                maxLength={160}
                                style={fieldStyle}
                                required
                            />
                        </label>
                        <label className="flex flex-col gap-1">
                            <span style={labelStyle}>Texte du contrat</span>
                            <textarea
                                value={body}
                                onChange={(e) => setBody(e.target.value)}
                                rows={8}
                                maxLength={20_000}
                                placeholder="Fonctions, durée, rémunération, clauses particulières…"
                                style={{ ...fieldStyle, height: "auto", padding: "12px 14px", resize: "vertical", fontFamily: "inherit", lineHeight: 1.5 }}
                                required
                            />
                        </label>
                        <div>
                            <Button
                                type="submit"
                                icon="check"
                                loading={submitting}
                                disabled={submitting || !userId || title.trim().length < 3 || body.trim().length < 20}
                            >
                                Créer le contrat
                            </Button>
                        </div>
                    </form>
                </Card>
            ) : null}

            {contracts.length === 0 ? (
                <PageEmpty
                    icon="pencil"
                    title="Aucun contrat"
                    description={isManager ? "Rédigez le premier contrat : la personne concernée le signera depuis cet écran." : "Vos contrats apparaîtront ici."}
                />
            ) : (
                contracts.map((contract) => {
                    // Signé = la personne concernée ET un membre de la direction, jamais deux signatures de la direction.
                    const employeeSigned = contract.signatures.some((s) => s.signerId === contract.userId);
                    const directionSigned = contract.signatures.some((s) => s.signerId !== contract.userId);
                    const signed = Number(employeeSigned) + Number(directionSigned);
                    const canSign = isManager || contract.userId === session?.user?.id;
                    return (
                        <Card key={contract.id} padding={0}>
                            <div className="flex flex-wrap items-start justify-between gap-3 border-b px-5 py-4" style={{ borderColor: "var(--eduflow-border-subtle)" }}>
                                <div className="min-w-0">
                                    <h2 className="eduflow-display" style={{ fontSize: 16, margin: 0 }}>{contract.title}</h2>
                                    <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--eduflow-text-secondary)" }}>
                                        {contract.user.firstName} {contract.user.lastName} · {formatUserRoleLabel(contract.user.role)}
                                        {contract.createdBy ? ` · rédigé par ${contract.createdBy.firstName} ${contract.createdBy.lastName}` : ""}
                                        {" · "}{new Date(contract.createdAt).toLocaleDateString("fr-FR")}
                                    </p>
                                </div>
                                <Badge variant={signed >= 2 ? "success" : signed === 1 ? "warning" : "neutral"} size="sm">
                                    {signed >= 2 ? "Signé" : signed === 1 ? "1 signature sur 2" : "À signer"}
                                </Badge>
                            </div>
                            <div className="px-5 py-4">
                                <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: "var(--eduflow-text-primary)", whiteSpace: "pre-wrap" }}>
                                    {contract.body}
                                </p>
                            </div>
                            <div className="px-5 pb-5">
                                <SignatureBlock
                                    docType="STAFF_CONTRACT"
                                    docId={contract.id}
                                    payload={{ contractId: contract.id }}
                                    canSign={canSign}
                                    title="Signatures du contrat"
                                    onSigned={() => void mutate()}
                                />
                            </div>
                        </Card>
                    );
                })
            )}
        </div>
    );
}

export default function StaffContractsPage() {
    return (
        <PageGuard roles={[...STAFF_MEMBER_ROLES]}>
            <PageShell className="max-w-4xl">
                <PageHeader
                    title="Contrats du personnel"
                    description="La direction rédige le contrat ; l'établissement et la personne concernée le signent."
                    breadcrumbs={[
                        { label: "Tableau de bord", href: "/dashboard" },
                        { label: "Personnel", href: "/dashboard/staff" },
                        { label: "Contrats" },
                    ]}
                />
                <ContractsContent />
            </PageShell>
        </PageGuard>
    );
}

const labelStyle: React.CSSProperties = {
    fontSize: 12,
    fontWeight: 600,
    color: "var(--eduflow-text-tertiary)",
};
const fieldStyle: React.CSSProperties = {
    height: 40,
    padding: "0 12px",
    borderRadius: "var(--eduflow-radius-input)",
    border: "1px solid var(--eduflow-border-default)",
    background: "var(--eduflow-surface-card)",
    fontFamily: "inherit",
    fontSize: 13,
    color: "var(--eduflow-text-primary)",
    width: "100%",
};
