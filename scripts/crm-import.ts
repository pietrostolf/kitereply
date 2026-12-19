/**
 * Importa a base do CRM (automacoesInsta/crm/crm_base.json, fora do git) para o banco.
 * Regrava só os dados vindos das fontes; próximo passo, status e notas da equipe ficam.
 *
 * Uso: DATABASE_URL=... npx tsx scripts/crm-import.ts <caminho do crm_base.json>
 */
import { readFileSync } from "node:fs";
import { prisma } from "@/lib/db/client";
import { dataBrasilia, estagio, indicado, moraFora, sinais, temperatura, temSonho, ultimaAcaoDela, type CrmResumo } from "@/lib/crm/calc";

async function main() {
  const arq = process.argv[2];
  if (!arq) throw new Error("passe o caminho do crm_base.json");
  const base = JSON.parse(readFileSync(arq, "utf-8")) as {
    pessoas: { email: string; resumo: CrmResumo; fontes: unknown; linha_do_tempo: { quando: string; fonte: string; tipo: string }[] }[];
  };
  const conta = await prisma.instagramAccount.findFirst({ where: { username: "modanamochila" }, select: { workspaceId: true } });
  if (!conta) throw new Error("conta @modanamochila não encontrada");
  const agora = new Date();
  let n = 0;
  for (const p of base.pessoas) {
    const r = p.resumo;
    const ult = dataBrasilia(ultimaAcaoDela(p.linha_do_tempo));
    const dados = {
      nome: r.nome?.trim() || p.email,
      grupos: r.grupos,
      estagio: estagio(r),
      indicado: indicado(r),
      sinais: sinais(r),
      temperatura: temperatura(ult, agora),
      moraFora: moraFora(r),
      temSonho: temSonho(r),
      ultimoContato: ult,
      resumo: r as object,
      fontes: p.fontes as object,
      linhaDoTempo: [...p.linha_do_tempo].reverse() as object,
      importadoEm: agora,
    };
    const email = p.email.toLowerCase();
    await prisma.crmPerson.upsert({
      where: { workspaceId_email: { workspaceId: conta.workspaceId, email } },
      create: { workspaceId: conta.workspaceId, email, ...dados },
      update: dados,
    });
    n++;
  }
  console.log(`${n} pessoas importadas`);
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
