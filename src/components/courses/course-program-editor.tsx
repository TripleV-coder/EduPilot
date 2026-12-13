"use client";

/**
 * Édition du programme d'un cours après sa création (phase 05) : ajouter un module, ajouter une leçon à un
 * module, renommer ou retirer un module. Réservé à l'enseignant du cours et à la direction ; les routes
 * /api/modules* refont les contrôles (école, enseignant de la matière). Un module dont des leçons ont déjà
 * été suivies ne se retire pas (le serveur le refuse et l'explique).
 */
import { useState } from "react";
import { toast } from "sonner";
import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";

type ModuleLite = { id: string; title: string; order: number; lessons: Array<{ id: string }> };

const LESSON_TYPES = [
    { value: "TEXT", label: "Texte" },
    { value: "VIDEO", label: "Vidéo (lien)" },
    { value: "PDF", label: "Document (lien)" },
] as const;

async function send(url: string, method: string, body?: unknown): Promise<void> {
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "Enregistrement impossible.");
}

export function CourseProgramEditor({ courseId, modules, onChanged }: { courseId: string; modules: ModuleLite[]; onChanged: () => void }) {
    const [moduleTitle, setModuleTitle] = useState("");
    const [moduleDescription, setModuleDescription] = useState("");
    const [busy, setBusy] = useState(false);

    const addModule = async () => {
        setBusy(true);
        try {
            const order = modules.reduce((max, m) => Math.max(max, m.order), -1) + 1;
            await send("/api/modules", "POST", { courseId, title: moduleTitle.trim(), description: moduleDescription.trim() || undefined, order });
            setModuleTitle("");
            setModuleDescription("");
            toast.success("Module ajouté.");
            onChanged();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Enregistrement impossible.");
        } finally {
            setBusy(false);
        }
    };

    return (
        <Card className="border-border shadow-sm">
            <CardHeader>
                <CardTitle className="text-base">Modifier le programme</CardTitle>
                <CardDescription>Ajoutez des modules et des leçons ; renommez ou retirez un module.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
                {modules.map((m) => (
                    <ModuleEditor key={m.id} module={m} onChanged={onChanged} />
                ))}
                <div className="space-y-2 rounded-lg border border-dashed p-4">
                    <p className="text-sm font-semibold">Nouveau module</p>
                    <Input aria-label="Titre du nouveau module" placeholder="Titre du module (3 caractères au moins)" value={moduleTitle} onChange={(e) => setModuleTitle(e.target.value)} />
                    <Textarea aria-label="Description du nouveau module" placeholder="Description (facultative)" value={moduleDescription} onChange={(e) => setModuleDescription(e.target.value)} />
                    <Button size="sm" className="gap-2" disabled={busy || moduleTitle.trim().length < 3} onClick={() => void addModule()}>
                        <Plus className="h-4 w-4" /> Ajouter le module
                    </Button>
                </div>
            </CardContent>
        </Card>
    );
}

function ModuleEditor({ module, onChanged }: { module: ModuleLite; onChanged: () => void }) {
    const [title, setTitle] = useState(module.title);
    const [lessonTitle, setLessonTitle] = useState("");
    const [lessonType, setLessonType] = useState<(typeof LESSON_TYPES)[number]["value"]>("TEXT");
    const [content, setContent] = useState("");
    const [link, setLink] = useState("");
    const [duration, setDuration] = useState("");
    const [busy, setBusy] = useState(false);

    const run = async (task: () => Promise<void>, ok: string) => {
        setBusy(true);
        try {
            await task();
            toast.success(ok);
            onChanged();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Enregistrement impossible.");
        } finally {
            setBusy(false);
        }
    };

    const addLesson = () =>
        run(async () => {
            await send(`/api/modules/${module.id}/lessons`, "POST", {
                title: lessonTitle.trim(),
                content: content.trim(),
                type: lessonType,
                ...(lessonType === "VIDEO" && link.trim() ? { videoUrl: link.trim() } : {}),
                ...(lessonType === "PDF" && link.trim() ? { fileUrl: link.trim() } : {}),
                ...(duration ? { duration: Number(duration) } : {}),
                order: module.lessons.length,
            });
            setLessonTitle("");
            setContent("");
            setLink("");
            setDuration("");
        }, "Leçon ajoutée.");

    const linkNeeded = lessonType !== "TEXT";
    const canAddLesson = lessonTitle.trim().length >= 3 && (!linkNeeded || /^https?:\/\//.test(link.trim()));

    return (
        <div className="space-y-3 rounded-lg border p-4">
            <div className="flex flex-wrap items-end gap-2">
                <label className="min-w-[200px] flex-1 space-y-1 text-sm">
                    <span className="font-semibold">Module</span>
                    <Input aria-label={`Titre du module ${module.title}`} value={title} onChange={(e) => setTitle(e.target.value)} />
                </label>
                <Button size="sm" variant="outline" disabled={busy || title.trim().length < 3 || title.trim() === module.title} onClick={() => void run(() => send(`/api/modules/${module.id}`, "PATCH", { title: title.trim() }), "Module renommé.")}>
                    Renommer
                </Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => send(`/api/modules/${module.id}`, "DELETE"), "Module retiré.")}>
                    Retirer
                </Button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
                <Input aria-label={`Titre de la nouvelle leçon (${module.title})`} placeholder="Titre de la leçon" value={lessonTitle} onChange={(e) => setLessonTitle(e.target.value)} />
                <select
                    aria-label="Type de leçon"
                    value={lessonType}
                    onChange={(e) => setLessonType(e.target.value as (typeof LESSON_TYPES)[number]["value"])}
                    className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                >
                    {LESSON_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
                {linkNeeded ? (
                    <Input aria-label="Lien de la vidéo ou du document" placeholder="https://…" value={link} onChange={(e) => setLink(e.target.value)} />
                ) : null}
                <Input aria-label="Durée en minutes" type="number" min={1} placeholder="Durée (min, facultative)" value={duration} onChange={(e) => setDuration(e.target.value)} />
                <Textarea aria-label="Contenu de la leçon" className="sm:col-span-2" placeholder="Contenu de la leçon" value={content} onChange={(e) => setContent(e.target.value)} />
            </div>
            <Button size="sm" className="gap-2" disabled={busy || !canAddLesson} onClick={() => void addLesson()}>
                <Plus className="h-4 w-4" /> Ajouter la leçon
            </Button>
        </div>
    );
}
