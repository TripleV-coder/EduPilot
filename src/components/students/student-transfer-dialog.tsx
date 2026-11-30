"use client";

/**
 * Transfert inter-sites (CM2 → collège du réseau, annexe ↔ principal).
 * Callers : fiche élève (`students/[id]/page.tsx`). API : POST /api/students/[id]/transfer.
 * Pas d'UI existante (seul l'API était en place). Schéma : Enrollment.status TRANSFERRED.
 */
import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useSchool } from "@/components/providers/school-provider";
import { Loader2 } from "lucide-react";
import { getErrorMessage } from "@/lib/utils/error-message";

type ClassOption = { id: string; name: string };

interface StudentTransferDialogProps {
  studentId: string;
  studentName: string;
  currentSchoolId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

export function StudentTransferDialog({
  studentId,
  studentName,
  currentSchoolId,
  open,
  onOpenChange,
  onSuccess,
}: StudentTransferDialogProps) {
  const { toast } = useToast();
  const { accessibleSchools } = useSchool();
  const targets = accessibleSchools.filter((s) => s.isActive && s.id !== currentSchoolId);

  const [targetSchoolId, setTargetSchoolId] = useState("");
  const [targetClassId, setTargetClassId] = useState("");
  const [reason, setReason] = useState("");
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [loadingClasses, setLoadingClasses] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTargetSchoolId(targets[0]?.id ?? "");
    setTargetClassId("");
    setReason("");
    setClasses([]);
    // Reset only when the dialog opens — not when the school list identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, currentSchoolId]);

  useEffect(() => {
    if (!open || !targetSchoolId) {
      setClasses([]);
      setTargetClassId("");
      return;
    }
    let cancelled = false;
    setLoadingClasses(true);
    fetch(`/api/classes?schoolId=${encodeURIComponent(targetSchoolId)}&limit=200`, {
      credentials: "include",
    })
      .then(async (res) => {
        if (!res.ok) throw new Error("Impossible de charger les classes de destination.");
        const body = (await res.json()) as {
          data?: ClassOption[];
          classes?: ClassOption[];
        };
        const list = Array.isArray(body.data)
          ? body.data
          : Array.isArray(body.classes)
            ? body.classes
            : [];
        if (!cancelled) {
          setClasses(list.map((c) => ({ id: c.id, name: c.name })));
          setTargetClassId("");
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setClasses([]);
          toast({ title: "Erreur", description: getErrorMessage(err), variant: "destructive" });
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingClasses(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, targetSchoolId, toast]);

  const submit = async () => {
    if (!targetSchoolId || !targetClassId) {
      toast({
        title: "Destination incomplète",
        description: "Choisissez l'établissement et la classe d'accueil.",
        variant: "destructive",
      });
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/students/${studentId}/transfer`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetSchoolId,
          targetClassId,
          reason: reason.trim() || undefined,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || "Transfert impossible.");
      toast({
        title: "Élève transféré",
        description: `${studentName} est inscrit dans l'établissement de destination.`,
      });
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      toast({ title: "Erreur", description: getErrorMessage(err), variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Transférer vers un autre site</DialogTitle>
          <DialogDescription>
            Passage CM2 → collège du réseau, ou déménagement entre annexes. L&apos;inscription
            actuelle passe à « transféré » ; une nouvelle inscription est créée à destination.
          </DialogDescription>
        </DialogHeader>

        {targets.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Aucun autre établissement accessible dans votre réseau. Le transfert n&apos;est possible
            qu&apos;entre sites de la même organisation.
          </p>
        ) : (
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="transfer-school">Établissement d&apos;accueil</Label>
              <select
                id="transfer-school"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={targetSchoolId}
                onChange={(e) => setTargetSchoolId(e.target.value)}
              >
                {targets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="transfer-class">Classe d&apos;accueil</Label>
              <select
                id="transfer-class"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={targetClassId}
                disabled={loadingClasses || classes.length === 0}
                onChange={(e) => setTargetClassId(e.target.value)}
              >
                <option value="">
                  {loadingClasses
                    ? "Chargement…"
                    : classes.length === 0
                      ? "Aucune classe"
                      : "Choisir une classe…"}
                </option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="transfer-reason">Motif (facultatif)</Label>
              <Textarea
                id="transfer-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={500}
                rows={2}
                placeholder="Ex. affectation après CEP, déménagement famille…"
              />
            </div>
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
            Annuler
          </Button>
          <Button
            type="button"
            onClick={submit}
            disabled={submitting || targets.length === 0 || !targetClassId}
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
            Confirmer le transfert
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
