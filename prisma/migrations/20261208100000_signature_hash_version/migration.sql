-- Version de l'empreinte scellée d'une signature.
--
-- Le contenu scellé d'un bulletin a changé le 2026-12-08 (§9quinquies) : il ne couvre plus les appréciations, la
-- décision du conseil ni la vie scolaire, mais exactement ce qui est imprimé ET le modèle utilisé.
-- Les signatures existantes restent en version 1 (ancien contenu) et se comparent à l'ancienne empreinte : un
-- bulletin signé avant cette date ne passe PAS à tort en « modifié ». Les nouvelles signatures sont en version 2.
-- Aucune signature n'est effacée ni réécrite.

ALTER TABLE "document_signatures" ADD COLUMN "hashVersion" INTEGER NOT NULL DEFAULT 1;
