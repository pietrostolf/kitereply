/** CRM: ficha de uma pessoa. */
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db/client";
import { getCurrentWorkspaceContext } from "@/lib/workspace-access";
import { novaNota, salvarProximoPasso } from "../actions";
import { GRUPOS, Pill, TEMP_CLASSE } from "../ui";
import { linkWhatsApp, temperatura } from "@/lib/crm/calc";

export const dynamic = "force-dynamic";

type R = Record<string, unknown> & {
  instagram?: string[]; comprou?: string[]; cargo?: unknown; empresa?: unknown; cidade?: unknown; idiomas?: string[] | null;
  cidade_dos_sonhos?: string | null; meta_2027?: string | null; etapa_jornada_manychat?: string | null;
  liquido_total_reais?: number; origem_compra_dez?: string | null; primeiro_contato?: string | null;
  segue_mnm?: boolean | null; linkedin?: string | null; linkedin_certeza?: string | null; linkedin_cargo?: string | null;
  n_cliques?: number; n_mensagens_dm?: number; n_comentarios?: number; na_comunidade?: boolean; tem_toolkit?: boolean;
  quem?: string | null; sonho?: string | null; travas?: string[] | null; gancho?: string | null; portfolio?: string | null; presenca?: string | null;
  nota?: string | null; nota_mari?: string | null; nao_sabemos?: string | null; compra_sem_valor?: string[] | null;
};
type Ev = { quando: string; fonte: string; tipo: string; detalhe: unknown };

const txt = (v: unknown) => (typeof v === "string" ? v : Array.isArray(v) ? v.join(", ") : v == null ? "" : String(v));
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
function detalhe(d: unknown): string {
  if (d == null) return "";
  if (typeof d === "string") return d;
  const o = d as Record<string, unknown>;
  return txt(o.texto ?? o.automacao ?? o.src ?? o.por ?? o.botao ?? "").slice(0, 160);
}
const ICONE: Record<string, string> = { kiwify: "💳", kitereply: "🤖", instagram_dm: "💬", instagram: "📷", comunidade: "🎒", manychat: "🗂️", toolkit: "🧰", linkedin: "💼", whatsapp: "🟢", gravacao: "🎬", workshop: "🎓" };

export default async function FichaPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCurrentWorkspaceContext();
  if (!ctx) redirect("/login");
  const { id } = await params;
  const p = await prisma.crmPerson.findFirst({
    where: { id, workspaceId: ctx.workspaceId },
    include: { notas: { orderBy: { createdAt: "desc" } } },
  });
  if (!p) notFound();
  const r = p.resumo as R;
  const fontes = p.fontes as { kiwify?: Record<string, { celular?: string }[]> };
  const tl = p.linhaDoTempo as Ev[];

  const cels = Object.values(fontes.kiwify ?? {}).flat().map((o) => o?.celular).filter((c): c is string => !!c);
  const wa = linkWhatsApp(cels.find((c) => c.trim().startsWith("+")) ?? cels[0]);
  const ig = r.instagram?.[0];
  const ingles = (r.idiomas ?? []).find((l) => /ingl|english/i.test(l));
  const subt = [(r.quem && txt(r.cargo)) || txt(r.linkedin_certeza === "confirmado" ? r.linkedin_cargo : r.cargo) || txt(r.cargo), txt(r.empresa), txt(r.cidade), ingles ? `inglês: ${ingles.replace(/^[^(]*\(?/, "").replace(/\)$/, "")}` : ""].filter(Boolean).join(" · ");
  const frase = tl.find((e) => e.fonte === "instagram_dm" && e.tipo.startsWith("mensagem dela") && typeof e.detalhe === "string" && e.detalhe.length > 25);
  const motivos = [
    r.comprou?.length ? "comprou" : "", (r.n_cliques ?? 0) > 0 ? "clicou em link nosso" : "", (r.n_mensagens_dm ?? 0) > 0 ? "conversou por DM" : "",
    (r.n_comentarios ?? 0) > 0 ? "comentou em post" : "", r.segue_mnm ? "segue o perfil" : "", r.na_comunidade ? "usa a comunidade" : "",
    p.grupos.some((g) => /tentou|carrinho/.test(g)) ? "tentou comprar / carrinho" : "", p.temSonho ? "contou o sonho" : "",
  ].filter(Boolean);
  const iniciais = p.nome.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");
  const temp = temperatura(p.ultimoContato, new Date());
  const ate = p.proximoPassoAte ? p.proximoPassoAte.toISOString().slice(0, 10) : "";

  return (
    <div className="max-w-4xl space-y-4">
      <Link href="/crm" className="text-sm text-muted hover:text-foreground">← Pessoas</Link>
      <div className="border border-border rounded-lg p-4 space-y-4">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="w-11 h-11 rounded-full bg-blue-50 text-blue-700 flex items-center justify-center font-medium">{iniciais}</div>
          <div className="flex-1 min-w-0">
            <p className="font-medium text-base">{p.nome}{ig ? <a className="text-muted font-normal" href={`https://www.instagram.com/${ig}/`} target="_blank"> · @{ig}</a> : null}</p>
            <p className="text-sm text-muted">{subt || "—"}</p>
          </div>
          <a href="#nota" className="text-sm border border-border rounded px-3 py-1.5 hover:bg-surface-hover">Nova nota</a>
          {wa && <a href={wa} target="_blank" className="text-sm border border-border rounded px-3 py-1.5 hover:bg-surface-hover">Abrir WhatsApp ↗</a>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {p.grupos.map((g) => <Pill key={g} className="bg-blue-50 text-blue-700">{GRUPOS[g] ?? g}</Pill>)}
          {p.indicado && p.indicado !== "—" && <Pill className="bg-green-50 text-green-700">Indicado: {p.indicado}</Pill>}
          <Pill className={TEMP_CLASSE[temp]}>{temp}</Pill>
          {p.moraFora && <Pill>mora fora</Pill>}
          {r.segue_mnm && <Pill>segue o perfil</Pill>}
          {r.linkedin?.startsWith("https://") && <a href={r.linkedin} target="_blank"><Pill>LinkedIn {r.linkedin_certeza}</Pill></a>}
          {r.portfolio?.startsWith("https://") && <a href={r.portfolio} target="_blank"><Pill>portfólio</Pill></a>}
          {r.tem_toolkit && <Pill>Toolkit</Pill>}
          {r.presenca && <Pill>workshop dez: {r.presenca === "sim" ? "participou" : r.presenca === "não" ? "faltou" : r.presenca}</Pill>}
        </div>

        {(r.quem || r.gancho) && (
          <div className="rounded bg-surface p-3 text-sm space-y-1">
            {r.quem && <p>{r.quem}</p>}
            {!!r.travas?.length && <p><span className="text-muted">Trava:</span> {r.travas.join(" · ")}</p>}
            {r.gancho && <p><span className="text-muted">Gancho:</span> {r.gancho}</p>}
            {r.nota_mari && <p><span className="text-muted">Anotação da Mari (out):</span> {r.nota_mari}</p>}
            {r.nota && <p><span className="text-muted">Obs.:</span> {r.nota}</p>}
            {r.nao_sabemos && <p className="text-muted">Não sabemos: {r.nao_sabemos}</p>}
          </div>
        )}

        <div className="grid md:grid-cols-2 gap-3 text-sm">
          <div className="rounded bg-surface p-3">
            <p className="text-xs text-muted mb-1">Sonho e momento</p>
            <p>{[r.cidade_dos_sonhos && `Quer ${r.cidade_dos_sonhos}`, r.etapa_jornada_manychat?.replace(/_/g, " "), r.meta_2027 && `Meta: ${r.meta_2027}`, r.sonho].filter(Boolean).join(" · ") || "Ainda não sabemos. Pergunte (enquete do grupo)."}</p>
            {frase && <p className="text-muted italic mt-1">“{txt(frase.detalhe).slice(0, 200)}”</p>}
          </div>
          <div className="rounded bg-surface p-3">
            <p className="text-xs text-muted mb-1">Compras e origem</p>
            <p>{r.comprou?.length ? `${r.comprou.join(" · ")} · ${brl(r.liquido_total_reais ?? 0)}${r.compra_sem_valor?.length ? " (sem o valor do curso)" : ""}` : "Ainda não comprou"}</p>
            <p className="text-muted mt-1">{[r.origem_compra_dez && `origem: ${r.origem_compra_dez}`, r.primeiro_contato && `1º contato: ${r.primeiro_contato.slice(0, 10)}`].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="rounded bg-surface p-3">
            <p className="text-xs text-muted mb-1">Sinais de compra · {p.sinais}</p>
            <p>{motivos.join(" · ") || "—"}</p>
          </div>
          <form action={salvarProximoPasso} className="rounded bg-surface p-3 space-y-2">
            <p className="text-xs text-muted">Próximo passo</p>
            <input type="hidden" name="id" value={p.id} />
            <input name="proximoPasso" defaultValue={p.proximoPasso ?? ""} placeholder={`Ex.: oferecer o ${p.indicado ?? "Journey"}`} className="w-full h-8 px-2 border border-border rounded bg-background" />
            <div className="flex gap-2">
              <input type="date" name="ate" defaultValue={ate} className="h-8 px-2 border border-border rounded bg-background" />
              <select name="status" defaultValue={p.statusAtendimento} className="h-8 px-2 border border-border rounded bg-background">
                <option value="a_fazer">a fazer</option><option value="em_conversa">em conversa</option><option value="fechado">fechado</option><option value="nao_agora">não quer agora</option>
              </select>
              <button className="h-8 px-3 border border-border rounded hover:bg-surface-hover">Salvar</button>
            </div>
          </form>
        </div>

        <form id="nota" action={novaNota} className="flex gap-2">
          <input type="hidden" name="id" value={p.id} />
          <input name="texto" placeholder="Nova nota (ex.: conversei no WhatsApp, quer começar em março)" className="flex-1 h-9 px-3 text-sm border border-border rounded" />
          <button className="h-9 px-3 text-sm border border-border rounded hover:bg-surface-hover">Salvar nota</button>
        </form>
        {p.notas.length > 0 && (
          <div className="text-sm space-y-1">
            {p.notas.map((n) => (
              <p key={n.id}><span className="text-muted">{n.createdAt.toLocaleDateString("pt-BR")} · {n.autor.split("@")[0]}:</span> {n.texto}</p>
            ))}
          </div>
        )}

        <div>
          <p className="text-xs text-muted mb-1">Linha do tempo</p>
          <Linhas eventos={tl.slice(0, 12)} />
          {tl.length > 12 && (
            <details className="mt-1">
              <summary className="text-sm text-muted cursor-pointer">Ver tudo ({tl.length})</summary>
              <Linhas eventos={tl.slice(12)} />
            </details>
          )}
        </div>
      </div>
    </div>
  );
}

function Linhas({ eventos }: { eventos: Ev[] }) {
  return (
    <div className="text-sm">
      {eventos.map((e, i) => (
        <div key={i} className="grid grid-cols-[110px_22px_1fr] gap-1 py-1.5 border-b border-border">
          <span className="text-muted">{e.quando.slice(0, 16)}</span>
          <span aria-hidden>{ICONE[e.fonte] ?? "•"}</span>
          <span>{e.tipo}{detalhe(e.detalhe) ? <span className="text-muted"> · {detalhe(e.detalhe)}</span> : null}</span>
        </div>
      ))}
    </div>
  );
}
