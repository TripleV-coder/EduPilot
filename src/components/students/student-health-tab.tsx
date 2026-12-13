"use client";

import { useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { HeartPulse, Loader2, Phone } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type MedicalRecord = {
  id: string;
  bloodType: string | null;
  conditions: string[];
  medications: string[];
  notes: string | null;
  allergies: Array<{ id: string; allergen: string; severity: string; reaction: string | null; treatment: string | null }>;
  vaccinations: Array<{ id: string; vaccineName: string; dateGiven: string }>;
  emergencyContacts: Array<{ id: string; name: string; relationship: string; phone: string; isPrimary: boolean }>;
};

/** 404 = aucun dossier ouvert : un état réel, pas une erreur. */
async function fetchRecord(url: string): Promise<MedicalRecord | null> {
  const res = await fetch(url);
  if (res.status === 404) return null;
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? "Erreur de chargement");
  }
  return res.json();
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="border-none bg-muted/20 shadow-none">
      <CardHeader className="border-b border-border/50 p-4">
        <CardTitle className="text-xs font-bold text-muted-foreground">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 p-4 text-[13px]">{children}</CardContent>
    </Card>
  );
}

const none = <p className="text-muted-foreground">Non renseigné.</p>;

async function sendJson(url: string, body: unknown): Promise<void> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error ?? "Enregistrement impossible");
  }
}

/** Ajout d'un contact d'urgence (parent ou personnel de santé). */
function AddEmergencyContact({ recordId, onSaved }: { recordId: string; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: "", relationship: "", phone: "", isPrimary: false });
  const valid = form.name.trim() !== "" && form.relationship.trim() !== "" && form.phone.trim() !== "";

  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        Ajouter un contact
      </Button>
    );
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid) return;
    setSaving(true);
    try {
      await sendJson(`/api/medical-records/${encodeURIComponent(recordId)}/emergency-contacts`, {
        name: form.name.trim(),
        relationship: form.relationship.trim(),
        phone: form.phone.trim(),
        isPrimary: form.isPrimary,
      });
      toast.success("Contact d'urgence ajouté.");
      setForm({ name: "", relationship: "", phone: "", isPrimary: false });
      setOpen(false);
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Enregistrement impossible");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-2 border-t border-border/50 pt-3" aria-label="Nouveau contact d'urgence">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor="ec-name">Nom</Label>
          <Input id="ec-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
        </div>
        <div className="space-y-1">
          <Label htmlFor="ec-relationship">Lien avec l'élève</Label>
          <Input id="ec-relationship" value={form.relationship} onChange={(e) => setForm({ ...form, relationship: e.target.value })} required />
        </div>
        <div className="space-y-1">
          <Label htmlFor="ec-phone">Téléphone</Label>
          <Input id="ec-phone" type="tel" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} required />
        </div>
      </div>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={form.isPrimary} onChange={(e) => setForm({ ...form, isPrimary: e.target.checked })} />
        Contact principal
      </label>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!valid || saving}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Enregistrer
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={saving}>
          Annuler
        </Button>
      </div>
    </form>
  );
}

/**
 * Dossier médical réel de l'élève (/api/medical-records). L'onglet affichait en
 * dur « Dossier médical vide », même quand des allergies étaient enregistrées.
 * Réservé aux rôles de santé (direction, infirmerie, secrétariat), au parent et
 * à l'élève : l'appelant ne monte l'onglet que pour eux.
 *
 * `canComplete` (personnel de santé et parent, décision du 2026-12-06) : ouvrir
 * le dossier s'il n'existe pas et ajouter un contact d'urgence. Le serveur
 * borne le parent aux dossiers de ses propres enfants.
 */
export function StudentHealthTab({ studentId, canComplete = false }: { studentId: string; canComplete?: boolean }) {
  const { data, error, isLoading, mutate } = useSWR(`/api/medical-records?studentId=${encodeURIComponent(studentId)}`, fetchRecord);
  const [opening, setOpening] = useState(false);

  const openRecord = async () => {
    setOpening(true);
    try {
      await sendJson("/api/medical-records", { studentId });
      toast.success("Dossier médical ouvert.");
      await mutate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ouverture impossible");
    } finally {
      setOpening(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12" role="status" aria-label="Chargement du dossier médical">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (error) {
    return (
      <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
        Impossible de charger le dossier médical : {error.message}
      </div>
    );
  }
  if (!data) {
    return (
      <Card className="border-none bg-muted/20 shadow-none">
        <CardContent className="flex flex-col items-center justify-center py-12 text-center">
          <HeartPulse className="mb-3 h-10 w-10 text-muted-foreground/40" />
          <p className="text-sm font-bold text-muted-foreground">Aucun dossier médical ouvert pour cet élève.</p>
          {canComplete ? (
            <Button type="button" className="mt-3" size="sm" onClick={openRecord} disabled={opening}>
              {opening ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Ouvrir le dossier médical
            </Button>
          ) : (
            <p className="mt-1 text-xs text-muted-foreground">Il se crée depuis le module Santé.</p>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Section title="Allergies">
        {data.allergies.length === 0
          ? none
          : data.allergies.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{a.allergen}</span>
                <Badge variant="outline" className="text-xs">{a.severity}</Badge>
                {a.reaction ? <span className="text-muted-foreground">· {a.reaction}</span> : null}
                {a.treatment ? <span className="text-muted-foreground">· conduite : {a.treatment}</span> : null}
              </div>
            ))}
      </Section>
      <Section title="Santé">
        <p>
          <span className="text-muted-foreground">Groupe sanguin : </span>
          {data.bloodType ?? "non renseigné"}
        </p>
        <p>
          <span className="text-muted-foreground">Affections : </span>
          {data.conditions.length ? data.conditions.join(", ") : "aucune renseignée"}
        </p>
        <p>
          <span className="text-muted-foreground">Traitements : </span>
          {data.medications.length ? data.medications.join(", ") : "aucun renseigné"}
        </p>
        {data.notes ? <p className="text-muted-foreground">{data.notes}</p> : null}
      </Section>
      <Section title="Contacts d'urgence">
        {data.emergencyContacts.length === 0
          ? none
          : data.emergencyContacts.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <span className="font-semibold">{c.name}</span>
                  <span className="text-muted-foreground"> · {c.relationship}</span>
                  {c.isPrimary ? <span className="text-muted-foreground"> · principal</span> : null}
                </span>
                <a href={`tel:${c.phone}`} className="inline-flex items-center gap-1 font-semibold text-primary no-underline">
                  <Phone className="h-3.5 w-3.5" aria-hidden />
                  {c.phone}
                </a>
              </div>
            ))}
        {canComplete ? <AddEmergencyContact recordId={data.id} onSaved={() => void mutate()} /> : null}
      </Section>
      <Section title="Vaccinations">
        {data.vaccinations.length === 0
          ? none
          : data.vaccinations.map((v) => (
              <p key={v.id}>
                <span className="font-semibold">{v.vaccineName}</span>
                <span className="text-muted-foreground"> · {new Date(v.dateGiven).toLocaleDateString("fr-FR")}</span>
              </p>
            ))}
      </Section>
    </div>
  );
}
