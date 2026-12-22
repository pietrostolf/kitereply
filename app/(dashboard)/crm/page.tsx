/**
 * CRM: painel do lançamento + lista de pessoas.
 * Filtros pela URL: ?grupo=workshop_dez_pago&temp=quente&fora=1&q=texto
 */
import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db/client";
import { getCurrentWorkspaceContext } from "@/lib/workspace-access";
import type { Prisma } from "@/app/generated/prisma/client";
import { GRUPOS, Metrica, Pill, TEMP_CLASSE } from "./ui";
import { limitesTemperatura, temperatura } from "@/lib/crm/calc";

export const dynamic = "force-dynamic";

type SP = Promise<{ grupo?: string; temp?: string; fora?: string; q?: string }>;

export default async function CrmPage({ searchParams }: { searchParams: SP }) {
  const ctx = await getCurrentWorkspaceContext();
  if (!ctx) redirect("/login");
  const sp = await searchParams;
  const grupo = sp.grupo ?? "workshop_dez_pago";
  const ws = { workspaceId: ctx.workspaceId };

  const agora = new Date();
  const lim = limitesTemperatura(agora);
  const doGrupo: Prisma.CrmPersonWhereInput = grupo === "todos" ? ws : { ...ws, grupos: { has: grupo } };
  const [compradoras, quentes, semSonho, tarefas] = await Promise.all([
    prisma.crmPerson.count({ where: doGrupo }),
    prisma.crmPerson.count({ where: { ...doGrupo, ultimoContato: { gte: lim.quente }, indicado: "Journey" } }),
    prisma.crmPerson.count({ where: { ...doGrupo, temSonho: false } }),
    prisma.crmPerson.count({ where: { ...ws, proximoPasso: { not: null }, statusAtendimento: "a_fazer" } }),
  ]);

  const where: Prisma.CrmPersonWhereInput = { ...doGrupo };
  if (sp.temp === "quente") where.ultimoContato = { gte: lim.quente };
  else if (sp.temp === "morna") where.ultimoContato = { gte: lim.morna, lt: lim.quente };
  else if (sp.temp === "fria") where.AND = [{ OR: [{ ultimoContato: null }, { ultimoContato: { lt: lim.morna } }] }];
  if (sp.fora) where.moraFora = true;
  if (sp.q) {
    where.OR = [
      { nome: { contains: sp.q, mode: "insensitive" } },
      { email: { contains: sp.q, mode: "insensitive" } },
      { resumo: { path: ["instagram"], array_contains: [sp.q.replace(/^@/, "").toLowerCase()] } },
    ];
  }
  const pessoas = await prisma.crmPerson.findMany({
    where,
    orderBy: [{ sinais: "desc" }, { nome: "asc" }],
    select: { id: true, nome: true, estagio: true, indicado: true, sinais: true, ultimoContato: true, resumo: true },
  });

  const link = (mud: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const all = { grupo, temp: sp.temp, fora: sp.fora, q: sp.q, ...mud };
    for (const [k, v] of Object.entries(all)) if (v) p.set(k, v);
    return `/crm?${p}`;
  };
  const ativo = "bg-blue-50 text-blue-700";

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <p className="text-sm text-muted mb-2 flex justify-between"><span>Painel · {grupo === "todos" ? "todas as pessoas" : GRUPOS[grupo] ?? grupo}</span><Link href="/crm/conector">Conector do Claude →</Link></p>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Metrica label={grupo.endsWith("pago") ? "Compradoras" : "Pessoas"} valor={compradoras} />
          <Metrica label="Quentes p/ Journey" valor={quentes} />
          <Metrica label="Sem sonho preenchido" valor={semSonho} />
          <Metrica label="Tarefas abertas" valor={tarefas} />
        </div>
      </div>

      <div>
        <p className="text-sm text-muted mb-2">Pessoas</p>
        <div className="flex flex-wrap gap-2 items-center mb-3">
          <form action="/crm" className="contents">
            <input type="hidden" name="grupo" value={grupo} />
            <input name="q" defaultValue={sp.q ?? ""} placeholder="Buscar nome, @ ou e-mail" className="h-8 px-3 text-sm border border-border rounded w-56" />
          </form>
          {[...Object.keys(GRUPOS), "todos"].map((g) => (
            <Link key={g} href={link({ grupo: g })}><Pill className={g === grupo ? ativo : undefined}>{GRUPOS[g] ?? "Todos"}</Pill></Link>
          ))}
          <Link href={link({ temp: sp.temp === "quente" ? undefined : "quente" })}><Pill className={sp.temp === "quente" ? ativo : undefined}>Temperatura: quente</Pill></Link>
          <Link href={link({ fora: sp.fora ? undefined : "1" })}><Pill className={sp.fora ? ativo : undefined}>Mora fora</Pill></Link>
        </div>
        <div className="text-sm">
          <div className="grid grid-cols-[1.6fr_0.9fr_0.9fr_0.6fr_0.7fr] gap-2 px-2 py-2 text-xs text-muted border-b border-border">
            <span>Pessoa</span><span>Estágio</span><span>Indicado</span><span>Sinais</span><span>Temp.</span>
          </div>
          {pessoas.map((p) => {
            const ig = ((p.resumo as { instagram?: string[] }).instagram ?? [])[0];
            return (
              <Link key={p.id} href={`/crm/${p.id}`} className="grid grid-cols-[1.6fr_0.9fr_0.9fr_0.6fr_0.7fr] gap-2 px-2 py-2 border-b border-border items-center hover:bg-surface-hover">
                <span className="truncate"><b className="font-medium">{p.nome}</b>{ig ? <span className="text-muted"> · @{ig}</span> : null}</span>
                <span>{p.estagio}</span><span>{p.indicado}</span><span>{p.sinais}</span>
                <span><Pill className={TEMP_CLASSE[temperatura(p.ultimoContato, agora)]}>{temperatura(p.ultimoContato, agora)}</Pill></span>
              </Link>
            );
          })}
          {pessoas.length === 0 && <p className="text-muted py-6 text-center">Ninguém com esses filtros.</p>}
        </div>
      </div>
    </div>
  );
}
