import { OAuthError, origem, trocarToken } from "@/lib/integrations/oauth";

export async function POST(request: Request) {
  const headers = { "Cache-Control": "no-store", Pragma: "no-cache" };
  try {
    if (!request.headers.get("content-type")?.includes("application/x-www-form-urlencoded")) throw new OAuthError("invalid_request", "Form body required");
    const corpo = Number(request.headers.get("content-length") ?? 0) > 16_384 ? null : await request.text();
    if (corpo === null || corpo.length > 16_384) throw new OAuthError("invalid_request", "Body too large");
    return Response.json(await trocarToken(new URLSearchParams(corpo), origem(request)), { headers });
  } catch (e) {
    if (e instanceof OAuthError) return Response.json({ error: e.codigo, error_description: e.message }, { status: e.codigo === "invalid_client" ? 401 : 400, headers });
    return Response.json({ error: "server_error" }, { status: 500, headers });
  }
}
