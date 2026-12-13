"use client";

import { useState } from "react";
import { toast } from "sonner";

import { Button, Input } from "@/components/edu";

interface PhoneVerificationCardProps {
  /** Numéro tel qu'enregistré (pas celui en cours de saisie). */
  savedPhone: string | null | undefined;
  /** Le champ du formulaire contient-il des modifications pas encore enregistrées ? */
  hasUnsavedChange: boolean;
  verifiedAt: string | null | undefined;
  onVerified: () => void;
}

/**
 * Vérification du numéro (parents et élèves) : un code est envoyé sur le numéro
 * enregistré ; une fois saisi, la connexion par téléphone s'ouvre pour ce numéro.
 * Un changement de numéro annule la vérification.
 */
export function PhoneVerificationCard({ savedPhone, hasUnsavedChange, verifiedAt, onVerified }: PhoneVerificationCardProps) {
  const [step, setStep] = useState<"idle" | "code">("idle");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const verified = Boolean(verifiedAt) && !hasUnsavedChange;

  async function post(path: string, body?: unknown) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
      if (!res.ok) {
        setError(data?.error ?? "Une erreur est survenue. Réessayez.");
        return null;
      }
      return data ?? {};
    } catch {
      setError("Connexion impossible. Vérifiez votre réseau puis réessayez.");
      return null;
    } finally {
      setLoading(false);
    }
  }

  async function sendCode() {
    const ok = await post("/api/user/phone-verification/request");
    if (ok) {
      setStep("code");
      setCode("");
      toast.success("Code envoyé", { description: "Saisissez le code reçu sur votre téléphone." });
    }
  }

  async function confirm() {
    const ok = await post("/api/user/phone-verification/confirm", { code });
    if (ok) {
      setStep("idle");
      toast.success("Numéro vérifié");
      onVerified();
    }
  }

  return (
    <div className="space-y-3 rounded-lg border p-4" style={{ borderColor: "var(--eduflow-border-subtle)" }}>
      {verified ? (
        <p className="text-sm">
          <span className="font-medium">Numéro vérifié.</span> Vous pouvez vous connecter avec ce numéro depuis l&apos;onglet « Téléphone »
          de l&apos;écran de connexion.
        </p>
      ) : (
        <p className="text-sm">
          <span className="font-medium">Numéro non vérifié.</span> Tant qu&apos;il ne l&apos;est pas, la connexion par téléphone reste fermée.
          {hasUnsavedChange ? " Enregistrez d'abord votre nouveau numéro." : ""}
        </p>
      )}

      {error && (
        <p role="alert" className="text-sm" style={{ color: "var(--eduflow-danger, #b91c1c)" }}>
          {error}
        </p>
      )}

      {!verified && step === "idle" && (
        <Button type="button" loading={loading} disabled={!savedPhone || hasUnsavedChange} onClick={() => void sendCode()}>
          Vérifier ce numéro
        </Button>
      )}

      {!verified && step === "code" && (
        <div className="space-y-3">
          <Input
            label="Code reçu"
            autoComplete="one-time-code"
            placeholder="000000"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="button" loading={loading} disabled={code.length !== 6} onClick={() => void confirm()}>
              Confirmer le code
            </Button>
            <Button type="button" variant="ghost" disabled={loading} onClick={() => void sendCode()}>
              Renvoyer le code
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
