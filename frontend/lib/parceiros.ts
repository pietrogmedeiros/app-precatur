// Cliente da área de Parceiros (backend: routes/parceiros.ts).

import { getToken, type SessionUser } from "./auth";
import type { CalculoResposta } from "./api";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "";

async function chama<T>(path: string, init: RequestInit = {}, publico = false): Promise<T> {
  const token = publico ? null : getToken();
  const res = await fetch(`${API_URL}/api/parceiros${path}`, {
    cache: "no-store",
    ...init,
    headers: {
      ...(init.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (res.status === 401 && !publico) {
    const { clearSession } = await import("./auth");
    clearSession();
    if (typeof window !== "undefined") window.location.href = "/parceiro/entrar";
    throw new Error("Sessão expirada.");
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.message ?? `O servidor respondeu ${res.status}.`);
  }
  return res.json() as Promise<T>;
}

/* --------------------------------- Login --------------------------------- */

export type EtapaLogin = "codigo" | "senha" | "primeiro_acesso";

const publica = <T>(path: string, corpo: object) =>
  chama<T>(path, { method: "POST", body: JSON.stringify(corpo) }, true);

type Sessao = { token: string; user: SessionUser };

/** Diz qual tela mostrar para este e-mail ou telefone e envia o código, se houver. */
export const identificar = (login: string) =>
  publica<{ etapa: EtapaLogin; message: string | null }>("/login/identificar", { login });
export const entrar = (login: string, codigo: string) => publica<Sessao>("/login/entrar", { login, codigo });
export const entrarComSenha = (login: string, senha: string) => publica<Sessao>("/login/senha", { login, senha });
export const criarSenha = (login: string, codigo: string, senha: string) =>
  publica<Sessao>("/login/primeiro-acesso", { login, codigo, senha });

/* ------------------------------ Casos (parceiro) ------------------------- */

export interface DocFaltando {
  etapa: string;
  documentos: { tipo: string; rotulo: string }[];
}

export interface CasoParceiro {
  id: number;
  nome: string;
  cpf: string;
  numero_processo: string;
  telefone: string;
  valor_oficio: number;
  credito_em_analise: string;
  recebido: boolean;
  falhou_envio: boolean;
  etapa_negocio: string | null;
  etapa_analise: string | null;
  etapa_analise_codigo: string | null;
  decisao: string | null;
  pendencias: string | null;
  docs_faltando: DocFaltando[];
  ultimo_evento: string | null;
  ultimo_evento_em: string | null;
  /** Só no detalhe: tudo o que aconteceu no CRM com este precatório. */
  historico?: { tipo: string; texto: string; detalhe: string | null; em: string }[];
  /** Só no detalhe: o que o próprio parceiro enviou pelo app. */
  meus_documentos?: { tipo: string; rotulo: string; nome: string; em: string }[];
  atualizado_em: string | null;
  criado_em: string;
}

export interface NovoCaso {
  nome: string;
  cpf: string;
  numero_processo: string;
  telefone: string;
  valor_oficio: number;
  credito_em_analise: string;
}

export const meusCasos = () => chama<CasoParceiro[]>("/casos");
export const meuCaso = (id: number) => chama<CasoParceiro>(`/casos/${id}`);
export const enviarCaso = (d: NovoCaso) =>
  chama<CasoParceiro>("/casos", { method: "POST", body: JSON.stringify(d) });
export const reenviarCaso = (id: number) => chama<CasoParceiro>(`/casos/${id}/reenviar`, { method: "POST" });
export const tiposDeDocumento = () => chama<{ valor: string; rotulo: string }[]>("/tipos-documento");

export function enviarDocumento(id: number, tipo: string, arquivo: File) {
  const form = new FormData();
  form.append("tipo", tipo);
  form.append("arquivo", arquivo);
  return chama<CasoParceiro>(`/casos/${id}/documentos`, { method: "POST", body: form });
}

export interface CalculoParceiro {
  esfera: "federal" | "estadual" | "municipal";
  uf?: string | null;
  municipio?: string | null;
  safra: string;
  ativo?: string | null;
  natureza: "alimentar" | "comum";
  principal: number;
  juros: number;
  selic: number;
  honorarios_pct: number;
  ir_pct: number;
  ir_base: "principal" | "bruto";
  pss: number;
  preferencia: number;
  outras_despesas: number;
  processo?: string | null;
}

export const calcular = (d: CalculoParceiro) =>
  chama<CalculoResposta>("/calculo", { method: "POST", body: JSON.stringify(d) });

/* --------------------------------- Admin --------------------------------- */

export type Acesso = "whatsapp" | "senha";

export interface DadosParceiro {
  nome?: string;
  telefone?: string;
  ativo?: boolean;
  acesso?: Acesso;
  email?: string;
}

export interface ParceiroCadastro {
  id: number;
  name: string;
  phone: string;
  email: string | null;
  acesso: Acesso;
  primeiro_acesso: boolean;
  ativo: boolean;
  created_at: string;
  last_login_at: string | null;
  casos: number;
}

export interface CasoAdmin extends CasoParceiro {
  parceiro: string;
  envio_erro: string | null;
  link_crm: string | null;
  docs_no_crm: { tipo: string | null; rotulo: string | null; nome: string; em: string }[];
}

export const listarParceiros = () => chama<ParceiroCadastro[]>("/admin/parceiros");
export const cadastrarParceiro = (d: DadosParceiro) =>
  chama<ParceiroCadastro>("/admin/parceiros", { method: "POST", body: JSON.stringify(d) });
export const atualizarParceiro = (id: number, d: DadosParceiro) =>
  chama<ParceiroCadastro>(`/admin/parceiros/${id}`, { method: "PATCH", body: JSON.stringify(d) });
export const casosDeTodos = () => chama<CasoAdmin[]>("/admin/casos");
export const reenviarCasoAdmin = (id: number) => chama<CasoAdmin>(`/admin/casos/${id}/reenviar`, { method: "POST" });
export const sincronizarCasoAdmin = (id: number) =>
  chama<CasoAdmin>(`/admin/casos/${id}/sincronizar`, { method: "POST" });

export const CREDITO_LABEL: Record<string, string> = {
  PARTE: "Da parte",
  ADVOGADO: "Do advogado (honorários)",
  AMBOS: "Parte e advogado",
  OUTRO: "Outro interessado",
};

export function formataCpf(cpf: string): string {
  const d = cpf.replace(/\D/g, "").slice(0, 11);
  return d
    .replace(/^(\d{3})(\d)/, "$1.$2")
    .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d{1,2})$/, ".$1-$2");
}

export function formataTelefone(tel: string): string {
  const d = tel.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return tel;
}
