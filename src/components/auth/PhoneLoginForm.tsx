"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { toast } from "sonner";
import { AlertCircle, ArrowRight, KeyRound, Phone } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getLoginErrorMessage } from "@/lib/auth/login-errors";

/** Délai avant de pouvoir redemander un code (le serveur limite aussi : 3 par quart d'heure). */
const RESEND_DELAY_SECONDS = 30;
/** États où le code saisi ne peut plus servir : il faut en demander un autre. */
const CODE_LOST = new Set(["code_expired", "too_many_attempts"]);

interface PhoneLoginFormProps {
  /** Page à ouvrir après la connexion (chemin interne déjà contrôlé). */
  destination: string;
}

/**
 * Connexion par numéro de téléphone, réservée aux parents et aux élèves.
 * Étape 1 : le numéro. Étape 2 : le code à 6 chiffres reçu par WhatsApp ou SMS.
 * La demande de code répond pareil que le numéro soit connu ou non : l'écran
 * ne dit donc jamais si un compte existe.
 */
export function PhoneLoginForm({ destination }: PhoneLoginFormProps) {
  const router = useRouter();
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [remember, setRemember] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [codeLost, setCodeLost] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((seconds) => seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  async function sendCode(): Promise<boolean> {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/phone-code/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
      const body = (await response.json().catch(() => null)) as { error?: string; message?: string } | null;
      if (!response.ok) {
        setError(body?.error ?? "Impossible d'envoyer le code. Réessayez dans un instant.");
        return false;
      }
      setCode("");
      setCodeLost(false);
      setCooldown(RESEND_DELAY_SECONDS);
      toast.success("Code envoyé", { description: body?.message });
      return true;
    } catch {
      setError("Connexion impossible. Vérifiez votre réseau puis réessayez.");
      return false;
    } finally {
      setLoading(false);
    }
  }

  async function onSubmitPhone(event: React.FormEvent) {
    event.preventDefault();
    if (phone.trim().length < 6) {
      setError("Saisissez votre numéro de téléphone.");
      return;
    }
    if (await sendCode()) setStep("code");
  }

  async function onSubmitCode(event: React.FormEvent) {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setError("Le code compte 6 chiffres.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await signIn("phone-code", { phone, code, remember: remember ? "true" : "false", redirect: false });
      if (result?.error) {
        setError(getLoginErrorMessage(result.error, result.code));
        const lost = result.code ? CODE_LOST.has(result.code) : false;
        setCodeLost(lost);
        if (lost) setCode("");
      } else {
        router.push(destination);
        router.refresh();
      }
    } catch {
      setError("Une erreur est survenue. Veuillez réessayer.");
    } finally {
      setLoading(false);
    }
  }

  const errorBanner = error && (
    <div
      role="alert"
      aria-live="assertive"
      className="flex items-center gap-2 p-4 mb-6 rounded-lg bg-[hsl(var(--error-bg))] border border-[hsl(var(--error-border))] text-[hsl(var(--error))]"
    >
      <AlertCircle className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
      <span className="text-sm">{error}</span>
    </div>
  );

  const spinner = (label: string) => (
    <span className="flex items-center gap-2">
      <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" aria-hidden="true" />
      {label}
    </span>
  );

  if (step === "phone") {
    return (
      <div>
        {errorBanner}
        <form onSubmit={onSubmitPhone} className="space-y-5" noValidate>
          <div className="space-y-2">
            <Label htmlFor="phone" className="text-foreground font-medium">
              Numéro de téléphone
            </Label>
            <div className="relative">
              <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
              <Input
                id="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="+229 01 97 00 00 00"
                className="pl-10"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                aria-invalid={!!error}
                aria-describedby="phone-hint"
              />
            </div>
            <p id="phone-hint" className="text-xs text-muted-foreground">
              Réservé aux parents et aux élèves, avec un numéro déjà vérifié dans votre profil (Paramètres → Mon profil). Vous recevrez un code par WhatsApp ou par SMS.
            </p>
          </div>
          <Button type="submit" disabled={loading} className="w-full h-11 font-semibold text-base">
            {loading ? (
              spinner("Envoi du code...")
            ) : (
              <span className="flex items-center gap-2">
                Recevoir un code
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </span>
            )}
          </Button>
        </form>
      </div>
    );
  }

  return (
    <div>
      {errorBanner}
      <form onSubmit={onSubmitCode} className="space-y-5" noValidate>
        <p className="text-sm text-muted-foreground">
          Si le numéro <span className="font-medium text-foreground">{phone}</span> correspond à un compte parent ou élève, un code à 6
          chiffres vient d'être envoyé. Il est valable 10 minutes.
        </p>
        <div className="space-y-2">
          <Label htmlFor="login-code" className="text-foreground font-medium">
            Code reçu
          </Label>
          <div className="relative">
            <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
            <Input
              id="login-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={6}
              placeholder="000000"
              className="pl-10 tracking-[0.4em] text-lg font-semibold"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              aria-invalid={!!error}
              disabled={codeLost}
            />
          </div>
        </div>

        <div className="flex items-start gap-3">
          <input
            id="phone-remember"
            type="checkbox"
            className="mt-0.5 h-4 w-4 shrink-0 rounded border-input accent-[hsl(var(--primary))]"
            checked={remember}
            onChange={(event) => setRemember(event.target.checked)}
          />
          <Label htmlFor="phone-remember" className="font-medium text-foreground">
            Rester connecté sur cet appareil
          </Label>
        </div>

        <Button type="submit" disabled={loading || codeLost || code.length !== 6} className="w-full h-11 font-semibold text-base">
          {loading ? (
            spinner("Vérification...")
          ) : (
            <span className="flex items-center gap-2">
              Se connecter
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </span>
          )}
        </Button>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <Button
            type="button"
            variant={codeLost ? "default" : "outline"}
            className="h-11"
            disabled={loading || cooldown > 0}
            onClick={() => void sendCode()}
          >
            {cooldown > 0 ? `Renvoyer le code dans ${cooldown} s` : codeLost ? "Demander un nouveau code" : "Renvoyer le code"}
          </Button>
          <button
            type="button"
            className="h-11 text-sm text-primary hover:underline"
            onClick={() => {
              setStep("phone");
              setError(null);
              setCode("");
              setCodeLost(false);
            }}
          >
            Changer de numéro
          </button>
        </div>
      </form>
    </div>
  );
}
