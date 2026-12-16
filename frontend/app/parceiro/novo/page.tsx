"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Send } from "lucide-react";
import { enviarCaso, formataCpf, CREDITO_LABEL } from "@/lib/parceiros";
import { maskProcesso, maskTelefone } from "@/lib/masks";
import { parseBRL } from "@/lib/pricing";
import { Button } from "@/components/ui/button";
import { Campo, Dinheiro, Erro, inputClass } from "@/components/parceiro/ui";

// Os cinco campos combinados para começar (dez/2026). O "Crédito em análise" é
// exigido pelo CRM para entrar no Jurídico; quase sempre é o da parte.
export default function NovoPrecatorioPage() {
  const router = useRouter();
  const [nome, setNome] = useState("");
  const [cpf, setCpf] = useState("");
  const [processo, setProcesso] = useState("");
  const [telefone, setTelefone] = useState("");
  const [valor, setValor] = useState("");
  const [credito, setCredito] = useState("PARTE");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      const caso = await enviarCaso({
        nome: nome.trim(), cpf, numero_processo: processo.trim(), telefone,
        valor_oficio: parseBRL(valor), credito_em_analise: credito,
      });
      router.push(`/parceiro/${caso.id}`);
    } catch (err: any) {
      setErro(err.message);
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={enviar} className="mx-auto max-w-2xl space-y-5 rounded-lg border bg-card p-5 shadow-sm sm:p-8">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Enviar precatório</h1>
        <p className="text-sm text-muted-foreground">
          Os dados chegam direto ao nosso jurídico, que começa a pré-análise. Você acompanha tudo por aqui.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Campo label="Nome do cedente (titular do crédito)">
            <input className={inputClass} value={nome} maxLength={160} required onChange={(e) => setNome(e.target.value)} />
          </Campo>
        </div>
        <Campo label="CPF do cedente">
          <input className={inputClass} inputMode="numeric" value={cpf} required placeholder="000.000.000-00"
            onChange={(e) => setCpf(formataCpf(e.target.value))} />
        </Campo>
        <Campo label="Telefone do cedente">
          <input className={inputClass} inputMode="tel" value={telefone} required placeholder="(11) 99999-0000"
            onChange={(e) => setTelefone(maskTelefone(e.target.value))} />
        </Campo>
        <Campo label="Número do processo" dica="Padrão CNJ: 0000000-00.0000.0.00.0000">
          <input className={inputClass} value={processo} required onChange={(e) => setProcesso(maskProcesso(e.target.value))} />
        </Campo>
        <Dinheiro label="Valor do ofício" valor={valor} onChange={setValor} />
        <div className="sm:col-span-2">
          <Campo label="De quem é o crédito">
            <select className={inputClass} value={credito} onChange={(e) => setCredito(e.target.value)}>
              {Object.entries(CREDITO_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Campo>
        </div>
      </div>

      {erro ? <Erro>{erro}</Erro> : null}
      <Button type="submit" className="w-full gap-2" disabled={enviando}>
        {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        {enviando ? "Enviando…" : "Enviar para a Precatur"}
      </Button>
    </form>
  );
}
