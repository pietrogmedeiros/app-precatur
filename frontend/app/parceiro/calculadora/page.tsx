"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import { safrasDaPraca, type CalculoResposta } from "@/lib/api";
import { calcular as calcularParceiro } from "@/lib/parceiros";
import { formatBRL, parseBRL } from "@/lib/pricing";
import { maskProcesso } from "@/lib/masks";
import { Button } from "@/components/ui/button";
import { Aviso, Campo, Dinheiro, Erro, inputClass } from "@/components/parceiro/ui";

const UFS = ["AC","AL","AM","AP","BA","CE","DF","ES","GO","MA","MG","MS","MT","PA","PB","PE","PI","PR","RJ","RN","RO","RR","RS","SC","SE","SP","TO"];

// Mesma conta e mesma tabela da calculadora pública (/calcular), sem pedir
// contato nem código: o parceiro já entrou pelo WhatsApp. Serve para ele
// atualizar o cálculo de um precatório antes ou depois de enviar.
export default function CalculadoraParceiroPage() {
  const [processo, setProcesso] = useState("");
  const [esfera, setEsfera] = useState<"federal" | "estadual" | "municipal">("estadual");
  const [uf, setUf] = useState("");
  const [municipio, setMunicipio] = useState("");
  const [safras, setSafras] = useState<string[]>([]);
  const [ativos, setAtivos] = useState<string[]>([]);
  const [praca, setPraca] = useState<{ label: string; estimativa: boolean } | null>(null);
  const [safra, setSafra] = useState("");
  const [ativo, setAtivo] = useState("");
  const [natureza, setNatureza] = useState<"alimentar" | "comum">("alimentar");
  const [v, setV] = useState({ principal: "", juros: "", selic: "", pss: "", preferencia: "", outras: "" });
  const [honorarios, setHonorarios] = useState("30");
  const [ir, setIr] = useState("0");
  const [irBase, setIrBase] = useState<"principal" | "bruto">("principal");
  const [resultado, setResultado] = useState<CalculoResposta | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const num = (s: string) => parseBRL(s);
  const pct = (s: string) => Number(s.replace(",", ".")) || 0;
  const bruto = num(v.principal) + num(v.juros) + num(v.selic);
  const deducoes = bruto * (pct(honorarios) / 100)
    + (irBase === "bruto" ? bruto : num(v.principal)) * (pct(ir) / 100)
    + num(v.pss) + num(v.preferencia) + num(v.outras);
  const deducoesExcedem = bruto > 0 && deducoes >= bruto;

  useEffect(() => {
    setPraca(null);
    setSafras([]);
    if (esfera !== "federal" && uf.length !== 2) return;
    let vivo = true;
    safrasDaPraca({ esfera, uf })
      .then((r) => {
        if (!vivo) return;
        setPraca(r.praca);
        setSafras(r.safras);
        setAtivos(r.ativos);
        setSafra((cur) => (r.safras.includes(cur) ? cur : r.safras[0] ?? ""));
      })
      .catch((e) => vivo && setErro(e.message));
    return () => { vivo = false; };
  }, [esfera, uf]);

  async function calcular() {
    setErro(null);
    if (bruto <= 0) return setErro("Informe ao menos o valor principal.");
    setCarregando(true);
    try {
      setResultado(await calcularParceiro({
        esfera, uf: uf || null, municipio: municipio || null, safra, ativo: ativo || null, natureza,
        principal: num(v.principal), juros: num(v.juros), selic: num(v.selic),
        honorarios_pct: pct(honorarios), ir_pct: pct(ir), ir_base: irBase,
        pss: num(v.pss), preferencia: num(v.preferencia), outras_despesas: num(v.outras),
        processo: processo || null,
      }));
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setCarregando(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Calculadora</h1>
        <p className="text-sm text-muted-foreground">Quanto a Precatur pagaria hoje, pela tabela vigente da praça.</p>
      </div>

      <section className="space-y-5 rounded-lg border bg-card p-5 shadow-sm sm:p-8">
        <Campo label="Número do processo (opcional)">
          <input className={inputClass} value={processo} onChange={(e) => setProcesso(maskProcesso(e.target.value))} />
        </Campo>

        <div className="grid gap-4 sm:grid-cols-3">
          <Campo label="Esfera">
            <select className={inputClass} value={esfera} onChange={(e) => setEsfera(e.target.value as any)}>
              <option value="federal">Federal</option>
              <option value="estadual">Estadual</option>
              <option value="municipal">Municipal</option>
            </select>
          </Campo>
          {esfera !== "federal" ? (
            <Campo label="Estado (UF)">
              <select className={inputClass} value={uf} onChange={(e) => setUf(e.target.value)}>
                <option value="">Selecione…</option>
                {UFS.map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
            </Campo>
          ) : null}
          {esfera === "municipal" ? (
            <Campo label="Município">
              <input className={inputClass} value={municipio} maxLength={120} onChange={(e) => setMunicipio(e.target.value)} />
            </Campo>
          ) : null}
        </div>

        {praca ? (
          <div className="grid gap-4 sm:grid-cols-3">
            <Campo label="Ano previsto de pagamento">
              <select className={inputClass} value={safra} onChange={(e) => setSafra(e.target.value)}>
                {safras.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </Campo>
            <Campo label="Natureza">
              <select className={inputClass} value={natureza} onChange={(e) => setNatureza(e.target.value as any)}>
                <option value="alimentar">Alimentar</option>
                <option value="comum">Comum</option>
              </select>
            </Campo>
            {ativos.length > 1 ? (
              <Campo label="Tipo de ativo">
                <select className={inputClass} value={ativo} onChange={(e) => setAtivo(e.target.value)}>
                  <option value="">Automático</option>
                  {ativos.map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
              </Campo>
            ) : null}
          </div>
        ) : null}
        {praca?.estimativa ? (
          <Aviso>Sem tabela específica para essa praça: usamos a referência do <strong>{praca.label}</strong> (estimativa).</Aviso>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-3">
          <Dinheiro label="Valor principal" valor={v.principal} onChange={(x) => setV({ ...v, principal: x })} />
          <Dinheiro label="Valor dos juros" valor={v.juros} onChange={(x) => setV({ ...v, juros: x })} />
          <Dinheiro label="SELIC" valor={v.selic} onChange={(x) => setV({ ...v, selic: x })} />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Campo label="Honorários do advogado (%)">
            <input className={inputClass} inputMode="decimal" value={honorarios} onChange={(e) => setHonorarios(e.target.value)} />
          </Campo>
          <Campo label="Imposto de renda (%)">
            <input className={inputClass} inputMode="decimal" value={ir} onChange={(e) => setIr(e.target.value)} />
          </Campo>
          <Campo label="IR incide sobre">
            <select className={inputClass} value={irBase} onChange={(e) => setIrBase(e.target.value as any)}>
              <option value="principal">Principal</option>
              <option value="bruto">Valor atualizado</option>
            </select>
          </Campo>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Dinheiro label="PSS" valor={v.pss} onChange={(x) => setV({ ...v, pss: x })} />
          <Dinheiro label="Parcela preferencial" valor={v.preferencia} onChange={(x) => setV({ ...v, preferencia: x })} />
          <Dinheiro label="Outras despesas" valor={v.outras} onChange={(x) => setV({ ...v, outras: x })} />
        </div>

        {bruto > 0 ? (
          <p className="rounded-md bg-secondary px-3 py-2 text-sm">
            Valor bruto atualizado: <strong>{formatBRL(bruto)}</strong>
            {deducoes > 0 ? <> · deduções: <strong>{formatBRL(deducoes)}</strong></> : null}
          </p>
        ) : null}
        {deducoesExcedem ? <Aviso>As deduções superam o valor atualizado. Confira honorários, IR e despesas.</Aviso> : null}
        {erro ? <Erro>{erro}</Erro> : null}

        <Button className="w-full gap-2" onClick={calcular} disabled={carregando || !praca || !safra || deducoesExcedem}>
          {carregando ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
          Calcular
        </Button>
      </section>

      {resultado ? (
        <section className="space-y-4 rounded-lg border bg-card p-5 shadow-sm sm:p-8">
          <dl className="space-y-1.5 text-sm">
            <Linha k="Valor bruto atualizado" v={formatBRL(resultado.bruto)} />
            <Linha k="Honorários do advogado" v={`− ${formatBRL(resultado.honorarios)}`} />
            <Linha k="Imposto de renda" v={`− ${formatBRL(resultado.ir)}`} />
            {resultado.pss ? <Linha k="PSS" v={`− ${formatBRL(resultado.pss)}`} /> : null}
            {resultado.preferencia ? <Linha k="Parcela preferencial" v={`− ${formatBRL(resultado.preferencia)}`} /> : null}
            {resultado.outras_despesas ? <Linha k="Outras despesas" v={`− ${formatBRL(resultado.outras_despesas)}`} /> : null}
            <div className="flex justify-between border-t pt-2 font-semibold">
              <dt>Valor líquido</dt>
              <dd className="tabular-nums">{formatBRL(resultado.liquido)}</dd>
            </div>
          </dl>
          {resultado.liquido > 0 ? (
            <div className="rounded-lg bg-primary p-5 text-primary-foreground">
              <div className="text-xs font-medium uppercase tracking-wider opacity-80">A Precatur pagaria hoje</div>
              <div className="mt-1 text-3xl font-bold tabular-nums">{formatBRL(resultado.proposta)}</div>
              <div className="mt-1 text-xs opacity-80">
                {resultado.percentual}% do valor líquido · safra {resultado.safra} · {resultado.ativo}
                {resultado.abatimento ? ` · abatimento de ${formatBRL(resultado.abatimento)}` : ""}
              </div>
            </div>
          ) : (
            <Aviso>As deduções consumiram todo o valor: não resta líquido a comprar.</Aviso>
          )}
          <p className="text-xs text-muted-foreground">
            Simulação. O valor final depende da análise dos documentos pelo nosso jurídico.
          </p>
        </section>
      ) : null}
    </div>
  );
}

function Linha({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="tabular-nums">{v}</dd>
    </div>
  );
}
