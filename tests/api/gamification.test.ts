import { describe, it, expect, vi, beforeEach } from "vitest";
import { auth } from "@/lib/auth";
import { FIXTURES, makeRequest, makeSession } from "./test-helpers";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/gamification/service", () => ({
  gamificationService: {
    getUserAchievements: vi.fn(),
    getLeaderboard: vi.fn(),
  },
}));
vi.mock("@/lib/api/cache-helpers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api/cache-helpers")>();
  return {
    ...actual,
    withCache: vi.fn(async (handler: () => unknown) => await handler()),
    generateCacheKey: vi.fn(() => "cache-key"),
    cacheScope: (s: { user: { id: string; schoolId?: string | null } }) => `${s.user.id}:${s.user.schoolId ?? "sans-ecole"}`,
  };
});
vi.mock("@/lib/api/cache-http", () => ({
  withHttpCache: vi.fn((response: unknown) => response),
}));
vi.mock("@/lib/utils/logger", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/utils/logger")>();
  return { ...actual, logger: { ...actual.logger, error: vi.fn(), warn: vi.fn(), info: vi.fn() } };
});

import { gamificationService } from "@/lib/gamification/service";
import { GET as GET_ACHIEVEMENTS } from "@/app/api/gamification/achievements/route";
import { GET as GET_LEADERBOARD } from "@/app/api/gamification/leaderboard/route";

const achievements = [
  { id: "a1", code: "FIRST_GRADE", name: "Première note", unlockedAt: new Date("2026-01-01") },
];

describe("GET /api/gamification/achievements", () => {
  beforeEach(() => vi.clearAllMocks());

  it("refuse une requête sans session (401)", async () => {
    vi.mocked(auth).mockResolvedValue(null);
    const res = await GET_ACHIEVEMENTS(makeRequest("http://localhost/api/gamification/achievements"));
    expect(res.status).toBe(401);
  });

  it("renvoie les succès de la personne connectée", async () => {
    const session = makeSession("STUDENT", { schoolId: FIXTURES.schoolA });
    vi.mocked(auth).mockResolvedValue(session);
    vi.mocked(gamificationService.getUserAchievements).mockResolvedValue(achievements as never);

    const res = await GET_ACHIEVEMENTS(makeRequest("http://localhost/api/gamification/achievements"));

    expect(res.status).toBe(200);
    expect(await res.json()).toHaveLength(1);
    expect(gamificationService.getUserAchievements).toHaveBeenCalledWith(session.user.id);
  });

  it("répond 500 sans fuite quand le service échoue", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("STUDENT", { schoolId: FIXTURES.schoolA }));
    vi.mocked(gamificationService.getUserAchievements).mockRejectedValue(new Error("db down"));

    const res = await GET_ACHIEVEMENTS(makeRequest("http://localhost/api/gamification/achievements"));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Impossible de charger les succès" });
  });
});

describe("GET /api/gamification/leaderboard", () => {
  beforeEach(() => vi.clearAllMocks());

  it("refuse une requête sans session (401)", async () => {
    vi.mocked(auth).mockResolvedValue(null);
    const res = await GET_LEADERBOARD(makeRequest("http://localhost/api/gamification/leaderboard"));
    expect(res.status).toBe(401);
  });

  it("refuse un compte sans établissement (403)", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("STUDENT", { schoolId: null }));
    const res = await GET_LEADERBOARD(makeRequest("http://localhost/api/gamification/leaderboard"));
    expect(res.status).toBe(403);
  });

  it("renvoie le classement de l'école active", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("STUDENT", { schoolId: FIXTURES.schoolA }));
    vi.mocked(gamificationService.getLeaderboard).mockResolvedValue([{ userId: "u1", points: 120 }] as never);

    const res = await GET_LEADERBOARD(makeRequest("http://localhost/api/gamification/leaderboard"));

    expect(res.status).toBe(200);
    expect(await res.json()).toHaveLength(1);
    expect(gamificationService.getLeaderboard).toHaveBeenCalledWith(FIXTURES.schoolA);
  });

  it("répond 500 sans fuite quand le service échoue", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("STUDENT", { schoolId: FIXTURES.schoolA }));
    vi.mocked(gamificationService.getLeaderboard).mockRejectedValue(new Error("db down"));

    const res = await GET_LEADERBOARD(makeRequest("http://localhost/api/gamification/leaderboard"));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Impossible de charger le classement" });
  });
});
