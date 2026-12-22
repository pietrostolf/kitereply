import { createHash, randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "../app/generated/prisma/client";

const state = vi.hoisted(() => ({ db: undefined as unknown as import("../app/generated/prisma/client").PrismaClient, ctx: null as null | { userId: string; workspaceId: string; role: string } }));
vi.mock("@/lib/db/client", () => ({ get prisma() { return state.db; } }));
vi.mock("@/lib/workspace-access", () => ({ getCurrentWorkspaceContext: async () => state.ctx }));
vi.mock("ioredis", () => ({ default: class { status = "ready"; eval = async () => 1; listenerCount() { return 1; } } }));

import { POST as mcp } from "../app/api/mcp/route";
import { POST as autorizar } from "../app/api/oauth/autorizar/route";
import { POST as registro } from "../app/api/oauth/registro/route";
import { POST as token } from "../app/api/oauth/token/route";
import { callCrmTool, semContato } from "../lib/integrations/crm";
import { desconectar, redirectPermitido } from "../lib/integrations/oauth";

const O = "https://exemplo.test", VOLTA = "https://claude.ai/api/mcp/auth_callback";
const verifier = "v".repeat(64), challenge = createHash("sha256").update(verifier).digest("base64url");
const pedido = { client_id: "claude", redirect_uri: VOLTA, response_type: "code", code_challenge: challenge, code_challenge_method: "S256", resource: `${O}/api/mcp`, state: "abc&1" };

const permitir = (extra: Record<string, string> = {}, origin: string | null = O) =>
  autorizar(new Request(`${O}/api/oauth/autorizar`, { method: "POST", headers: origin ? { origin } : {}, body: new URLSearchParams({ ...pedido, decisao: "permitir", ...extra }).toString() }));
const pedirToken = (b: Record<string, string>) =>
  token(new Request(`${O}/api/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: "claude", ...b }).toString() }));
const rpc = (acesso: string, method: string, params?: unknown) =>
  mcp(new Request(`${O}/api/mcp`, { method: "POST", headers: { authorization: `Bearer ${acesso}`, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }));
async function codigo() { return new URL((await permitir()).headers.get("location")!).searchParams.get("code")!; }
async function entrar() {
  const r = await pedirToken({ grant_type: "authorization_code", code: await codigo(), redirect_uri: VOLTA, code_verifier: verifier });
  return (await r.json()) as { access_token: string; refresh_token: string };
}
async function usar(acesso: string, name: string, args: unknown = {}) {
  const { result } = await (await rpc(acesso, "tools/call", { name, arguments: args })).json();
  return result.isError ? { erro: result.content[0].text } : JSON.parse(result.content[0].text);
}

const databaseUrl = process.env.TEST_DATABASE_URL;
const schema = `conector_${randomBytes(4).toString("hex")}`;
let sql: Client;

describe("regras sem banco", () => {
  it("só aceita voltar para o Claude", () => {
    expect(redirectPermitido(VOLTA)).toBe(true);
    expect(redirectPermitido("http://localhost:8080/callback")).toBe(true);
    for (const u of ["https://claude.ai.mau.test/api/mcp/auth_callback", "https://claude.ai/api/mcp/auth_callback?x=1", "http://localhost:80@mau.test/callback", "https://mau.test/callback", "http://localhost/callback"]) expect(redirectPermitido(u)).toBe(false);
  });
  it("tira e-mail e telefone do texto e mantém datas", () => {
    expect(semContato("me chama em ana.b@gmail.com ou +55 (41) 99999-1234")).toBe("me chama em [e-mail] ou [telefone]");
    expect(semContato("meu zap é 41999991234")).toBe("meu zap é [telefone]");
    expect(semContato("zap 99999-1234 ou 9 9999 1234")).toBe("zap [telefone] ou [telefone]");
    // código de anúncio da Meta na origem da compra não é telefone; número de cartão e dois celulares seguidos continuam de fora
    expect(semContato("instagram-video-ultima-semana-120255266362380528")).toBe("instagram-video-ultima-semana-120255266362380528");
    expect(semContato("ligar em 2026-12-23 41999991234")).toBe("ligar em 2026-12-23 [telefone]");
    expect(semContato("2026-12-23 (41) 99999-1234, de 2026-12-21 2026-12-22 17:47")).toBe("2026-12-23 [telefone], de 2026-12-21 2026-12-22 17:47");
    expect(semContato("4111111111111111 ou 41999991234 41988887777")).toBe("[telefone] ou [telefone]");
    expect(semContato("de 2024-2026, 19.12.2026, R$ 9.999,00")).toBe("de 2024-2026, 19.12.2026, R$ 9.999,00");
    expect(semContato("2026-12-21 17:47 · 19/12/2026 · R$ 1.447,45")).toBe("2026-12-21 17:47 · 19/12/2026 · R$ 1.447,45");
  });
  it("registro automático só para o Claude", async () => {
    const reg = (u: string) => registro(new Request(`${O}/x`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "x", redirect_uris: [u] }) }));
    expect((await (await reg(VOLTA)).json()).client_id).toBe("claude");
    expect((await reg("https://mau.test/cb")).status).toBe(400);
  });
});

describe.skipIf(!databaseUrl)("conector do CRM no Postgres", () => {
  beforeAll(async () => {
    vi.stubEnv("REDIS_URL", "redis://localhost:6379"); vi.stubEnv("NEXTAUTH_URL", O); vi.stubEnv("ALLOWED_EMAILS", "dona@exemplo.test,equipe@exemplo.test");
    sql = new Client({ connectionString: databaseUrl }); await sql.connect();
    await sql.query(`CREATE SCHEMA "${schema}"`); await sql.query(`SET search_path TO "${schema}"`);
    const root = path.join(__dirname, "..", "prisma", "migrations");
    for (const d of readdirSync(root, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => x.name).sort()) await sql.query(readFileSync(path.join(root, d, "migration.sql"), "utf8"));
    state.db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl, max: 1 }, { schema }) });
    for (const [id, email] of [["dona", "dona@exemplo.test"], ["equipe", "equipe@exemplo.test"]]) await state.db.user.create({ data: { id, email } });
    for (const id of ["ws", "outro", "terceiro"]) await state.db.workspace.create({ data: { id, name: id, ownerId: "dona", members: { create: { userId: "dona", role: "OWNER" } } } });
    await state.db.workspaceMember.create({ data: { workspaceId: "ws", userId: "equipe", role: "ADMIN" } });
    const pessoa = (id: string, workspaceId: string, nome: string, extra: object, ultimo: Date | null) => state.db.crmPerson.create({ data: {
      id, workspaceId, nome, email: `${id}@secreto.test`, grupos: ["workshop_dez_pago"], estagio: "Workshop", indicado: "Journey", temperatura: "fria", ultimoContato: ultimo, importadoEm: new Date(),
      resumo: { nome, instagram: [`${id}_ig`], email: `${id}@secreto.test`, celular: "+5541999991234", liquido_total_reais: 86.76, ...extra }, fontes: { kiwify: { x: [{ celular: "+5541999991234" }] } },
      linhaDoTempo: [
        { quando: "2026-12-20 10:00", fonte: "instagram_dm", tipo: "mensagem dela", detalhe: `meu e-mail é ${id}@secreto.test` },
        { quando: "2026-12-20 10:00", fonte: "instagram_dm", tipo: "mensagem da conta", detalhe: "oi" },
        { quando: "2026-12-21", fonte: "kiwify", tipo: "pedido: paid", detalhe: { metodo: "pix" } },
        { quando: "2024-05", fonte: "linkedin", tipo: "começou como Estilista", detalhe: null },
      ] } });
    await pessoa("nathaly", "ws", "Náthaly Souza", { cargo: "Estilista", cidade: "São Paulo", sonho: "Morar em Paris" }, new Date());
    await pessoa("bia", "ws", "Bia Rocha", { cargo: "Modelista" }, null);
    await pessoa("semnome", "terceiro", "semnome@secreto.test", { cargo: "zap 41999991234", portfolio: "https://wa.me/5541999991234", pais_kiwify: "ca" }, new Date());
    await state.db.crmPerson.update({ where: { id: "semnome" }, data: { moraFora: true } });
    await pessoa("alheia", "outro", "Pessoa de Outro", {}, new Date());
    await state.db.crmNote.create({ data: { personId: "nathaly", autor: "dona@exemplo.test", texto: "ligar em 41 99999-1234" } });
  }, 120_000);
  afterAll(async () => { await state.db?.$disconnect(); if (sql) { await sql.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await sql.end(); } });
  beforeEach(() => { state.ctx = { userId: "equipe", workspaceId: "ws", role: "ADMIN" }; });

  it("sem token responde 401 e aponta o login", async () => {
    const r = await rpc(`crma_${"a".repeat(43)}`, "tools/list");
    expect(r.status).toBe(401);
    expect(r.headers.get("www-authenticate")).toContain(`resource_metadata="${O}/.well-known/oauth-protected-resource/api/mcp"`);
  });
  it("aceita o Origin do Claude e recusa outros", async () => {
    const com = (origin: string) => mcp(new Request(`${O}/api/mcp`, { method: "POST", headers: { origin } }));
    expect((await com("https://claude.ai")).status).toBe(401);
    expect((await com("https://mau.test")).status).toBe(403);
  });
  it("permitir devolve o código e o state; cancelar não cria nada", async () => {
    const u = new URL((await permitir()).headers.get("location")!);
    expect(u.origin + u.pathname).toBe(VOLTA); expect(u.searchParams.get("state")).toBe("abc&1"); expect(u.searchParams.get("code")).toMatch(/^crmc_/);
    const antes = await state.db.mcpConnection.count();
    expect(new URL((await permitir({ decisao: "cancelar" })).headers.get("location")!).searchParams.get("error")).toBe("access_denied");
    expect(await state.db.mcpConnection.count()).toBe(antes);
  });
  it("recusa outra origem, falta de login e pedidos alterados", async () => {
    expect((await permitir({}, "https://mau.test")).status).toBe(403);
    expect((await permitir({}, null)).status).toBe(403);
    expect((await permitir({ redirect_uri: "https://mau.test/cb" })).status).toBe(400);
    expect((await permitir({ code_challenge_method: "plain" })).status).toBe(400);
    expect((await permitir({ resource: "https://mau.test/api/mcp" })).status).toBe(400);
    state.ctx = null; const r = await permitir(); expect(r.status).toBe(303); expect(r.headers.get("location")).toMatch(/^https:\/\/exemplo\.test\/login\?callbackUrl=%2Fconectar/);
  });
  it("código: exige a prova certa, vale uma vez só e vence", async () => {
    const code = await codigo(), b = { grant_type: "authorization_code", code, redirect_uri: VOLTA, code_verifier: verifier };
    expect((await pedirToken({ ...b, code_verifier: "x".repeat(64) })).status).toBe(400);
    expect((await pedirToken({ ...b, redirect_uri: "http://localhost:1/callback" })).status).toBe(400);
    const dois = await Promise.all([pedirToken(b), pedirToken(b)]);
    expect(dois.map((r) => r.status).sort()).toEqual([200, 400]);
    const velho = await codigo();
    await state.db.mcpConnection.updateMany({ where: { codeHash: { not: null } }, data: { codeExpiresAt: new Date(0) } });
    expect((await pedirToken({ ...b, code: velho })).status).toBe(400);
  });
  it("renovação troca os dois tokens e mata os antigos", async () => {
    const a = await entrar();
    const b = await (await pedirToken({ grant_type: "refresh_token", refresh_token: a.refresh_token })).json();
    expect((await rpc(b.access_token, "tools/list")).status).toBe(200);
    expect((await rpc(a.access_token, "tools/list")).status).toBe(401);
    expect((await pedirToken({ grant_type: "refresh_token", refresh_token: a.refresh_token })).status).toBe(400);
  });
  it("para na hora ao desligar, sair do workspace ou sair da lista de e-mails", async () => {
    const a = await entrar(); const c = await state.db.mcpConnection.findFirstOrThrow({ orderBy: { createdAt: "desc" } });
    await desconectar(c.id, "dona", "ws", false); expect((await rpc(a.access_token, "ping")).status).toBe(200);
    await desconectar(c.id, "dona", "ws", true); expect((await rpc(a.access_token, "ping")).status).toBe(401);
    const b = await entrar();
    vi.stubEnv("ALLOWED_EMAILS", "dona@exemplo.test"); expect((await rpc(b.access_token, "ping")).status).toBe(401);
    vi.stubEnv("ALLOWED_EMAILS", "dona@exemplo.test,equipe@exemplo.test"); expect((await rpc(b.access_token, "ping")).status).toBe(200);
    await state.db.workspaceMember.delete({ where: { workspaceId_userId: { workspaceId: "ws", userId: "equipe" } } });
    expect((await rpc(b.access_token, "ping")).status).toBe(401);
    await state.db.workspaceMember.create({ data: { workspaceId: "ws", userId: "equipe", role: "ADMIN" } });
  });
  it("lê só o próprio workspace, sem e-mail nem telefone, e não grava no CRM", async () => {
    const { access_token: t } = await entrar();
    const antes = await state.db.crmPerson.findMany({ orderBy: { id: "asc" } });
    const lista = (await (await rpc(t, "tools/list")).json()).result.tools;
    expect(lista.map((x: { name: string }) => x.name)).toEqual(["crm_resumo", "crm_buscar_pessoas", "crm_ficha", "crm_linha_do_tempo"]);
    expect(lista.every((x: { annotations: { readOnlyHint: boolean } }) => x.annotations.readOnlyHint)).toBe(true);
    const tudo = [await usar(t, "crm_resumo"), await usar(t, "crm_buscar_pessoas"), await usar(t, "crm_ficha", { id: "nathaly" }), await usar(t, "crm_linha_do_tempo", { id: "nathaly" })];
    expect(tudo[0].pessoas).toBe(2); expect(tudo[1].total).toBe(2); expect(tudo[2].sonho).toBe("Morar em Paris");
    expect(JSON.stringify(tudo)).not.toMatch(/secreto\.test|99999|86\.76|Pessoa de Outro/);
    expect(await usar(t, "crm_ficha", { id: "alheia" })).toEqual({ erro: "Pessoa não encontrada" });
    expect(await usar(t, "crm_linha_do_tempo", { id: "alheia" })).toEqual({ erro: "Pessoa não encontrada" });
    expect((await usar(t, "list_campaigns")).erro).toBe("Unknown tool");
    expect(await state.db.crmPerson.findMany({ orderBy: { id: "asc" } })).toEqual(antes);
  });
  it("quem entrou sem nome não mostra o e-mail, e mora_fora falso não vira fato", async () => {
    const c = { workspaceId: "terceiro", keyId: "x", scopes: ["crm:read"] };
    const tudo = JSON.stringify([await callCrmTool(c, "crm_resumo", {}), await callCrmTool(c, "crm_buscar_pessoas", {}), await callCrmTool(c, "crm_ficha", { id: "semnome" }), await callCrmTool(c, "crm_linha_do_tempo", { id: "semnome" })]);
    expect(tudo).not.toMatch(/secreto\.test|99999/);
    expect((await callCrmTool(c, "crm_buscar_pessoas", { busca: "semnome@secreto" }) as { total: number }).total).toBe(0);
    expect(tudo).toContain("provável, só pelo país da cobrança (CA)"); expect(tudo).not.toContain('"mora_fora":true');
    const { access_token: t } = await entrar();
    expect(JSON.stringify(await usar(t, "crm_buscar_pessoas"))).not.toContain('"mora_fora":false');
  });
  it("busca sem acento, filtra e avisa filtro errado", async () => {
    const { access_token: t } = await entrar();
    const nomes = async (a: unknown) => (await usar(t, "crm_buscar_pessoas", a)).pessoas.map((p: { id: string }) => p.id);
    expect(await nomes({ busca: "nathaly paris" })).toEqual(["nathaly"]);
    expect(await nomes({ busca: "@bia_ig" })).toEqual(["bia"]);
    expect(await nomes({ temperatura: "fria" })).toEqual(["bia"]);
    expect(await nomes({ temperatura: "quente", grupo: "workshop_dez_pago" })).toEqual(["nathaly"]);
    expect((await usar(t, "crm_buscar_pessoas", { grupo: "dezembro" })).erro).toContain("grupo");
  });
  it("linha do tempo: mais novo primeiro, página sem perder evento do mesmo minuto", async () => {
    const { access_token: t } = await entrar();
    const p1 = await usar(t, "crm_linha_do_tempo", { id: "bia", limite: 2 });
    expect(p1.eventos.map((e: { quando: string }) => e.quando)).toEqual(["2026-12-21", "2026-12-20 10:00", "2026-12-20 10:00"]);
    const p2 = await usar(t, "crm_linha_do_tempo", { id: "bia", limite: 2, antes_de: p1.continua_antes_de });
    expect(p2.eventos).toHaveLength(1); expect(p2.continua_antes_de).toBeNull();
    expect((await usar(t, "crm_linha_do_tempo", { id: "bia", antes_de: "2024-05" })).eventos).toEqual([]);
    expect((await usar(t, "crm_linha_do_tempo", { id: "bia", so_acoes_dela: true })).total).toBe(1);
  });
});
