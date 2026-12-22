/**
 * CRM: campos calculados a partir do resumo de cada pessoa (crm_base.json).
 * Regras aprovadas pelo Pietro em 18/12/2026 (automacoesInsta/crm/desenho-campos.md).
 */

export interface CrmResumo {
  nome: string;
  grupos: string[];
  comprou: string[];
  pais_kiwify?: string | null;
  linkedin_certeza?: string | null;
  linkedin_local?: string | null;
  cidade_dos_sonhos?: string | null;
  meta_2027?: string | null;
  sonho?: string | null;
  etapa_jornada_manychat?: string | null;
  segue_mnm?: boolean | null;
  n_mensagens_dm?: number;
  n_comentarios?: number;
  n_cliques?: number;
  na_comunidade?: boolean;
  ultimo_contato?: string | null;
  dificuldades?: string[] | null;
  /** O que a própria pessoa disse ou publicou; vale mais que o país da cobrança. */
  mora_fora?: boolean | null;
}

const BRASIL = /brazil|brasil|federal district/i;

export function estagio(r: CrmResumo): string {
  const c = r.comprou.join(" | ");
  if (/bootcamp/i.test(c)) return "Bootcamp";
  if (/conversa de carreira|prepara|consultoria|análise de cv/i.test(c)) return "Consultoria";
  if (/journey|english/i.test(c)) return "Aluna";
  if (/workshop/i.test(c)) return "Workshop";
  return "Lead";
}

export function moraFora(r: CrmResumo): boolean {
  if (r.mora_fora != null) return r.mora_fora;
  if (r.pais_kiwify && r.pais_kiwify.toLowerCase() !== "br") return true;
  return r.linkedin_certeza === "confirmado" && !!r.linkedin_local && !BRASIL.test(r.linkedin_local);
}

export function temSonho(r: CrmResumo): boolean {
  return !!(r.sonho || r.cidade_dos_sonhos || r.meta_2027 || r.etapa_jornada_manychat);
}

/** mora fora → Bootcamp; já tem Journey → consultoria; trava no inglês → English; lead → Workshop; resto → Journey */
export function indicado(r: CrmResumo): string {
  const e = estagio(r);
  if (e === "Bootcamp") return "—";
  if (moraFora(r)) return "Bootcamp";
  if (r.comprou.some((p) => /journey/i.test(p))) return "Consultoria";
  if ((r.dificuldades ?? []).some((d) => /ingl/i.test(d))) return "English";
  if (e === "Lead") return "Workshop";
  return "Journey";
}

export function sinais(r: CrmResumo): number {
  let s = 0;
  if (r.comprou.length) s += 20;
  if ((r.n_cliques ?? 0) > 0) s += 10;
  if ((r.n_mensagens_dm ?? 0) > 0) s += 10;
  if ((r.n_comentarios ?? 0) > 0) s += 5;
  if (r.segue_mnm) s += 5;
  if (r.na_comunidade) s += 15;
  if (r.grupos.some((g) => /tentou|carrinho/.test(g))) s += 15;
  if (temSonho(r)) s += 10;
  return Math.min(100, s);
}

type Evento = { quando: string; fonte: string; tipo: string };

/** Ações que a própria pessoa fez. Mensagem nossa, DM automática, compra paga, LinkedIn e seguir não contam. */
export function ehAcaoDela(e: Evento): boolean {
  const t = e.tipo;
  switch (e.fonte) {
    case "instagram_dm": return t.startsWith("mensagem dela");
    case "instagram": return /^comentou|^marcou/.test(t);
    case "kitereply": return /clique|\(dela\)/.test(t);
    case "kiwify": return /carrinho|: (refused|waiting_payment)$/.test(t);
    case "comunidade": return /^coment|^post|^tarefa|^último dia/.test(t);
    case "toolkit": return /login|última vez/.test(t);
    case "whatsapp": return t.startsWith("mensagem dela");
    case "gravacao": return true;
    default: return false;
  }
}

/** Data da ação mais recente dela ("AAAA-MM-DD HH:MM"), ou null. */
export function ultimaAcaoDela(eventos: Evento[]): string | null {
  let max: string | null = null;
  for (const e of eventos) if (ehAcaoDela(e) && (!max || e.quando > max)) max = e.quando;
  return max;
}

/** Limites da temperatura para filtrar no banco: quente = ação depois de `quente`; morna = depois de `morna`. */
export function limitesTemperatura(agora: Date) {
  return { quente: new Date(agora.getTime() - 7 * 86_400_000), morna: new Date(agora.getTime() - 30 * 86_400_000) };
}

/** Última ação dela em até 7 dias = quente; até 30 = morna; senão fria. */
export function temperatura(ultimo: Date | null, agora: Date): string {
  if (!ultimo) return "fria";
  const dias = (agora.getTime() - ultimo.getTime()) / 86_400_000;
  if (dias <= 7) return "quente";
  if (dias <= 30) return "morna";
  return "fria";
}

/** "2026-12-17 17:55" (Brasília) ou "2024-11-05" → Date. */
export function dataBrasilia(s: string | null | undefined): Date | null {
  if (!s) return null;
  const m = s.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?(?:[ T](\d{2}):(\d{2}))?/);
  if (!m) return null;
  const [, y, mo, d = "01", h = "12", mi = "00"] = m;
  const t = Date.parse(`${y}-${mo}-${d}T${h}:${mi}:00-03:00`);
  return Number.isNaN(t) ? null : new Date(t);
}

/** Link do WhatsApp. Celular sem "+" e com 10 ou 11 dígitos é do Brasil: ganha o 55. */
export function linkWhatsApp(cel: string | null | undefined): string | null {
  if (!cel) return null;
  let n = cel.replace(/\D/g, "");
  if (!cel.trim().startsWith("+")) {
    n = n.replace(/^0+/, "");
    if (n.length === 10 || n.length === 11) n = "55" + n;
  }
  return n.length >= 10 ? `https://wa.me/${n}` : null;
}
