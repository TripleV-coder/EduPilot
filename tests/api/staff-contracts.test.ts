import { describe, it, expect, vi, beforeEach } from "vitest";
import { auth } from "@/lib/auth";
import { makeRequest, makeSession, FIXTURES, cuid } from "./test-helpers";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  default: {
    staffContract: { findMany: vi.fn(), create: vi.fn() },
    documentSignature: { findMany: vi.fn() },
    user: { findFirst: vi.fn() },
    notification: { create: vi.fn() },
  },
}));

import prisma from "@/lib/prisma";
import { GET, POST } from "@/app/api/staff/contracts/route";

const url = "http://localhost/api/staff/contracts";
const STAFF_ID = cuid("staff1");
const CONTRACT_ID = cuid("contract1");

const contract = {
  id: CONTRACT_ID,
  userId: STAFF_ID,
  title: "Contrat de travail",
  body: "Texte complet du contrat de travail.",
  createdAt: new Date("2026-12-13T10:00:00Z"),
  user: { firstName: "Ada", lastName: "Staff", role: "STAFF" },
  createdBy: { firstName: "Dora", lastName: "Direction" },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.staffContract.findMany).mockResolvedValue([contract] as never);
  vi.mocked(prisma.documentSignature.findMany).mockResolvedValue([] as never);
  vi.mocked(prisma.staffContract.create).mockResolvedValue(contract as never);
  vi.mocked(prisma.user.findFirst).mockResolvedValue({ id: STAFF_ID, firstName: "Ada", lastName: "Staff" } as never);
  vi.mocked(prisma.notification.create).mockResolvedValue({ id: "notif-1" } as never);
});

describe("GET /api/staff/contracts", () => {
  it("exige une session (401)", async () => {
    vi.mocked(auth).mockResolvedValue(null);
    expect((await GET(makeRequest(url))).status).toBe(401);
  });

  it("un membre du personnel ne voit que ses contrats", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("STAFF", { schoolId: FIXTURES.schoolA, id: STAFF_ID }));
    const res = await GET(makeRequest(url));
    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.staffContract.findMany).mock.calls[0][0].where).toEqual({
      schoolId: FIXTURES.schoolA,
      userId: STAFF_ID,
    });
  });

  it("la direction voit tous les contrats de l'école et leurs signatures", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR", { schoolId: FIXTURES.schoolA, id: "u-dir" }));
    vi.mocked(prisma.documentSignature.findMany).mockResolvedValueOnce([
      { id: "sig-1", docId: CONTRACT_ID, signerId: "u-dir", signerName: "Dora Direction", signerRole: "DIRECTOR", signedAt: new Date() },
    ] as never);
    const res = await GET(makeRequest(url));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.staffContract.findMany).mock.calls[0][0].where).toEqual({ schoolId: FIXTURES.schoolA });
    expect(vi.mocked(prisma.documentSignature.findMany).mock.calls[0][0].where).toEqual(
      expect.objectContaining({ schoolId: FIXTURES.schoolA, docType: "STAFF_CONTRACT", docId: { in: [CONTRACT_ID] } })
    );
    expect(data.contracts[0].signatures).toHaveLength(1);
  });

  it("refuse un rôle hors personnel (403)", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("STUDENT", { schoolId: FIXTURES.schoolA }));
    expect((await GET(makeRequest(url))).status).toBe(403);
  });
});

describe("POST /api/staff/contracts", () => {
  const body = { userId: STAFF_ID, title: "Contrat de travail", body: "Texte complet du contrat de travail." };
  const post = (payload: unknown) => POST(makeRequest(url, { method: "POST", body: payload }));

  it("réserve la rédaction à la direction (403 pour un membre du personnel)", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("STAFF", { schoolId: FIXTURES.schoolA, id: STAFF_ID }));
    expect((await post(body)).status).toBe(403);
    expect(prisma.staffContract.create).not.toHaveBeenCalled();
  });

  it("crée le contrat pour un membre du personnel de l'école et le notifie", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR", { schoolId: FIXTURES.schoolA, id: "u-dir" }));
    const res = await post(body);
    expect(res.status).toBe(201);
    expect(vi.mocked(prisma.user.findFirst).mock.calls[0][0].where).toEqual(
      expect.objectContaining({ id: STAFF_ID, schoolId: FIXTURES.schoolA, isActive: true })
    );
    expect(prisma.staffContract.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ schoolId: FIXTURES.schoolA, userId: STAFF_ID, createdById: "u-dir" }),
    }));
    expect(prisma.notification.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ userId: STAFF_ID, link: "/dashboard/staff/contracts" }),
    }));
  });

  it("refuse une personne hors de l'école (404)", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR", { schoolId: FIXTURES.schoolA, id: "u-dir" }));
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce(null as never);
    expect((await post(body)).status).toBe(404);
    expect(prisma.staffContract.create).not.toHaveBeenCalled();
  });

  it("refuse un texte de contrat trop court (400)", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR", { schoolId: FIXTURES.schoolA, id: "u-dir" }));
    expect((await post({ ...body, body: "court" })).status).toBe(400);
    expect(prisma.staffContract.create).not.toHaveBeenCalled();
  });
});
