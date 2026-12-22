// Cliente do CRM (Twenty) para a área de Parceiros.
//
// Usa a API REST do workspace com uma chave de API (TWENTY_URL + TWENTY_API_KEY),
// a mesma que o n8n da Iara usa para criar negócios. Só o que a área de
// Parceiros precisa: criar o negócio do parceiro, ler o andamento e anexar
// documentos. Nada aqui muda etapa: quem move o negócio é o time interno.

export class TwentyError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const TIMEOUT_MS = 30_000;

export function twentyConfigurado(): boolean {
  return Boolean(process.env.TWENTY_URL && process.env.TWENTY_API_KEY);
}

function base(): string {
  if (!twentyConfigurado()) throw new TwentyError(503, "CRM não configurado neste ambiente (TWENTY_URL).");
  return String(process.env.TWENTY_URL).replace(/\/+$/, "");
}

export function linkDoNegocio(id: string): string | null {
  return twentyConfigurado() ? `${base()}/object/negociacao/${id}` : null;
}

// A mensagem de recusa do Twenty vem em `messages[]` (REST) ou `errors[]`
// (GraphQL). Ela vai para o log e, resumida, para a tela do admin.
function motivo(corpo: any, status: number): string {
  const m = corpo?.messages?.[0] ?? corpo?.message ?? corpo?.errors?.[0]?.message ?? corpo?.error;
  return `CRM respondeu ${status}${m ? `: ${String(m).slice(0, 300)}` : ""}`;
}

async function chamar(metodo: string, caminho: string, corpo?: unknown, timeoutMs = TIMEOUT_MS): Promise<any> {
  const url = base() + caminho;
  let resp: Response;
  try {
    resp = await fetch(url, {
      method: metodo,
      headers: {
        Authorization: `Bearer ${process.env.TWENTY_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    // Rede, DNS ou tempo esgotado: o CRM não respondeu.
    console.error(`[twenty] ${metodo} ${caminho} sem resposta:`, (e as Error).message);
    throw new TwentyError(502, "CRM indisponível ou tempo esgotado.");
  }
  const texto = await resp.text();
  let json: any = null;
  try {
    json = texto ? JSON.parse(texto) : {};
  } catch {
    json = { message: texto.slice(0, 200) };
  }
  if (!resp.ok || json?.errors?.length) {
    console.error(`[twenty] ${metodo} ${caminho} -> ${resp.status}`, JSON.stringify(json).slice(0, 500));
    throw new TwentyError(resp.ok ? 502 : resp.status, motivo(json, resp.status));
  }
  return json;
}

const rest = {
  get: (caminho: string) => chamar("GET", "/rest" + caminho),
  post: (caminho: string, corpo: unknown) => chamar("POST", "/rest" + caminho, corpo),
  patch: (caminho: string, corpo: unknown) => chamar("PATCH", "/rest" + caminho, corpo),
};

async function metadata(query: string, variables: Record<string, unknown> = {}): Promise<any> {
  return (await chamar("POST", "/metadata", { query, variables })).data;
}

const filtroEq = (campo: string, valor: string) =>
  encodeURIComponent(`${campo}[eq]:"${valor.replace(/"/g, "")}"`);

/* ------------------------------ Metadados ------------------------------- */

// Rótulos das etapas e dos tipos de documento, e o id do campo de arquivo do
// anexo (o upload pede esse id). Mudam raramente: 10 minutos de cache.
interface Metadados {
  rotulos: Record<string, Record<string, string>>; // "negociacao.status" -> valor -> rótulo
  campoArquivoAnexo: string | null;
}
let cacheMeta: { em: number; meta: Metadados } | null = null;
const CAMPOS_COM_ROTULO = ["negociacao.status", "negociacao.decisaoJuridica", "analiseJuridica.status", "attachment.tipoDocumento"];

export async function metadados(): Promise<Metadados> {
  if (cacheMeta && Date.now() - cacheMeta.em < 10 * 60 * 1000) return cacheMeta.meta;
  const d = await metadata(
    `{ objects(paging:{first:300}){ edges{ node{ nameSingular fields(paging:{first:400}){ edges{ node{ id name options } } } } } } }`
  );
  const meta: Metadados = { rotulos: {}, campoArquivoAnexo: null };
  for (const e of d.objects.edges) {
    const obj = e.node.nameSingular;
    for (const f of e.node.fields.edges) {
      const chave = `${obj}.${f.node.name}`;
      if (CAMPOS_COM_ROTULO.includes(chave)) {
        meta.rotulos[chave] = Object.fromEntries((f.node.options ?? []).map((o: any) => [o.value, o.label]));
      }
      if (chave === "attachment.file") meta.campoArquivoAnexo = f.node.id;
    }
  }
  cacheMeta = { em: Date.now(), meta };
  return meta;
}

export function rotulo(meta: Metadados, campo: string, valor: string | null | undefined): string | null {
  if (!valor) return null;
  return meta.rotulos[campo]?.[valor] ?? valor;
}

/* --------------------------- Criar o negócio ---------------------------- */

export interface NovoNegocio {
  nome: string;
  cpf: string; // só dígitos
  numeroProcesso: string;
  telefone: string; // só dígitos, sem 55
  valorOficio: number;
  creditoEmAnalise: string;
  parceiroNome: string;
  parceiroTelefone: string;
}

// Cedente: a pessoa achada pelo telefone ou criada agora (mesma regra do n8n
// da Iara, para não duplicar quem já falou com a gente).
async function cedente(n: NovoNegocio): Promise<string> {
  const achada = await rest.get(`/people?limit=1&filter=${filtroEq("phones.primaryPhoneNumber", n.telefone)}`);
  const existente = achada?.data?.people?.[0];
  if (existente?.id) return existente.id;
  const partes = n.nome.trim().split(/\s+/);
  const criada = await rest.post("/people", {
    name: { firstName: partes[0], lastName: partes.slice(1).join(" ") },
    jobTitle: "Cedente",
    phones: { primaryPhoneNumber: n.telefone, primaryPhoneCountryCode: "BR", primaryPhoneCallingCode: "+55" },
  });
  const id = criada?.data?.createPerson?.id;
  if (!id) throw new TwentyError(502, "O CRM não devolveu o cedente criado.");
  return id;
}

// Negócios que já existem com o mesmo processo: não bloqueia (pode ser outro
// crédito do mesmo processo), mas o time é avisado na nota.
async function negociosDoMesmoProcesso(numeroProcesso: string): Promise<string[]> {
  const r = await rest.get(`/negociacoes?limit=5&filter=${filtroEq("numeroProcesso", numeroProcesso)}`);
  return (r?.data?.negociacoes ?? []).map((x: any) => x.id);
}

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export async function criaNegocioDoParceiro(n: NovoNegocio): Promise<{ negociacaoId: string }> {
  const [pessoaId, repetidos] = await Promise.all([cedente(n), negociosDoMesmoProcesso(n.numeroProcesso)]);

  // Direto na etapa "Jurídico": o servidor espelha na Análise Jurídica, em
  // "Pré Análise Automática". A regra de etapa do Jurídico exige processo,
  // cedente, CPF e "Crédito em análise", e todos vão aqui.
  const criado = await rest.post("/negociacoes", {
    name: n.nome.slice(0, 200),
    status: "JURIDICO_NO_PIPELINE",
    nomeCedente: n.nome,
    cpfCnpjCedente: n.cpf,
    numeroProcesso: n.numeroProcesso,
    telefone: n.telefone,
    valorOficio: { amountMicros: Math.round(n.valorOficio * 1_000_000), currencyCode: "BRL" },
    creditoEmAnalise: n.creditoEmAnalise,
    cedenteId: pessoaId,
    parceiros: ["PARCEIROS"],
    parceiroNome: n.parceiroNome,
  });
  const negociacaoId: string | undefined = criado?.data?.createNegociacao?.id;
  if (!negociacaoId) throw new TwentyError(502, "O CRM não devolveu o negócio criado.");

  // A nota é o registro de quem mandou; falhar nela não desfaz o negócio.
  try {
    const linhas = [
      `Precatório enviado pelo parceiro **${n.parceiroNome}** (telefone ${n.parceiroTelefone}) pelo App Precatur.`,
      "",
      `- Cedente: ${n.nome}`,
      `- CPF: ${n.cpf}`,
      `- Nº do processo: ${n.numeroProcesso}`,
      `- Telefone: ${n.telefone}`,
      `- Valor do ofício informado: ${brl(n.valorOficio)}`,
      "",
      "O parceiro acompanha a etapa, as pendências e os documentos faltando pelo app e pode enviar documentos por lá.",
    ];
    const outros = repetidos.filter((id) => id !== negociacaoId);
    if (outros.length) {
      linhas.push("", `**Atenção:** já existe negócio com este processo: ${outros.map((id) => linkDoNegocio(id)).join(", ")}`);
    }
    const nota = await rest.post("/notes", {
      title: `Parceiro: ${n.parceiroNome}`,
      bodyV2: { markdown: linhas.join("\n") },
    });
    const notaId = nota?.data?.createNote?.id;
    if (notaId) await rest.post("/noteTargets", { noteId: notaId, targetNegociacaoId: negociacaoId });
  } catch (e) {
    console.error("[twenty] nota do parceiro não gravada:", (e as Error).message);
  }
  return { negociacaoId };
}

/* ---------------------------- Ler o andamento --------------------------- */

export interface Andamento {
  negociacaoId: string;
  analiseId: string | null;
  precatorioId: string | null;
  etapaNegocio: string | null;
  etapaNegocioLabel: string | null;
  etapaAnalise: string | null;
  etapaAnaliseLabel: string | null;
  decisao: string | null;
  decisaoLabel: string | null;
  pendencias: string | null;
  docsFaltando: { etapa: string; documentos: { tipo: string; rotulo: string }[] }[];
  docsNoCrm: { tipo: string | null; rotulo: string | null; nome: string; em: string }[];
}

// Etapas cujas regras definem o que é cobrado do comercial (mesma lista da
// cobrança de documentos do CRM, precatur-document-reminder.constants.ts).
const ETAPAS_COBRADAS = [
  { etapa: "DUE", rotulo: "Due", padrao: ["documento:DOCUMENTO_PESSOAL"] },
  { etapa: "ANALISE_DEFINITIVA", rotulo: "Análise definitiva", padrao: ["documento:PROCESSO_PRECATORIO"] },
];
const ITENS_IGNORADOS = ["documento:ESPELHO_FISCAL_SE_CERTIDAO_POSITIVA"]; // o jurídico é quem produz
const ETAPAS_SEM_COBRANCA = ["APROVADO", "COM_RESSALVAS", "REPROVADO", "PERDIDO_COMERCIAL"];
const CASADO = ["CASADO", "UNIAO_ESTAVEL"];

let cacheRegras: { em: number; regras: Record<string, string[]> } | null = null;
async function regrasDeDocumento(): Promise<Record<string, string[]>> {
  if (cacheRegras && Date.now() - cacheRegras.em < 10 * 60 * 1000) return cacheRegras.regras;
  const r = await rest.get(`/regrasEtapa?limit=200&filter=${filtroEq("objectNameSingular", "analiseJuridica")}`);
  const regras: Record<string, string[]> = {};
  for (const regra of r?.data?.regrasEtapa ?? []) {
    if (regra.stageFieldName === "status") regras[regra.stageValue] = regra.requiredFieldNames ?? [];
  }
  cacheRegras = { em: Date.now(), regras };
  return regras;
}

// Mesma leitura do getPrecaturMissingDocuments do CRM, para os itens que valem
// na análise: documento simples, certidão de casamento se casado e processo do
// precatório se já há número.
function faltando(itens: string[], presentes: Set<string>, ctx: { casado: boolean; temNumero: boolean }): string[] {
  const falta: string[] = [];
  for (const item of itens) {
    if (!item.startsWith("documento:") || ITENS_IGNORADOS.includes(item)) continue;
    const chave = item.slice("documento:".length);
    if (chave === "CERTIDAO_CIVIL_SE_CASADO") {
      if (ctx.casado && !presentes.has("CERTIDAO_CIVIL")) falta.push("CERTIDAO_CIVIL");
    } else if (chave === "PROCESSO_PRECATORIO_SE_TEM_NUMERO") {
      if (ctx.temNumero && !presentes.has("PROCESSO_PRECATORIO")) falta.push("PROCESSO_PRECATORIO");
    } else if (chave.endsWith("_SE_AO_CEDENTE")) {
      continue; // regra do pagamento, não da análise
    } else if (!presentes.has(chave)) {
      falta.push(chave);
    }
  }
  return falta;
}

async function anexos(campo: string, id: string | null): Promise<any[]> {
  if (!id) return [];
  const r = await rest.get(`/attachments?limit=200&filter=${filtroEq(campo, id)}`);
  return r?.data?.attachments ?? [];
}

export async function andamento(negociacaoId: string): Promise<Andamento> {
  const meta = await metadados();
  const neg = (await rest.get(`/negociacoes/${negociacaoId}`))?.data?.negociacao;
  if (!neg) throw new TwentyError(404, "Negócio não encontrado no CRM.");

  // A análise mais recente do negócio (uma recuperação pode ter criado outra).
  const lista = await rest.get(
    `/analisesJuridicas?limit=1&order_by=createdAt[DescNullsLast]&filter=${filtroEq("negociacaoId", negociacaoId)}`
  );
  const an = lista?.data?.analisesJuridicas?.[0] ?? null;
  const precatorioId: string | null = neg.precatorioId ?? an?.precatorioId ?? null;
  const precatorio = precatorioId ? (await rest.get(`/precatorios/${precatorioId}`))?.data?.precatorio : null;

  // A pasta do processo é o conjunto de anexos do precatório, mais o que ainda
  // estiver no próprio negócio ou na análise.
  const todos = [
    ...(await anexos("targetNegociacaoId", negociacaoId)),
    ...(await anexos("targetAnaliseJuridicaId", an?.id ?? null)),
    ...(await anexos("targetPrecatorioId", precatorioId)),
  ];
  const vistos = new Set<string>();
  const unicos = todos.filter((a) => (vistos.has(a.id) ? false : (vistos.add(a.id), true)));
  const presentes = new Set<string>(unicos.map((a) => a.tipoDocumento).filter(Boolean));

  let docsFaltando: Andamento["docsFaltando"] = [];
  if (an && !ETAPAS_SEM_COBRANCA.includes(an.status)) {
    const regras = await regrasDeDocumento();
    const ctx = {
      casado: CASADO.includes(neg.estadoCivil),
      temNumero: Boolean(neg.numeroPrecatorio || precatorio?.numeroPrecatorio),
    };
    const listados = new Set<string>();
    docsFaltando = ETAPAS_COBRADAS.map(({ etapa, rotulo: nome, padrao }) => ({
      etapa: nome,
      documentos: faltando(regras[etapa] ?? padrao, presentes, ctx)
        .filter((tipo) => (listados.has(tipo) ? false : (listados.add(tipo), true)))
        .map((tipo) => ({ tipo, rotulo: rotulo(meta, "attachment.tipoDocumento", tipo) ?? tipo })),
    })).filter((g) => g.documentos.length > 0);
  }

  const pend = an?.pendenciasProvidenciar;
  const pendencias = typeof pend === "string" ? pend : pend?.markdown ?? null;

  return {
    negociacaoId,
    analiseId: an?.id ?? null,
    precatorioId,
    etapaNegocio: neg.status ?? null,
    etapaNegocioLabel: rotulo(meta, "negociacao.status", neg.status),
    etapaAnalise: an?.status ?? null,
    etapaAnaliseLabel: rotulo(meta, "analiseJuridica.status", an?.status),
    decisao: neg.decisaoJuridica ?? null,
    decisaoLabel: rotulo(meta, "negociacao.decisaoJuridica", neg.decisaoJuridica),
    pendencias: pendencias && pendencias.trim() ? pendencias.trim().slice(0, 5000) : null,
    docsFaltando,
    docsNoCrm: unicos.map((a) => ({
      tipo: a.tipoDocumento ?? null,
      rotulo: rotulo(meta, "attachment.tipoDocumento", a.tipoDocumento),
      nome: String(a.name ?? "arquivo"),
      em: a.createdAt,
    })),
  };
}

// A análise nasce do espelho do servidor, depois do negócio: a tag vai nela
// quando o app a encontra (no primeiro webhook ou leitura).
export async function marcaAnalise(analiseId: string): Promise<void> {
  const an = (await rest.get(`/analisesJuridicas/${analiseId}`))?.data?.analiseJuridica;
  const tags: string[] = Array.isArray(an?.parceiros) ? an.parceiros : [];
  if (tags.includes("PARCEIROS")) return;
  await rest.patch(`/analisesJuridicas/${analiseId}`, { parceiros: [...tags, "PARCEIROS"] });
}

/* --------------------------- Enviar documento --------------------------- */

export async function tiposDeDocumento(): Promise<{ valor: string; rotulo: string }[]> {
  const meta = await metadados();
  return Object.entries(meta.rotulos["attachment.tipoDocumento"] ?? {}).map(([valor, r]) => ({ valor, rotulo: r }));
}

// Sobe o arquivo (createFileUpload -> PUT -> completeFileUpload, como a
// migração do Bitrix) e cria o anexo com o tipo. Vai para a pasta do
// precatório quando o negócio já tem um; senão, para o próprio negócio (o CRM
// move para a pasta quando o precatório for ligado).
export async function anexaDocumento(args: {
  negociacaoId: string;
  precatorioId: string | null;
  tipo: string;
  nome: string;
  conteudo: Buffer;
  contentType: string;
}): Promise<string> {
  const meta = await metadados();
  if (!meta.campoArquivoAnexo) throw new TwentyError(502, "O CRM não tem o campo de arquivo do anexo.");
  const alvo = (
    await metadata(
      `mutation($n:String!,$s:Float!,$f:FileFolder!,$m:String){ createFileUpload(filename:$n,size:$s,fileFolder:$f,fieldMetadataId:$m){ fileId uploadUrl contentType } }`,
      { n: args.nome, s: args.conteudo.length, f: "FilesField", m: meta.campoArquivoAnexo }
    )
  ).createFileUpload;
  const put = await fetch(alvo.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": alvo.contentType || args.contentType },
    body: new Uint8Array(args.conteudo),
    signal: AbortSignal.timeout(120_000),
  });
  if (!put.ok) throw new TwentyError(502, `O armazenamento do CRM recusou o arquivo (${put.status}).`);
  await metadata(`mutation($id:String!){ completeFileUpload(fileId:$id){ id } }`, { id: alvo.fileId });

  const anexo: Record<string, unknown> = {
    name: args.nome.slice(0, 250),
    file: [{ fileId: alvo.fileId, label: args.nome.slice(0, 250) }],
    tipoDocumento: args.tipo,
  };
  if (args.precatorioId) anexo.targetPrecatorioId = args.precatorioId;
  else anexo.targetNegociacaoId = args.negociacaoId;
  const criado = await rest.post("/attachments", anexo);
  const id = criado?.data?.createAttachment?.id;
  if (!id) throw new TwentyError(502, "O CRM não devolveu o anexo criado.");
  return id;
}

/* ---------------------- Negócio para os documentos ---------------------- */

// Proposta, Termo de Vista e Contrato Preliminar importam do CRM o que o negócio
// tem (antes vinha do Bitrix, cuja API caiu em 07/12/2026). Só leitura.
//
// A referência pode ser o link do negócio no CRM (.../object/negociacao/<id>),
// o link da análise jurídica (.../object/analiseJuridica/<id>), o id solto, ou
// o nº do card do Bitrix (1234, #1234 ou o link antigo .../deal/details/1234/),
// que a migração guardou em "ID no Bitrix".

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export type RefNegocio =
  | { tipo: "negociacao"; id: string }
  | { tipo: "analise"; id: string }
  | { tipo: "precatorio"; id: string }
  | { tipo: "bitrix"; id: string };

export function lerRefNegocio(ref: string): RefNegocio | null {
  const s = ref.trim();
  if (!s) return null;
  const bitrix = s.match(/crm\/deal\/details\/(\d+)/) ?? s.match(/^#?\s*(\d{1,9})$/);
  if (bitrix) return { tipo: "bitrix", id: bitrix[1] };
  const uuid = s.match(UUID)?.[0]?.toLowerCase();
  if (!uuid) return null;
  if (/\/object\/analiseJuridica\//i.test(s)) return { tipo: "analise", id: uuid };
  if (/\/object\/precatorio\//i.test(s)) return { tipo: "precatorio", id: uuid };
  if (/\/object\//i.test(s) && !/\/object\/negociacao\//i.test(s)) return null; // pessoa, tarefa...
  return { tipo: "negociacao", id: uuid };
}

export interface NegocioDocumento {
  negociacaoId: string;
  idBitrix: string | null;
  link: string | null;
  nomeNegocio: string | null;
  nomeCedente: string | null;
  cpfCnpj: string | null;
  contato: string | null;
  numeroPrecatorio: string | null;
  numeroOficio: string | null;
  processo: string | null;
  vara: string | null;
  enteDevedor: string | null;
  natureza: "alimentar" | "comum" | null;
  valorAtualizado: number | null;
  propostaInicial: number | null;
  // Partes que o CRM não respondeu agora (rede/tempo): o campo veio vazio por
  // falha, não porque o CRM não tem. A tela avisa para conferir.
  incompleto: string[];
}

const texto = (v: unknown): string | null => {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s ? s : null;
};

// Campo de moeda do Twenty: { amountMicros, currencyCode }.
const moeda = (v: any): number | null => {
  const m = v?.amountMicros;
  if (m === undefined || m === null || m === "") return null;
  const n = Number(m) / 1_000_000;
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
};

const natureza = (v: unknown): "alimentar" | "comum" | null => {
  const s = texto(v)?.toUpperCase();
  return s?.startsWith("ALIMENT") ? "alimentar" : s?.startsWith("COMUM") ? "comum" : null;
};

// Leitura deste fluxo: prazo curto, porque o closer espera com a tela parada e
// são até quatro rodadas de chamadas.
const TIMEOUT_DOCUMENTO_MS = 12_000;
const ler = (caminho: string) => chamar("GET", "/rest" + caminho, undefined, TIMEOUT_DOCUMENTO_MS);

// O documento vai para o cedente assinar: referência que aponta para mais de
// um negócio não escolhe sozinha (seria o nome e o CPF de outra pessoa).
function unico(achados: any[], oque: string): string {
  if (achados.length > 1) {
    throw new TwentyError(409, `${oque} tem ${achados.length} negócios no CRM. Cole o link do negócio.`);
  }
  return achados[0].id;
}

// O negócio da referência e, quando o link é de uma análise, essa análise (e não
// a mais recente do negócio).
async function idDoNegocio(ref: RefNegocio): Promise<{ id: string; analise: any | null }> {
  if (ref.tipo === "negociacao") return { id: ref.id, analise: null };
  if (ref.tipo === "analise") {
    const an = (await registro(`/analisesJuridicas/${ref.id}`))?.data?.analiseJuridica;
    if (!an) throw new TwentyError(404, "Análise jurídica não encontrada no CRM.");
    if (!an.negociacaoId) throw new TwentyError(404, "Análise jurídica sem negócio ligado no CRM.");
    return { id: an.negociacaoId, analise: an };
  }
  if (ref.tipo === "precatorio") {
    const r = await ler(`/negociacoes?limit=2&filter=${filtroEq("precatorioId", ref.id)}`);
    const achados = r?.data?.negociacoes ?? [];
    if (!achados.length) {
      throw new TwentyError(404, "Nenhum negócio do CRM ligado a este precatório. Cole o link do negócio.");
    }
    return { id: unico(achados, "Este precatório"), analise: null };
  }
  const r = await ler(`/negociacoes?limit=2&filter=${filtroEq("idBitrix", ref.id)}`);
  const achados = r?.data?.negociacoes ?? [];
  if (!achados.length) {
    throw new TwentyError(404, `Nenhum negócio do CRM tem o card #${ref.id} do Bitrix. Cole o link do negócio.`);
  }
  return { id: unico(achados, `O card #${ref.id} do Bitrix`), analise: null };
}

// Registro por id; o que não existe vem como 400/404 do Twenty (conforme a
// versão) e aqui vira null.
async function registro(caminho: string): Promise<any | null> {
  try {
    return await ler(caminho);
  } catch (e) {
    if (e instanceof TwentyError && (e.status === 400 || e.status === 404)) return null;
    throw e;
  }
}

// A falha de um complemento (análise, precatório, pessoa) não derruba a
// importação: o campo fica vazio e a parte vai para `incompleto`.
async function talvez<T>(p: Promise<T>, oque: string, incompleto: string[]): Promise<T | null> {
  try {
    return await p;
  } catch (e) {
    console.error(`[twenty] ${oque}:`, (e as Error).message);
    incompleto.push(oque);
    return null;
  }
}

export async function negocioParaDocumento(ref: RefNegocio): Promise<NegocioDocumento> {
  const { id, analise } = await idDoNegocio(ref);
  const neg = (await registro(`/negociacoes/${id}`))?.data?.negociacao;
  if (!neg) throw new TwentyError(404, "Negócio não encontrado no CRM.");
  const incompleto: string[] = [];

  const [analises, pessoa] = await Promise.all([
    analise
      ? null
      : talvez(
          ler(`/analisesJuridicas?limit=1&order_by=createdAt[DescNullsLast]&filter=${filtroEq("negociacaoId", id)}`),
          "análise jurídica",
          incompleto
        ),
    neg.cedenteId ? talvez(ler(`/people/${neg.cedenteId}`), "pessoa do cedente", incompleto) : null,
  ]);
  const an = analise ?? analises?.data?.analisesJuridicas?.[0] ?? null;
  const precatorioId: string | null = neg.precatorioId ?? an?.precatorioId ?? null;
  // O nº do ofício é campo da análise; antes do jurídico preencher, pode estar
  // no direito creditório (crédito que ainda não virou precatório).
  const [precResp, dc] = await Promise.all([
    precatorioId ? talvez(ler(`/precatorios/${precatorioId}`), "precatório", incompleto) : null,
    texto(an?.numeroOficio)
      ? null
      : talvez(
          ler(`/direitosCreditorios?limit=1&order_by=createdAt[DescNullsLast]&filter=${filtroEq("negociacaoId", id)}`),
          "direito creditório",
          incompleto
        ),
  ]);
  const prec = precResp?.data?.precatorio ?? null;
  const numeroOficio = texto(an?.numeroOficio) ?? texto(dc?.data?.direitosCreditorios?.[0]?.numeroOficio);

  const p = pessoa?.data?.person;
  const nomePessoa = texto([p?.name?.firstName, p?.name?.lastName].filter(Boolean).join(" "));
  const telefone = texto(neg.telefone) ?? texto(p?.phones?.primaryPhoneNumber);
  const email = texto(p?.emails?.primaryEmail);

  return {
    negociacaoId: id,
    idBitrix: texto(neg.idBitrix),
    link: linkDoNegocio(id),
    nomeNegocio: texto(neg.name),
    // "Nome do cedente" do negócio; sem ele, o nome da pessoa ligada como cedente.
    // O nome do negócio não entra: é rótulo e às vezes leva outra coisa junto.
    nomeCedente: texto(neg.nomeCedente) ?? nomePessoa,
    cpfCnpj: texto(neg.cpfCnpjCedente),
    contato: [telefone, email].filter(Boolean).join(" / ") || null,
    numeroPrecatorio: texto(neg.numeroPrecatorio) ?? texto(prec?.numeroPrecatorio),
    numeroOficio,
    processo: texto(neg.numeroProcesso) ?? texto(prec?.numeroProcessoOriginario),
    vara: texto(an?.varaComarcaOrigem),
    enteDevedor: texto(neg.enteDevedor),
    natureza: natureza(an?.natureza) ?? natureza(prec?.natureza),
    // "Valor atualizado" da pré-análise (era o "Cálculo Atualizado" do Bitrix).
    // Sem reserva no valor do precatório: ele pode ser de vários cedentes.
    valorAtualizado: moeda(neg.analiseValorAtualizado),
    propostaInicial: moeda(neg.propostaInicial),
    incompleto,
  };
}
