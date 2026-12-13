import { beforeEach, describe, expect, it, vi } from "vitest";

const { windowAddMock, enabledRef } = vi.hoisted(() => ({ windowAddMock: vi.fn(), enabledRef: { value: true } }));

vi.mock("@/lib/shared-state/pg", async () => {
  const { StoreCircuit } = await import("@/lib/shared-state/circuit");
  return {
    counterDelete: vi.fn(),
    counterRelease: vi.fn(),
    sharedStoreEnabled: () => enabledRef.value,
    storeCircuit: new StoreCircuit({}),
    windowAdd: windowAddMock,
  };
});

import { RateLimitStoreUnavailableError, checkRateLimitKey, checkRateLimitKeyStrict } from "@/lib/rate-limit";

const CONFIG = { maxAttempts: 2, windowMs: 60_000 };

/**
 * F3 — le chemin « envoi d'un code » refuse quand le magasin partagé des
 * compteurs est indisponible, au lieu de se replier sur un compteur local par
 * processus (qui multiplierait les plafonds par le nombre d'instances).
 */
describe("checkRateLimitKeyStrict", () => {
  beforeEach(() => {
    enabledRef.value = true;
    windowAddMock.mockReset();
  });

  it("magasin disponible : compte comme le limiteur normal", async () => {
    windowAddMock.mockResolvedValueOnce({ count: 1, ttlMs: 60_000 }).mockResolvedValueOnce({ count: 3, ttlMs: 60_000 });
    expect((await checkRateLimitKeyStrict("rl:strict:a", CONFIG)).success).toBe(true);
    expect((await checkRateLimitKeyStrict("rl:strict:a", CONFIG)).success).toBe(false);
  });

  it("magasin en panne : lève une erreur, sans repli mémoire", async () => {
    windowAddMock.mockRejectedValue(new Error("connexion perdue"));
    await expect(checkRateLimitKeyStrict("rl:strict:b", CONFIG)).rejects.toBeInstanceOf(RateLimitStoreUnavailableError);
    // Circuit ouvert : l'appel suivant refuse aussi, sans même interroger la base
    windowAddMock.mockClear();
    await expect(checkRateLimitKeyStrict("rl:strict:c", CONFIG)).rejects.toBeInstanceOf(RateLimitStoreUnavailableError);
    expect(windowAddMock).not.toHaveBeenCalled();
  });

  it("le limiteur normal, lui, se replie en mémoire (comportement inchangé)", async () => {
    windowAddMock.mockRejectedValue(new Error("connexion perdue"));
    expect((await checkRateLimitKey("rl:normal:d", CONFIG)).success).toBe(true);
  });

  it("sans magasin partagé configuré (tests unitaires) : compteur mémoire", async () => {
    enabledRef.value = false;
    expect((await checkRateLimitKeyStrict("rl:strict:e", CONFIG)).success).toBe(true);
    expect((await checkRateLimitKeyStrict("rl:strict:e", CONFIG)).success).toBe(true);
    expect((await checkRateLimitKeyStrict("rl:strict:e", CONFIG)).success).toBe(false);
  });
});
