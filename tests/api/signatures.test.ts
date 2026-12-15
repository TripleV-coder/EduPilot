import { describe, it, expect, vi, beforeEach } from "vitest";
import { auth } from "@/lib/auth";
import { makeRequest, makeSession, FIXTURES, cuid } from "./test-helpers";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  default: {
    documentSignature: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
    user: { findUnique: vi.fn() },
    studentProfile: { findFirst: vi.fn() },
    certificate: { findFirst: vi.fn() },
    eventParticipation: { findFirst: vi.fn(), update: vi.fn() },
    parentProfile: { findUnique: vi.fn() },
    parentStudent: { findUnique: vi.fn() },
    staffContract: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import prisma from "@/lib/prisma";
import { GET, POST } from "@/app/api/signatures/route";

const url = "http://localhost/api/signatures";
const body = (over: Record<string, unknown> = {}) => ({ docType: "REPORT_CARD", docId: "stu-1", method: "TYPED", payload: { studentId: "stu-1" }, ...over });
const post = (b: unknown) => POST(makeRequest(url, { method: "POST", body: b }));

const PARTICIPATION_ID = cuid("participation1");

describe("GET /api/signatures", () => {
  beforeEach(() => vi.clearAllMocks());

  it("exige docType et docId valides (400)", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR", { schoolId: FIXTURES.schoolA }));
    expect((await GET(makeRequest(`${url}?docType=HACK&docId=x`))).status).toBe(400);
    expect((await GET(makeRequest(`${url}?docType=REPORT_CARD`))).status).toBe(400);
  });

  it("ne lit que les signatures de l'école active", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("TEACHER", { schoolId: FIXTURES.schoolA }));
    vi.mocked(prisma.documentSignature.findMany).mockResolvedValueOnce([] as never);
    const res = await GET(makeRequest(`${url}?docType=REPORT_CARD&docId=stu-1`));
    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.documentSignature.findMany).mock.calls[0][0]).toEqual(
      expect.objectContaining({ where: { schoolId: FIXTURES.schoolA, docType: "REPORT_CARD", docId: "stu-1" } })
    );
  });

  it("refuse un élève (403)", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("STUDENT", { schoolId: FIXTURES.schoolA }));
    expect((await GET(makeRequest(`${url}?docType=REPORT_CARD&docId=stu-1`))).status).toBe(403);
  });

  it("un parent ne lit l'autorisation que d'un enfant rattaché à son compte", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("PARENT", { schoolId: FIXTURES.schoolA, id: "u-parent" }));
    vi.mocked(prisma.eventParticipation.findFirst).mockResolvedValue({ studentId: "stu-1" } as never);
    vi.mocked(prisma.parentProfile.findUnique).mockResolvedValue({ id: "parent-1" } as never);
    vi.mocked(prisma.parentStudent.findUnique).mockResolvedValueOnce(null as never);
    const denied = await GET(makeRequest(`${url}?docType=PARENT_AUTHORIZATION&docId=${PARTICIPATION_ID}`));
    expect(denied.status).toBe(403);

    vi.mocked(prisma.parentStudent.findUnique).mockResolvedValueOnce({ parentId: "parent-1" } as never);
    vi.mocked(prisma.documentSignature.findMany).mockResolvedValueOnce([] as never);
    const ok = await GET(makeRequest(`${url}?docType=PARENT_AUTHORIZATION&docId=${PARTICIPATION_ID}`));
    expect(ok.status).toBe(200);
  });
  it("la signature tracée d'un parent n'est lue que par la direction, pas par le reste du personnel", async () => {
    for (const role of ["TEACHER", "STAFF", "ACCOUNTANT"]) {
      vi.mocked(auth).mockResolvedValue(makeSession(role, { schoolId: FIXTURES.schoolA }));
      expect((await GET(makeRequest(`${url}?docType=PARENT_AUTHORIZATION&docId=${PARTICIPATION_ID}`))).status, role).toBe(403);
    }
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR", { schoolId: FIXTURES.schoolA }));
    vi.mocked(prisma.documentSignature.findMany).mockResolvedValueOnce([] as never);
    expect((await GET(makeRequest(`${url}?docType=PARENT_AUTHORIZATION&docId=${PARTICIPATION_ID}`))).status).toBe(200);
  });
});

describe("POST /api/signatures", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR", { schoolId: FIXTURES.schoolA, id: "u-dir" }));
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ firstName: "Ada", lastName: "Direction" } as never);
    vi.mocked(prisma.documentSignature.findFirst).mockResolvedValue(null as never);
    vi.mocked(prisma.documentSignature.create).mockResolvedValue({ id: "sig-1", signedAt: new Date() } as never);
    vi.mocked(prisma.eventParticipation.update).mockResolvedValue({} as never);
    vi.mocked(prisma.$transaction).mockImplementation(async (fn: unknown) => {
      return (fn as (tx: typeof prisma) => Promise<unknown>)(prisma);
    });
  });

  it("un parent ne signe pas un bulletin (403)", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("PARENT", { schoolId: FIXTURES.schoolA }));
    expect((await post(body())).status).toBe(403);
    expect(prisma.documentSignature.create).not.toHaveBeenCalled();
  });

  it("refuse le bulletin d'un élève d'une autre école (404)", async () => {
    vi.mocked(prisma.studentProfile.findFirst).mockResolvedValueOnce(null as never);
    const res = await post(body({ docId: "stu-other" }));
    expect(res.status).toBe(404);
    expect(vi.mocked(prisma.studentProfile.findFirst).mock.calls[0][0]).toEqual(
      expect.objectContaining({ where: expect.objectContaining({ id: "stu-other", schoolId: FIXTURES.schoolA }) })
    );
    expect(prisma.documentSignature.create).not.toHaveBeenCalled();
  });

  it("refuse un certificat d'une autre école (404)", async () => {
    vi.mocked(prisma.certificate.findFirst).mockResolvedValueOnce(null as never);
    const res = await post(body({ docType: "CERTIFICATE", docId: "cert-x" }));
    expect(res.status).toBe(404);
    expect(vi.mocked(prisma.certificate.findFirst).mock.calls[0][0]).toEqual(
      expect.objectContaining({ where: { id: "cert-x", student: { schoolId: FIXTURES.schoolA } } })
    );
  });

  it("refuse une seconde signature du même signataire (409)", async () => {
    vi.mocked(prisma.studentProfile.findFirst).mockResolvedValueOnce({ id: "stu-1" } as never);
    vi.mocked(prisma.documentSignature.findFirst).mockResolvedValueOnce({ id: "sig-0" } as never);
    expect((await post(body())).status).toBe(409);
  });

  it("rejette une méthode inconnue (400)", async () => {
    expect((await post(body({ method: "FORGED" }))).status).toBe(400);
  });

  it("signe le bulletin d'un élève de l'école, scellé et horodaté", async () => {
    vi.mocked(prisma.studentProfile.findFirst).mockResolvedValueOnce({ id: "stu-1" } as never);
    const res = await post(body());
    expect(res.status).toBe(201);
    const data = vi.mocked(prisma.documentSignature.create).mock.calls[0][0].data;
    expect(data).toEqual(expect.objectContaining({ schoolId: FIXTURES.schoolA, signerId: "u-dir", signerName: "Ada Direction", signerRole: "DIRECTOR" }));
    expect(data.contentHash).toMatch(/^[a-f0-9]{64}$/);
  });

  describe("autorisation parentale liée à une inscription", () => {
    const session = makeSession("PARENT", { schoolId: FIXTURES.schoolA, id: "u-parent" });
    const participation = {
      id: PARTICIPATION_ID,
      studentId: "stu-1",
      event: {
        id: "event-1",
        title: "Sortie au musée",
        startDate: new Date("2026-12-20T09:00:00Z"),
        endDate: null,
        location: "Musée national",
        requiresPermission: true,
      },
    };

    beforeEach(() => {
      vi.mocked(auth).mockResolvedValue(session);
      vi.mocked(prisma.eventParticipation.findFirst).mockResolvedValue(participation as never);
      vi.mocked(prisma.parentProfile.findUnique).mockResolvedValue({ id: "parent-1" } as never);
      vi.mocked(prisma.parentStudent.findUnique).mockResolvedValue({ parentId: "parent-1" } as never);
    });

    it("scelle le contenu relu en base et marque l'inscription autorisée", async () => {
      const res = await post(body({ docType: "PARENT_AUTHORIZATION", docId: PARTICIPATION_ID, payload: { falsifie: true } }));
      expect(res.status).toBe(201);
      const data = vi.mocked(prisma.documentSignature.create).mock.calls[0][0].data;
      expect(data.payload ?? null).toBeNull();
      expect(data.contentHash).toMatch(/^[a-f0-9]{64}$/);
      expect(prisma.eventParticipation.update).toHaveBeenCalledWith({
        where: { id: PARTICIPATION_ID },
        data: { permissionGiven: true, permissionBy: "u-parent" },
      });
    });

    it("refuse un enfant qui n'est pas rattaché au parent (403)", async () => {
      vi.mocked(prisma.parentStudent.findUnique).mockResolvedValueOnce(null as never);
      const res = await post(body({ docType: "PARENT_AUTHORIZATION", docId: PARTICIPATION_ID }));
      expect(res.status).toBe(403);
      expect(prisma.documentSignature.create).not.toHaveBeenCalled();
    });

    it("refuse un événement sans autorisation requise (400)", async () => {
      vi.mocked(prisma.eventParticipation.findFirst).mockResolvedValueOnce({
        ...participation,
        event: { ...participation.event, requiresPermission: false },
      } as never);
      const res = await post(body({ docType: "PARENT_AUTHORIZATION", docId: PARTICIPATION_ID }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toContain("ne demande pas d'autorisation");
    });

    it("refuse une inscription introuvable dans l'école (404)", async () => {
      vi.mocked(prisma.eventParticipation.findFirst).mockResolvedValueOnce(null as never);
      expect((await post(body({ docType: "PARENT_AUTHORIZATION", docId: "inconnue" }))).status).toBe(404);
    });
  });

  describe("contrat du personnel en texte libre", () => {
    const contract = { id: "contract-1", userId: "u-staff", title: "Contrat CDD", body: "Texte complet du contrat.", createdAt: new Date("2026-12-01T08:00:00Z") };

    beforeEach(() => {
      vi.mocked(prisma.staffContract.findFirst).mockResolvedValue(contract as never);
    });

    it("est signable par la direction et par la personne concernée", async () => {
      vi.mocked(auth).mockResolvedValue(makeSession("STAFF", { schoolId: FIXTURES.schoolA, id: "u-staff" }));
      const res = await post(body({ docType: "STAFF_CONTRACT", docId: "contract-1" }));
      expect(res.status).toBe(201);
      expect(vi.mocked(prisma.documentSignature.create).mock.calls[0][0].data).toEqual(
        expect.objectContaining({ docType: "STAFF_CONTRACT", signerId: "u-staff" })
      );
    });

    it("refuse un membre du personnel, y compris un enseignant, qui signe le contrat d'un autre (403)", async () => {
      vi.mocked(auth).mockResolvedValue(makeSession("STAFF", { schoolId: FIXTURES.schoolA, id: "u-other" }));
      expect((await post(body({ docType: "STAFF_CONTRACT", docId: "contract-1" }))).status).toBe(403);

      vi.mocked(auth).mockResolvedValue(makeSession("TEACHER", { schoolId: FIXTURES.schoolA, id: "u-other-teacher" }));
      expect((await post(body({ docType: "STAFF_CONTRACT", docId: "contract-1" }))).status).toBe(403);
      expect(prisma.documentSignature.create).not.toHaveBeenCalled();
    });

    it("la direction signe le contrat de n'importe quel membre de l'école", async () => {
      const res = await post(body({ docType: "STAFF_CONTRACT", docId: "contract-1" }));
      expect(res.status).toBe(201);
    });

    it("refuse un contrat d'une autre école (404)", async () => {
      vi.mocked(prisma.staffContract.findFirst).mockResolvedValueOnce(null as never);
      const res = await post(body({ docType: "STAFF_CONTRACT", docId: "contract-other" }));
      expect(res.status).toBe(404);
      expect(vi.mocked(prisma.staffContract.findFirst).mock.calls[0][0]).toEqual(
        expect.objectContaining({ where: { id: "contract-other", schoolId: FIXTURES.schoolA } })
      );
    });
  });
});
