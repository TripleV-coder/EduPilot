-- Contrats du personnel : la direction rédige un texte libre, puis les deux
-- parties le signent (document_signatures, docType STAFF_CONTRACT, docId = id).
CREATE TABLE "staff_contracts" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "staff_contracts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "staff_contracts_schoolId_userId_idx" ON "staff_contracts"("schoolId", "userId");

ALTER TABLE "staff_contracts" ADD CONSTRAINT "staff_contracts_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "staff_contracts" ADD CONSTRAINT "staff_contracts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "staff_contracts" ADD CONSTRAINT "staff_contracts_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
