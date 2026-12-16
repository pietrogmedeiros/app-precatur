"use client";

import { Info } from "lucide-react";
import { fechaMoeda, maskMoeda } from "@/lib/masks";

export const inputClass =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function Campo({ label, dica, children }: { label: string; dica?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {dica ? <span className="block text-xs text-muted-foreground">{dica}</span> : null}
    </label>
  );
}

export function Dinheiro({ label, valor, onChange, dica }: {
  label: string; valor: string; onChange: (v: string) => void; dica?: string;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium">{label}</span>
      <div className="flex h-10 items-center rounded-md border border-input bg-background px-3 shadow-sm focus-within:ring-2 focus-within:ring-ring">
        <span className="text-muted-foreground">R$</span>
        <input value={valor} inputMode="decimal" className="h-full w-full bg-transparent px-2 text-sm outline-none"
          onChange={(e) => onChange(maskMoeda(e.target.value))}
          onBlur={() => onChange(fechaMoeda(valor))} />
      </div>
      {dica ? <span className="block text-xs text-muted-foreground">{dica}</span> : null}
    </label>
  );
}

export function Aviso({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
      <Info className="mt-0.5 h-4 w-4 flex-shrink-0" />
      <span>{children}</span>
    </p>
  );
}

export function Erro({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">{children}</p>
  );
}

// Cor da etapa da análise: verde aprovado, vermelho reprovado, âmbar esperando
// algo do parceiro (documentação), cinza o resto.
export function Etapa({ rotulo, codigo }: { rotulo: string | null; codigo?: string | null }) {
  const cor =
    codigo === "APROVADO" || codigo === "COM_RESSALVAS"
      ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200"
      : codigo === "REPROVADO" || codigo === "PERDIDO_COMERCIAL"
        ? "bg-red-100 text-red-900 dark:bg-red-950/50 dark:text-red-200"
        : codigo === "DOCUMENTACAO"
          ? "bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200"
          : "bg-secondary text-foreground";
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${cor}`}>
      {rotulo ?? "Aguardando"}
    </span>
  );
}

export function quando(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
