/**
 * Login do conector do CRM no Claude (OAuth 2.1, código + PKCE).
 *
 * Só existe um cliente (o Claude), e ele só pode voltar para os endereços de
 * redirectPermitido(). Por isso o "registro automático" não grava nada: devolve
 * sempre o mesmo client_id. Tokens são aleatórios e o banco guarda só o hash.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/db/client";
import { isEmailAllowedToSignIn } from "@/lib/env";
import { enforceRateLimit, type ServiceContext } from "./auth";
import { ApiError } from "./http";

export const CLIENT_ID = "claude";
export const CRM_SCOPE = "crm:read";
const CODIGO_MS = 5 * 60_000;
const ACESSO_MS = 8 * 3_600_000;
const RENOVACAO_MS = 90 * 86_400_000;

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const segredo = (prefixo: string) => `${prefixo}_${randomBytes(32).toString("base64url")}`;

export const origem = (request: Request) => new URL(process.env.NEXTAUTH_URL ?? request.url).origin;
export const recurso = (o: string) => `${o}/api/mcp`;

export function redirectPermitido(uri: string): boolean {
  if (uri === "https://claude.ai/api/mcp/auth_callback" || uri === "https://claude.com/api/mcp/auth_callback") return true;
  // Claude Code abre uma porta no próprio computador (RFC 8252).
  return /^http:\/\/(localhost|127\.0\.0\.1):\d{1,5}\/callback$/.test(uri);
}

export type Pedido = { redirectUri: string; codeChallenge: string; state: string | null };

/** Lê e confere o pedido de autorização. Erro aqui nunca redireciona: mostra na tela. */
export function lerPedido(p: URLSearchParams, o: string): Pedido {
  const redirectUri = p.get("redirect_uri") ?? "";
  if (p.get("client_id") !== CLIENT_ID) throw new ApiError("Aplicativo desconhecido");
  if (!redirectPermitido(redirectUri)) throw new ApiError("Endereço de retorno não permitido");
  if (p.get("response_type") !== "code") throw new ApiError("Tipo de resposta não aceito");
  const codeChallenge = p.get("code_challenge") ?? "";
  if (p.get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(codeChallenge)) throw new ApiError("Falta a prova de segurança (PKCE S256)");
  const alvo = p.get("resource");
  if (alvo && alvo.replace(/\/$/, "") !== recurso(o)) throw new ApiError("Este login não é para este conector");
  return { redirectUri, codeChallenge, state: p.get("state") };
}

export async function criarCodigo(pedido: Pedido, userId: string, workspaceId: string): Promise<string> {
  const code = segredo("crmc");
  await prisma.mcpConnection.create({
    data: {
      userId, workspaceId, redirectUri: pedido.redirectUri, codeChallenge: pedido.codeChallenge,
      cliente: pedido.redirectUri.startsWith("https://") ? "Claude" : "Claude Code",
      codeHash: hash(code), codeExpiresAt: new Date(Date.now() + CODIGO_MS),
    },
  });
  return code;
}

export function urlDeRetorno(pedido: Pedido, extra: Record<string, string>): string {
  const u = new URL(pedido.redirectUri);
  for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v);
  if (pedido.state !== null) u.searchParams.set("state", pedido.state);
  return u.toString();
}

export class OAuthError extends Error {
  constructor(public codigo: string, message: string) { super(message); }
}

function tokensNovos() {
  const access = segredo("crma"), refresh = segredo("crmr"), agora = Date.now();
  return {
    dados: {
      accessHash: hash(access), accessExpiresAt: new Date(agora + ACESSO_MS),
      refreshHash: hash(refresh), refreshExpiresAt: new Date(agora + RENOVACAO_MS),
    },
    resposta: { access_token: access, token_type: "Bearer", expires_in: ACESSO_MS / 1000, refresh_token: refresh, scope: CRM_SCOPE },
  };
}

/** Continua com acesso? Saiu do workspace ou da lista de e-mails = o conector para na hora. */
async function temAcesso(userId: string, workspaceId: string): Promise<boolean> {
  const m = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } }, select: { user: { select: { email: true } } },
  });
  return !!m && isEmailAllowedToSignIn(m.user.email);
}

export async function trocarToken(p: URLSearchParams, o: string) {
  if (p.get("client_id") !== CLIENT_ID) throw new OAuthError("invalid_client", "Unknown client");
  const alvo = p.get("resource");
  if (alvo && alvo.replace(/\/$/, "") !== recurso(o)) throw new OAuthError("invalid_target", "Unknown resource");
  const agora = new Date();
  const tipo = p.get("grant_type");
  const invalido = new OAuthError("invalid_grant", "Invalid, expired or used grant");

  if (tipo === "authorization_code") {
    const codeHash = hash(p.get("code") ?? "");
    const c = await prisma.mcpConnection.findUnique({ where: { codeHash } });
    if (!c || c.revokedAt || c.codeExpiresAt <= agora || c.redirectUri !== p.get("redirect_uri")) throw invalido;
    const prova = createHash("sha256").update(p.get("code_verifier") ?? "").digest("base64url");
    if (!timingSafeEqual(Buffer.from(hash(prova)), Buffer.from(hash(c.codeChallenge)))) throw invalido;
    if (!(await temAcesso(c.userId, c.workspaceId))) throw invalido;
    const t = tokensNovos();
    // O where com o hash garante uso único mesmo com dois pedidos ao mesmo tempo.
    const r = await prisma.mcpConnection.updateMany({ where: { id: c.id, codeHash, revokedAt: null }, data: { codeHash: null, ...t.dados } });
    if (r.count !== 1) throw invalido;
    return t.resposta;
  }

  if (tipo === "refresh_token") {
    const refreshHash = hash(p.get("refresh_token") ?? "");
    const c = await prisma.mcpConnection.findUnique({ where: { refreshHash } });
    if (!c || c.revokedAt || !c.refreshExpiresAt || c.refreshExpiresAt <= agora) throw invalido;
    if (!(await temAcesso(c.userId, c.workspaceId))) throw invalido;
    const t = tokensNovos();
    const r = await prisma.mcpConnection.updateMany({ where: { id: c.id, refreshHash, revokedAt: null }, data: t.dados });
    if (r.count !== 1) throw invalido;
    return t.resposta;
  }
  throw new OAuthError("unsupported_grant_type", "Use authorization_code or refresh_token");
}

export async function autenticarConector(token: string): Promise<ServiceContext> {
  const c = await prisma.mcpConnection.findUnique({ where: { accessHash: hash(token) } });
  if (!c || c.revokedAt || !c.accessExpiresAt || c.accessExpiresAt <= new Date()) throw new ApiError("Invalid or expired token", 401);
  if (!(await temAcesso(c.userId, c.workspaceId))) throw new ApiError("Invalid or expired token", 401);
  await enforceRateLimit(c.id);
  await prisma.mcpConnection.update({ where: { id: c.id }, data: { lastUsedAt: new Date() } });
  return { workspaceId: c.workspaceId, keyId: c.id, scopes: [CRM_SCOPE] };
}

export async function desconectar(id: string, userId: string, workspaceId: string, dono: boolean) {
  await prisma.mcpConnection.updateMany({
    where: { id, workspaceId, revokedAt: null, ...(dono ? {} : { userId }) },
    data: { revokedAt: new Date(), codeHash: null, accessHash: null, refreshHash: null },
  });
}
