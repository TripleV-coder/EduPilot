"use client";

import { useState, useEffect } from "react";
import { PageGuard } from "@/components/guard/page-guard";
import { PageHeader, PageShell } from "@/components/layout/page-shell";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Permission } from "@/lib/rbac/permissions";
import { CreditCard, Save, AlertCircle, CheckCircle, ArrowLeft, Search, User, Banknote, Download, Loader2 } from "lucide-react";
import Link from "next/link";
import { Textarea } from "@/components/ui/textarea";
import { getErrorMessage } from "@/lib/utils/error-message";
import { fetchStudentList } from "@/lib/api/student-list";
import { toast } from "sonner";
import { Spinner } from "@/components/edu";

type StudentOption = {
    id: string;
    matricule: string;
    user?: {
        firstName?: string;
        lastName?: string;
    };
    class?: { name?: string } | null;
};

/** Solde de l'élève sur un frais (GET /api/students/[id]/balances). */
type FeeBalance = {
    feeId: string;
    feeName: string;
    billed: number;
    paid: number;
    pending: number;
    remaining: number;
    suggested: number;
};

const fcfa = (n: number) => `${n.toLocaleString("fr-FR")} FCFA`;

type PaymentRecord = {
    id: string;
    /** Numéro de reçu continu, présent seulement pour un paiement validé. */
    receiptNumber?: string | null;
};

export default function NewPaymentPage() {
    // Garde avant chargement (TD-024) : aucune requête tant que le rôle n'est pas admis.
    return (
        <PageGuard permission={Permission.FINANCE_CREATE} roles={["SUPER_ADMIN", "SCHOOL_ADMIN", "DIRECTOR", "ACCOUNTANT"]}>
            <NewPaymentPageContent />
        </PageGuard>
    );
}

function NewPaymentPageContent() {
    const [students, setStudents] = useState<StudentOption[]>([]);
    const [fees, setFees] = useState<FeeBalance[]>([]);
    const [pinnedStudent, setPinnedStudent] = useState<StudentOption | null>(null);

    const [selectedStudentId, setSelectedStudentId] = useState("");
    const [selectedFeeId, setSelectedFeeId] = useState("");
    const [amount, setAmount] = useState("");
    const [method, setMethod] = useState("CASH");
    const [reference, setReference] = useState("");
    const [payerPhone, setPayerPhone] = useState("");
    const [notes, setNotes] = useState("");

    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [successMsg, setSuccessMsg] = useState<string | null>(null);
    const [searchTerm, setSearchTerm] = useState("");
    const [lastPaymentId, setLastPaymentId] = useState<string | null>(null);
    const [downloadingInvoice, setDownloadingInvoice] = useState(false);

    // Ouverture depuis une fiche élève ou la fin d'une inscription : ?studentId=…
    useEffect(() => {
        const studentId = new URLSearchParams(window.location.search).get("studentId");
        if (!studentId) return;
        fetch(`/api/students/${encodeURIComponent(studentId)}`)
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                if (!data?.id) return;
                const current = Array.isArray(data.enrollments)
                    ? data.enrollments.find((e: { status?: string }) => e.status === "ACTIVE") ?? data.enrollments[0]
                    : null;
                setPinnedStudent({ id: data.id, matricule: data.matricule, user: data.user, class: current?.class ?? null });
                setSelectedStudentId(data.id);
            })
            .catch(() => setError("Impossible de charger l'élève demandé."));
    }, []);

    // Frais de l'élève sélectionné, avec son reste dû : le montant proposé est
    // le reste dû (moins ce qui est déjà en attente), jamais le total du frais.
    useEffect(() => {
        setSelectedFeeId("");
        setAmount("");
        if (!selectedStudentId) {
            setFees([]);
            return;
        }
        let cancelled = false;
        setLoading(true);
        fetch(`/api/students/${encodeURIComponent(selectedStudentId)}/balances`)
            .then(async (res) => {
                if (!res.ok) throw new Error("Erreur lors du chargement du solde de l'élève.");
                const data = (await res.json()) as { balances?: FeeBalance[] };
                if (cancelled) return;
                const owed = (data.balances ?? []).filter((b) => b.remaining > 0);
                setFees(owed);
                // Un seul frais restant : présélectionné.
                if (owed.length === 1) setSelectedFeeId(owed[0].feeId);
            })
            .catch((err) => {
                if (!cancelled) setError(getErrorMessage(err));
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [selectedStudentId]);

    // Search students on typing
    useEffect(() => {
        if (searchTerm.length < 2) {
            setStudents([]);
            return;
        }

        const searchStudents = async () => {
            try {
                // La liste porte la classe dans les inscriptions : sans cela, « Aucune classe » partout
                const list = await fetchStudentList<StudentOption & { enrollments?: Array<{ status?: string; class?: { name?: string } | null }> }>(
                    `search=${encodeURIComponent(searchTerm)}&limit=10`,
                );
                const mapped = list.map((stu) => ({
                        ...stu,
                        class: stu.class ?? (stu.enrollments?.find((e) => e.status === "ACTIVE") ?? stu.enrollments?.[0])?.class ?? null,
                    }));
                // Un seul élève trouvé (3 caractères au moins) : sélectionné d'office ; sa fiche
                // (nom, matricule, classe) reste affichée pour vérification, × pour changer
                if (mapped.length === 1 && searchTerm.trim().length >= 3) {
                    setPinnedStudent(mapped[0]);
                    setSelectedStudentId(mapped[0].id);
                    setSearchTerm("");
                    setStudents([]);
                    return;
                }
                setStudents(mapped);
            } catch {
                setError("Erreur lors de la recherche d'élèves.");
            }
        };

        const timer = setTimeout(() => searchStudents(), 300);
        return () => clearTimeout(timer);
    }, [searchTerm]);

    // When a fee is selected, auto-fill the amount
    useEffect(() => {
        if (selectedFeeId) {
            const fee = fees.find(f => f.feeId === selectedFeeId);
            if (fee) {
                setAmount(fee.suggested > 0 ? fee.suggested.toString() : "");
            }
        } else {
            setAmount("");
        }
    }, [selectedFeeId, fees]);

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        setSaving(true);
        setError(null);

        if (!selectedStudentId || !selectedFeeId || !amount) {
            setError("Veuillez remplir tous les champs obligatoires (Élève, Frais, Montant).");
            setSaving(false);
            return;
        }

        const payload = {
            studentId: selectedStudentId,
            feeId: selectedFeeId,
            amount: parseFloat(amount),
            method,
            reference: reference || undefined,
            notes: notes || undefined,
        };

        try {
            // Route to the appropriate API based on payment method
            // Mobile Money avec référence = transfert déjà reçu, encaissé comme un
            // paiement manuel ; sans référence = demande de paiement sur le téléphone.
            const isMobileMoney = (method === "MOBILE_MONEY_MTN" || method === "MOBILE_MONEY_MOOV") && !reference.trim();

            let payment: PaymentRecord;

            if (isMobileMoney) {
                // Initiate mobile money payment via provider
                const initiateRes = await fetch("/api/payments/initiate", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        amount: parseFloat(amount),
                        feeId: selectedFeeId,
                        studentId: selectedStudentId,
                        provider: method === "MOBILE_MONEY_MTN" ? "MTN" : "MOOV",
                        payerPhone: payerPhone.trim() || undefined,
                    }),
                });

                if (!initiateRes.ok) {
                    const data = await initiateRes.json();
                    throw new Error(data.error || "Erreur lors de l'initiation du paiement mobile.");
                }

                const initiateData = await initiateRes.json();
                payment = { id: initiateData.paymentId };

                // Redirect to provider payment page if URL is returned
                if (initiateData.paymentUrl) {
                    window.open(initiateData.paymentUrl, "_blank");
                }
            } else {
                // Use the optimized cash payment API for all manual entries
                const res = await fetch("/api/payments/cash", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload),
                });

                if (!res.ok) {
                    const data = await res.json();
                    throw new Error(data.error || "Erreur lors de l'encaissement.");
                }

                payment = await res.json();
            }

            // Un reçu n'existe qu'une fois le paiement validé : son numéro
            // continu est attribué en base à cet instant. Une demande Mobile
            // Money en attente n'a donc ni numéro ni reçu téléchargeable.
            const receiptNumber = payment.receiptNumber ?? null;
            setLastPaymentId(receiptNumber ? payment.id : null);
            setSuccessMsg(
                isMobileMoney
                    ? "Paiement mobile initié, en attente de confirmation. Le reçu sera disponible, avec son numéro, dès la confirmation."
                    : receiptNumber
                        ? `Paiement enregistré avec succès. Reçu N° ${receiptNumber}`
                        : "Paiement enregistré avec succès.",
            );
            // Reset form for next payment
            setSelectedStudentId("");
            setSelectedFeeId("");
            setAmount("");
            setReference("");
            setPayerPhone("");
            setNotes("");
            setSearchTerm("");
            setStudents([]);
            setPinnedStudent(null);

            document.getElementById("main-content")?.scrollTo({ top: 0 });
        } catch (err) {
            setError(getErrorMessage(err));
        } finally {
            setSaving(false);
        }
    };

    const handleDownloadInvoice = async () => {
        if (!lastPaymentId) return;
        setDownloadingInvoice(true);
        try {
            const res = await fetch(`/api/payments/${lastPaymentId}/invoice`);
            if (!res.ok) throw new Error("Erreur lors de la génération du reçu");
            const data = await res.json();
            if (data.pdf) {
                const link = document.createElement("a");
                link.href = data.pdf;
                link.download = data.filename || `recu_${lastPaymentId}.pdf`;
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
            }
        } catch {
            toast.error("Impossible de télécharger le reçu. Réessayez.");
        } finally {
            setDownloadingInvoice(false);
        }
    };

    const selectedStudent = students.find(s => s.id === selectedStudentId) ?? (pinnedStudent?.id === selectedStudentId ? pinnedStudent : undefined);
    const selectedBalance = fees.find(f => f.feeId === selectedFeeId);

    return (
        <>
            <PageShell>
                <div className="flex items-center gap-4">
                    <Link href="/dashboard/finance">
                        <Button aria-label="Retour aux finances" variant="outline" size="icon"><ArrowLeft className="h-4 w-4" /></Button>
                    </Link>
                    <PageHeader
                        title="Nouvel encaissement"
                        description="Terminal de saisie de paiement pour la scolarité et autres frais."
                    />
                </div>

                {error && (
                    <div className="p-4 rounded-lg bg-[hsl(var(--error-bg))] border border-[hsl(var(--error-border))] text-destructive flex items-center gap-3">
                        <AlertCircle className="h-5 w-5 shrink-0" />
                        <p className="text-sm">{error}</p>
                    </div>
                )}

                {successMsg && (
                    <div className="p-4 rounded-lg bg-success/10 border border-success/30 text-success flex items-center justify-between">
                        <div className="flex items-center gap-3">
                            <CheckCircle className="h-5 w-5 shrink-0" />
                            <p className="text-sm font-medium">{successMsg}</p>
                        </div>
                        {lastPaymentId ? (
                            <Button
                                variant="outline"
                                className="text-success border-success/30 hover:bg-success/10 gap-2"
                                onClick={handleDownloadInvoice}
                                disabled={downloadingInvoice}
                            >
                                {downloadingInvoice ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                                Télécharger le reçu
                            </Button>
                        ) : null}
                    </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    {/* Colonne Recherche Élève */}
                    <div className="lg:col-span-1 space-y-4">
                        <Card className="border-border">
                            <CardHeader className="bg-muted/30 pb-4 border-b">
                                <CardTitle className="text-base flex items-center gap-2">
                                    <User className="w-4 h-4" />
                                    1. Identifier l'Élève
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="pt-4 space-y-4">
                                <div className="space-y-2 relative">
                                    <Label>Recherche par nom ou matricule</Label>
                                    <div className="relative">
                                        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                                        <Input
                                            aria-label="Rechercher un élève"
                                            placeholder="Tapez un nom ou matricule..."
                                            className="pl-9"
                                            value={searchTerm}
                                            onChange={(e) => setSearchTerm(e.target.value)}
                                        />
                                    </div>
                                </div>

                                {/* Résultats de recherche */}
                                {students.length > 0 && !selectedStudentId && (
                                    <div className="border rounded-md overflow-hidden bg-card max-h-60 overflow-y-auto">
                                        {students.map(stu => (
                                            <button
                                                type="button"
                                                key={stu.id}
                                                // Épinglé : vider la recherche vidait aussi la fiche affichée (nom, matricule, classe)
                                                onClick={() => { setPinnedStudent(stu); setSelectedStudentId(stu.id); setSearchTerm(""); }}
                                                className="block w-full text-left p-3 border-b last:border-0 hover:bg-muted/50 focus-visible:bg-muted/50 cursor-pointer text-sm"
                                            >
                                                <div className="font-medium">{stu.user?.firstName} {stu.user?.lastName}</div>
                                                <div className="text-xs text-muted-foreground flex justify-between">
                                                    <span>{stu.matricule}</span>
                                                    <span className="bg-secondary/10 text-secondary px-1 rounded">{stu.class?.name || "Aucune classe"}</span>
                                                </div>
                                            </button>
                                        ))}
                                    </div>
                                )}

                                {/* Élève Sélectionné */}
                                {selectedStudentId && (
                                    <div className="p-4 rounded-xl border-2 border-primary/20 bg-primary/5 flex items-start gap-3 relative">
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            className="absolute top-2 right-2 h-6 w-6 p-0 text-muted-foreground"
                                            onClick={() => setSelectedStudentId("")}
                                        >
                                            ×
                                        </Button>
                                        <div className="w-10 h-10 rounded-full bg-primary/20 text-primary flex items-center justify-center font-bold">
                                            {selectedStudent?.user?.firstName?.[0]}{selectedStudent?.user?.lastName?.[0]}
                                        </div>
                                        <div>
                                            <h4 className="font-bold text-sm">{selectedStudent?.user?.firstName} {selectedStudent?.user?.lastName}</h4>
                                            <p className="text-xs text-muted-foreground">Mat: {selectedStudent?.matricule}</p>
                                            <span className="inline-block mt-1 text-xs bg-background border px-1.5 py-0.5 rounded shadow-sm font-medium">
                                                {selectedStudent?.class?.name || "Classe N/A"}
                                            </span>
                                        </div>
                                    </div>
                                )}
                            </CardContent>
                        </Card>
                    </div>

                    {/* Colonne Infos du Paiement */}
                    <div className="lg:col-span-2">
                        <Card className="border-border shadow-sm h-full">
                            <CardHeader className="bg-muted/30 border-b">
                                <CardTitle className="text-base flex items-center gap-2">
                                    <CreditCard className="w-4 h-4 text-primary" />
                                    2. Détails de l'Encaissement
                                </CardTitle>
                                <CardDescription>Saisissez le montant et le mode de paiement.</CardDescription>
                            </CardHeader>
                            <CardContent className="pt-6">
                                <form onSubmit={handleSave} className="space-y-5">
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                                        <div className="space-y-2 md:col-span-2">
                                            <Label>Ligne Tarifaire (Frais) <span className="text-destructive">*</span></Label>
                                            <select
                                                aria-label="Sélectionner une ligne tarifaire"
                                                value={selectedFeeId}
                                                onChange={e => setSelectedFeeId(e.target.value)}
                                                // Plusieurs frais : liste dépliée, un seul clic pour choisir (au lieu d'ouvrir puis choisir)
                                                size={fees.length > 1 ? Math.min(fees.length + 1, 6) : undefined}
                                                className={`flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 ${fees.length > 1 ? "h-auto" : "h-10"}`}
                                                required
                                                disabled={!selectedStudentId}
                                            >
                                                <option value="">
                                                    {!selectedStudentId
                                                        ? "Choisissez d'abord un élève"
                                                        : loading
                                                          ? "Chargement du solde…"
                                                          : fees.length === 0
                                                            ? "Aucun reste dû pour cet élève"
                                                            : "Sélectionner un frais..."}
                                                </option>
                                                {fees.map(f => (
                                                    <option key={f.feeId} value={f.feeId}>
                                                        {f.feeName} — reste dû {fcfa(f.remaining)}
                                                    </option>
                                                ))}
                                            </select>
                                            {selectedBalance ? (
                                                <p className="text-xs text-muted-foreground">
                                                    Facturé {fcfa(selectedBalance.billed)} · payé {fcfa(selectedBalance.paid)}
                                                    {selectedBalance.pending > 0
                                                        ? ` · ${fcfa(selectedBalance.pending)} déjà en attente (paiement en ligne ou déclaré non encore confirmé)`
                                                        : ""}
                                                </p>
                                            ) : null}
                                        </div>

                                        <div className="space-y-2 align-top">
                                            <Label>Montant Payé (FCFA) <span className="text-destructive">*</span></Label>
                                            <div className="relative">
                                                <Input
                                                    aria-label="Saisir le montant payé"
                                                    type="number"
                                                    min="1"
                                                    required
                                                    value={amount}
                                                    onChange={e => setAmount(e.target.value)}
                                                    className="font-mono text-lg pl-8"
                                                    disabled={!selectedStudentId}
                                                />
                                                <Banknote className="w-4 h-4 absolute left-3 top-3 text-muted-foreground" />
                                            </div>
                                            <p className="text-xs text-muted-foreground">Modifier le montant en cas de paiement partiel ou de tranche.</p>
                                        </div>

                                        <div className="space-y-2">
                                            <Label>Mode de Paiement <span className="text-destructive">*</span></Label>
                                            <select
                                                aria-label="Sélectionner le mode de paiement"
                                                value={method}
                                                onChange={e => setMethod(e.target.value)}
                                                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                                                disabled={!selectedStudentId}
                                            >
                                                <option value="CASH">Espèces (Cash)</option>
                                                <option value="MOBILE_MONEY_MTN">Mobile Money (MTN)</option>
                                                <option value="MOBILE_MONEY_MOOV">Mobile Money (Moov)</option>
                                                <option value="BANK_TRANSFER">Virement Bancaire</option>
                                                <option value="CHECK">Chèque</option>
                                                <option value="OTHER">Autre</option>
                                            </select>
                                        </div>

                                        {(method === "MOBILE_MONEY_MTN" || method === "MOBILE_MONEY_MOOV") && (
                                            <div className="space-y-2">
                                                <Label>Numéro Mobile Money du payeur</Label>
                                                <Input
                                                    aria-label="Numéro Mobile Money du payeur"
                                                    type="tel"
                                                    inputMode="tel"
                                                    value={payerPhone}
                                                    onChange={e => setPayerPhone(e.target.value)}
                                                    placeholder="Ex: 22990000000"
                                                />
                                                <p className="text-xs text-muted-foreground">
                                                    Transfert déjà reçu : saisissez sa référence ci-dessous, il sera encaissé directement.
                                                    Sinon, une demande de paiement est envoyée sur ce numéro.
                                                </p>
                                            </div>
                                        )}

                                        <div className="space-y-2 md:col-span-2">
                                            <Label>Référence de transaction (Optionnel)</Label>
                                            <Input
                                                aria-label="Référence de transaction"
                                                value={reference}
                                                onChange={e => setReference(e.target.value)}
                                                placeholder="Ex: TXN-2026-0001"
                                                disabled={!selectedStudentId || method === "CASH"}
                                            />
                                        </div>

                                        <div className="space-y-2 md:col-span-2">
                                            <Label>Observations</Label>
                                            <Textarea
                                                aria-label="Observations du paiement"
                                                value={notes}
                                                onChange={e => setNotes(e.target.value)}
                                                placeholder="Notes internes ou justification du paiement..."
                                                disabled={!selectedStudentId}
                                                className="resize-none h-20"
                                            />
                                        </div>
                                    </div>

                                    <div className="pt-4 flex justify-end">
                                        <Button type="submit" disabled={saving || !selectedStudentId} className="w-full sm:w-auto min-w-[200px] gap-2">
                                            {saving ? <Spinner size={16} /> : <Save className="h-4 w-4" />}
                                            Valider l'Encaissement
                                        </Button>
                                    </div>
                                </form>
                            </CardContent>
                        </Card>
                    </div>
                </div>
            </PageShell>
        </>
    );
}
