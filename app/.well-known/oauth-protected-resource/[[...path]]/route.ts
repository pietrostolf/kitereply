import { CRM_SCOPE, origem, recurso } from "@/lib/integrations/oauth";

/** RFC 9728: diz ao Claude qual login usar para este conector. */
export function GET(request: Request) {
  const o = origem(request);
  return Response.json({
    resource: recurso(o), resource_name: "CRM Moda na Mochila", authorization_servers: [o],
    scopes_supported: [CRM_SCOPE], bearer_methods_supported: ["header"],
  });
}
