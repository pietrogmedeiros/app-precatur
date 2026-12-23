"use client";

import { Fragment, useEffect, useState } from "react";
import { ExternalLink, Loader2, RefreshCw, UserPlus } from "lucide-react";
import {
  atualizarParceiro, cadastrarParceiro, casosDeTodos, formataTelefone, listarParceiros, reenviarCasoAdmin,
  sincronizarCasoAdmin, type Acesso, type CasoAdmin, type ParceiroCadastro,
} from "@/lib/parceiros";
import { maskTelefone } from "@/lib/masks";
import { formatBRL } from "@/lib/pricing";
import { Button } from "@/components/ui/button";
import { Erro, Etapa, inputClass, quando } from "@/components/parceiro/ui";

interface Entrada { acesso: Acesso; email: string; senha: string }
const ENTRADA_PADRAO: Entrada = { acesso: "whatsapp", email: "", senha: "" };

// Escolha de como o parceiro entra; e-mail e senha só aparecem quando valem.
function FormaDeAcesso({ valor, onChange, senhaOpcional }: {
  valor: Entrada; onChange: (v: Entrada) => void; senhaOpcional?: boolean;
}) {
  return (
    <>
      <label className="block w-56 space-y-1.5">
        <span className="text-sm font-medium">Forma de acesso</span>
        <select className={inputClass} value={valor.acesso}
          onChange={(e) => onChange({ ...valor, acesso: e.target.value as Acesso })}>
          <option value="whatsapp">Código no WhatsApp</option>
          <option value="senha">E-mail e senha</option>
        </select>
      </label>
      {valor.acesso === "senha" ? (
        <>
          <label className="block min-w-[220px] flex-1 space-y-1.5">
            <span className="text-sm font-medium">E-mail de login</span>
            <input className={inputClass} type="email" required autoComplete="off" value={valor.email}
              onChange={(e) => onChange({ ...valor, email: e.target.value })} />
          </label>
          <label className="block w-56 space-y-1.5">
            <span className="text-sm font-medium">{senhaOpcional ? "Nova senha (opcional)" : "Senha"}</span>
            <input className={inputClass} type="password" required={!senhaOpcional} minLength={8}
              autoComplete="new-password" placeholder="Mínimo 8 caracteres" value={valor.senha}
              onChange={(e) => onChange({ ...valor, senha: e.target.value })} />
          </label>
        </>
      ) : null}
    </>
  );
}

const paraEnvio = (e: Entrada) =>
  e.acesso === "senha" ? { acesso: e.acesso, email: e.email, senha: e.senha } : { acesso: e.acesso };

// Administração › Parceiros. Quem libera o acesso define aqui como o parceiro
// entra em /parceiro/entrar: código no WhatsApp (padrão) ou e-mail e senha.
export default function ParceirosAdminPage() {
  const [parceiros, setParceiros] = useState<ParceiroCadastro[]>([]);
  const [casos, setCasos] = useState<CasoAdmin[]>([]);
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [entrada, setEntrada] = useState<Entrada>(ENTRADA_PADRAO);
  const [edicao, setEdicao] = useState<{ id: number; entrada: Entrada } | null>(null);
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
      await cadastrarParceiro({ nome, telefone, ...paraEnvio(entrada) });
      setNome("");
      setTelefone("");
      setEntrada(ENTRADA_PADRAO);
    });
  }

  async function salvarAcesso(e: React.FormEvent) {
    e.preventDefault();
    if (!edicao) return;
    await acao(`p${edicao.id}`, async () => {
      await atualizarParceiro(edicao.id, paraEnvio(edicao.entrada));
      setEdicao(null);
    });
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6 md:p-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Parceiros</h1>
        <p className="text-sm text-muted-foreground">
          Quem pode enviar precatórios pelo app. O parceiro entra em <strong>/parceiro/entrar</strong> do jeito
          definido aqui: código no WhatsApp ou e-mail e senha. O que ele envia vira negócio no CRM em Jurídico, com a tag Parceiros.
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
          <FormaDeAcesso valor={entrada} onChange={setEntrada} />
          <Button type="submit" className="gap-2" disabled={ocupado === "novo"}>
            {ocupado === "novo" ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
            Cadastrar
          </Button>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr><th className="py-2">Parceiro</th><th>Telefone</th><th>Acesso</th><th>Envios</th><th>Último acesso</th><th></th></tr>
            </thead>
            <tbody>
              {parceiros.map((p) => (
                <Fragment key={p.id}>
                <tr className={`border-t ${p.ativo ? "" : "opacity-50"}`}>
                  <td className="py-2 font-medium">{p.name}</td>
                  <td>{formataTelefone(p.phone)}</td>
                  <td>
                    {p.acesso === "senha" ? "E-mail e senha" : "WhatsApp"}
                    {p.email ? <div className="text-xs text-muted-foreground">{p.email}</div> : null}
                  </td>
                  <td>{p.casos}</td>
                  <td>{quando(p.last_login_at)}</td>
                  <td className="space-x-1 whitespace-nowrap text-right">
                    <Button size="sm" variant="ghost"
                      onClick={() => setEdicao(edicao?.id === p.id ? null : {
                        id: p.id, entrada: { acesso: p.acesso, email: p.email ?? "", senha: "" },
                      })}>
                      Alterar acesso
                    </Button>
                    <Button size="sm" variant="outline" disabled={ocupado === `p${p.id}`}
                      onClick={() => acao(`p${p.id}`, () => atualizarParceiro(p.id, { ativo: !p.ativo }))}>
                      {p.ativo ? "Desativar" : "Reativar"}
                    </Button>
                  </td>
                </tr>
                {edicao?.id === p.id ? (
                  <tr>
                    <td colSpan={6} className="pb-4">
                      <form onSubmit={salvarAcesso} className="flex flex-wrap items-end gap-3 rounded-md bg-secondary/50 p-3">
                        <FormaDeAcesso valor={edicao.entrada} senhaOpcional={p.acesso === "senha"}
                          onChange={(v) => setEdicao({ id: p.id, entrada: v })} />
                        <Button type="submit" disabled={ocupado === `p${p.id}`}>Salvar</Button>
                        <Button type="button" variant="ghost" onClick={() => setEdicao(null)}>Cancelar</Button>
                      </form>
                    </td>
                  </tr>
                ) : null}
                </Fragment>
              ))}
              {!parceiros.length ? (
                <tr><td colSpan={6} className="py-4 text-center text-muted-foreground">Nenhum parceiro cadastrado.</td></tr>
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
