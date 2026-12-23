"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MessageCircle } from "lucide-react";
import { entrar, entrarComSenha, pedirCodigo } from "@/lib/parceiros";
import { setSession, landingFor } from "@/lib/auth";
import { maskTelefone } from "@/lib/masks";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { LogoPrecatur } from "@/components/logo";
import { Erro, inputClass } from "@/components/parceiro/ui";

// Entrada do parceiro. A Precatur define no cadastro como cada um entra: código no
// WhatsApp (padrão) ou e-mail e senha.
export default function EntrarParceiroPage() {
  const router = useRouter();
  const [etapa, setEtapa] = useState<"telefone" | "codigo" | "senha">("telefone");
  const [telefone, setTelefone] = useState("");
  const [codigo, setCodigo] = useState("");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

  // Quem volta da redefinição de senha cai direto no formulário de senha.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("com") === "senha") setEtapa("senha");
  }, []);

  function trocarPara(e: "telefone" | "senha") {
    setEtapa(e);
    setCodigo("");
    setSenha("");
    setErro(null);
  }

  async function pedir(e?: React.FormEvent) {
    e?.preventDefault();
    setErro(null);
    if (telefone.replace(/\D/g, "").length < 10) return setErro("Informe o telefone com DDD.");
    setCarregando(true);
    try {
      const r = await pedirCodigo(telefone);
      setAviso(r.message);
      setEtapa("codigo");
    } catch (err: any) {
      setErro(err.message);
    } finally {
      setCarregando(false);
    }
  }

  async function confirmar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setCarregando(true);
    try {
      const { token, user } = await (etapa === "senha" ? entrarComSenha(email, senha) : entrar(telefone, codigo));
      setSession(token, user);
      router.push(landingFor(user.role));
      router.refresh();
    } catch (err: any) {
      setErro(err.message);
    } finally {
      setCarregando(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <LogoPrecatur className="h-16 w-auto" />
          <p className="mt-4 text-sm text-muted-foreground">Área de parceiros</p>
        </div>

        <Card>
          <CardContent className="p-6">
            {etapa === "telefone" ? (
              <form onSubmit={pedir} className="space-y-4">
                <label className="block space-y-1.5">
                  <span className="text-sm font-medium">Telefone cadastrado</span>
                  <input className={inputClass} inputMode="tel" autoComplete="tel" placeholder="(11) 99999-0000"
                    value={telefone} onChange={(e) => setTelefone(maskTelefone(e.target.value))} autoFocus />
                </label>
                {erro ? <Erro>{erro}</Erro> : null}
                <Button type="submit" className="w-full gap-2" disabled={carregando}>
                  {carregando ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />}
                  Receber código no WhatsApp
                </Button>
                <button type="button" className="block w-full text-center text-sm underline"
                  onClick={() => trocarPara("senha")}>
                  Entrar com e-mail e senha
                </button>
                <p className="text-center text-xs text-muted-foreground">
                  O acesso é liberado pela Precatur. Se ainda não tem cadastro, fale com seu contato no nosso time.
                </p>
              </form>
            ) : etapa === "senha" ? (
              <form onSubmit={confirmar} className="space-y-4">
                <label className="block space-y-1.5">
                  <span className="text-sm font-medium">E-mail</span>
                  <input className={inputClass} type="email" autoComplete="username" required autoFocus
                    value={email} onChange={(e) => setEmail(e.target.value)} />
                </label>
                <label className="block space-y-1.5">
                  <span className="text-sm font-medium">Senha</span>
                  <input className={inputClass} type="password" autoComplete="current-password" required
                    value={senha} onChange={(e) => setSenha(e.target.value)} />
                </label>
                {erro ? <Erro>{erro}</Erro> : null}
                <Button type="submit" className="w-full" disabled={carregando}>
                  {carregando ? "Entrando…" : "Entrar"}
                </Button>
                <div className="flex justify-between text-xs">
                  <button type="button" className="text-muted-foreground underline"
                    onClick={() => trocarPara("telefone")}>
                    Entrar pelo WhatsApp
                  </button>
                  <Link href="/recuperar?de=parceiro" className="text-muted-foreground underline">
                    Esqueci minha senha
                  </Link>
                </div>
              </form>
            ) : (
              <form onSubmit={confirmar} className="space-y-4">
                {aviso ? <p className="rounded-md bg-secondary px-3 py-2 text-sm">{aviso}</p> : null}
                <label className="block space-y-1.5">
                  <span className="text-sm font-medium">Código de 6 dígitos</span>
                  <input className={`${inputClass} text-center text-lg tracking-[0.4em]`} inputMode="numeric"
                    autoComplete="one-time-code" maxLength={6} value={codigo} autoFocus
                    onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 6))} />
                </label>
                {erro ? <Erro>{erro}</Erro> : null}
                <Button type="submit" className="w-full" disabled={carregando || codigo.length !== 6}>
                  {carregando ? "Entrando…" : "Entrar"}
                </Button>
                <div className="flex justify-between text-xs">
                  <button type="button" className="text-muted-foreground underline"
                    onClick={() => trocarPara("telefone")}>
                    Trocar telefone
                  </button>
                  <button type="button" className="text-muted-foreground underline" disabled={carregando}
                    onClick={() => pedir()}>
                    Reenviar código
                  </button>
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
