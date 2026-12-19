-- CreateTable
CREATE TABLE "CrmPerson" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "grupos" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "estagio" TEXT NOT NULL,
    "indicado" TEXT,
    "sinais" INTEGER NOT NULL DEFAULT 0,
    "temperatura" TEXT NOT NULL,
    "moraFora" BOOLEAN NOT NULL DEFAULT false,
    "temSonho" BOOLEAN NOT NULL DEFAULT false,
    "ultimoContato" TIMESTAMP(3),
    "resumo" JSONB NOT NULL,
    "fontes" JSONB NOT NULL,
    "linhaDoTempo" JSONB NOT NULL,
    "importadoEm" TIMESTAMP(3) NOT NULL,
    "proximoPasso" TEXT,
    "proximoPassoAte" TIMESTAMP(3),
    "statusAtendimento" TEXT NOT NULL DEFAULT 'a_fazer',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CrmPerson_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmNote" (
    "id" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "autor" TEXT NOT NULL,
    "texto" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrmNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CrmPerson_workspaceId_estagio_idx" ON "CrmPerson"("workspaceId", "estagio");

-- CreateIndex
CREATE UNIQUE INDEX "CrmPerson_workspaceId_email_key" ON "CrmPerson"("workspaceId", "email");

-- CreateIndex
CREATE INDEX "CrmNote_personId_createdAt_idx" ON "CrmNote"("personId", "createdAt");

-- AddForeignKey
ALTER TABLE "CrmPerson" ADD CONSTRAINT "CrmPerson_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmNote" ADD CONSTRAINT "CrmNote_personId_fkey" FOREIGN KEY ("personId") REFERENCES "CrmPerson"("id") ON DELETE CASCADE ON UPDATE CASCADE;

