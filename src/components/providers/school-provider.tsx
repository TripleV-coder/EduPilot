"use client";

import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import useSWR, { useSWRConfig } from "swr";
import { fetcher } from "@/lib/fetcher";
import type { AcademicYear, Period } from "@/lib/types";

interface AccessibleSchool {
    id: string;
    name: string;
    code: string;
    city?: string | null;
    isActive: boolean;
}

interface SchoolContextData {
    /** École à laquelle se rapportent ces données (renvoyée par /api/schools/context). */
    activeSchoolId?: string | null;
    schools: AccessibleSchool[];
    /** Modules actifs de l'école active (Lot 6) ; absent = rien n'est masqué. */
    enabledModules?: string[];
    offeredLevels?: string[];
    schoolName?: string | null;
    /** Années de l'école active, lisibles par tous les rôles. */
    academicYears?: Array<Pick<AcademicYear, "id" | "name" | "isCurrent">>;
}

interface SchoolContextType {
    schoolId: string | null;
    academicYearId: string | null;
    periodId: string | null;
    setAcademicYearId: (id: string | null) => void;
    setPeriodId: (id: string | null) => void;
    setActiveSchoolId: (id: string | null) => Promise<void>;
    schoolName: string | null;
    currentPeriodName: string | null;
    accessibleSchools: AccessibleSchool[];
    /** Cycles offerts par l'école active (PRIMARY/SECONDARY_COLLEGE/SECONDARY_LYCEE). */
    offeredLevels: string[];
    /** Modules activés par l'école (Lot 6) ; liste vide tant qu'ils sont inconnus. */
    enabledModules: string[];
    isLoading: boolean;
    isSwitchingSchool: boolean;
    error: unknown;
    isOffline: boolean;
}

const SchoolContext = createContext<SchoolContextType | undefined>(undefined);

// Helper to get/set cookies for fallback
const getCookie = (name: string): string | null => {
    if (typeof document === 'undefined') return null;
    const value = `; ${document.cookie}`;
    const parts = value.split(`; ${name}=`);
    if (parts.length === 2) return parts.pop()?.split(';').shift() || null;
    return null;
};

const setCookie = (name: string, value: string) => {
    if (typeof document === 'undefined') return;
    document.cookie = `${name}=${value}; path=/; max-age=31536000; SameSite=Lax`;
};

const clearCookie = (name: string) => {
    if (typeof document === "undefined") return;
    document.cookie = `${name}=; path=/; max-age=0; SameSite=Lax`;
};

export function SchoolProvider({
    children,
    initialYearId = null,
    initialPeriodId = null,
}: {
    children: React.ReactNode;
    /** Cookies d'année et de période lus par le serveur : même valeur au rendu serveur et à l'hydratation (#418). */
    initialYearId?: string | null;
    initialPeriodId?: string | null;
}) {
    const router = useRouter();
    const { data: session, status, update } = useSession();
    const { mutate: mutateAll } = useSWRConfig();
    
    // Level 1: Hydrate from Cookies/LocalStorage for instant UI
    // Valeurs du serveur d'abord ; document.cookie seulement s'il n'en a pas transmis (navigation cliente)
    const [academicYearId, setAcademicYearId] = useState<string | null>(() => initialYearId ?? (typeof document === "undefined" ? null : getCookie('edupilot_year_id')));
    const [periodId, setPeriodId] = useState<string | null>(() => initialPeriodId ?? (typeof document === "undefined" ? null : getCookie('edupilot_period_id')));
    const [isOffline, setIsOffline] = useState(false);
    const [isSwitchingSchool, setIsSwitchingSchool] = useState(false);
    const previousSchoolIdRef = useRef<string | null | undefined>(undefined);

    // Opérateur de la plateforme : jamais d'école (SEC-04 tranche B)
    const isGlobalMode = session?.user?.role === "SUPER_ADMIN";

    // L'école active fait partie de la clé : après un changement d'école, le
    // contexte (nom, modules, années) est rechargé au lieu de rester en cache.
    // Session confinée (mot de passe provisoire à changer, 2FA en attente) : le
    // proxy refuse toute API métier (403) — inutile de demander le contexte.
    const sessionConfined =
        session?.user?.mustChangePassword === true ||
        (session?.user?.isTwoFactorEnabled === true && session.user.isTwoFactorAuthenticated !== true);
    const { data: schoolContextData, error: contextError } = useSWR<SchoolContextData>(
        session?.user && !sessionConfined ? `/api/schools/context?schoolId=${session.user.schoolId ?? ""}` : null,
        fetcher,
        {
            revalidateOnFocus: false,
        }
    );

    const accessibleSchools: AccessibleSchool[] = Array.isArray(schoolContextData?.schools)
        ? schoolContextData.schools
        : [];

    // Reset school-specific contexts when entering Global Mode
    useEffect(() => {
        if (isGlobalMode) {
            // For Super Admin in Global Mode, we don't want a school-specific year/period by default
            // unless they specifically select one. 
            // However, we shouldn't force reset if they already have one selected.
            // But we SHOULD ensure that if the academicYearId belongs to a school they are not part of, 
            // it doesn't cause issues.
        }
    }, [isGlobalMode]);

    useEffect(() => {
        const currentSchoolId = session?.user?.schoolId;

        if (previousSchoolIdRef.current === undefined) {
            previousSchoolIdRef.current = currentSchoolId;
            return;
        }

        if (previousSchoolIdRef.current !== currentSchoolId) {
            setAcademicYearId(null);
            setPeriodId(null);
            clearCookie("edupilot_year_id");
            clearCookie("edupilot_period_id");
            previousSchoolIdRef.current = currentSchoolId;
        }
    }, [session?.user?.schoolId]);

    // Années : la vue réseau du super-admin lit toutes les années ; les autres
    // rôles lisent celles de leur école dans le contexte (les routes
    // d'administration leur répondaient 403 : aucune année, aucune période).
    const { error: yearsError } = useSWR<AcademicYear[]>(
        isGlobalMode ? `/api/academic-years` : null,
        fetcher
    );
    // Uniquement les années de l'école ACTIVE (audit R-CA-05) : pendant un
    // changement d'école, les données encore en cache sont celles de l'école
    // précédente ; les lire réimposait son année courante à la nouvelle école.
    const schoolYears =
        isGlobalMode || !schoolContextData || (schoolContextData.activeSchoolId ?? null) !== (session?.user?.schoolId ?? null)
            ? null
            : schoolContextData.academicYears;

    useEffect(() => {
        // Pendant un changement d'école, les données encore en cache sont celles
        // de l'école quittée : aucune année n'est choisie avant la fin (R-CA-05).
        if (!schoolYears || isSwitchingSchool) return;
        // Année mémorisée d'une autre école ou supprimée : on revient à l'année courante.
        if (academicYearId && schoolYears.some((y) => y.id === academicYearId)) return;
        const current = schoolYears.find((y) => y.isCurrent);
        const targetId = current?.id || schoolYears[0]?.id || null;
        setAcademicYearId(targetId);
        setPeriodId(null);
        if (targetId) setCookie("edupilot_year_id", targetId);
        else clearCookie("edupilot_year_id");
        clearCookie("edupilot_period_id");
    }, [schoolYears, academicYearId, isSwitchingSchool]);

    // Fetch periods for the selected academic year
    const { data: periods, error: periodsError } = useSWR<Period[]>(
        academicYearId ? `/api/periods?academicYearId=${academicYearId}` : null,
        fetcher,
        {
            onSuccess: (data) => {
                if (data && Array.isArray(data) && !periodId) {
                    const targetId = data[0]?.id || null;
                    if (targetId) {
                        setPeriodId(targetId);
                        setCookie('edupilot_period_id', targetId);
                    }
                }
            }
        }
    );

    // Persist changes to cookies
    useEffect(() => {
        if (academicYearId) setCookie('edupilot_year_id', academicYearId);
        if (periodId) setCookie('edupilot_period_id', periodId);
    }, [academicYearId, periodId]);

    // Level 3: Error & Offline Detection
    useEffect(() => {
        const handleOnline = () => setIsOffline(false);
        const handleOffline = () => setIsOffline(true);
        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);
        return () => {
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
        };
    }, []);

    const currentPeriod = Array.isArray(periods) ? periods.find(p => p.id === periodId) : null;

    const setActiveSchoolId = async (id: string | null) => {
        if (!session?.user) return;
        // Opérateur de la plateforme : pas de changement d'école (SEC-04 tranche B)
        if (session.user.role === "SUPER_ADMIN" || !id) return;
        if ((session.user.schoolId || null) === id) return;

        setIsSwitchingSchool(true);
        try {
            setAcademicYearId(null);
            setPeriodId(null);
            clearCookie("edupilot_year_id");
            clearCookie("edupilot_period_id");
            await update({ schoolId: id });
            // Les clés SWR (« /api/classes »…) ne contiennent pas l'école : sans
            // ce vidage, l'écran gardait les données de l'école précédente. Tout
            // est oublié puis rechargé avec la nouvelle session.
            await mutateAll(() => true, undefined, { revalidate: true });
            router.refresh();
        } finally {
            setIsSwitchingSchool(false);
        }
    };

    const value = {
        schoolId: session?.user?.schoolId || null,
        academicYearId: isGlobalMode ? null : academicYearId,
        periodId: isGlobalMode ? null : periodId,
        setAcademicYearId,
        setPeriodId,
        setActiveSchoolId,
        schoolName: isGlobalMode ? "Console Globale" : (schoolContextData?.schoolName || "Établissement"),
        currentPeriodName: isGlobalMode ? null : (currentPeriod?.name || null),
        accessibleSchools,
        // Lus dans /api/schools/context, la seule route que tous les rôles appellent.
        offeredLevels: schoolContextData?.offeredLevels ?? [],
        enabledModules: schoolContextData?.enabledModules ?? [],
        isLoading: status === "loading",
        isSwitchingSchool,
        error: contextError || yearsError || periodsError,
        isOffline,
    };

    // Global Fallback UI for critical failure
    if (status === "authenticated" && !isGlobalMode && !session?.user?.schoolId) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-background p-6">
                <div className="max-w-md w-full text-center space-y-6 zoom-in">
                    <div className="w-20 h-20 bg-destructive/10 text-destructive rounded-full flex items-center justify-center mx-auto">
                        <svg className="w-10 h-10" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                        </svg>
                    </div>
                    <div className="space-y-2">
                        <h1 className="text-2xl font-bold tracking-tight">Initialisation requise</h1>
                        <p className="text-muted-foreground text-sm">
                            Votre compte n&apos;est actuellement lié à aucun établissement actif. Veuillez contacter votre administrateur.
                        </p>
                    </div>
                    <button 
                        onClick={() => window.location.reload()}
                        className="w-full h-12 bg-primary text-white rounded-xl font-bold hover:shadow-lg transition-all"
                    >
                        Réessayer la connexion
                    </button>
                </div>
            </div>
        );
    }

    return (
        <SchoolContext.Provider value={value}>
            {isOffline && (
                // OFF-02 : aucune donnée scolaire n'est mise en cache (MS-03) ; seuls
                // l'appel et une nouvelle grille de notes sont gardés sur l'appareil (OFF-01)
                <div role="status" className="fixed top-0 left-0 right-0 z-[9999] bg-orange-600 text-white text-xs font-bold py-1 text-center">
                    Hors connexion &middot; l&apos;appel et les nouvelles notes sont gardés sur cet appareil
                </div>
            )}
            {children}
        </SchoolContext.Provider>
    );
}

/**
 * Module actif dans l'établissement courant ? Vrai tant que la liste est
 * inconnue (chargement) ou hors fournisseur : on ne masque rien par défaut.
 * Sert à ne pas afficher — ni interroger — un bloc d'un module éteint (l'API
 * répondrait 403).
 */
export function useModuleEnabled(moduleId: string): boolean {
    const context = useContext(SchoolContext);
    const modules = context?.enabledModules ?? [];
    return modules.length === 0 || modules.includes(moduleId);
}

export function useSchool() {
    const context = useContext(SchoolContext);
    if (context === undefined) {
        throw new Error("useSchool must be used within a SchoolProvider");
    }
    return context;
}
