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

async function chamar(metodo: string, caminho: string, corpo?: unknown): Promise<any> {
  const resp = await fetch(base() + caminho, {
    method: metodo,
    headers: {
      Authorization: `Bearer ${process.env.TWENTY_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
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
