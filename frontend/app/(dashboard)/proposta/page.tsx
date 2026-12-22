"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  FileText,
  Printer,
  Save,
  Trash2,
  RotateCcw,
  Download,
  Globe,
  Mail,
  Phone,
  Search,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { api, avisoImportacao, type Proposal, type ProposalInput } from "@/lib/api";
import { maskCpfCnpj } from "@/lib/masks";
import { cn, formatMoney } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";

const inputClass =
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm outline-none focus-visible:ring-1 focus-visible:ring-ring";
const textareaClass =
  "flex w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-1 focus-visible:ring-ring";

function num(v: string): number {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

function naturezaLabel(v: string): string {
  if (v === "alimentar") return "Alimentar";
  if (v === "comum") return "Comum";
  return v || "—";
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

export default function PropostaPage() {
  // Form state
  const [proposalNumber, setProposalNumber] = useState("");
  const [proposalDate, setProposalDate] = useState("");
  const [clientName, setClientName] = useState("");
  const [clientDoc, setClientDoc] = useState("");
  const [clientContact, setClientContact] = useState("");
  const [precatorioNumber, setPrecatorioNumber] = useState("");
  const [tribunal, setTribunal] = useState("");
  const [enteDevedor, setEnteDevedor] = useState("");
  const [natureza, setNatureza] = useState("alimentar");
  const [valorFace, setValorFace] = useState("");
  const [valorProposta, setValorProposta] = useState("");
  // Valor de face na proposta é opcional: exibido por padrão, desmarcado quando
  // o cliente só deve ver o líquido a receber.
  const [showValorFace, setShowValorFace] = useState(true);
  // Deságio na proposta é opcional: oculto por padrão (maioria dos clientes),
  // marcado quando o destinatário é advogado e o % deve aparecer no PDF.
  const [showDesagio, setShowDesagio] = useState(false);
  const [formaPagamento, setFormaPagamento] = useState(
    "À vista, em até 5 dias úteis após a assinatura do contrato de cessão de crédito."
  );
  const [validade, setValidade] = useState("10 dias corridos a partir da data de emissão.");
  const [observacoes, setObservacoes] = useState("");
  // Campos que SAEM no PDF: o ano vira a linha "Previsão de pagamento pelo
  // Estado" na página 3; os dois textos livres formam a página 4, que só existe
  // quando algum deles está preenchido.
  const [anoPagamentoEstado, setAnoPagamentoEstado] = useState("");
  const [detalhesProcesso, setDetalhesProcesso] = useState("");
  const [observacoesProposta, setObservacoesProposta] = useState("");
  // Ano corrente só depois de montar: evita divergência entre o render do
  // servidor e o do cliente na virada de ano.
  const [anoAtual, setAnoAtual] = useState(0);
  const [responsavel, setResponsavel] = useState("");
  // Contato do responsável no rodapé: preenchido com o usuário logado (nome,
  // e-mail e telefone) via /me; permanece editável.
  const [responsavelEmail, setResponsavelEmail] = useState("");
  const [responsavelPhone, setResponsavelPhone] = useState("");

  const [history, setHistory] = useState<Proposal[]>([]);
  // Busca por nome do cliente + paginação (5 por página) no histórico.
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 5;
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Importação do CRM (Twenty)
  const [crmRef, setCrmRef] = useState("");
  const [crmLoading, setCrmLoading] = useState(false);
  const [crmErr, setCrmErr] = useState<string | null>(null);
  // Valores que o último import do CRM pôs na tela: num import seguinte sem
  // esse valor, ele sai (era do outro negócio). O que veio da calculadora ou
  // foi digitado fica.
  const ultimoDoCrm = useRef<{ face: string; proposta: string }>({ face: "", proposta: "" });

  const faceNum = num(valorFace);
  const propostaNum = num(valorProposta);
  const desagio = faceNum > 0 ? (1 - propostaNum / faceNum) * 100 : 0;
  // Deságio só é exibível quando há face (>0) e proposta preenchidos; senão "—".
  const desagioDisplay =
    valorFace.trim() && valorProposta.trim() && faceNum > 0 ? `${desagio.toFixed(1)}%` : "—";

  // Previsão de pagamento pelo Estado: mostra o ano e a espera aproximada, que é
  // o contraste com o "até 24h úteis" da Precatur logo abaixo na mesma página.
  const anoEstadoNum = parseInt(anoPagamentoEstado, 10);
  const anoEstadoValido =
    Number.isInteger(anoEstadoNum) && anoEstadoNum >= 1900 && anoEstadoNum <= 2200;
  const anosEspera = anoEstadoValido && anoAtual > 0 ? anoEstadoNum - anoAtual : 0;
  const previsaoDisplay = !anoEstadoValido
    ? null
    : anosEspera >= 2
      ? `${anoEstadoNum} · cerca de ${anosEspera} anos de espera`
      : anosEspera === 1
        ? `${anoEstadoNum} · cerca de 1 ano de espera`
        : `${anoEstadoNum}`;

  // A página 4 é condicional — sem conteúdo, a proposta segue com 3 páginas.
  const temInfoComplementar = !!(detalhesProcesso.trim() || observacoesProposta.trim());
  const totalPaginas = temInfoComplementar ? 4 : 3;

  // Histórico filtrado pelo nome do cliente e recortado por página.
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return history;
    return history.filter((p) => p.client_name.toLowerCase().includes(q));
  }, [history, search]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paged = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  function loadHistory() {
    api.proposals
      .list()
      .then(setHistory)
      .catch((e) => setError(e.message));
  }

  async function importarDoCrm() {
    if (crmLoading) return; // o Enter também chama: um import por vez
    setCrmErr(null);
    setOk(null);
    const ref = crmRef.trim();
    if (!ref) {
      setCrmErr("Cole o link do negócio no CRM.");
      return;
    }
    setCrmLoading(true);
    try {
      const d = await api.crmNegocio(ref);
      // Os dados do cliente são do negócio importado: o que ele não tem fica em
      // branco (nada do negócio anterior). Natureza sem informação volta ao padrão.
      setClientName(d.clientName ?? "");
      setClientDoc(d.clientDoc ? maskCpfCnpj(d.clientDoc) : "");
      setClientContact(d.clientContact ?? "");
      setPrecatorioNumber(d.precatorioNumber ?? "");
      setTribunal(d.tribunal ?? "");
      setEnteDevedor(d.enteDevedor ?? "");
      setNatureza(d.natureza ?? "alimentar");
      // Valores: o do CRM entra; sem ele, só sai o que o import anterior pôs.
      const face = d.valorFace != null ? String(d.valorFace) : "";
      const proposta = d.valorProposta != null ? String(d.valorProposta) : "";
      const anterior = ultimoDoCrm.current; // o updater roda depois: guardar já
      setValorFace((cur) => face || (cur === anterior.face ? "" : cur));
      setValorProposta((cur) => proposta || (cur === anterior.proposta ? "" : cur));
      ultimoDoCrm.current = { face, proposta };
      const faltam = [
        !d.clientDoc && "CPF/CNPJ",
        !d.precatorioNumber && "nº do precatório",
        !d.tribunal && "tribunal",
        !d.natureza && "natureza (ficou Alimentar)",
      ];
      const aviso = avisoImportacao(d, faltam, "");
      if (d.incompleto.length) setCrmErr(aviso);
      else setOk(aviso);
    } catch (e: any) {
      setCrmErr(e.message);
    } finally {
      setCrmLoading(false);
    }
  }

  useEffect(() => {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    setAnoAtual(d.getFullYear());
    // Vindo da aba Precificação ("Usar na proposta"): pré-preenche os valores
    // calculados e limpa a URL, para um F5 não desfazer o que for editado depois.
    const q = new URLSearchParams(window.location.search);
    const num = (k: string) => {
      const v = q.get(k);
      return v !== null && v.trim() !== "" && Number.isFinite(Number(v)) ? v : null;
    };
    const qFace = num("face");
    const qLiquido = num("liquido");
    const qAno = num("ano");
    if (qFace) setValorFace(qFace);
    if (qLiquido) setValorProposta(qLiquido);
    if (qAno) setAnoPagamentoEstado(qAno);
    if (q.get("ente")) setEnteDevedor(q.get("ente")!.slice(0, 120));
    if (qFace || qLiquido || qAno) {
      setOk("Valores trazidos da Precificação. Confira e complete os dados do cliente.");
      window.history.replaceState(null, "", window.location.pathname);
    }
    setProposalDate(d.toLocaleDateString("pt-BR"));
    setProposalNumber(`PROP-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`);
    loadHistory();
    // Contato do responsável = usuário logado (dados frescos do banco).
    api
      .me()
      .then((me) => {
        setResponsavel(me.name);
        setResponsavelEmail(me.email);
        setResponsavelPhone(me.phone ?? "");
      })
      .catch(() => {
        /* sem sessão/rede — campos ficam editáveis manualmente */
      });
  }, []);

  function payload(): ProposalInput {
    return {
      proposal_number: proposalNumber || null,
      proposal_date: proposalDate || null,
      client_name: clientName.trim(),
      client_doc: clientDoc || null,
      client_contact: clientContact || null,
      precatorio_number: precatorioNumber || null,
      tribunal: tribunal || null,
      ente_devedor: enteDevedor || null,
      natureza: natureza || null,
      valor_face: faceNum,
      valor_proposta: propostaNum,
      desagio: Number(desagio.toFixed(2)),
      forma_pagamento: formaPagamento || null,
      validade: validade || null,
      observacoes: observacoes || null,
      responsavel: responsavel || null,
      ano_pagamento_estado: anoEstadoValido ? anoEstadoNum : null,
      observacoes_proposta: observacoesProposta.trim() || null,
      detalhes_processo: detalhesProcesso.trim() || null,
    };
  }

  async function save(): Promise<boolean> {
    setError(null);
    setOk(null);
    if (!clientName.trim()) {
      setError("Informe o nome do cliente.");
      return false;
    }
    setSaving(true);
    try {
      const created = await api.proposals.create(payload());
      setOk(`Proposta salva (#${created.id}).`);
      loadHistory();
      return true;
    } catch (e: any) {
      setError(e.message);
      return false;
    } finally {
      setSaving(false);
    }
  }

  // Imprime usando o nome do cliente (separado por "_") como nome do arquivo:
  // o Chrome usa document.title como sugestão de nome no "Salvar como PDF".
  function printProposal() {
    const prev = document.title;
    const safe = clientName
      .trim()
      .replace(/[\/\\:*?"<>|]+/g, "") // remove caracteres inválidos em nome de arquivo
      .replace(/\s+/g, "_"); // espaços → _
    document.title = safe || "Proposta";
    const restore = () => {
      document.title = prev;
      window.removeEventListener("afterprint", restore);
    };
    window.addEventListener("afterprint", restore);
    window.print();
  }

  async function saveAndPrint() {
    const done = await save();
    if (done) setTimeout(printProposal, 150);
  }

  function reprint(p: Proposal) {
    setProposalNumber(p.proposal_number ?? "");
    setProposalDate(p.proposal_date ?? "");
    setClientName(p.client_name);
    setClientDoc(p.client_doc ?? "");
    setClientContact(p.client_contact ?? "");
    setPrecatorioNumber(p.precatorio_number ?? "");
    setTribunal(p.tribunal ?? "");
    setEnteDevedor(p.ente_devedor ?? "");
    setNatureza(p.natureza ?? "alimentar");
    setValorFace(String(p.valor_face ?? ""));
    setValorProposta(String(p.valor_proposta ?? ""));
    setFormaPagamento(p.forma_pagamento ?? "");
    setValidade(p.validade ?? "");
    setObservacoes(p.observacoes ?? "");
    setAnoPagamentoEstado(p.ano_pagamento_estado ? String(p.ano_pagamento_estado) : "");
    setObservacoesProposta(p.observacoes_proposta ?? "");
    setDetalhesProcesso(p.detalhes_processo ?? "");
    setResponsavel(p.responsavel ?? "");
    setOk(null);
    setError(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function remove(p: Proposal) {
    if (!confirm(`Excluir a proposta de ${p.client_name}?`)) return;
    try {
      await api.proposals.remove(p.id);
      loadHistory();
    } catch (e: any) {
      setError(e.message);
    }
  }

  return (
    <div className="proposta-page mx-auto max-w-6xl space-y-8 p-4 sm:p-6 md:p-8">
      <header className="no-print flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <FileText className="h-6 w-6" />
            Gerar Proposta
          </h1>
          <p className="text-sm text-muted-foreground">
            Monte uma proposta de antecipação de precatório e gere o PDF ({totalPaginas} páginas).
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={printProposal} className="gap-2">
            <Printer className="h-4 w-4" />
            Gerar PDF
          </Button>
          <Button onClick={saveAndPrint} disabled={saving} className="gap-2">
            <Save className="h-4 w-4" />
            {saving ? "Salvando…" : "Salvar e gerar PDF"}
          </Button>
        </div>
      </header>

      {error ? <p className="no-print rounded-md bg-secondary px-3 py-2 text-sm">{error}</p> : null}
      {ok ? <p className="no-print rounded-md bg-secondary px-3 py-2 text-sm">{ok}</p> : null}

      {/* ---------- Form (esquerda) + preview ao vivo (direita) ---------- */}
      <div className="proposta-layout grid gap-8 lg:grid-cols-2 lg:items-start">
        {/* ---------- Form ---------- */}
        <div className="no-print space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Download className="h-4 w-4" />
              Importar do CRM
            </CardTitle>
            <CardDescription>
              Cole o link do negócio no CRM (ou o nº do card do Bitrix) para preencher os campos automaticamente.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex gap-2">
              <input
                className={inputClass}
                placeholder="Link do negócio no CRM ou nº do card do Bitrix"
                value={crmRef}
                onChange={(e) => setCrmRef(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    importarDoCrm();
                  }
                }}
              />
              <Button onClick={importarDoCrm} disabled={crmLoading} className="shrink-0">
                {crmLoading ? "Buscando…" : "Buscar"}
              </Button>
            </div>
            {crmErr ? (
              <p className="rounded-md bg-secondary px-3 py-2 text-sm text-red-600 dark:text-red-400">{crmErr}</p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Dados da proposta</CardTitle>
            <CardDescription>Número e data que aparecem na capa.</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-4">
            <Labeled label="Nº da proposta">
              <input className={inputClass} value={proposalNumber} onChange={(e) => setProposalNumber(e.target.value)} />
            </Labeled>
            <Labeled label="Data">
              <input className={inputClass} value={proposalDate} onChange={(e) => setProposalDate(e.target.value)} />
            </Labeled>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Cliente</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Labeled label="Nome do cliente *">
              <input className={inputClass} value={clientName} onChange={(e) => setClientName(e.target.value)} required />
            </Labeled>
            <div className="grid grid-cols-2 gap-4">
              <Labeled label="CPF / CNPJ">
                <input className={inputClass} value={clientDoc} onChange={(e) => setClientDoc(e.target.value)} />
              </Labeled>
              <Labeled label="Contato (e-mail / telefone)">
                <input className={inputClass} value={clientContact} onChange={(e) => setClientContact(e.target.value)} />
              </Labeled>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Precatório</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-4">
            <Labeled label="Nº do precatório">
              <input className={inputClass} value={precatorioNumber} onChange={(e) => setPrecatorioNumber(e.target.value)} />
            </Labeled>
            <Labeled label="Tribunal">
              <input className={inputClass} value={tribunal} onChange={(e) => setTribunal(e.target.value)} />
            </Labeled>
            <Labeled label="Ente devedor">
              <input className={inputClass} value={enteDevedor} onChange={(e) => setEnteDevedor(e.target.value)} />
            </Labeled>
            <Labeled label="Natureza (Tipo de precatório)">
              <select className={inputClass} value={natureza} onChange={(e) => setNatureza(e.target.value)}>
                <option value="alimentar">Alimentar</option>
                <option value="comum">Comum</option>
              </select>
            </Labeled>
            <Labeled label="Ano previsto de pagamento pelo Estado">
              <input
                type="number"
                min="1900"
                max="2200"
                step="1"
                className={inputClass}
                value={anoPagamentoEstado}
                onChange={(e) => setAnoPagamentoEstado(e.target.value)}
                placeholder="Ex.: 2032"
              />
              <p className="text-xs text-muted-foreground">
                {previsaoDisplay
                  ? `Sai na proposta como "${previsaoDisplay}".`
                  : "Deixe vazio para omitir a linha na proposta."}
              </p>
            </Labeled>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Financeiro</CardTitle>
            <CardDescription>O deságio é calculado a partir dos valores.</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-4">
            <Labeled label="Valor de face (R$)">
              <input type="number" step="0.01" min="0" className={inputClass} value={valorFace} onChange={(e) => setValorFace(e.target.value)} />
            </Labeled>
            <Labeled label="Valor líquido a receber (R$)">
              <input type="number" step="0.01" min="0" className={inputClass} value={valorProposta} onChange={(e) => setValorProposta(e.target.value)} />
            </Labeled>
            <div className="col-span-2 rounded-md bg-secondary px-3 py-2 text-sm">
              Deságio calculado: <span className="font-semibold">{desagio.toFixed(1)}%</span>
            </div>
            <label className="col-span-2 flex items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={showValorFace}
                onChange={(e) => setShowValorFace(e.target.checked)}
              />
              Mostrar valor de face na proposta
            </label>
            <label className="col-span-2 flex items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={showDesagio}
                onChange={(e) => setShowDesagio(e.target.checked)}
              />
              Mostrar deságio na proposta (recomendado só para advogados)
            </label>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Informações complementares</CardTitle>
            <CardDescription>
              {temInfoComplementar
                ? "Formam a página 4 da proposta."
                : "Se preenchidas, geram uma página 4 na proposta."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Labeled label="Dados do processo / precatório (sai na proposta)">
              <textarea
                className={textareaClass}
                rows={5}
                maxLength={600}
                value={detalhesProcesso}
                onChange={(e) => setDetalhesProcesso(e.target.value)}
                placeholder="Ex.: nº do processo, vara, data do trânsito em julgado, situação da fila de pagamento…"
              />
              <p className="text-xs text-muted-foreground">
                Gera credibilidade com advogados e parceiros. {detalhesProcesso.length}/600
              </p>
            </Labeled>
            <Labeled label="Observações (sai na proposta)">
              <textarea
                className={textareaClass}
                rows={4}
                maxLength={600}
                value={observacoesProposta}
                onChange={(e) => setObservacoesProposta(e.target.value)}
                placeholder="Qualquer informação útil que deva aparecer para o cliente…"
              />
              <p className="text-xs text-muted-foreground">
                Não confundir com as Observações de registro interno, abaixo, que não
                são impressas. {observacoesProposta.length}/600
              </p>
            </Labeled>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Condições e contato</CardTitle>
            <CardDescription>Validade aparece na capa; contato aparece no rodapé.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Labeled label="Forma de pagamento (registro interno)">
              <textarea className={textareaClass} rows={2} value={formaPagamento} onChange={(e) => setFormaPagamento(e.target.value)} />
            </Labeled>
            <Labeled label="Validade da proposta">
              <input className={inputClass} value={validade} onChange={(e) => setValidade(e.target.value)} />
            </Labeled>
            <Labeled label="Observações (registro interno)">
              <textarea className={textareaClass} rows={3} value={observacoes} onChange={(e) => setObservacoes(e.target.value)} />
            </Labeled>
            <Labeled label="Responsável">
              <input className={inputClass} value={responsavel} onChange={(e) => setResponsavel(e.target.value)} />
            </Labeled>
            <div className="grid grid-cols-2 gap-4">
              <Labeled label="E-mail do responsável">
                <input className={inputClass} value={responsavelEmail} onChange={(e) => setResponsavelEmail(e.target.value)} />
              </Labeled>
              <Labeled label="Telefone do responsável">
                <input className={inputClass} value={responsavelPhone} onChange={(e) => setResponsavelPhone(e.target.value)} placeholder="Cadastre no seu perfil" />
              </Labeled>
            </div>
          </CardContent>
        </Card>
      </div>

        {/* ---------- Preview do documento (3 páginas, paisagem) ---------- */}
        <div className="proposta-preview space-y-3 lg:sticky lg:top-6">
          <div className="no-print flex items-center gap-2 text-sm font-medium text-muted-foreground">
            <FileText className="h-4 w-4" />
            Pré-visualização · {totalPaginas} páginas
          </div>
          <div className="proposal-doc w-full">
        {/* Página 1 · Capa */}
        <section className="pp-page pp-cover">
          <div className="pp-cover-inner">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/precatur-logo-branco.png" alt="Precatur" className="pp-cover-logo" />
            <h1 className="pp-cover-title">Proposta de Antecipação de Precatórios</h1>
            <div className="pp-cover-meta">
              <div className="pp-cover-meta-row">
                <span>Cliente: {clientName.trim() || "—"}</span>
                <span>Data: {proposalDate || "—"}</span>
              </div>
              <div>Validade: {validade || "—"}</div>
            </div>
            <p className="pp-cover-tagline">Transforme seu crédito judicial em liquidez real.</p>
            <div className="pp-cover-rule" />
            <div className="pp-cover-stats">
              <div>Atuação nacional • Sede no Espírito Santo</div>
              <div>+R$ 250 milhões negociados • +500 operações em 2025</div>
            </div>
          </div>
        </section>

        {/* Página 2 · Como funciona / Quem atendemos */}
        <section className="pp-page">
          <div className="pp-band">
            <h2>Como funciona a antecipação</h2>
          </div>
          <div className="pp-band-rule" />
          <div className="pp-content-body">
            <div className="pp-steps">
              <div className="pp-step">
                <div className="pp-step-num">1</div>
                <div className="pp-step-title">Envio dos documentos</div>
                <div className="pp-step-desc">Você envia os dados e documentos do precatório para análise.</div>
              </div>
              <div className="pp-step">
                <div className="pp-step-num">2</div>
                <div className="pp-step-title">Análise jurídica</div>
                <div className="pp-step-desc">Avaliamos o crédito e preparamos uma proposta justa.</div>
              </div>
              <div className="pp-step">
                <div className="pp-step-num">3</div>
                <div className="pp-step-title">Contrato formal</div>
                <div className="pp-step-desc">Assinatura presencial ou online, 100% documentada em cartório.</div>
              </div>
              <div className="pp-step">
                <div className="pp-step-num">4</div>
                <div className="pp-step-title">Pagamento</div>
                <div className="pp-step-desc">Depósito na sua conta em até 24h úteis.</div>
              </div>
            </div>

            <h3 className="pp-h3">Quem atendemos</h3>
            <div className="pp-audience">
              <div className="pp-aud-card">
                <div className="pp-aud-title">Pessoas Físicas</div>
                <ul className="pp-aud-list">
                  <li>Herdeiros e titulares de precatórios</li>
                  <li>Indenizações, previdência e trabalhistas</li>
                  <li>Quem precisa do valor agora</li>
                </ul>
              </div>
              <div className="pp-aud-card">
                <div className="pp-aud-title">Empresas</div>
                <ul className="pp-aud-list">
                  <li>Valores retidos em precatórios</li>
                  <li>Fluxo de caixa comprometido</li>
                  <li>Cessão formal com assessoria jurídica</li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* Página 3 · Sua proposta personalizada */}
        <section className="pp-page">
          <div className="pp-band">
            <h2>Sua proposta personalizada</h2>
          </div>
          <div className="pp-band-rule" />
          <div className="pp-content-body">
            <div className="pp-rows">
              <div className="pp-row">
                <span className="pp-row-label">Tipo de precatório</span>
                <span className="pp-row-value">{naturezaLabel(natureza)}</span>
              </div>
              {showValorFace ? (
                <div className="pp-row">
                  <span className="pp-row-label">Valor de face</span>
                  <span className="pp-row-value">{formatMoney(faceNum)}</span>
                </div>
              ) : null}
              {showDesagio ? (
                <div className="pp-row">
                  <span className="pp-row-label">Deságio aplicado</span>
                  <span className="pp-row-value">{desagioDisplay}</span>
                </div>
              ) : null}
              {previsaoDisplay ? (
                <div className="pp-row">
                  <span className="pp-row-label">Previsão de pagamento pelo Estado</span>
                  <span className="pp-row-value">{previsaoDisplay}</span>
                </div>
              ) : null}
              <div className="pp-row pp-row-highlight">
                <span className="pp-row-label">VALOR LÍQUIDO A RECEBER</span>
                <span className="pp-row-value">{formatMoney(propostaNum)}</span>
              </div>
              <div className="pp-row">
                <span className="pp-row-label">Prazo de pagamento</span>
                <span className="pp-row-value">Até 24h úteis após assinatura</span>
              </div>
            </div>

            <div className="pp-cta">
              <div className="pp-cta-title">Vamos conversar?</div>
              <div className="pp-cta-row">
                <span className="pp-cta-item">
                  <Globe /> www.precatur.com.br
                </span>
                <span className="pp-cta-item">
                  <Mail /> {responsavelEmail || "—"}
                </span>
                <span className="pp-cta-item">
                  <Phone /> {responsavelPhone || "—"}
                </span>
              </div>
              <div className="pp-cta-sub">
                Análise gratuita e sem compromisso • Suporte completo • Atuação ética e transparente
              </div>
            </div>
          </div>
        </section>

        {/* Página 4 · Informações complementares — só existe se preenchida */}
        {temInfoComplementar ? (
          <section className="pp-page">
            <div className="pp-band">
              <h2>Informações complementares</h2>
            </div>
            <div className="pp-band-rule" />
            <div className="pp-content-body">
              <div className="pp-info">
                {detalhesProcesso.trim() ? (
                  <div className="pp-info-block">
                    <div className="pp-info-title">Dados do processo</div>
                    <div className="pp-info-box">{detalhesProcesso.trim()}</div>
                  </div>
                ) : null}
                {observacoesProposta.trim() ? (
                  <div className="pp-info-block">
                    <div className="pp-info-title">Observações</div>
                    <div className="pp-info-box">{observacoesProposta.trim()}</div>
                  </div>
                ) : null}
              </div>
            </div>
          </section>
        ) : null}
          </div>
        </div>
      </div>

      {/* ---------- Histórico ---------- */}
      <Card className="no-print">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Propostas recentes</CardTitle>
            <CardDescription>
              {search.trim()
                ? `${filtered.length} resultado(s) de ${history.length}`
                : `${history.length} proposta(s) salva(s)`}
            </CardDescription>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              className={cn(inputClass, "pl-9")}
              placeholder="Buscar por nome do cliente…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
        </CardHeader>
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Cliente</TableHead>
                <TableHead className="hidden sm:table-cell">Precatório</TableHead>
                <TableHead className="text-right">Valor líquido</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Deságio</TableHead>
                <TableHead className="hidden lg:table-cell">Gerado por</TableHead>
                <TableHead className="hidden md:table-cell">Criada em</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paged.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-medium">{p.client_name}</TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">
                    {p.precatorio_number ?? "—"}
                  </TableCell>
                  <TableCell className="text-right">{formatMoney(p.valor_proposta)}</TableCell>
                  <TableCell className="hidden text-right text-muted-foreground sm:table-cell">
                    {p.desagio.toFixed(1)}%
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground lg:table-cell">
                    {p.created_by ?? "—"}
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">
                    <div>{fmtDate(p.created_at)}</div>
                    <div className="text-xs">{fmtTime(p.created_at)}</div>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="icon" onClick={() => reprint(p)} aria-label="Carregar no formulário">
                      <RotateCcw className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" onClick={() => remove(p)} aria-label="Excluir proposta">
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {!filtered.length ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-10 text-center text-muted-foreground">
                    {history.length ? "Nenhuma proposta encontrada." : "Nenhuma proposta salva ainda."}
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>

          {filtered.length > PAGE_SIZE ? (
            <div className="flex items-center justify-between px-6 pt-4">
              <span className="text-sm text-muted-foreground">
                Página {currentPage} de {totalPages}
              </span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1"
                  disabled={currentPage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-4 w-4" />
                  Anterior
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1"
                  disabled={currentPage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Próxima
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium">{label}</label>
      {children}
    </div>
  );
}
