/** Como ligar o CRM no Claude, e as ligações ativas. */
import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db/client";
import { desconectar } from "@/lib/integrations/oauth";
import { getCurrentWorkspaceContext } from "@/lib/workspace-access";

export const dynamic = "force-dynamic";

async function desligar(form: FormData) {
  "use server";
  const ctx = await getCurrentWorkspaceContext();
  if (!ctx) throw new Error("sem login");
  await desconectar(String(form.get("id")), ctx.userId, ctx.workspaceId, ctx.role === "OWNER");
  revalidatePath("/crm/conector");
}

const data = (d: Date | null) => (d ? new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(d) : "nunca");

export default async function ConectorPage() {
  const ctx = await getCurrentWorkspaceContext();
  if (!ctx) redirect("/login");
  const ligacoes = await prisma.mcpConnection.findMany({
    where: { workspaceId: ctx.workspaceId, revokedAt: null, refreshExpiresAt: { gt: new Date() }, ...(ctx.role === "OWNER" ? {} : { userId: ctx.userId }) },
    orderBy: { createdAt: "desc" },
    select: { id: true, cliente: true, createdAt: true, lastUsedAt: true, user: { select: { email: true } } },
  });
  const url = `${new URL(process.env.NEXTAUTH_URL ?? "http://localhost:3000").origin}/api/mcp`;

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <Link href="/crm" className="text-sm text-muted">← CRM</Link>
        <h1 className="text-xl font-semibold mt-2">Conector do Claude</h1>
        <p className="text-sm text-muted mt-1">Pergunte sobre as pessoas do CRM direto no Claude. Ele só lê.</p>
      </div>
      <ol className="list-decimal pl-5 text-sm space-y-2">
        <li>No Claude, abra os conectores e escolha adicionar um conector personalizado.</li>
        <li>Nome: <b>CRM Moda na Mochila</b>. Endereço: <code className="bg-surface px-1.5 py-0.5 rounded select-all">{url}</code></li>
        <li>Clique em conectar e depois em <b>Permitir</b>.</li>
      </ol>
      <div>
        <h2 className="text-sm font-medium mb-2">Ligações ativas</h2>
        {ligacoes.length === 0 && <p className="text-sm text-muted">Nenhuma.</p>}
        {ligacoes.map((l) => (
          <form key={l.id} action={desligar} className="flex items-center justify-between gap-3 py-2 border-b border-border text-sm">
            <input type="hidden" name="id" value={l.id} />
            <span>{l.cliente} · {l.user.email}<span className="block text-xs text-muted">Ligado em {data(l.createdAt)} · último uso: {data(l.lastUsedAt)}</span></span>
            <button className="text-red-700">Desligar</button>
          </form>
        ))}
      </div>
    </div>
  );
}
