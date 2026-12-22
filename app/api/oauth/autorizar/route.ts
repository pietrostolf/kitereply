import { apiError, ApiError } from "@/lib/integrations/http";
import { criarCodigo, lerPedido, origem, urlDeRetorno } from "@/lib/integrations/oauth";
import { getCurrentWorkspaceContext } from "@/lib/workspace-access";

/** Recebe o "Permitir" ou "Cancelar" da tela /conectar. */
export async function POST(request: Request) {
  try {
    const o = origem(request);
    // Só a nossa própria tela pode enviar este formulário (CSRF).
    if (request.headers.get("origin") !== o) throw new ApiError("Origem não permitida", 403);
    const ctx = await getCurrentWorkspaceContext();
    const form = new URLSearchParams(await request.text());
    if (!ctx) {
      form.delete("decisao");
      return new Response(null, { status: 303, headers: { Location: `${o}/login?callbackUrl=${encodeURIComponent(`/conectar?${form}`)}` } });
    }
    const pedido = lerPedido(form, o);
    const destino = form.get("decisao") === "permitir"
      ? urlDeRetorno(pedido, { code: await criarCodigo(pedido, ctx.userId, ctx.workspaceId), iss: o })
      : urlDeRetorno(pedido, { error: "access_denied", iss: o });
    return new Response(null, { status: 303, headers: { Location: destino, "Cache-Control": "no-store" } });
  } catch (e) { return apiError(e); }
}
