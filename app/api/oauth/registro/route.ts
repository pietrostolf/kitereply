import { z } from "zod";
import { ApiError, readJson } from "@/lib/integrations/http";
import { CLIENT_ID, CRM_SCOPE, redirectPermitido } from "@/lib/integrations/oauth";

const schema = z.object({ redirect_uris: z.array(z.string().max(500)).min(1).max(10) }).loose();

/** Registro automático (RFC 7591). Não grava nada: aceita só o Claude e devolve sempre o mesmo client_id. */
export async function POST(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  try {
    const r = schema.safeParse(await readJson(request));
    if (!r.success || !r.data.redirect_uris.every(redirectPermitido)) {
      return Response.json({ error: "invalid_redirect_uri", error_description: "Only Claude callback URLs are allowed" }, { status: 400, headers });
    }
    return Response.json({
      client_id: CLIENT_ID, client_name: "Claude", redirect_uris: r.data.redirect_uris, scope: CRM_SCOPE,
      grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none",
    }, { status: 201, headers });
  } catch (e) {
    return Response.json({ error: "invalid_client_metadata" }, { status: e instanceof ApiError ? e.status : 500, headers });
  }
}
