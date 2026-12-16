"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, FileUp, Loader2, RefreshCw } from "lucide-react";
import {
  CREDITO_LABEL, enviarDocumento, formataCpf, formataTelefone, meuCaso, reenviarCaso, tiposDeDocumento,
  type CasoParceiro,
} from "@/lib/parceiros";
import { formatBRL } from "@/lib/pricing";
import { Button } from "@/components/ui/button";
import { Campo, Erro, Etapa, inputClass, quando } from "@/components/parceiro/ui";

export default function CasoParceiroPage() {
  const { id } = useParams<{ id: string }>();
  const [caso, setCaso] = useState<CasoParceiro | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

  async function carregar() {
    setCarregando(true);
    try {
      setCaso(await meuCaso(Number(id)));
      setErro(null);
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setCarregando(false);
    }
  }
  useEffect(() => { void carregar(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function reenviar() {
    setCarregando(true);
    try {
      setCaso(await reenviarCaso(Number(id)));
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setCarregando(false);
    }
  }

  if (!caso) {
    return erro ? <Erro>{erro}</Erro> : (
      <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando…</p>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/parceiro" className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Meus precatórios
        </Link>
        <Button variant="ghost" size="sm" className="gap-2" onClick={carregar} disabled={carregando}>
          <RefreshCw className={`h-4 w-4 ${carregando ? "animate-spin" : ""}`} /> Atualizar
        </Button>
      </div>

      <section className="space-y-4 rounded-lg border bg-card p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">{caso.nome}</h1>
            <p className="text-sm text-muted-foreground">Enviado em {quando(caso.criado_em)}</p>
          </div>
          {caso.falhou_envio ? null : <Etapa rotulo={caso.etapa_analise ?? "Recebido"} codigo={caso.etapa_analise_codigo} />}
        </div>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
          <Item k="CPF" v={formataCpf(caso.cpf)} />
          <Item k="Telefone" v={formataTelefone(caso.telefone)} />
          <Item k="Processo" v={caso.numero_processo} />
          <Item k="Valor do ofício" v={formatBRL(caso.valor_oficio)} />
          <Item k="Crédito" v={CREDITO_LABEL[caso.credito_em_analise] ?? caso.credito_em_analise} />
        </dl>
      </section>

      {caso.falhou_envio ? (
        <section className="space-y-3 rounded-lg border border-red-200 bg-card p-5 dark:border-red-900">
          <p className="text-sm">
            Recebemos seus dados, mas eles ainda não chegaram ao nosso time. Tente de novo; se continuar, avise seu contato na Precatur.
          </p>
          <Button onClick={reenviar} disabled={carregando} className="gap-2">
            {carregando ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Tentar de novo
          </Button>
        </section>
      ) : (
        <>
          <section className="space-y-3 rounded-lg border bg-card p-5 shadow-sm sm:p-6">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Andamento</h2>
            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
              <Item k="Etapa do negócio" v={caso.etapa_negocio ?? "Recebido"} />
              <Item k="Análise jurídica" v={caso.etapa_analise ?? "Aguardando"} />
              <Item k="Decisão jurídica" v={caso.decisao ?? "—"} />
            </dl>
            <p className="text-xs text-muted-foreground">Atualizado em {quando(caso.atualizado_em)}</p>
          </section>

          {caso.pendencias ? (
            <section className="space-y-2 rounded-lg border border-amber-200 bg-card p-5 shadow-sm dark:border-amber-900 sm:p-6">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Pendências do jurídico</h2>
              <p className="whitespace-pre-wrap text-sm">{caso.pendencias.replace(/\*\*|__/g, "")}</p>
            </section>
          ) : null}

          <Documentos caso={caso} onAtualizado={setCaso} />

          <Historico itens={caso.historico ?? []} />
        </>
      )}
    </div>
  );
}

function Item({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{k}</dt>
      <dd className="font-medium">{v}</dd>
    </div>
  );
}

function Documentos({ caso, onAtualizado }: { caso: CasoParceiro; onAtualizado: (c: CasoParceiro) => void }) {
  const [tipos, setTipos] = useState<{ valor: string; rotulo: string }[]>([]);
  const [tipo, setTipo] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    tiposDeDocumento().then(setTipos).catch(() => setTipos([]));
  }, []);

  function escolher(t: string) {
    setTipo(t);
    setOk(null);
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setOk(null);
    if (!tipo) return setErro("Escolha o tipo do documento.");
    if (!arquivo) return setErro("Escolha o arquivo.");
    setEnviando(true);
    try {
      onAtualizado(await enviarDocumento(caso.id, tipo, arquivo));
      setOk(`${arquivo.name} enviado.`);
      setArquivo(null);
      setTipo("");
      if (inputRef.current) inputRef.current.value = "";
    } catch (err: any) {
      setErro(err.message);
    } finally {
      setEnviando(false);
    }
  }

  const faltam = caso.docs_faltando.reduce((n, g) => n + g.documentos.length, 0);

  return (
    <section className="space-y-4 rounded-lg border bg-card p-5 shadow-sm sm:p-6">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Documentos</h2>

      {faltam > 0 ? (
        <div className="space-y-3">
          <p className="text-sm">Para seguir, o jurídico precisa destes documentos:</p>
          {caso.docs_faltando.map((g) => (
            <div key={g.etapa} className="space-y-1.5">
              <div className="text-xs text-muted-foreground">Para a {g.etapa}</div>
              <ul className="space-y-1.5">
                {g.documentos.map((d) => (
                  <li key={d.tipo} className="flex items-center justify-between gap-3 rounded-md bg-amber-50 px-3 py-2 text-sm dark:bg-amber-950/40">
                    <span>{d.rotulo}</span>
                    <Button size="sm" variant="outline" onClick={() => escolher(d.tipo)}>Enviar</Button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Nenhum documento faltando no momento.
        </p>
      )}

      <form ref={formRef} onSubmit={enviar} className="space-y-3 border-t pt-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo label="Tipo do documento">
            <select className={inputClass} value={tipo} onChange={(e) => setTipo(e.target.value)}>
              <option value="">Selecione…</option>
              {tipos.map((t) => <option key={t.valor} value={t.valor}>{t.rotulo}</option>)}
            </select>
          </Campo>
          <Campo label="Arquivo (PDF, JPG ou PNG, até 25 MB)">
            <input ref={inputRef} type="file" accept="application/pdf,image/jpeg,image/png"
              className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-2 file:text-sm"
              onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} />
          </Campo>
        </div>
        {erro ? <Erro>{erro}</Erro> : null}
        {ok ? <p className="text-sm text-emerald-700 dark:text-emerald-300">{ok}</p> : null}
        <Button type="submit" className="gap-2" disabled={enviando}>
          {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}
          {enviando ? "Enviando…" : "Enviar documento"}
        </Button>
      </form>

      {caso.meus_documentos?.length ? (
        <div className="space-y-1.5 border-t pt-4">
          <div className="text-xs text-muted-foreground">Enviados por você</div>
          <ul className="space-y-1 text-sm">
            {caso.meus_documentos.map((d, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-2">
                <span>{d.rotulo} · <span className="text-muted-foreground">{d.nome}</span></span>
                <span className="text-xs text-muted-foreground">{quando(d.em)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

    </section>
  );
}

function Historico({ itens }: { itens: NonNullable<CasoParceiro["historico"]> }) {
  if (!itens.length) return null;
  return (
    <section className="space-y-3 rounded-lg border bg-card p-5 shadow-sm sm:p-6">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Histórico</h2>
      <ol className="space-y-3 border-l pl-4">
        {itens.map((e, i) => (
          <li key={i} className="relative">
            <span className={`absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full ${i === 0 ? "bg-primary" : "bg-muted-foreground/40"}`} />
            <div className="text-sm">{e.texto}</div>
            {e.detalhe ? (
              <p className="mt-1 whitespace-pre-wrap rounded-md bg-secondary px-3 py-2 text-xs">{e.detalhe.replace(/\*\*|__/g, "")}</p>
            ) : null}
            <div className="text-xs text-muted-foreground">{quando(e.em)}</div>
          </li>
        ))}
      </ol>
    </section>
  );
}
