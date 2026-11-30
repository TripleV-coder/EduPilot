/**
 * Couvre nextBeninGrade / BENIN_GRADE_CHAIN (CM2→6ᵉ).
 * Callers : promoteClass. Instruction : « règle tout comme ça [Bénin]… uniquement educmaster ».
 */
import { describe, expect, it } from "vitest";
import { BENIN_GRADE_CHAIN, nextBeninGrade } from "@/lib/benin/levels";

describe("nextBeninGrade — chaîne officielle Bénin", () => {
  it("enchaîne CM2 → 6EME puis collège → lycée", () => {
    expect(nextBeninGrade("CM2")).toBe("6EME");
    expect(nextBeninGrade("3EME")).toBe("2NDE");
    expect(nextBeninGrade("TLE")).toBeNull();
  });

  it("normalise la casse et refuse un code inconnu", () => {
    expect(nextBeninGrade(" cm2 ")).toBe("6EME");
    expect(nextBeninGrade("XYZ")).toBeNull();
  });

  it("couvre primaire + collège + lycée sans doublon", () => {
    expect(BENIN_GRADE_CHAIN).toEqual([
      "CI",
      "CP",
      "CE1",
      "CE2",
      "CM1",
      "CM2",
      "6EME",
      "5EME",
      "4EME",
      "3EME",
      "2NDE",
      "1ERE",
      "TLE",
    ]);
  });
});
