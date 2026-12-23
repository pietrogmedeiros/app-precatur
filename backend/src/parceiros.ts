import crypto from "crypto";
import { query } from "./db";
import { hashPassword, updatePassword, type User } from "./users";
import {
  andamento, criaNegocioDoParceiro, marcaAnalise, twentyConfigurado, TwentyError, type Andamento,
} from "./twenty";

export class ParceiroError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/* ------------------------------- Telefone -------------------------------- */

// Guardado só com dígitos e o 55 na frente: é a chave do login.
export function telefoneDoParceiro(entrada: string): string | null {
  const d = String(entrada ?? "").replace(/\D/g, "");
  if (d.length === 10 || d.length === 11) return `55${d}`;
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) return d;
  return null;
}

export function mascara(tel: string): string {
  const d = tel.replace(/\D/g, "").replace(/^55/, "");
  return d.length >= 4 ? `(${d.slice(0, 2)}) •••••-${d.slice(-4)}` : "•••";
}

/* ------------------------------- Cadastro -------------------------------- */

// Como o parceiro entra. Quem escolhe é o admin que libera o acesso.
export type Acesso = "whatsapp" | "senha";

export interface Parceiro {
  id: number;
  name: string;
  phone: string;
  /** Só existe em quem entra com senha. */
  email: string | null;
  acesso: Acesso;
  /** Entra com senha e ainda não criou a dele. */
  primeiro_acesso: boolean;
  ativo: boolean;
  created_at: string;
  last_login_at: string | null;
  casos: number;
}

export interface DadosParceiro {
  nome?: string;
  telefone?: string;
  ativo?: boolean;
  acesso?: string;
  email?: string;
}

const COLUNAS = `users.id, users.name, users.phone, users.email, users.parceiro_acesso AS acesso, users.ativo,
  (users.parceiro_acesso = 'senha' AND users.parceiro_senha_em IS NULL) AS primeiro_acesso,
  users.created_at, users.last_login_at,
  (SELECT COUNT(*)::int FROM parceiro_casos c WHERE c.parceiro_id = users.id) AS casos`;

export const SENHA_MIN = 8;

function acessoValido(v: string): Acesso {
  if (v !== "whatsapp" && v !== "senha") throw new ParceiroError(400, "Forma de acesso inválida.");
  return v;
}

function nomeValido(v: string): string {
  const n = v.trim();
  if (n.length < 2 || n.length > 120) throw new ParceiroError(400, "Informe o nome do parceiro (2 a 120 letras).");
  return n;
}

function emailValido(v: string): string {
  const e = v.trim().toLowerCase();
  if (e.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) {
    throw new ParceiroError(400, "Informe um e-mail válido para o login do parceiro.");
  }
  return e;
}

function senhaValida(v: string): string {
  if (v.length < SENHA_MIN) throw new ParceiroError(400, `A senha deve ter ao menos ${SENHA_MIN} caracteres.`);
  return v;
}

// Vale enquanto o parceiro não cria a dele (ou para sempre, em quem entra pelo
// WhatsApp): sorteada, ninguém a conhece.
const senhaSorteada = () => crypto.randomBytes(32).toString("hex");

// O banco garante a unicidade; aqui ela só ganha uma mensagem legível.
function traduzRepetido(err: any): never {
  if (err?.code === "23505") {
    throw new ParceiroError(409, String(err.constraint).includes("telefone")
      ? "Já existe um parceiro com esse telefone."
      : "Esse e-mail já é usado por outro acesso do app.");
  }
  throw err;
}

export async function listaParceiros(): Promise<Parceiro[]> {
  return query<Parceiro>(`SELECT ${COLUNAS} FROM users WHERE role = 'parceiro' ORDER BY users.created_at DESC`);
}

export async function criaParceiro(dados: DadosParceiro): Promise<Parceiro> {
  const tel = telefoneDoParceiro(dados.telefone ?? "");
  if (!tel) throw new ParceiroError(400, "Telefone inválido. Use DDD + número.");
  const nome = nomeValido(dados.nome ?? "");
  const acesso = acessoValido(dados.acesso ?? "whatsapp");
  const email = acesso === "senha" ? emailValido(dados.email ?? "") : null;
  const rows = await query<Parceiro>(
    `INSERT INTO users (name, email, password, role, phone, parceiro_acesso)
     VALUES ($1, $2, $3, 'parceiro', $4, $5) RETURNING ${COLUNAS}`,
    [nome, email, hashPassword(senhaSorteada()), tel, acesso]
  ).catch(traduzRepetido);
  return rows[0];
}

export async function atualizaParceiro(id: number, dados: DadosParceiro): Promise<Parceiro | null> {
  const atual = (
    await query<{ email: string | null; acesso: Acesso }>(
      `SELECT email, parceiro_acesso AS acesso FROM users WHERE id = $1 AND role = 'parceiro'`,
      [id]
    )
  )[0];
  if (!atual) return null;

  const nome = dados.nome !== undefined ? nomeValido(dados.nome) : null;
  let tel: string | null = null;
  if (dados.telefone !== undefined) {
    tel = telefoneDoParceiro(dados.telefone);
    if (!tel) throw new ParceiroError(400, "Telefone inválido. Use DDD + número.");
  }

  const acesso = dados.acesso !== undefined ? acessoValido(dados.acesso) : atual.acesso;
  const mudou = acesso !== atual.acesso;
  let email = atual.email;
  if (acesso === "whatsapp") {
    // Sem e-mail não há login por senha nem "esqueci minha senha".
    email = null;
  } else if (mudou || dados.email !== undefined) {
    email = emailValido(dados.email ?? "");
  }

  const rows = await query<Parceiro>(
    `UPDATE users SET name = COALESCE($2, name), phone = COALESCE($3, phone), ativo = COALESCE($4, ativo),
            parceiro_acesso = $5, email = $6, password = COALESCE($7, password),
            parceiro_senha_em = CASE WHEN $7::text IS NULL THEN parceiro_senha_em END
      WHERE id = $1 AND role = 'parceiro' RETURNING ${COLUNAS}`,
    [id, nome, tel, dados.ativo ?? null, acesso, email, mudou ? hashPassword(senhaSorteada()) : null]
  ).catch(traduzRepetido);
  // Código ou link já enviado para o e-mail (ou pela forma) antigo deixa de valer.
  if (mudou || email !== atual.email) {
    await query(`DELETE FROM parceiro_codigos WHERE user_id = $1`, [id]);
    await query(`DELETE FROM password_resets WHERE user_id = $1`, [id]);
  }
  return rows[0] ?? null;
}

/* --------------------------------- Login --------------------------------- */

// O parceiro digita o e-mail ou o telefone, e o cadastro diz o que a tela mostra:
//   codigo          código no WhatsApp;
//   senha           senha que ele já criou;
//   primeiro_acesso criar a senha, com um código que chega no e-mail cadastrado.
export type EtapaLogin = "codigo" | "senha" | "primeiro_acesso";

type ParceiroLogin = User & { acesso: Acesso; primeiro_acesso: boolean };

const VALIDADE_MIN = 10;
const MAX_TENTATIVAS = 5;
const INTERVALO_REENVIO_S = 60;
const MAX_CODIGOS_HORA = 5;
const hash = (c: string) => crypto.createHash("sha256").update(c).digest("hex");

const pareceEmail = (login: string) => login.includes("@");

async function parceiroPeloLogin(login: string): Promise<ParceiroLogin | null> {
  const porEmail = pareceEmail(login);
  const chave = porEmail ? login.trim().toLowerCase() : telefoneDoParceiro(login);
  if (!chave) return null;
  const rows = await query<ParceiroLogin>(
    `SELECT id, name, email, role, phone, ativo, created_at, last_login_at, parceiro_acesso AS acesso,
            (parceiro_acesso = 'senha' AND parceiro_senha_em IS NULL) AS primeiro_acesso
       FROM users WHERE role = 'parceiro' AND ativo AND ${porEmail ? "email" : "phone"} = $1`,
    [chave]
  );
  return rows[0] ?? null;
}

export interface Identificacao {
  etapa: EtapaLogin;
  /** O que enviar e para onde; null quando não há código a enviar. */
  envio: { codigo: string; canal: "whatsapp" | "email"; destino: string; nome: string } | null;
  aviso: string | null;
}

export async function identifica(login: string, ip: string | null): Promise<Identificacao> {
  if (!pareceEmail(login) && !telefoneDoParceiro(login)) {
    throw new ParceiroError(400, "Informe o e-mail ou o telefone com DDD.");
  }
  const p = await parceiroPeloLogin(login);
  // Quem não tem cadastro vê a tela normal, sem ser avisado disso.
  const etapa: EtapaLogin = p
    ? p.acesso === "whatsapp" ? "codigo" : p.primeiro_acesso ? "primeiro_acesso" : "senha"
    : pareceEmail(login) ? "senha" : "codigo";
  if (etapa === "senha") return { etapa, envio: null, aviso: null };

  let aviso = etapa === "codigo"
    ? "Se o telefone for de um parceiro cadastrado, o código chega no WhatsApp em instantes."
    : `Enviamos um código para ${mascaraEmail(p!.email ?? "")}.`;
  if (!p) return { etapa, envio: null, aviso };
  try {
    const codigo = await geraCodigo(p.id, ip);
    return {
      etapa, aviso,
      envio: etapa === "codigo"
        ? { codigo, canal: "whatsapp", destino: p.phone as string, nome: p.name }
        : { codigo, canal: "email", destino: p.email, nome: p.name },
    };
  } catch (err) {
    // Limite de envios: a pessoa segue para a tela e usa o código que já recebeu.
    if (!(err instanceof ParceiroError)) throw err;
    return { etapa, envio: null, aviso: err.message };
  }
}

function mascaraEmail(email: string): string {
  const [nome, dominio] = email.split("@");
  return `${nome.slice(0, 2)}•••@${dominio}`;
}

/* --------------------------------- Código -------------------------------- */

async function geraCodigo(userId: number, ip: string | null): Promise<string> {
  const recentes = await query<{ total: number; ultimo: number | null }>(
    `SELECT COUNT(*)::int AS total, EXTRACT(EPOCH FROM (now() - MAX(created_at)))::int AS ultimo
       FROM parceiro_codigos WHERE user_id = $1 AND created_at > now() - interval '1 hour'`,
    [userId]
  );
  const { total, ultimo } = recentes[0] ?? { total: 0, ultimo: null };
  if (ultimo !== null && ultimo < INTERVALO_REENVIO_S) {
    throw new ParceiroError(429, "Já enviamos um código há pouco. Para pedir outro, aguarde um minuto.");
  }
  if (total >= MAX_CODIGOS_HORA) throw new ParceiroError(429, "Muitos códigos pedidos. Tente mais tarde.");
  const codigo = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  await query(
    `INSERT INTO parceiro_codigos (user_id, codigo_hash, expira_em, ip)
     VALUES ($1, $2, now() + ($3 || ' minutes')::interval, $4)`,
    [userId, hash(codigo), String(VALIDADE_MIN), ip]
  );
  return codigo;
}

const codigoInvalido = () => new ParceiroError(401, "Código inválido ou expirado. Peça um novo.");

async function consomeCodigo(userId: number, codigo: string): Promise<void> {
  const rows = await query<any>(
    `SELECT id, codigo_hash, tentativas, expira_em < now() AS expirado, usado_em
       FROM parceiro_codigos WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [userId]
  );
  const v = rows[0];
  if (!v || v.usado_em || v.expirado) throw codigoInvalido();
  if (Number(v.tentativas) >= MAX_TENTATIVAS) {
    throw new ParceiroError(429, "Muitas tentativas erradas. Peça um código novo.");
  }
  const dado = hash(codigo.replace(/\D/g, ""));
  if (!crypto.timingSafeEqual(Buffer.from(dado), Buffer.from(v.codigo_hash))) {
    await query(`UPDATE parceiro_codigos SET tentativas = tentativas + 1 WHERE id = $1`, [v.id]);
    throw new ParceiroError(401, "Código incorreto.");
  }
  await query(`UPDATE parceiro_codigos SET usado_em = now() WHERE id = $1`, [v.id]);
}

export async function confereCodigo(login: string, codigo: string): Promise<User> {
  const p = await parceiroPeloLogin(login);
  if (!p || p.acesso !== "whatsapp") throw codigoInvalido();
  await consomeCodigo(p.id, codigo);
  return p;
}

// O código prova que o e-mail é mesmo do parceiro: sem ele, quem soubesse o
// endereço criaria a senha antes do dono.
export async function criaSenha(login: string, codigo: string, senha: string): Promise<User> {
  senhaValida(senha);
  const p = await parceiroPeloLogin(login);
  if (!p || !p.primeiro_acesso) throw codigoInvalido();
  await consomeCodigo(p.id, codigo);
  await updatePassword(p.id, senha);
  liberaSenha(p.id);
  return p;
}

/* --------------------------------- Senha --------------------------------- */

const MAX_ERROS_SENHA = 5;
const BLOQUEIO_MS = 15 * 60_000;
// Contado também para login sem cadastro, para o bloqueio não revelar quem é
// parceiro. Fica em memória: a API roda num processo só.
const errosDeSenha = new Map<string, { total: number; ate: number }>();

/** Zera o bloqueio de quem acabou de provar quem é (senha nova por e-mail). */
export function liberaSenha(userId: number): void {
  errosDeSenha.delete(`id:${userId}`);
}

export async function confereSenha(login: string, senha: string): Promise<User> {
  const p = await parceiroPeloLogin(login);
  const rows = p && p.acesso === "senha" && !p.primeiro_acesso
    ? await query<{ password: string }>(`SELECT password FROM users WHERE id = $1`, [p.id])
    : [];

  const agora = Date.now();
  for (const [k, v] of errosDeSenha) if (v.ate <= agora) errosDeSenha.delete(k);
  // E-mail e telefone do mesmo parceiro dividem a contagem.
  const chave = p ? `id:${p.id}` : login.trim().toLowerCase().slice(0, 200);
  const erros = errosDeSenha.get(chave)?.total ?? 0;
  if (erros >= MAX_ERROS_SENHA) {
    throw new ParceiroError(429, "Muitas tentativas erradas. Tente de novo em 15 minutos.");
  }
  const certa = rows[0] && crypto.timingSafeEqual(Buffer.from(rows[0].password), Buffer.from(hashPassword(senha)));
  if (!p || !certa) {
    errosDeSenha.set(chave, { total: erros + 1, ate: agora + BLOQUEIO_MS });
    throw new ParceiroError(401, "Login ou senha incorretos.");
  }
  errosDeSenha.delete(chave);
  return p;
}

/* ---------------------------------- Casos -------------------------------- */

export interface Caso {
  id: number;
  parceiro_id: number;
  parceiro_nome?: string;
  nome: string;
  cpf: string;
  numero_processo: string;
  telefone: string;
  valor_oficio: string;
  credito_em_analise: string;
  negociacao_id: string | null;
  analise_id: string | null;
  precatorio_id: string | null;
  envio_status: "pendente" | "enviado" | "erro";
  envio_erro: string | null;
  etapa_negocio: string | null;
  etapa_negocio_label: string | null;
  etapa_analise: string | null;
  etapa_analise_label: string | null;
  decisao_juridica: string | null;
  decisao_label: string | null;
  pendencias: string | null;
  docs_faltando: { etapa: string; documentos: { tipo: string; rotulo: string }[] }[];
  docs_enviados: { tipo: string | null; rotulo: string | null; nome: string; em: string }[];
  sincronizado_em: string | null;
  created_at: string;
  ultimo_evento?: string | null;
  ultimo_evento_em?: string | null;
}

export const CREDITOS = ["PARTE", "ADVOGADO", "AMBOS", "OUTRO"];

export function cpfValido(cpf: string): boolean {
  const d = cpf.replace(/\D/g, "");
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const dv = (n: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
}

export async function listaCasos(parceiroId: number | null): Promise<Caso[]> {
  return query<Caso>(
    `SELECT c.*, u.name AS parceiro_nome, ev.texto AS ultimo_evento, ev.created_at AS ultimo_evento_em
       FROM parceiro_casos c JOIN users u ON u.id = c.parceiro_id
       LEFT JOIN LATERAL (SELECT texto, created_at FROM parceiro_eventos e WHERE e.caso_id = c.id
                           ORDER BY created_at DESC, id DESC LIMIT 1) ev ON true
      WHERE ($1::bigint IS NULL OR c.parceiro_id = $1) ORDER BY COALESCE(ev.created_at, c.created_at) DESC LIMIT 500`,
    [parceiroId]
  );
}

export async function buscaCaso(id: number, parceiroId: number | null): Promise<Caso | null> {
  const rows = await query<Caso>(
    `SELECT c.*, u.name AS parceiro_nome FROM parceiro_casos c JOIN users u ON u.id = c.parceiro_id
      WHERE c.id = $1 AND ($2::bigint IS NULL OR c.parceiro_id = $2)`,
    [id, parceiroId]
  );
  return rows[0] ?? null;
}

export async function criaCaso(parceiroId: number, d: {
  nome: string; cpf: string; numero_processo: string; telefone: string; valor_oficio: number; credito_em_analise: string;
}): Promise<Caso> {
  const rows = await query<Caso>(
    `INSERT INTO parceiro_casos (parceiro_id, nome, cpf, numero_processo, telefone, valor_oficio, credito_em_analise)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [parceiroId, d.nome, d.cpf, d.numero_processo, d.telefone, d.valor_oficio, d.credito_em_analise]
  );
  return rows[0];
}

// Manda o caso ao CRM. Falha não perde o envio: o caso fica com o erro e dá
// para tentar de novo (pela tela do parceiro ou do admin).
export async function enviaAoCrm(caso: Caso): Promise<Caso> {
  if (caso.negociacao_id) return caso;
  const parceiro = (await query<{ name: string; phone: string }>(
    `SELECT name, phone FROM users WHERE id = $1`, [caso.parceiro_id]
  ))[0];
  try {
    if (!twentyConfigurado()) throw new TwentyError(503, "CRM não configurado neste ambiente (TWENTY_URL).");
    const { negociacaoId } = await criaNegocioDoParceiro({
      nome: caso.nome,
      cpf: caso.cpf,
      numeroProcesso: caso.numero_processo,
      telefone: caso.telefone,
      valorOficio: Number(caso.valor_oficio),
      creditoEmAnalise: caso.credito_em_analise,
      parceiroNome: parceiro?.name ?? "Parceiro",
      parceiroTelefone: parceiro?.phone ?? "",
    });
    await query(
      `UPDATE parceiro_casos SET negociacao_id = $2, envio_status = 'enviado', envio_erro = NULL, updated_at = now()
        WHERE id = $1`,
      [caso.id, negociacaoId]
    );
    await registraEventos(caso.id, [{ tipo: "recebido", texto: "Recebido pela Precatur e encaminhado ao jurídico" }]);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[parceiros] caso ${caso.id} não foi ao CRM:`, msg);
    await query(
      `UPDATE parceiro_casos SET envio_status = 'erro', envio_erro = $2, updated_at = now() WHERE id = $1`,
      [caso.id, msg.slice(0, 500)]
    );
    return (await buscaCaso(caso.id, null)) as Caso;
  }
  return sincroniza(caso.id);
}

// Lê o andamento no CRM e grava o espelho. Uma por vez por caso: o webhook
// costuma chegar em rajada (negócio, análise e anexo na mesma mudança).
const emCurso = new Map<number, Promise<Caso>>();

export function sincroniza(casoId: number): Promise<Caso> {
  const atual = emCurso.get(casoId);
  if (atual) return atual;
  const p = (async () => {
    const caso = await buscaCaso(casoId, null);
    if (!caso) throw new ParceiroError(404, "Caso não encontrado.");
    if (!caso.negociacao_id) return caso;
    const a = await andamento(caso.negociacao_id);
    if (a.analiseId && a.analiseId !== caso.analise_id) {
      await marcaAnalise(a.analiseId).catch((e) =>
        console.error(`[parceiros] tag na análise ${a.analiseId}:`, (e as Error).message)
      );
    }
    await registraEventos(casoId, mudancas(caso, a));
    await query(
      `UPDATE parceiro_casos
          SET analise_id = $2, precatorio_id = $3, etapa_negocio = $4, etapa_negocio_label = $5,
              etapa_analise = $6, etapa_analise_label = $7, decisao_juridica = $8, decisao_label = $9,
              pendencias = $10, docs_faltando = $11, docs_enviados = $12, sincronizado_em = now(), updated_at = now()
        WHERE id = $1`,
      [
        casoId, a.analiseId, a.precatorioId, a.etapaNegocio, a.etapaNegocioLabel, a.etapaAnalise,
        a.etapaAnaliseLabel, a.decisao, a.decisaoLabel, a.pendencias,
        JSON.stringify(a.docsFaltando), JSON.stringify(a.docsNoCrm),
      ]
    );
    return (await buscaCaso(casoId, null)) as Caso;
  })().finally(() => emCurso.delete(casoId));
  emCurso.set(casoId, p);
  return p;
}

// Rede de segurança para quando o webhook falha ou ainda não foi cadastrado: ao
// abrir a lista, casos lidos há mais de 5 minutos são relidos (no máximo 8, com
// prazo curto, para a tela não ficar presa no CRM).
export async function atualizaVelhos(casos: Caso[]): Promise<void> {
  if (!twentyConfigurado()) return;
  const velhos = casos
    .filter((c) => c.negociacao_id && (!c.sincronizado_em || Date.now() - Date.parse(c.sincronizado_em) > 5 * 60_000))
    .slice(0, 8);
  if (!velhos.length) return;
  const todos = Promise.allSettled(velhos.map((c) => sincroniza(c.id)));
  await Promise.race([todos, new Promise((r) => setTimeout(r, 8_000))]);
}

// Webhook: acha o caso pelo registro que mudou no CRM.
export async function casosDoRegistro(objeto: string, registro: any): Promise<number[]> {
  const ids = new Set<string>();
  const por = async (coluna: string, valor: unknown) => {
    if (typeof valor !== "string" || !valor) return;
    const rows = await query<{ id: number }>(`SELECT id FROM parceiro_casos WHERE ${coluna} = $1`, [valor]);
    rows.forEach((r) => ids.add(String(r.id)));
  };
  if (objeto === "negociacao") await por("negociacao_id", registro?.id);
  if (objeto === "analiseJuridica") {
    await por("negociacao_id", registro?.negociacaoId);
    await por("analise_id", registro?.id);
  }
  if (objeto === "attachment") {
    await por("negociacao_id", registro?.targetNegociacaoId);
    await por("analise_id", registro?.targetAnaliseJuridicaId);
    await por("precatorio_id", registro?.targetPrecatorioId);
  }
  return [...ids].map(Number);
}

export async function registraDocumento(d: {
  caso_id: number; parceiro_id: number; tipo: string; nome_arquivo: string; tamanho: number; attachment_id: string;
}): Promise<void> {
  await query(
    `INSERT INTO parceiro_documentos (caso_id, parceiro_id, tipo, nome_arquivo, tamanho, attachment_id)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [d.caso_id, d.parceiro_id, d.tipo, d.nome_arquivo, d.tamanho, d.attachment_id]
  );
}

export async function documentosDoCaso(casoId: number): Promise<{ tipo: string; nome: string; em: string }[]> {
  return query(
    `SELECT tipo, nome_arquivo AS nome, created_at AS em FROM parceiro_documentos
      WHERE caso_id = $1 ORDER BY created_at DESC`,
    [casoId]
  );
}

/* -------------------------------- Histórico ------------------------------ */

interface Evento { tipo: string; texto: string; detalhe?: string | null }

const tiposFaltando = (g: { documentos: { tipo: string; rotulo: string }[] }[]) =>
  new Map(g.flatMap((x) => x.documentos.map((d) => [d.tipo, d.rotulo] as const)));

// O que mudou entre o espelho guardado e a leitura nova do CRM. Na primeira
// leitura não há "antes": só registra onde o caso está.
function mudancas(antes: Caso, agora: Andamento): Evento[] {
  const ev: Evento[] = [];
  if (!antes.sincronizado_em) {
    if (agora.etapaAnaliseLabel) ev.push({ tipo: "etapa_analise", texto: `Análise jurídica: ${agora.etapaAnaliseLabel}` });
    return ev;
  }
  if (agora.etapaNegocioLabel && agora.etapaNegocioLabel !== antes.etapa_negocio_label) {
    ev.push({ tipo: "etapa_negocio", texto: `Negócio passou para ${agora.etapaNegocioLabel}` });
  }
  if (agora.etapaAnaliseLabel && agora.etapaAnaliseLabel !== antes.etapa_analise_label) {
    ev.push({ tipo: "etapa_analise", texto: `Análise jurídica: ${agora.etapaAnaliseLabel}` });
  }
  if (agora.decisaoLabel && agora.decisaoLabel !== antes.decisao_label) {
    ev.push({ tipo: "decisao", texto: `Decisão jurídica: ${agora.decisaoLabel}` });
  }
  if (agora.pendencias !== (antes.pendencias ?? null)) {
    ev.push(agora.pendencias
      ? { tipo: "pendencias", texto: antes.pendencias ? "O jurídico atualizou as pendências" : "O jurídico registrou pendências", detalhe: agora.pendencias }
      : { tipo: "pendencias", texto: "Pendências resolvidas" });
  }
  const eram = tiposFaltando(antes.docs_faltando ?? []);
  const sao = tiposFaltando(agora.docsFaltando);
  for (const [tipo, rotulo] of eram) {
    if (!sao.has(tipo)) ev.push({ tipo: "documento_recebido", texto: `Documento recebido: ${rotulo}` });
  }
  for (const [tipo, rotulo] of sao) {
    if (!eram.has(tipo)) ev.push({ tipo: "documento_pedido", texto: `O jurídico precisa de: ${rotulo}` });
  }
  return ev;
}

async function registraEventos(casoId: number, eventos: Evento[]): Promise<void> {
  for (const e of eventos) {
    await query(
      `INSERT INTO parceiro_eventos (caso_id, tipo, texto, detalhe) VALUES ($1, $2, $3, $4)`,
      [casoId, e.tipo, e.texto.slice(0, 300), e.detalhe?.slice(0, 5000) ?? null]
    );
  }
}

export async function eventosDoCaso(casoId: number): Promise<{ tipo: string; texto: string; detalhe: string | null; em: string }[]> {
  return query(
    `SELECT tipo, texto, detalhe, created_at AS em FROM parceiro_eventos WHERE caso_id = $1
      ORDER BY created_at DESC, id DESC LIMIT 200`,
    [casoId]
  );
}
