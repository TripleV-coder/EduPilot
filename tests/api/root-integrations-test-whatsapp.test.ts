import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST } from "@/app/api/root/integrations/test-whatsapp/route";
import { auth } from "@/lib/auth";
import { prismaBase } from "@/lib/prisma";
import { sendWhatsAppText, whatsAppConfig } from "@/lib/notifications/whatsapp-service";
import { makeRequest, makeSession } from "./test-helpers";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prismaBase: { auditLog: { create: vi.fn() } },
}));
vi.mock("@/lib/notifications/whatsapp-service", () => ({
  sendWhatsAppText: vi.fn(),
  whatsAppConfig: vi.fn(),
}));

const ROOT = makeSession("SUPER_ADMIN", { id: "root1", email: "root@edupilot.app", schoolId: null });

function request(body: unknown) {
  return makeRequest("http://localhost/api/root/integrations/test-whatsapp", { method: "POST", body });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(auth).mockResolvedValue(ROOT);
  vi.mocked(whatsAppConfig).mockReturnValue({ configured: true } as never);
  vi.mocked(sendWhatsAppText).mockResolvedValue({ success: true, messageId: "wamid.1" } as never);
  vi.mocked(prismaBase.auditLog.create).mockResolvedValue({} as never);
});

describe("POST /api/root/integrations/test-whatsapp", () => {
  it("refuse une requête sans session (401)", async () => {
    vi.mocked(auth).mockResolvedValue(null);
    expect((await POST(request({ to: "0197000000" }))).status).toBe(401);
  });

  it("réserve l'essai à la console root (403 pour une école)", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("SCHOOL_ADMIN"));
    const res = await POST(request({ to: "0197000000" }));
    expect(res.status).toBe(403);
    expect(sendWhatsAppText).not.toHaveBeenCalled();
  });

  it("refuse un numéro invalide avant tout envoi (400)", async () => {
    const res = await POST(request({ to: "abc" }));
    expect(res.status).toBe(400);
    expect(sendWhatsAppText).not.toHaveBeenCalled();
    expect(prismaBase.auditLog.create).not.toHaveBeenCalled();
  });

  it("répond 409 quand WhatsApp n'est pas configuré", async () => {
    vi.mocked(whatsAppConfig).mockReturnValue({ configured: false } as never);
    const res = await POST(request({ to: "0197000000" }));
    expect(res.status).toBe(409);
    expect(sendWhatsAppText).not.toHaveBeenCalled();
  });

  it("envoie l'essai, journalise le numéro masqué et renvoie l'identifiant Meta", async () => {
    const res = await POST(request({ to: "0197000000" }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ accepted: true, messageId: "wamid.1" });
    expect(sendWhatsAppText).toHaveBeenCalledWith(
      "2290197000000",
      expect.stringContaining("Message d'essai EduPilot"),
      "CUSTOM",
    );
    expect(prismaBase.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: "INTEGRATION_WHATSAPP_TEST",
        entity: "system",
        newValues: { accepted: true, to: "22901…00" },
      }),
    });
  });

  it("signale un refus de Meta (502) et le journalise", async () => {
    vi.mocked(sendWhatsAppText).mockResolvedValue({ success: false, error: "Numéro non autorisé" } as never);

    const res = await POST(request({ to: "0197000000" }));

    expect(res.status).toBe(502);
    expect((await res.json()).error).toContain("Numéro non autorisé");
    expect(prismaBase.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ newValues: { accepted: false, to: "22901…00" } }),
    });
  });
});
