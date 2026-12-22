/** Peças pequenas do CRM (servidor). */
export const TEMP_CLASSE: Record<string, string> = {
  quente: "bg-red-50 text-red-700",
  morna: "bg-amber-50 text-amber-700",
  fria: "bg-surface text-muted",
};

export function Pill({ children, className = "bg-surface text-muted" }: { children: React.ReactNode; className?: string }) {
  return <span className={`inline-block text-xs px-2 py-0.5 rounded ${className}`}>{children}</span>;
}

export function Metrica({ label, valor }: { label: string; valor: number | string }) {
  return (
    <div className="rounded bg-surface p-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="text-2xl font-semibold mt-1">{valor}</p>
    </div>
  );
}

export const GRUPOS: Record<string, string> = {
  workshop_dez_pago: "Workshop dez",
  workshop_out_pago: "Workshop out",
  workshop_dez_tentou: "Tentou dez",
  workshop_out_tentou: "Tentou out",
  carrinho: "Carrinho",
  workshop_out_planilha: "Workshop out (planilha)",
};
