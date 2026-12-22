import { CRM_SCOPE, origem } from "@/lib/integrations/oauth";

/** RFC 8414: endereços do login do conector. */
export function GET(request: Request) {
  const o = origem(request);
  return Response.json({
    issuer: o,
    authorization_endpoint: `${o}/conectar`,
    token_endpoint: `${o}/api/oauth/token`,
    registration_endpoint: `${o}/api/oauth/registro`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [CRM_SCOPE],
  });
}
