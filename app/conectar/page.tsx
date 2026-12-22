/** Tela de permissão do conector: "o Claude pode ler o CRM?" */
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { ApiError } from "@/lib/integrations/http";
import { lerPedido } from "@/lib/integrations/oauth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Conectar o Claude ao CRM", robots: { index: false } };

const CAMPOS = ["client_id", "redirect_uri", "response_type", "code_challenge", "code_challenge_method", "resource", "scope", "state"];

export default async function ConectarPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const p = new URLSearchParams();
  for (const k of CAMPOS) if (typeof sp[k] === "string") p.set(k, sp[k]);

  let erro: string | null = null, destino = "";
  try {
    const o = new URL(process.env.NEXTAUTH_URL ?? "http://localhost:3000").origin;
    destino = new URL(lerPedido(p, o).redirectUri).host;
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    erro = e.message;
  }

  const session = erro ? null : await auth();
  if (!erro && !session?.user?.id) redirect(`/login?callbackUrl=${encodeURIComponent(`/conectar?${p}`)}`);

  return (
    <main className="min-h-screen flex items-center justify-center px-6">
      <div className="panel rounded p-8 w-full max-w-md">
        {erro ? (
          <>
            <h1 className="text-lg font-semibold">Não deu para conectar</h1>
            <p className="text-sm text-muted mt-3">{erro}. Volte ao Claude e tente conectar de novo.</p>
          </>
        ) : (
          <form method="post" action="/api/oauth/autorizar">
            {[...p].map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
            <h1 className="text-lg font-semibold">O Claude pode ler o CRM?</h1>
            <p className="text-sm mt-3">Ele vai poder consultar as fichas, a linha do tempo e as notas das pessoas do CRM do Moda na Mochila.</p>
            <p className="text-sm font-medium mt-3">Só permita se foi você que começou esta ligação agora, no seu Claude. Se recebeu este link de alguém, cancele.</p>
            <ul className="text-sm text-muted mt-3 list-disc pl-5 space-y-1">
              <li>Só leitura: não muda nada e não manda mensagem.</li>
              <li>E-mail e telefone não vão junto.</li>
              <li>Dá para desligar quando quiser em CRM → Conector.</li>
            </ul>
            <p className="text-xs text-muted mt-4">Você entrou como {session?.user?.email}. Depois de permitir, você volta para {destino}.</p>
            <div className="flex gap-3 mt-6">
              <button name="decisao" value="permitir" className="rounded bg-accent px-5 py-2.5 text-sm font-semibold text-white">Permitir</button>
              <button name="decisao" value="cancelar" className="rounded border border-border px-5 py-2.5 text-sm">Cancelar</button>
            </div>
          </form>
        )}
      </div>
    </main>
  );
}
