"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import useSWR from "swr";

import { Avatar, Icon, Logo, type IconName } from "@/components/edu";
import {
    SIDEBAR_COLLAPSED_WIDTH,
    SIDEBAR_EXPANDED_WIDTH,
    useSidebar,
} from "@/components/dashboard/DashboardLayoutClient";
import { useSchool } from "@/components/providers/school-provider";
import { cn } from "@/lib/utils";
import { fetcher } from "@/lib/fetcher";
import { ROLE_LABELS, isActiveLink, visibleNavGroups, type NavCounts } from "./role-nav";

export function EduSidebar() {
    const pathname = usePathname() || "/dashboard";
    const { data: session } = useSession();
    const { isOpen: desktopOpen, setIsOpen, isMobileOpen, setIsMobileOpen } = useSidebar();
    // Tiroir mobile toujours déployé : replié (rail de 72 px), il masquait les
    // libellés et le choix de l'établissement sur téléphone
    const isOpen = desktopOpen || isMobileOpen;
    const role = session?.user?.role ?? "STAFF";
    const assigned = session?.user?.roles;
    const schoolCtx = useSchool();
    const offeredLevels = schoolCtx.offeredLevels;
    const enabledModules = schoolCtx.enabledModules;
    const groups = React.useMemo(
        () => visibleNavGroups(role, offeredLevels, enabledModules, assigned, {
            activeSchoolId: schoolCtx.schoolId,
            schoolIdsByRole: session?.user?.schoolIdsByRole,
        }),
        [role, assigned, offeredLevels, enabledModules, schoolCtx.schoolId, session?.user?.schoolIdsByRole]
    );

    // La console de la plateforme n'a pas de compteurs d'école : la route est
    // refusée au SUPER_ADMIN par le périmètre SEC-04.
    const { data: counts } = useSWR<NavCounts>(
        session?.user && role !== "SUPER_ADMIN" ? `/api/dashboard/nav-counts?role=${role}` : null,
        fetcher,
        { revalidateOnFocus: false, dedupingInterval: 60000, shouldRetryOnError: false }
    );

    const sidebarWidth = isOpen ? SIDEBAR_EXPANDED_WIDTH : SIDEBAR_COLLAPSED_WIDTH;

    // Changement d'établissement : personnel rattaché à plusieurs écoles (réseau,
    // enseignant multi-écoles, direction avec annexes). Il n'existait que dans
    // Analyses ; les familles naviguent par enfant, sans école active à choisir.
    const switchableSchools =
        // Type b (SEC-04 tranche B) : pas de sélecteur d'école pour l'opérateur, qui n'en a aucune
        role !== "PARENT" && role !== "STUDENT" && role !== "SUPER_ADMIN" ? schoolCtx.accessibleSchools.filter((s) => s.isActive) : [];
    const canSwitchSchool = switchableSchools.length > 1;

    // Le voile se ferme au clic ; le menu mobile doit aussi se fermer au clavier.
    React.useEffect(() => {
        if (!isMobileOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") setIsMobileOpen(false);
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [isMobileOpen, setIsMobileOpen]);

    return (
        <>
            <div
                aria-hidden={!isMobileOpen}
                onClick={() => setIsMobileOpen(false)}
                className="fixed inset-0 z-30 bg-[var(--eduflow-overlay)] backdrop-blur-sm md:hidden"
                style={{
                    opacity: isMobileOpen ? 1 : 0,
                    pointerEvents: isMobileOpen ? "auto" : "none",
                    transition: "opacity 200ms cubic-bezier(0.16, 1, 0.3, 1)",
                }}
            />

            <aside
                aria-label="Menu latéral"
                className={cn(
                    "eduflow-scope fixed left-0 top-0 z-40 flex h-[calc(100vh-var(--consent-banner-h,0px))] flex-col gap-1 border-r transition-[width,padding,transform] duration-300",
                    // Façon Google Classroom : liens collés au bord gauche,
                    // élément actif en pastille arrondie à droite.
                    isOpen ? "py-4 pl-0 pr-3" : "items-center px-0 py-3",
                    isMobileOpen ? "translate-x-0" : "-translate-x-[110%]",
                    "md:translate-x-0"
                )}
                style={{
                    width: sidebarWidth,
                    background: "var(--eduflow-surface-card)",
                    borderColor: "var(--eduflow-border-subtle)",
                    color: "var(--eduflow-text-primary)",
                    fontFamily: "var(--eduflow-font-body)",
                }}
            >
                <Link
                    href="/dashboard"
                    className={cn(
                        "flex items-center pb-4 pt-1",
                        isOpen ? "gap-2.5 px-5" : "justify-center px-0"
                    )}
                    onClick={() => setIsMobileOpen(false)}
                    title="EduPilot"
                >
                    <Logo size={28} />
                    {isOpen ? (
                        <div>
                            <div
                                className="eduflow-display"
                                style={{ fontSize: 16, fontWeight: 700, letterSpacing: "-0.02em" }}
                            >
                                EduPilot
                            </div>
                            <div style={{ fontSize: 12, color: "var(--eduflow-text-tertiary)", marginTop: -1 }}>
                                {ROLE_LABELS[role] ?? role}
                            </div>
                        </div>
                    ) : null}
                </Link>

                <nav
                    aria-label="Navigation principale"
                    className="flex flex-col gap-0.5 overflow-y-auto"
                >
                    {groups.map((group, gi) => (
                        <div key={group.title ?? `group-${gi}`} className="flex flex-col gap-0.5">
                            {!isOpen && gi > 0 ? (
                                <div aria-hidden="true" className="mx-auto my-2 h-px w-8 bg-[var(--eduflow-border-subtle)]" />
                            ) : null}
                            {group.title && isOpen ? (
                                <div
                                    className="px-5 pb-1 pt-4"
                                    style={{
                                        fontSize: 12,
                                        fontWeight: 600,
                                        color: "var(--eduflow-text-tertiary)",
                                    }}
                                >
                                    {group.title}
                                </div>
                            ) : null}
                            {group.links.map((link) => (
                                <SidebarLink
                                    key={link.href + link.label}
                                    href={link.href}
                                    icon={link.icon}
                                    label={link.label}
                                    count={link.countKey ? counts?.[link.countKey] : undefined}
                                    active={isActiveLink(pathname, link)}
                                    collapsed={!isOpen}
                                    onNavigate={() => setIsMobileOpen(false)}
                                />
                            ))}
                        </div>
                    ))}
                </nav>

                <div className="flex-1" />

                <div
                    className={cn(
                        "mt-2 flex items-center border-t pt-3",
                        isOpen ? "gap-2.5 pl-5" : "justify-center"
                    )}
                    style={{ borderColor: "var(--eduflow-border-subtle)" }}
                >
                    {canSwitchSchool && !isOpen ? (
                        // Barre repliée (défaut) : l'école active reste changeable en deux gestes
                        <button
                            type="button"
                            onClick={() => setIsOpen(true)}
                            aria-label={`Changer d'établissement (école active : ${schoolCtx.schoolName ?? "inconnue"})`}
                            title="Changer d'établissement"
                            className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-500)]"
                        >
                            <Avatar name={schoolCtx?.schoolName ?? "École"} size="sm" />
                        </button>
                    ) : (
                        <Avatar name={schoolCtx?.schoolName ?? "École"} size="sm" />
                    )}
                    {isOpen ? (
                        <div className="min-w-0 flex-1">
                            {canSwitchSchool ? (
                                <select
                                    aria-label="Établissement actif"
                                    value={schoolCtx.schoolId ?? ""}
                                    disabled={schoolCtx.isSwitchingSchool}
                                    onChange={(e) => void schoolCtx.setActiveSchoolId(e.target.value)}
                                    className="w-full truncate rounded-md border bg-transparent py-0.5 pr-1"
                                    style={{
                                        fontSize: 12,
                                        fontWeight: 600,
                                        color: "var(--eduflow-text-primary)",
                                        borderColor: "var(--eduflow-border-subtle)",
                                    }}
                                >
                                    {switchableSchools.map((school) => (
                                        <option key={school.id} value={school.id}>
                                            {school.name}
                                        </option>
                                    ))}
                                </select>
                            ) : (
                                <div
                                    className="truncate"
                                    style={{
                                        fontSize: 12,
                                        fontWeight: 600,
                                        color: "var(--eduflow-text-primary)",
                                    }}
                                >
                                    {schoolCtx?.schoolName ?? "Établissement"}
                                </div>
                            )}
                            <div style={{ fontSize: 12, color: "var(--eduflow-text-tertiary)" }}>
                                {schoolCtx?.currentPeriodName
                                    ? `${schoolCtx.currentPeriodName}`
                                    : "Année en cours"}
                            </div>
                        </div>
                    ) : null}
                </div>
            </aside>
        </>
    );
}

interface SidebarLinkProps {
    href: string;
    icon: IconName;
    label: string;
    count?: number | null;
    active?: boolean;
    collapsed?: boolean;
    onNavigate?: () => void;
}

function SidebarLink({
    href,
    icon,
    label,
    count,
    active,
    collapsed,
    onNavigate,
}: SidebarLinkProps) {
    return (
        <Link
            href={href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            title={collapsed ? label : undefined}
            aria-label={collapsed ? (count ? `${label} (${count})` : label) : undefined}
            className={cn(
                "sidebar-link flex items-center text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[var(--brand-500)]",
                collapsed ? "mx-auto h-12 w-12 justify-center rounded-full px-0" : "h-11 gap-3.5 rounded-r-full pl-5 pr-3",
                active
                    ? "bg-[var(--brand-50)] text-[var(--brand-700)] dark:bg-[rgba(59,130,246,0.16)] dark:text-[#93C5FD]"
                    : "text-[var(--eduflow-text-primary)] [@media(hover:hover)]:hover:bg-[var(--eduflow-surface-sunken)]"
            )}
            style={{
                fontSize: 14,
                fontWeight: active ? 600 : 500,
                textDecoration: "none",
            }}
        >
            <Icon name={icon} size={20} color={active ? "var(--brand-700)" : "var(--eduflow-text-secondary)"} />
            {!collapsed ? <span className="flex-1 truncate">{label}</span> : null}
            {!collapsed && count != null && count > 0 ? (
                <span
                    className="eduflow-tabular"
                    style={{
                        fontSize: 12,
                        fontWeight: 600,
                        padding: "1px 7px",
                        borderRadius: "var(--eduflow-radius-full)",
                        background: active ? "var(--brand-100)" : "var(--eduflow-neutral-200)",
                        color: active ? "var(--brand-700)" : "var(--eduflow-text-secondary)",
                    }}
                >
                    {count > 999 ? `${Math.round(count / 100) / 10}k` : count}
                </span>
            ) : null}
        </Link>
    );
}
