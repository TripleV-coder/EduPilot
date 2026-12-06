"use client";

import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Minimize2 } from "lucide-react";
import useSWR from "swr";

import { usePathname } from "next/navigation";
import { fetcher } from "@/lib/fetcher";
import { OnboardingChecklist } from "@/components/dashboard/OnboardingChecklist";
import { OfflineOutboxSync } from "@/components/offline/offline-outbox";
import { ModuleGuard } from "@/components/guard/module-guard";
import { OfflineDataBanner } from "@/components/pwa/offline-data-banner";
import { OfflineSessionSync } from "@/components/pwa/offline-session-sync";
import { SchoolScopedContent } from "@/components/dashboard/school-scoped-content";
import { isThemeValue, persistTheme, readStoredTheme, type ThemeValue } from "@/lib/theme";

type SidebarContextType = {
    isOpen: boolean;
    toggle: () => void;
    setIsOpen: (isOpen: boolean) => void;
    isMobileOpen: boolean;
    setIsMobileOpen: (isOpen: boolean) => void;
    density: "comfort" | "dense";
    setDensity: (density: "comfort" | "dense") => void;
    isFocusMode: boolean;
    toggleFocusMode: () => void;
    /** Applique, mémorise et enregistre sur le profil le thème choisi. */
    setThemePreference: (theme: ThemeValue) => Promise<void>;
};

const SidebarContext = createContext<SidebarContextType | undefined>(undefined);
export const SIDEBAR_EXPANDED_WIDTH = 220;
export const SIDEBAR_COLLAPSED_WIDTH = 72;

function readSidebarOpen(): boolean {
    if (typeof window === "undefined") return false;
    const saved = localStorage.getItem("edupilot-sidebar");
    // Replié par défaut (rail d'icônes façon Google Classroom) ; le choix de
    // l'utilisateur via le bouton menu est mémorisé.
    return saved === "true";
}

export function useSidebar() {
    const context = useContext(SidebarContext);
    if (!context) throw new Error("useSidebar must be used within DashboardLayoutClient");
    return context;
}

export function DashboardLayoutClient({
    sidebar,
    header,
    children,
}: {
    sidebar: React.ReactNode;
    header: React.ReactNode;
    children: React.ReactNode;
}) {
    const pathname = usePathname();
    const mainRef = useRef<HTMLElement | null>(null);
    const isFirstRouteRef = useRef(true);
    const hasLoadedPreferencesRef = useRef(false);

    // Même valeur au rendu serveur et au premier rendu client (sinon erreur
    // d'hydratation) ; la préférence mémorisée est appliquée après le montage.
    const [isOpen, setIsOpen] = useState(false);
    useEffect(() => {
        setIsOpen(readSidebarOpen());
    }, []);
    const [isMobileOpen, setIsMobileOpen] = useState(false);
    const [density, setDensity] = useState<"comfort" | "dense">("comfort");
    const [isFocusMode, setIsFocusMode] = useState(false);
    const { data: profileData, mutate: mutateProfile } = useSWR("/api/user/profile", fetcher, {
        revalidateOnFocus: false,
        dedupingInterval: 60000,
    });

    const persistAppearancePreferences = async (nextDensity: "comfort" | "dense", nextFocusMode: boolean) => {
        localStorage.setItem("edupilot-density", nextDensity);
        localStorage.setItem("edupilot-focus-mode", String(nextFocusMode));

        const currentPreferences =
            profileData?.preferences && typeof profileData.preferences === "object"
                ? profileData.preferences
                : {};
        const currentAppearance =
            currentPreferences.appearance && typeof currentPreferences.appearance === "object"
                ? currentPreferences.appearance
                : {};
        const nextAppearance = {
            ...currentAppearance,
            density: nextDensity,
            focusMode: nextFocusMode,
            displayMode: nextFocusMode ? "focus" : nextDensity,
        };
        await saveAppearance(currentPreferences, nextAppearance);
    };

    /**
     * Enregistre la seule section « appearance » : le serveur fusionne les clés
     * de premier niveau, et renvoyer toutes les préférences (copie peut-être
     * périmée) écrasait consentements et notifications changés ailleurs.
     */
    const saveAppearance = async (currentPreferences: Record<string, unknown>, nextAppearance: Record<string, unknown>) => {
        if (profileData) {
            void mutateProfile({ ...profileData, preferences: { ...currentPreferences, appearance: nextAppearance } }, false);
        }
        try {
            await fetch("/api/user/profile", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ preferences: { appearance: nextAppearance } }),
            });
            void mutateProfile();
        } catch {
            // La préférence locale reste appliquée si l'enregistrement échoue.
        }
    };

    /** Thème choisi depuis la barre du haut : appliqué, mémorisé et enregistré sur le profil. */
    const setThemePreference = async (theme: ThemeValue) => {
        persistTheme(theme);
        const currentPreferences =
            profileData?.preferences && typeof profileData.preferences === "object"
                ? profileData.preferences
                : {};
        const currentAppearance =
            currentPreferences.appearance && typeof currentPreferences.appearance === "object"
                ? currentPreferences.appearance
                : {};
        await saveAppearance(currentPreferences, { ...currentAppearance, theme });
    };

    useEffect(() => {
        const savedDensity = localStorage.getItem("edupilot-density");
        if (savedDensity === "dense" || savedDensity === "comfort") {
            setDensity(savedDensity as "comfort" | "dense");
        }

        const savedFocus = localStorage.getItem("edupilot-focus-mode");
        if (savedFocus !== null) {
            setIsFocusMode(savedFocus === "true");
        }
    }, []);

    useEffect(() => {
        if (hasLoadedPreferencesRef.current) return;
        if (profileData === undefined) return;
        const appearance =
            profileData?.preferences?.appearance &&
            typeof profileData.preferences.appearance === "object"
                ? profileData.preferences.appearance
                : null;
        if (!appearance) {
            hasLoadedPreferencesRef.current = true;
            return;
        }

        // Le thème du profil suit le compte d'un appareil à l'autre : appliqué et
        // mémorisé pour que le script de démarrage le reprenne au prochain chargement.
        const serverTheme = (appearance as Record<string, unknown>).theme;
        if (isThemeValue(serverTheme) && serverTheme !== readStoredTheme()) {
            persistTheme(serverTheme);
        }

        const savedDensity = localStorage.getItem("edupilot-density");
        const savedFocus = localStorage.getItem("edupilot-focus-mode");

        if (!savedDensity && (appearance.density === "comfort" || appearance.density === "dense")) {
            localStorage.setItem("edupilot-density", appearance.density);
        }

        if (!savedFocus && typeof appearance.focusMode === "boolean") {
            localStorage.setItem("edupilot-focus-mode", String(appearance.focusMode));
        }

        hasLoadedPreferencesRef.current = true;
    }, [profileData]);

    const toggle = () => {
        setIsOpen((prev) => {
            const next = !prev;
            localStorage.setItem("edupilot-sidebar", String(next));
            return next;
        });
    };

    const toggleFocusMode = () => {
        setIsFocusMode((prev) => {
            const next = !prev;
            void persistAppearancePreferences(density, next);
            return next;
        });
    };

    const setDensityMode = (next: "comfort" | "dense") => {
        setDensity(next);
        setIsFocusMode(false);
        void persistAppearancePreferences(next, false);
    };

    const contextValue = useMemo(
        () => ({
            isOpen,
            toggle,
            setIsOpen,
            isMobileOpen,
            setIsMobileOpen,
            density,
            setDensity: setDensityMode,
            isFocusMode,
            toggleFocusMode,
            setThemePreference,
        }),
        [isOpen, isMobileOpen, density, isFocusMode, profileData]
    );

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "f") {
                event.preventDefault();
                setIsFocusMode((prev) => {
                    const next = !prev;
                    void persistAppearancePreferences(density, next);
                    return next;
                });
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [density]);

    useEffect(() => {
        setIsMobileOpen(false);
        // Accessibilité : au changement de route (hors montage initial), ramener
        // le focus sur le contenu principal pour que les lecteurs d'écran
        // annoncent la nouvelle page. preventScroll évite tout saut visuel.
        if (isFirstRouteRef.current) {
            isFirstRouteRef.current = false;
            return;
        }
        // Seul <main> défile (coque fixe) : Next ne remet à zéro que la fenêtre,
        // on ramène donc le contenu en haut à chaque nouvelle page.
        if (mainRef.current) mainRef.current.scrollTop = 0;
        mainRef.current?.focus({ preventScroll: true });
    }, [pathname]);

    return (
        <SidebarContext.Provider value={contextValue}>
            {/* OFF-01 : envoi des saisies gardées hors ligne au retour du réseau */}
            <OfflineOutboxSync />
            <div
                className={cn(
                    // Coque d'application : l'écran ne défile pas, seul <main> défile.
                    // Barre latérale et barre du haut restent donc toujours en place.
                    "relative isolate flex h-[calc(100dvh-var(--consent-banner-h,0px)-var(--mobile-nav-h,0px))] w-full overflow-hidden text-foreground bg-background print:h-auto print:overflow-visible",
                    density === "dense" ? "ui-density-dense" : "ui-density-comfort",
                    isFocusMode && "ui-focus-mode"
                )}
            >
                {!isFocusMode && <div className="contents print:hidden">{sidebar}</div>}
                <div
                    className={cn(
                        "flex-1 flex flex-col h-[calc(100dvh-var(--consent-banner-h,0px)-var(--mobile-nav-h,0px))] min-w-0 w-full transition-[margin-left] duration-200 relative bg-muted/10 print:ml-0 print:h-auto print:bg-white",
                        !isFocusMode && (isOpen ? "md:ml-[220px]" : "md:ml-[72px]"),
                        isFocusMode && "md:ml-0"
                    )}
                >
                    {!isFocusMode && <div className="contents print:hidden">{header}</div>}
                        {isFocusMode && (
                            <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[9999]">
                                <button
                                    onClick={toggleFocusMode}
                                    className="flex items-center gap-2 bg-card/80 hover:bg-card border border-border/50 text-foreground px-4 py-2 rounded-full backdrop-blur-md text-xs font-bold transition-all hover:scale-105 group"
                                >
                                    <Minimize2 className="w-4 h-4 text-muted-foreground group-hover:text-foreground transition-colors" />
                                    Quitter le mode focus
                                </button>
                            </div>
                        )}
                        <main
                            ref={mainRef}
                            id="main-content"
                            role="main"
                            // tabIndex 0 : zone défilante atteignable au clavier, même
                            // sur une page sans lien ni bouton (axe
                            // scrollable-region-focusable, /dashboard/orientation/me)
                            tabIndex={0}
                            aria-label="Contenu principal"
                            className={cn(
                                "dashboard-motion flex-1 overflow-y-auto w-full custom-scrollbar focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-500)] print:overflow-visible print:p-0",
                                density === "dense" ? "p-3 md:p-4" : "p-4 md:p-6"
                            )}
                        >
                            <OfflineSessionSync />
                            <OfflineDataBanner />
                            <ModuleGuard>
                                <SchoolScopedContent>{children}</SchoolScopedContent>
                            </ModuleGuard>
                        </main>
                </div>
                <div className="contents print:hidden">
                    <OnboardingChecklist />
                </div>
            </div>
        </SidebarContext.Provider>
    );
}
