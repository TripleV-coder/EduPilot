import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { rowRef, sendWhatsAppMock, queueSmsMock, loggerInfo } = vi.hoisted(() => ({
  rowRef: { current: null as Record<string, unknown> | null },
  sendWhatsAppMock: vi.fn(),
  queueSmsMock: vi.fn(),
  loggerInfo: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  default: {
    loginCode: { findUnique: vi.fn(async () => rowRef.current) },
    communicationLog: { create: vi.fn(async () => ({ id: "log-1" })), update: vi.fn() },
  },
}));
vi.mock("@/lib/jobs/queue", () => ({ PermanentJobError: class PermanentJobError extends Error {} }));
vi.mock("@/lib/notifications/sms-service", () => ({ isSmsProviderConfigured: () => false, queueSMS: queueSmsMock }));
vi.mock("@/lib/notifications/whatsapp-service", () => ({
  whatsAppConfig: () => ({ configured: false }),
  sendWhatsAppText: sendWhatsAppMock,
}));
vi.mock("@/lib/utils/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: loggerInfo } }));
vi.mock("@/lib/rate-limit", () => ({}));
vi.mock("@/lib/services/notification.service", () => ({ createNotifications: vi.fn() }));
vi.mock("@/lib/schools/school-parameters-store", () => ({ getSchoolParameters: vi.fn() }));

import { deliverLoginCode } from "@/lib/auth/phone-login-delivery";
import { sealCode } from "@/lib/auth/phone-login";

/**
 * F2 — sans canal d'envoi, le code n'est écrit dans la console QU'en
 * développement (NODE_ENV=development) ; jamais en production ni en test.
 */
describe("écriture du code dans la console (F2)", () => {
  beforeEach(() => {
    vi.stubEnv("NEXTAUTH_SECRET", "unit-test-secret-at-least-32-characters-long");
    loggerInfo.mockClear();
    rowRef.current = {
      id: "code-1",
      userId: "user-1",
      schoolId: "school-1",
      phoneDigits: "2290197000000",
      purpose: "LOGIN",
      consumedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      codeSealed: sealCode("654321"),
    };
  });
  afterEach(() => vi.unstubAllEnvs());

  it("développement : le code est écrit en console, aucun envoi réel", async () => {
    vi.stubEnv("NODE_ENV", "development");
    await deliverLoginCode("code-1");
    expect(loggerInfo).toHaveBeenCalledWith(expect.stringContaining("654321"), expect.anything());
    expect(sendWhatsAppMock).not.toHaveBeenCalled();
    expect(queueSmsMock).not.toHaveBeenCalled();
  });

  it.each(["production", "test"])("%s : le code n'est écrit nulle part et la tâche échoue définitivement", async (env) => {
    vi.stubEnv("NODE_ENV", env);
    await expect(deliverLoginCode("code-1")).rejects.toThrow(/Aucun canal d'envoi/);
    for (const call of loggerInfo.mock.calls) expect(JSON.stringify(call)).not.toContain("654321");
  });
});
