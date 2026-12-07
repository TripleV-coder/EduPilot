import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST } from "@/app/api/calendar/holidays/route";
import { PATCH, DELETE } from "@/app/api/calendar/holidays/[id]/route";
import { auth } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { FIXTURES, makeRequest, makeSession } from "./test-helpers";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  default: {
    academicYear: { findUnique: vi.fn() },
    schoolHoliday: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  },
}));

const params = { params: Promise.resolve({ id: "h1" }) };
const holidayOf = (schoolId: string) =>
  ({
    id: "h1",
    schoolId,
    name: "Noël",
    type: "CHRISTMAS",
    startDate: new Date("2026-12-20"),
    endDate: new Date("2027-01-04"),
  }) as never;

describe("vacances de l'école : création, modification, suppression", () => {
  beforeEach(() => vi.clearAllMocks());

  it("crée des vacances pour l'école de la direction", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR", { schoolId: FIXTURES.schoolA }));
    vi.mocked(prisma.academicYear.findUnique).mockResolvedValue({ schoolId: FIXTURES.schoolA } as never);
    vi.mocked(prisma.schoolHoliday.create).mockResolvedValue(holidayOf(FIXTURES.schoolA));
    const res = await POST(
      makeRequest("http://localhost/api/calendar/holidays", {
        method: "POST",
        body: { name: "Noël", type: "CHRISTMAS", academicYearId: "y1", startDate: "2026-12-20", endDate: "2027-01-04" },
      }),
      { params: Promise.resolve({}) },
    );
    expect(res.status).toBe(201);
  });

  it("refuse une fin avant le début", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR", { schoolId: FIXTURES.schoolA }));
    vi.mocked(prisma.academicYear.findUnique).mockResolvedValue({ schoolId: FIXTURES.schoolA } as never);
    const res = await POST(
      makeRequest("http://localhost/api/calendar/holidays", {
        method: "POST",
        body: { name: "Noël", type: "CHRISTMAS", academicYearId: "y1", startDate: "2027-01-04", endDate: "2026-12-20" },
      }),
      { params: Promise.resolve({}) },
    );
    expect(res.status).toBe(400);
    expect(prisma.schoolHoliday.create).not.toHaveBeenCalled();
  });

  it("modifie par PATCH (écran de modification) et refuse des dates inversées", async () => {
    vi.mocked(auth).mockResolvedValue(makeSession("SCHOOL_ADMIN", { schoolId: FIXTURES.schoolA }));
    vi.mocked(prisma.schoolHoliday.findUnique).mockResolvedValue(holidayOf(FIXTURES.schoolA));
    vi.mocked(prisma.schoolHoliday.update).mockResolvedValue(holidayOf(FIXTURES.schoolA));
    const ok = await PATCH(
      makeRequest("http://localhost/api/calendar/holidays/h1", { method: "PATCH", body: { name: "Vacances de Noël" } }),
      params,
    );
    expect(ok.status).toBe(200);
    const bad = await PATCH(
      makeRequest("http://localhost/api/calendar/holidays/h1", { method: "PATCH", body: { endDate: "2026-12-01" } }),
      params,
    );
    expect(bad.status).toBe(400);
  });

  // Le cas SUPER_ADMIN relève de canAccessSchool (phase 04, SEC-04 tranche B).
  it("n'ouvre jamais les vacances d'une autre école", async () => {
    vi.mocked(prisma.schoolHoliday.findUnique).mockResolvedValue(holidayOf(FIXTURES.schoolB));
    vi.mocked(auth).mockResolvedValue(makeSession("DIRECTOR", { schoolId: FIXTURES.schoolA }));
    const res = await DELETE(makeRequest("http://localhost/api/calendar/holidays/h1", { method: "DELETE" }), params);
    expect(res.status).toBe(403);
    expect(prisma.schoolHoliday.delete).not.toHaveBeenCalled();
  });
});
