"use client";

import { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { signIn } from "next-auth/react";
import { useSession } from "next-auth/react";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Eye, EyeOff, Mail, Lock, ArrowRight, AlertCircle, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthShell } from "@/components/auth/AuthShell";
import { PhoneLoginForm } from "@/components/auth/PhoneLoginForm";
import { getLoginErrorMessage } from "@/lib/auth/login-errors";
import { safeCallbackPath } from "@/lib/security/safe-redirect";

const loginSchema = z.object({
  email: z.string().email("Email invalide"),
  password: z.string().min(1, "Mot de passe requis"),
  remember: z.boolean().optional(),
});

type LoginFormData = z.infer<typeof loginSchema>;

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { status } = useSession();
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [setupAvailable, setSetupAvailable] = useState(false);
  const [method, setMethod] = useState<"email" | "phone">("email");

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
  });

  useEffect(() => {
    if (status === "authenticated") {
      router.replace(safeCallbackPath(searchParams.get("callbackUrl")));
    }
  }, [status, router]);

  useEffect(() => {
    if (searchParams?.get("setup") === "success") {
      setSuccessMessage("Configuration initiale réussie. Vous pouvez maintenant vous connecter.");
      return;
    }
    if (searchParams?.get("reset") === "1") {
      setSuccessMessage("Mot de passe réinitialisé avec succès. Vous pouvez vous connecter.");
      return;
    }
    if (searchParams?.get("firstLogin") === "1") {
      setSuccessMessage("Compte activé avec succès. Connectez-vous avec votre nouveau mot de passe.");
      return;
    }
    setSuccessMessage(null);
  }, [searchParams]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/initial-setup", { cache: "no-store" });
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        setSetupAvailable(Boolean(data?.setupNeeded));
      } catch {
        if (!cancelled) setSetupAvailable(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const onSubmit = async (data: LoginFormData) => {
    setIsLoading(true);
    setError(null);

    try {
      const result = await signIn("credentials", {
        email: data.email,
        password: data.password,
        remember: data.remember ? "true" : "false",
        redirect: false,
      });

      if (result?.error) {
        setError(getLoginErrorMessage(result.error, result.code));
      } else {
        // DEF-019 : retour à la page demandée (chemin interne seulement)
        router.push(safeCallbackPath(searchParams.get("callbackUrl")));
        router.refresh();
      }
    } catch {
      setError("Une erreur est survenue. Veuillez réessayer.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div>
      {/* Success message */}
      {successMessage && (
        <div
          role="alert"
          className="flex items-center gap-2 p-4 mb-6 rounded-lg bg-[hsl(var(--success-bg))] border border-[hsl(var(--success-border))] text-[hsl(var(--success))]"
        >
          <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
          <span className="text-sm">{successMessage}</span>
        </div>
      )}

      {/* Mode de connexion : e-mail + mot de passe, ou téléphone + code (parents et élèves) */}
      <div role="tablist" aria-label="Mode de connexion" className="mb-6 grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
        {([
          ["email", "Adresse e-mail"],
          ["phone", "Téléphone"],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`login-tab-${id}`}
            aria-selected={method === id}
            aria-controls={`login-panel-${id}`}
            onClick={() => setMethod(id)}
            className={`h-10 rounded-md text-sm font-medium transition-colors ${
              method === id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {method === "phone" && (
        <div role="tabpanel" id="login-panel-phone" aria-labelledby="login-tab-phone">
          <PhoneLoginForm destination={safeCallbackPath(searchParams.get("callbackUrl"))} />
        </div>
      )}

      {/* Error message */}
      {method === "email" && error && (
        <div
          role="alert"
          aria-live="assertive"
          className="flex items-center gap-2 p-4 mb-6 rounded-lg bg-[hsl(var(--error-bg))] border border-[hsl(var(--error-border))] text-[hsl(var(--error))]"
        >
          <AlertCircle className="w-5 h-5 flex-shrink-0" />
          <span className="text-sm">{error}</span>
        </div>
      )}

      {/* Form */}
      {method === "email" && (
      <div role="tabpanel" id="login-panel-email" aria-labelledby="login-tab-email">
      <form method="POST" onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
        {/* Email */}
        <div className="space-y-2">
          <Label htmlFor="email" className="text-foreground font-medium">
            Adresse email
          </Label>
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
            <Input
              id="email"
              type="email"
              
              autoComplete="email"
              className="pl-10"
              aria-invalid={!!errors.email}
              aria-describedby={errors.email ? "email-error" : undefined}
              {...register("email")}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Utilisez l'email fourni par votre établissement pour accéder à EduPilot.
          </p>
          {errors.email && (
            <p id="email-error" role="alert" className="text-sm text-destructive">
              {errors.email.message}
            </p>
          )}
        </div>

        {/* Password */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="password" className="text-foreground font-medium">
              Mot de passe
            </Label>
            <Link
              href="/forgot-password"
              className="text-sm text-primary hover:text-primary/80 hover:underline transition-colors"
            >
              Mot de passe oublié ?
            </Link>
          </div>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
            <Input
              id="password"
              type={showPassword ? "text" : "password"}
              
              autoComplete="current-password"
              className="pl-10 pr-10"
              aria-invalid={!!errors.password}
              aria-describedby={errors.password ? "password-error" : undefined}
              {...register("password")}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
              aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
            >
              {showPassword ? (
                <EyeOff className="w-4 h-4" />
              ) : (
                <Eye className="w-4 h-4" />
              )}
            </button>
          </div>
          <p className="text-xs text-muted-foreground">
            Ne partagez jamais votre mot de passe. Contactez l'administration en cas de doute.
          </p>
          {errors.password && (
            <p id="password-error" role="alert" className="text-sm text-destructive">
              {errors.password.message}
            </p>
          )}
        </div>

        {/* Rester connecté : 30 jours au lieu de 24 h sans activité */}
        <div className="flex items-start gap-3">
          <input
            id="remember"
            type="checkbox"
            className="mt-0.5 h-4 w-4 shrink-0 rounded border-input accent-[hsl(var(--primary))]"
            aria-describedby="remember-hint"
            {...register("remember")}
          />
          <div>
            <Label htmlFor="remember" className="font-medium text-foreground">
              Rester connecté sur cet appareil
            </Label>
            <p id="remember-hint" className="text-xs text-muted-foreground">
              30 jours sans redemander le mot de passe. À ne pas cocher sur un ordinateur partagé.
            </p>
          </div>
        </div>

        {/* Submit */}
        <Button
          type="submit"
          disabled={isLoading}
          variant="default"
          className="w-full h-11 font-semibold text-base"
        >
          {isLoading ? (
            <span className="flex items-center gap-2">
              <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" aria-hidden="true" />
              Connexion...
            </span>
          ) : (
            <span className="flex items-center gap-2">
              Se connecter
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </span>
          )}
        </Button>
      </form>
      </div>
      )}

      {method === "email" && setupAvailable && (
        <>
          {/* Divider */}
          <div className="relative my-6" aria-hidden="true">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t border-border" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="bg-card px-2 text-muted-foreground">ou</span>
            </div>
          </div>

          {/* Lien configuration initiale */}
          <p className="text-center text-muted-foreground text-sm">
            Première installation ?{" "}
            <Link
              href="/setup"
              className="text-primary hover:text-primary/80 hover:underline font-medium transition-colors"
            >
              Configurer le système
            </Link>
          </p>
        </>
      )}
    </div>
  );
}

export default function LoginPage() {
  return (
    <AuthShell
      title="Bon retour"
      subtitle="Connectez-vous pour accéder à votre espace EduPilot."
    >
      <Suspense
        fallback={
          <div
            className="flex items-center justify-center p-5"
            aria-label="Chargement en cours"
          >
            <div className="w-8 h-8 border-4 border-primary/30 border-t-primary rounded-full animate-spin" />
          </div>
        }
      >
        <LoginForm />
      </Suspense>
    </AuthShell>
  );
}
