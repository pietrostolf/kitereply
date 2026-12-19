"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/client";
import { getCurrentWorkspaceContext } from "@/lib/workspace-access";

const STATUS = ["a_fazer", "em_conversa", "fechado", "nao_agora"];

async function pessoaDoWorkspace(id: string) {
  const ctx = await getCurrentWorkspaceContext();
  if (!ctx) throw new Error("sem login");
  const p = await prisma.crmPerson.findFirst({ where: { id, workspaceId: ctx.workspaceId }, select: { id: true } });
  if (!p) throw new Error("pessoa não encontrada");
  return p.id;
}

export async function salvarProximoPasso(form: FormData) {
  const id = await pessoaDoWorkspace(String(form.get("id")));
  const texto = String(form.get("proximoPasso") ?? "").trim().slice(0, 500);
  const ate = String(form.get("ate") ?? "");
  const status = String(form.get("status") ?? "a_fazer");
  await prisma.crmPerson.update({
    where: { id },
    data: {
      proximoPasso: texto || null,
      proximoPassoAte: /^\d{4}-\d{2}-\d{2}$/.test(ate) ? new Date(`${ate}T12:00:00-03:00`) : null,
      statusAtendimento: STATUS.includes(status) ? status : "a_fazer",
    },
  });
  revalidatePath(`/crm/${id}`);
}

export async function novaNota(form: FormData) {
  const id = await pessoaDoWorkspace(String(form.get("id")));
  const texto = String(form.get("texto") ?? "").trim().slice(0, 4000);
  if (!texto) return;
  const session = await auth();
  await prisma.crmNote.create({ data: { personId: id, texto, autor: session?.user?.email ?? "?" } });
  revalidatePath(`/crm/${id}`);
}
