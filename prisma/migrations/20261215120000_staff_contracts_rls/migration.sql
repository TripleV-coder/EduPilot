-- Contrats du personnel : isolation par école doublée en base (invariant 1, ADR-0010),
-- comme les autres tables récentes rattachées à une école.
ALTER TABLE "staff_contracts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "staff_contracts" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "staff_contracts";
CREATE POLICY tenant_isolation ON "staff_contracts"
  USING ((SELECT app_rls_bypass()) OR "schoolId" = ANY ((SELECT app_school_ids())::text[]))
  WITH CHECK ((SELECT app_rls_bypass()) OR "schoolId" = ANY ((SELECT app_school_ids())::text[]));
