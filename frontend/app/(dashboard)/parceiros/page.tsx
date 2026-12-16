"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Loader2, RefreshCw, UserPlus } from "lucide-react";
import {
  atualizarParceiro, cadastrarParceiro, casosDeTodos, formataTelefone, listarParceiros, reenviarCasoAdmin,
  sincronizarCasoAdmin, type CasoAdmin, type ParceiroCadastro,
} from "@/lib/parceiros";
import { maskTelefone } from "@/lib/masks";
import { formatBRL } from "@/lib/pricing";
import { Button } from "@/components/ui/button";
import { Erro, Etapa, inputClass, quando } from "@/components/parceiro/ui";

// Administração › Parceiros. O parceiro entra só pelo telefone cadastrado aqui
// (código no WhatsApp), em /parceiro/entrar.
export default function ParceirosAdminPage() {
  const [parceiros, setParceiros] = useState<ParceiroCadastro[]>([]);
  const [casos, setCasos] = useState<CasoAdmin[]>([]);
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);

  async function carregar() {
    try {
      const [p, c] = await Promise.all([listarParceiros(), casosDeTodos()]);
      setParceiros(p);
      setCasos(c);
    } catch (e: any) {
      setErro(e.message);
    }
  }
  useEffect(() => { void carregar(); }, []);

  async function acao(chave: string, fn: () => Promise<unknown>) {
    setErro(null);
    setOcupado(chave);
    try {
      await fn();
      await carregar();
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setOcupado(null);
    }
  }

  async function cadastrar(e: React.FormEvent) {
    e.preventDefault();
    await acao("novo", async () => {
      await cadastrarParceiro(nome, telefone);
      setNome("");
      setTelefone("");
    });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Parceiros</h1>
        <p className="text-sm text-muted-foreground">
          Quem pode enviar precatórios pelo app. O parceiro entra em <strong>/parceiro/entrar</strong> com o telefone
          cadastrado aqui e um código no WhatsApp. O que ele envia vira negócio no CRM em Jurídico, com a tag Parceiros.
        </p>
      </div>

      {erro ? <Erro>{erro}</Erro> : null}

      <section className="space-y-4 rounded-lg border bg-card p-5 shadow-sm">
        <form onSubmit={cadastrar} className="flex flex-wrap items-end gap-3">
          <label className="block min-w-[220px] flex-1 space-y-1.5">
            <span className="text-sm font-medium">Nome do parceiro</span>
            <input className={inputClass} value={nome} onChange={(e) => setNome(e.target.value)} required />
          </label>
          <label className="block w-56 space-y-1.5">
            <span className="text-sm font-medium">Telefone (WhatsApp)</span>
            <input className={inputClass} value={telefone} inputMode="tel" required
              onChange={(e) => setTelefone(maskTelefone(e.target.value))} />
          </label>
          <Button type="submit" className="gap-2" disabled={ocupado === "novo"}>
            {ocupado === "novo" ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
            Cadastrar
          </Button>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr><th className="py-2">Parceiro</th><th>Telefone</th><th>Envios</th><th>Último acesso</th><th></th></tr>
            </thead>
            <tbody>
              {parceiros.map((p) => (
                <tr key={p.id} className={`border-t ${p.ativo ? "" : "opacity-50"}`}>
                  <td className="py-2 font-medium">{p.name}</td>
                  <td>{formataTelefone(p.phone)}</td>
                  <td>{p.casos}</td>
                  <td>{quando(p.last_login_at)}</td>
                  <td className="text-right">
                    <Button size="sm" variant="outline" disabled={ocupado === `p${p.id}`}
                      onClick={() => acao(`p${p.id}`, () => atualizarParceiro(p.id, { ativo: !p.ativo }))}>
                      {p.ativo ? "Desativar" : "Reativar"}
                    </Button>
                  </td>
                </tr>
              ))}
              {!parceiros.length ? (
                <tr><td colSpan={5} className="py-4 text-center text-muted-foreground">Nenhum parceiro cadastrado.</td></tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3 rounded-lg border bg-card p-5 shadow-sm">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Precatórios enviados</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr><th className="py-2">Cedente</th><th>Parceiro</th><th>Ofício</th><th>Análise</th><th>Docs faltando</th><th>Enviado</th><th></th></tr>
            </thead>
            <tbody>
              {casos.map((c) => {
                const faltam = c.docs_faltando.reduce((n, g) => n + g.documentos.length, 0);
                return (
                  <tr key={c.id} className="border-t align-top">
                    <td className="py-2">
                      <div className="font-medium">{c.nome}</div>
                      <div className="text-xs text-muted-foreground">{c.numero_processo}</div>
                    </td>
                    <td>{c.parceiro}</td>
                    <td className="tabular-nums">{formatBRL(c.valor_oficio)}</td>
                    <td>
                      {c.falhou_envio ? (
                        <span className="text-xs text-red-600 dark:text-red-400" title={c.envio_erro ?? ""}>
                          Não foi ao CRM: {c.envio_erro?.slice(0, 120)}
                        </span>
                      ) : <Etapa rotulo={c.etapa_analise ?? "Recebido"} codigo={c.etapa_analise_codigo} />}
                    </td>
                    <td>{faltam || "—"}</td>
                    <td className="text-xs text-muted-foreground">{quando(c.criado_em)}</td>
                    <td className="space-x-1 whitespace-nowrap text-right">
                      {c.link_crm ? (
                        <a href={c.link_crm} target="_blank" rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs underline">CRM <ExternalLink className="h-3 w-3" /></a>
                      ) : null}
                      <Button size="sm" variant="ghost" disabled={ocupado === `c${c.id}`} title={c.falhou_envio ? "Reenviar ao CRM" : "Reler o CRM"}
                        onClick={() => acao(`c${c.id}`, () => (c.falhou_envio ? reenviarCasoAdmin(c.id) : sincronizarCasoAdmin(c.id)))}>
                        <RefreshCw className={`h-3.5 w-3.5 ${ocupado === `c${c.id}` ? "animate-spin" : ""}`} />
                      </Button>
                    </td>
                  </tr>
                );
              })}
              {!casos.length ? (
                <tr><td colSpan={7} className="py-4 text-center text-muted-foreground">Nenhum envio ainda.</td></tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
