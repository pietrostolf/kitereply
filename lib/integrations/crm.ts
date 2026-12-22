/**
 * Ferramentas do CRM no conector do Claude. Só leitura.
 * E-mail e celular ficam de fora (mínimo necessário, LGPD): quem precisar abre a
 * ficha no painel, que vem como link em cada pessoa.
 */
import { z } from "zod";
import { prisma } from "@/lib/db/client";
import { dataBrasilia, ehAcaoDela, limitesTemperatura, moraFora as foraPelaRegra, temperatura, type CrmResumo } from "@/lib/crm/calc";
import { ApiError } from "./http";
import type { ServiceContext } from "./auth";

/** Lista fechada: um grupo escrito errado dá erro, em vez de "ninguém encontrado". */
const GRUPOS_CRM = ["workshop_dez_pago", "workshop_out_pago", "workshop_out_planilha", "workshop_dez_tentou", "workshop_out_tentou", "carrinho"] as const;
const TEMPERATURAS = ["quente", "morna", "fria"] as const;
const LIMITE = 100;

const buscarSchema = z.object({
  busca: z.string().trim().max(200).optional(),
  grupo: z.enum(GRUPOS_CRM).optional(),
  temperatura: z.enum(TEMPERATURAS).optional(),
  indicado: z.enum(["Workshop", "Journey", "English", "Consultoria", "Bootcamp"]).optional(),
  mora_fora: z.boolean().optional(),
}).strict();
const fichaSchema = z.object({ id: z.string().min(1).max(100) }).strict();
const linhaSchema = z.object({
  id: z.string().min(1).max(100),
  so_acoes_dela: z.boolean().default(false),
  antes_de: z.string().regex(/^\d{4}-\d{2}(-\d{2}( \d{2}:\d{2})?)?$/).optional(),
  limite: z.number().int().min(1).max(LIMITE).default(50),
}).strict();

const somenteLeitura = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const id = { type: "string", description: "id da pessoa, que vem de crm_buscar_pessoas" };

export const crmTools = [
  {
    name: "crm_resumo", title: "Resumo do CRM",
    description: "Números do CRM do Moda na Mochila: total de pessoas, por grupo, temperatura, estágio e produto indicado, e as tarefas em aberto (próximo passo). Use para uma visão geral.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "crm_buscar_pessoas", title: "Buscar pessoas no CRM",
    description: `Procura pessoas por nome, @ do Instagram ou qualquer palavra da ficha (cargo, empresa, cidade, sonho, trava), com filtros. Não diferencia acento. Sem filtros, lista todo mundo. Devolve até ${LIMITE} pessoas, das que agiram mais recentemente para as mais antigas, e o total encontrado.`,
    inputSchema: {
      type: "object", additionalProperties: false,
      properties: {
        busca: { type: "string", maxLength: 200, description: "palavras; todas precisam aparecer na ficha" },
        grupo: { type: "string", enum: [...GRUPOS_CRM], description: "workshop_dez_pago = comprou o workshop de dezembro de 2026; workshop_out_pago = comprou o de outubro; workshop_out_planilha = está só na planilha de outubro; _tentou = Pix ou cartão que não foi pago; carrinho = abandonou o carrinho" },
        temperatura: { type: "string", enum: [...TEMPERATURAS], description: "quente = ela fez alguma coisa nos últimos 7 dias; morna = até 30 dias; fria = mais que isso" },
        indicado: { type: "string", enum: ["Workshop", "Journey", "English", "Consultoria", "Bootcamp"], description: "produto que a regra do CRM indica para ela" },
        mora_fora: { type: "boolean", description: "true = mora fora do Brasil, inclusive quem é só provável (o campo mora_fora diz quando); false = nada indica que mora fora (inclui quem a gente não sabe onde mora)" },
      },
    },
  },
  {
    name: "crm_ficha", title: "Ficha de uma pessoa",
    description: "Ficha completa de uma pessoa: quem é, trabalho, sonho, travas, gancho para a conversa, compras, LinkedIn, o que ainda não sabemos, próximo passo e notas da equipe.",
    inputSchema: { type: "object", properties: { id }, required: ["id"], additionalProperties: false },
  },
  {
    name: "crm_linha_do_tempo", title: "Linha do tempo de uma pessoa",
    description: "O que aconteceu com uma pessoa, do mais novo para o mais antigo: mensagens, comentários, cliques, compras, comunidade e workshop. Datas no horário de Brasília.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["id"],
      properties: {
        id,
        so_acoes_dela: { type: "boolean", description: "true = só mensagens, comentários, cliques, carrinhos e uso que partiram dela. Não traz compra paga (está em comprou, na crm_ficha), presença no workshop, voto em enquete nem quando começou a seguir" },
        antes_de: { type: "string", description: "AAAA-MM, AAAA-MM-DD ou AAAA-MM-DD HH:MM; para ver a página seguinte, passe o campo continua_antes_de da resposta" },
        limite: { type: "integer", minimum: 1, maximum: LIMITE, default: 50 },
      },
    },
  },
].map((t) => ({ ...t, annotations: { title: t.title, ...somenteLeitura } }));

type Resumo = Record<string, unknown> & { nome: string; instagram?: string[] };
type Evento = { quando: string; fonte: string; tipo: string; detalhe?: unknown };

/** Campos do resumo que o conector mostra. Campo novo no CRM só sai daqui se entrar nesta lista. */
const CAMPOS = [
  "quem", "cargo", "empresa", "cidade", "formacao", "ingles", "idiomas", "bio", "portfolio", "linkedin", "linkedin_certeza", "linkedin_cargo", "linkedin_local",
  "sonho", "cidade_dos_sonhos", "meta_2027", "etapa_jornada_manychat", "travas", "dificuldades", "gancho", "presenca", "nota_mari", "nota", "nao_sabemos",
  "comprou", "origem_compra_dez", "segue_mnm", "seguidores", "na_comunidade", "tem_toolkit", "n_mensagens_dm", "n_comentarios", "n_cliques", "primeiro_contato",
] as const;
const LINKS = new Set<string>(["linkedin", "portfolio"]);
const LINK_WHATSAPP = /wa\.me|whatsapp/i;

/** Código de campanha, conjunto ou anúncio da Meta, que vem na origem da compra: 18 dígitos seguidos, começando com 120. */
const CODIGO_ANUNCIO = /^120\d{15}$/;

/** Data AAAA-MM-DD, que não pode ser lida como parte de um telefone. */
const DATA = /(\b(?:19|20)\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])\b)/;

const semTelefone = (s: string) => s
  .replace(/\+?\(?\d[\d\s().-]{7,}\d/g, (m) => (CODIGO_ANUNCIO.test(m) || m.replace(/\D/g, "").length < 10 ? m : "[telefone]"))
  .replace(/(?<![\d.,-])9[\s.]?\d{4}[-\s.]?\d{4}(?![\d-])/g, "[telefone]"); // celular sem DDD

/** Tira e-mail e telefone que apareçam dentro de um texto (ex.: a pessoa mandou o e-mail na DM). */
export function semContato(s: string): string {
  return s
    .replace(/[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}/gi, "[e-mail]")
    .split(DATA).map((parte, i) => (i % 2 ? parte : semTelefone(parte))).join("");
}
function limpar(v: unknown): unknown {
  if (typeof v === "string") return semContato(v);
  if (Array.isArray(v)) return v.map(limpar);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, limpar(x)]));
  return v;
}
/** No banco, false quer dizer só que nada indica que ela mora fora, e true pode vir só do país da cobrança. */
function moraFora(p: { moraFora: boolean; resumo: unknown }) {
  if (!p.moraFora) return "sem sinal de que mora fora (não confirma que mora no Brasil)";
  const r = p.resumo as CrmResumo;
  return foraPelaRegra({ ...r, pais_kiwify: null }) || `provável, só pelo país da cobrança (${r.pais_kiwify?.toUpperCase()}); não confirmado`;
}
const vazio = (v: unknown) => v == null || v === "" || (Array.isArray(v) && v.length === 0);

function camposDoResumo(r: Resumo) {
  const out: Record<string, unknown> = {};
  for (const k of CAMPOS) if (!vazio(r[k])) out[k] = LINKS.has(k) && !LINK_WHATSAPP.test(String(r[k])) ? r[k] : limpar(r[k]);
  return out;
}

const semAcento = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const emBrasilia = (d: Date | null) =>
  d && new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(d);
const painel = (idPessoa: string) => `${new URL(process.env.NEXTAUTH_URL ?? "http://localhost:3000").origin}/crm/${idPessoa}`;

const selectLista = {
  id: true, nome: true, grupos: true, estagio: true, indicado: true, moraFora: true, ultimoContato: true, resumo: true,
  proximoPasso: true, proximoPassoAte: true, statusAtendimento: true, importadoEm: true,
} as const;

async function resumo(ctx: ServiceContext) {
  const pessoas = await prisma.crmPerson.findMany({ where: { workspaceId: ctx.workspaceId }, select: selectLista });
  const agora = new Date();
  const conta = (f: (p: (typeof pessoas)[number]) => string[]) => {
    const c: Record<string, number> = {};
    for (const p of pessoas) for (const k of f(p)) c[k] = (c[k] ?? 0) + 1;
    return c;
  };
  return {
    pessoas: pessoas.length,
    por_grupo: conta((p) => p.grupos),
    por_temperatura: conta((p) => [temperatura(p.ultimoContato, agora)]),
    por_estagio: conta((p) => [p.estagio]),
    por_produto_indicado: conta((p) => [p.indicado ?? "sem indicação"]),
    tarefas_abertas: pessoas.filter((p) => p.proximoPasso && p.statusAtendimento === "a_fazer")
      .map((p) => ({ id: p.id, nome: semContato(p.nome), proximo_passo: semContato(p.proximoPasso!), ate: emBrasilia(p.proximoPassoAte)?.slice(0, 10) ?? null })),
    dados_atualizados_em: emBrasilia(pessoas.reduce<Date | null>((m, p) => (!m || p.importadoEm > m ? p.importadoEm : m), null)),
    observacao: "Quente = a pessoa fez alguma coisa nos últimos 7 dias. O CRM é atualizado por importação, não em tempo real.",
  };
}

async function buscar(ctx: ServiceContext, f: z.infer<typeof buscarSchema>) {
  const agora = new Date(), lim = limitesTemperatura(agora);
  // ponytail: filtra o texto em memória (dezenas de pessoas); passar para o banco se o CRM chegar a milhares.
  const pessoas = await prisma.crmPerson.findMany({
    where: {
      workspaceId: ctx.workspaceId,
      ...(f.grupo ? { grupos: { has: f.grupo } } : {}),
      ...(f.indicado ? { indicado: f.indicado } : {}),
      ...(f.mora_fora === undefined ? {} : { moraFora: f.mora_fora }),
      ...(f.temperatura === "quente" ? { ultimoContato: { gte: lim.quente } }
        : f.temperatura === "morna" ? { ultimoContato: { gte: lim.morna, lt: lim.quente } }
        : f.temperatura === "fria" ? { OR: [{ ultimoContato: null }, { ultimoContato: { lt: lim.morna } }] } : {}),
    },
    orderBy: [{ ultimoContato: { sort: "desc", nulls: "last" } }, { nome: "asc" }],
    select: selectLista,
  });
  const palavras = semAcento(f.busca ?? "").replace(/@/g, "").split(/\s+/).filter(Boolean);
  const achadas = pessoas.filter((p) => {
    if (!palavras.length) return true;
    const r = p.resumo as Resumo;
    const texto = semAcento(JSON.stringify([semContato(p.nome), r.instagram, p.proximoPasso && semContato(p.proximoPasso), Object.values(camposDoResumo(r))]));
    return palavras.every((w) => texto.includes(w));
  });
  return {
    total: achadas.length,
    mostrando: Math.min(achadas.length, LIMITE),
    pessoas: achadas.slice(0, LIMITE).map((p) => {
      const r = p.resumo as Resumo;
      return {
        id: p.id, nome: semContato(p.nome), instagram: r.instagram?.[0] ?? null,
        trabalho: semContato([r.cargo, r.empresa, r.cidade].filter(Boolean).join(" · ")) || null,
        estagio: p.estagio, indicado: p.indicado, mora_fora: moraFora(p),
        temperatura: temperatura(p.ultimoContato, agora), ultima_acao_dela: emBrasilia(p.ultimoContato),
      };
    }),
  };
}

async function ficha(ctx: ServiceContext, idPessoa: string) {
  const p = await prisma.crmPerson.findFirst({
    where: { id: idPessoa, workspaceId: ctx.workspaceId },
    select: { ...selectLista, notas: { orderBy: { createdAt: "desc" }, take: 50, select: { texto: true, createdAt: true } } },
  });
  if (!p) throw new ApiError("Pessoa não encontrada", 404);
  const r = p.resumo as Resumo;
  return {
    id: p.id, nome: semContato(p.nome), instagram: r.instagram ?? [], grupos: p.grupos, estagio: p.estagio, indicado: p.indicado, mora_fora: moraFora(p),
    temperatura: temperatura(p.ultimoContato, new Date()), ultima_acao_dela: emBrasilia(p.ultimoContato),
    ...camposDoResumo(r),
    atendimento: { status: p.statusAtendimento, proximo_passo: p.proximoPasso && semContato(p.proximoPasso), ate: emBrasilia(p.proximoPassoAte)?.slice(0, 10) ?? null },
    notas_da_equipe: p.notas.map((n) => ({ quando: emBrasilia(n.createdAt), texto: semContato(n.texto) })),
    contato: `E-mail e telefone não passam pelo conector: estão na ficha do painel, em ${painel(p.id)}`, dados_atualizados_em: emBrasilia(p.importadoEm),
  };
}

async function linhaDoTempo(ctx: ServiceContext, f: z.infer<typeof linhaSchema>) {
  const p = await prisma.crmPerson.findFirst({ where: { id: f.id, workspaceId: ctx.workspaceId }, select: { id: true, nome: true, linhaDoTempo: true } });
  if (!p) throw new ApiError("Pessoa não encontrada", 404);
  const eventos = (p.linhaDoTempo as unknown as Evento[])
    .filter((e) => dataBrasilia(e.quando) && (!f.so_acoes_dela || ehAcaoDela(e)))
    .sort((a, b) => (a.quando < b.quando ? 1 : a.quando > b.quando ? -1 : 0));
  const depois = f.antes_de ? eventos.filter((e) => e.quando < f.antes_de!) : eventos;
  let pagina = depois.slice(0, f.limite);
  // Não parte um minuto no meio: a próxima página pede "antes deste minuto" e perderia o resto.
  const ultimo = pagina.at(-1)?.quando;
  if (ultimo) pagina = depois.filter((e) => e.quando >= ultimo);
  return {
    id: p.id, nome: semContato(p.nome), total: eventos.length, mostrando: pagina.length,
    continua_antes_de: pagina.length < depois.length ? ultimo : null,
    eventos: pagina.map((e) => ({ quando: e.quando, fonte: e.fonte, tipo: semContato(e.tipo), detalhe: vazio(e.detalhe) ? undefined : limpar(e.detalhe) })),
  };
}

function ler<T>(schema: z.ZodType<T>, args: unknown): T {
  const r = schema.safeParse(args);
  if (!r.success) throw new ApiError(`Argumentos inválidos: ${r.error.issues.map((i) => `${i.path.join(".") || "?"} (${i.message})`).join("; ")}`);
  return r.data;
}

export async function callCrmTool(ctx: ServiceContext, name: string, args: unknown) {
  switch (name) {
    case "crm_resumo": ler(z.object({}).strict(), args); return resumo(ctx);
    case "crm_buscar_pessoas": return buscar(ctx, ler(buscarSchema, args));
    case "crm_ficha": return ficha(ctx, ler(fichaSchema, args).id);
    case "crm_linha_do_tempo": return linhaDoTempo(ctx, ler(linhaSchema, args));
    default: throw new ApiError("Unknown tool", 404);
  }
}
