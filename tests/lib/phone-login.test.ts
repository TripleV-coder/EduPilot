import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ default: {} }));
vi.mock("@/lib/notifications/family-channel", () => ({ familyChannels: vi.fn(), queueFamilyMessages: vi.fn() }));
vi.mock("@/lib/utils/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import {
  CODE_LENGTH,
  generateLoginCode,
  hashLoginCode,
  hashesMatch,
  isPhoneLoginEligible,
  loginCodeMessage,
  phoneVariants,
} from "@/lib/auth/phone-login";
import { getLoginErrorMessage } from "@/lib/auth/login-errors";

describe("isPhoneLoginEligible", () => {
  it("accepte parent et élève, seuls ou cumulés", () => {
    expect(isPhoneLoginEligible({ role: "PARENT" })).toBe(true);
    expect(isPhoneLoginEligible({ role: "STUDENT", roles: [] })).toBe(true);
    expect(isPhoneLoginEligible({ role: "PARENT", roles: ["PARENT", "STUDENT"] })).toBe(true);
  });

  it.each(["TEACHER", "STAFF", "ACCOUNTANT", "DIRECTOR", "SCHOOL_ADMIN", "NETWORK_ADMIN", "SUPER_ADMIN"])(
    "refuse %s",
    (role) => {
      expect(isPhoneLoginEligible({ role })).toBe(false);
    },
  );

  it("refuse un parent qui cumule un rôle du personnel, quelle que soit sa place", () => {
    expect(isPhoneLoginEligible({ role: "PARENT", roles: ["PARENT", "TEACHER"] })).toBe(false);
    expect(isPhoneLoginEligible({ role: "TEACHER", roles: ["PARENT"] })).toBe(false);
  });

  it("refuse l'absence de rôle ou une entrée vide", () => {
    expect(isPhoneLoginEligible({})).toBe(false);
    expect(isPhoneLoginEligible({ role: null, roles: null })).toBe(false);
  });
});

describe("generateLoginCode", () => {
  it("produit toujours 6 chiffres, zéros initiaux compris", () => {
    for (let i = 0; i < 500; i++) expect(generateLoginCode()).toMatch(new RegExp(`^\\d{${CODE_LENGTH}}$`));
  });

  it("n'est pas constant", () => {
    expect(new Set(Array.from({ length: 50 }, generateLoginCode)).size).toBeGreaterThan(30);
  });
});

describe("hashLoginCode", () => {
  beforeEach(() => {
    vi.stubEnv("NEXTAUTH_SECRET", "unit-test-secret-at-least-32-characters-long");
  });

  it("est déterministe, hexadécimale de 64 caractères et ne contient pas le code", () => {
    const hash = hashLoginCode("123456", "2290197000000");
    expect(hash).toBe(hashLoginCode("123456", "2290197000000"));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain("123456");
  });

  it("dépend du numéro et du code", () => {
    const base = hashLoginCode("123456", "2290197000000");
    expect(hashLoginCode("123457", "2290197000000")).not.toBe(base);
    expect(hashLoginCode("123456", "2290197000001")).not.toBe(base);
  });

  it("dépend du secret : une base volée ne suffit pas à retrouver le code", () => {
    const first = hashLoginCode("123456", "2290197000000");
    vi.stubEnv("NEXTAUTH_SECRET", "another-secret-at-least-32-characters-long!");
    expect(hashLoginCode("123456", "2290197000000")).not.toBe(first);
  });

  it("échoue clairement sans secret exploitable", () => {
    vi.stubEnv("NEXTAUTH_SECRET", "");
    vi.stubEnv("AUTH_SECRET", "");
    vi.stubEnv("PHONE_LOGIN_KEY", "");
    expect(() => hashLoginCode("123456", "2290197000000")).toThrow(/Clé des codes de connexion/);
  });
});

describe("hashesMatch", () => {
  it("compare deux empreintes identiques ou différentes", () => {
    const a = "ab".repeat(32);
    expect(hashesMatch(a, a)).toBe(true);
    expect(hashesMatch(a, "cd".repeat(32))).toBe(false);
  });

  it("ne lève pas d'erreur sur des longueurs différentes ou des valeurs vides", () => {
    expect(hashesMatch("ab".repeat(32), "ab")).toBe(false);
    expect(hashesMatch("", "")).toBe(false);
  });
});

describe("phoneVariants", () => {
  it("couvre les écritures courantes d'un numéro béninois à 10 chiffres", () => {
    const variants = phoneVariants("2290197000000");
    expect(variants).toEqual(
      expect.arrayContaining(["2290197000000", "002290197000000", "0197000000", "97000000", "22997000000", "0022997000000"]),
    );
  });

  it("reste limité à l'écriture internationale pour un autre pays", () => {
    expect(phoneVariants("33612345678")).toEqual(["33612345678", "0033612345678"]);
  });
});

describe("messages", () => {
  it("le SMS porte le code, la durée et la consigne de discrétion", () => {
    const message = loginCodeMessage("042042");
    expect(message).toContain("042042");
    expect(message).toContain("10 minutes");
    expect(message).toContain("Ne le communiquez à personne");
  });

  it("l'écran de connexion a un libellé pour chaque état du code", () => {
    expect(getLoginErrorMessage("CredentialsSignin", "invalid_code")).toContain("Code incorrect");
    expect(getLoginErrorMessage("CredentialsSignin", "code_expired")).toContain("expiré");
    expect(getLoginErrorMessage("CredentialsSignin", "too_many_attempts")).toContain("Trop d'essais");
  });
});
