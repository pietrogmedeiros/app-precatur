"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, ChevronRight, FilePlus2, Loader2 } from "lucide-react";
import { meusCasos, formataCpf, type CasoParceiro } from "@/lib/parceiros";
import { formatBRL } from "@/lib/pricing";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Erro, Etapa, quando } from "@/components/parceiro/ui";

export default function MeusPrecatoriosPage() {
  const [casos, setCasos] = useState<CasoParceiro[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    meusCasos().then(setCasos).catch((e) => setErro(e.message));
  }, []);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Meus precatórios</h1>
          <p className="text-sm text-muted-foreground">
            O que você enviou e em que pé está cada um na Precatur.
          </p>
        </div>
        <Link href="/parceiro/novo" className={cn(buttonVariants(), "gap-2")}>
          <FilePlus2 className="h-4 w-4" /> Enviar precatório
        </Link>
      </div>

      {erro ? <Erro>{erro}</Erro> : null}
      {!casos && !erro ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando…</p>
      ) : null}
      {casos && casos.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
          Você ainda não enviou nenhum precatório. Comece por <Link href="/parceiro/novo" className="underline">Enviar precatório</Link>.
        </div>
      ) : null}

      <ul className="space-y-2">
        {casos?.map((c) => {
          const faltam = c.docs_faltando.reduce((n, g) => n + g.documentos.length, 0);
          return (
            <li key={c.id}>
              <Link href={`/parceiro/${c.id}`}
                className="flex items-center gap-4 rounded-lg border bg-card p-4 shadow-sm transition hover:bg-secondary/40">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-medium">{c.nome}</span>
                    {c.falhou_envio ? (
                      <span className="text-xs text-red-600 dark:text-red-400">não chegou ao nosso time, abra para reenviar</span>
                    ) : (
                      <Etapa rotulo={c.etapa_analise ?? (c.recebido ? "Recebido" : "Enviando")} codigo={c.etapa_analise_codigo} />
                    )}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
                    <span>CPF {formataCpf(c.cpf)}</span>
                    <span>Processo {c.numero_processo}</span>
                    <span>Ofício {formatBRL(c.valor_oficio)}</span>
                  </div>
                  {c.ultimo_evento ? (
                    <div className="text-xs">
                      <span className="font-medium">{c.ultimo_evento}</span>
                      <span className="text-muted-foreground"> · {quando(c.ultimo_evento_em)}</span>
                    </div>
                  ) : null}
                  {faltam > 0 || c.pendencias ? (
                    <div className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      {faltam > 0 ? `${faltam} documento${faltam > 1 ? "s" : ""} faltando` : null}
                      {faltam > 0 && c.pendencias ? " · " : null}
                      {c.pendencias ? "há pendências do jurídico" : null}
                    </div>
                  ) : null}
                </div>
                <ChevronRight className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
