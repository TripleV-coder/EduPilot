import { describe, it, expect } from "vitest";
import { resolveDesign, validateDesignInput, TEMPLATE_COLUMNS, COLUMN_IDS } from "@/lib/bulletins/design";

describe("resolveDesign", () => {
  it("renvoie le modèle officiel complet sans réglages", () => {
    const d = resolveDesign(null);
    expect(d.template).toBe("OFFICIAL");
    expect(d.columns).toEqual(TEMPLATE_COLUMNS.OFFICIAL);
    expect(d.showAppreciations).toBe(true);
    expect(d.primaryColor).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it("applique les colonnes du modèle choisi", () => {
    expect(resolveDesign({ template: "COMPACT" } as never).columns).toEqual(TEMPLATE_COLUMNS.COMPACT);
    expect(resolveDesign({ template: "DETAILED" } as never).columns.length).toBeGreaterThan(TEMPLATE_COLUMNS.COMPACT.length);
  });

  it("préfère les colonnes réglées par l'école, filtrées et dans l'ordre canonique", () => {
    const d = resolveDesign({ template: "OFFICIAL", columns: ["average", "bogus", "coefficient"] } as never);
    expect(d.columns).toEqual(COLUMN_IDS.filter((c) => c === "coefficient" || c === "average"));
  });

  it("garde toujours la colonne moyenne", () => {
    expect(resolveDesign({ template: "OFFICIAL", columns: ["coefficient"] } as never).columns).toContain("average");
  });
});

describe("validateDesignInput", () => {
  it("accepte une saisie valide", () => {
    const r = validateDesignInput({ template: "COMPACT", primaryColor: "#1a2b3c", columns: ["average"], footerText: "Pied" });
    expect(r.success).toBe(true);
  });
  it("refuse une couleur invalide ou un modèle inconnu", () => {
    expect(validateDesignInput({ primaryColor: "rouge" }).success).toBe(false);
    expect(validateDesignInput({ template: "FANTAISIE" }).success).toBe(false);
    expect(validateDesignInput({ columns: ["x"] }).success).toBe(false);
  });
  it("refuse un pied de page trop long", () => {
    expect(validateDesignInput({ footerText: "a".repeat(501) }).success).toBe(false);
  });
});

describe("défauts selon le niveau de l'école", () => {
    it("primaire : en-tête du ministère des Enseignements Maternel et Primaire, sans colonne d'interrogations", () => {
        const d = resolveDesign(null, "PRIMARY");
        expect(d.ministryHeader).toContain("Maternel et Primaire");
        expect(d.columns).not.toContain("interro");
    });

    it("secondaire : en-tête du MESTFP, colonne d'interrogations (MI)", () => {
        const d = resolveDesign(null, "SECONDARY_COLLEGE");
        expect(d.ministryHeader).toContain("Secondaire");
        expect(d.columns).toContain("interro");
    });

    it("un en-tête saisi par l'école l'emporte toujours", () => {
        expect(resolveDesign({ template: "OFFICIAL", ministryHeader: "Mon en-tête" } as never, "PRIMARY").ministryHeader).toBe("Mon en-tête");
    });
});
