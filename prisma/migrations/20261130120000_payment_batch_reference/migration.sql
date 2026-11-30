-- FIN-05 : plusieurs lignes d'un même paiement Mobile Money partagent
-- batchReference, la référence marchande envoyée au fournisseur. Null pour
-- un paiement seul. Non unique : une ligne reste un élève et un frais, et
-- garde sa propre reference. Migration additive : aucune donnée existante
-- n'est modifiée.

ALTER TABLE "payments" ADD COLUMN "batchReference" TEXT;

CREATE INDEX "payments_batchReference_idx" ON "payments"("batchReference");
