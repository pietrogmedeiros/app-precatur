"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { criarSenha, entrar, entrarComSenha, identificar, type EtapaLogin } from "@/lib/parceiros";
import { setSession, landingFor } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { LogoPrecatur } from "@/components/logo";
import { Erro, inputClass } from "@/components/parceiro/ui";

// Entrada do parceiro. Ele informa o e-mail ou o telefone, e a tela mostra só a
// forma de acesso que a Precatur definiu no cadastro: código no WhatsApp, senha,
// ou a criação da senha quando é o primeiro acesso.
export default function EntrarParceiroPage() {
  const router = useRouter();
  const [etapa, setEtapa] = useState<"login" | EtapaLogin>("login");
  const [login, setLogin] = useState("");
  const [codigo, setCodigo] = useState("");
  const [senha, setSenha] = useState("");
  const [confirma, setConfirma] = useState("");
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

  async function tenta(fn: () => Promise<void>) {
    setErro(null);
    setCarregando(true);
    try {
      await fn();
    } catch (err: any) {
      setErro(err.message);
    } finally {
      setCarregando(false);
    }
  }

  const continuar = () => tenta(async () => {
    const r = await identificar(login);
    setAviso(r.message);
    setEtapa(r.etapa);
  });

  function voltar() {
    setEtapa("login");
    setCodigo("");
    setSenha("");
    setConfirma("");
    setErro(null);
  }

  function confirmar(e: React.FormEvent) {
    e.preventDefault();
    if (etapa === "primeiro_acesso" && senha !== confirma) return setErro("As duas senhas não são iguais.");
    void tenta(async () => {
      const { token, user } = await (
        etapa === "senha" ? entrarComSenha(login, senha)
          : etapa === "primeiro_acesso" ? criarSenha(login, codigo, senha)
            : entrar(login, codigo)
      );
      setSession(token, user);
      router.push(landingFor(user.role));
      router.refresh();
    });
  }

  const primeiro = etapa === "primeiro_acesso";

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <LogoPrecatur className="h-16 w-auto" />
          <p className="mt-4 text-sm text-muted-foreground">Área de parceiros</p>
        </div>

        <Card>
          <CardContent className="p-6">
            {etapa === "login" ? (
              <form onSubmit={(e) => { e.preventDefault(); void continuar(); }} className="space-y-4">
                <label className="block space-y-1.5">
                  <span className="text-sm font-medium">E-mail ou telefone cadastrado</span>
                  <input className={inputClass} autoComplete="username" autoCapitalize="none" required autoFocus
                    value={login} onChange={(e) => setLogin(e.target.value)} />
                </label>
                {erro ? <Erro>{erro}</Erro> : null}
                <Button type="submit" className="w-full gap-2" disabled={carregando}>
                  {carregando ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Continuar
                </Button>
                <p className="text-center text-xs text-muted-foreground">
                  O acesso é liberado pela Precatur. Se ainda não tem cadastro, fale com seu contato no nosso time.
                </p>
              </form>
            ) : (
              <form onSubmit={confirmar} className="space-y-4">
                {primeiro ? (
                  <div className="space-y-1">
                    <h1 className="font-semibold">Primeiro acesso</h1>
                    <p className="text-sm text-muted-foreground">Confirme o código e crie sua senha.</p>
                  </div>
                ) : null}
                {/* Mantém o login no formulário para o gerenciador de senhas do navegador. */}
                <input type="text" autoComplete="username" value={login} readOnly hidden />
                {etapa === "senha" ? (
                  <p className="truncate text-sm text-muted-foreground">{login}</p>
                ) : (
                  <>
                    {aviso ? <p className="rounded-md bg-secondary px-3 py-2 text-sm">{aviso}</p> : null}
                    <label className="block space-y-1.5">
                      <span className="text-sm font-medium">Código de 6 dígitos</span>
                      <input className={`${inputClass} text-center text-lg tracking-[0.4em]`} inputMode="numeric"
                        autoComplete="one-time-code" maxLength={6} value={codigo} autoFocus
                        onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 6))} />
                    </label>
                  </>
                )}
                {etapa !== "codigo" ? (
                  <label className="block space-y-1.5">
                    <span className="text-sm font-medium">{primeiro ? "Crie sua senha" : "Senha"}</span>
                    <input className={inputClass} type="password" required autoFocus={!primeiro}
                      minLength={primeiro ? 8 : undefined} placeholder={primeiro ? "Mínimo 8 caracteres" : undefined}
                      autoComplete={primeiro ? "new-password" : "current-password"}
                      value={senha} onChange={(e) => setSenha(e.target.value)} />
                  </label>
                ) : null}
                {primeiro ? (
                  <label className="block space-y-1.5">
                    <span className="text-sm font-medium">Repita a senha</span>
                    <input className={inputClass} type="password" required autoComplete="new-password"
                      value={confirma} onChange={(e) => setConfirma(e.target.value)} />
                  </label>
                ) : null}
                {erro ? <Erro>{erro}</Erro> : null}
                <Button type="submit" className="w-full"
                  disabled={carregando || (etapa !== "senha" && codigo.length !== 6)}>
                  {carregando ? "Entrando…" : primeiro ? "Criar senha e entrar" : "Entrar"}
                </Button>
                <div className="flex justify-between text-xs">
                  <button type="button" className="text-muted-foreground underline" onClick={voltar}>
                    Voltar
                  </button>
                  {etapa === "senha" ? (
                    <Link href="/recuperar?de=parceiro" className="text-muted-foreground underline">
                      Esqueci minha senha
                    </Link>
                  ) : (
                    <button type="button" className="text-muted-foreground underline" disabled={carregando}
                      onClick={() => void continuar()}>
                      Reenviar código
                    </button>
                  )}
                </div>
              </form>
            )}
          </CardContent>
        </Card>

        <p className="mt-6 text-center text-xs text-muted-foreground">
          É do time Precatur? <Link href="/login" className="underline">Entre por aqui</Link>
        </p>
      </div>
    </div>
  );
}
