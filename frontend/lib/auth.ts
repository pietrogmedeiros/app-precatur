// Client-side auth/session helpers. The JWT goes in a cookie so Next middleware
// can gate routes; the role is mirrored in a cookie for admin-route redirects,
// and the user profile is kept in localStorage for the UI.

const TOKEN = "token";
const ROLE = "role";
const USER = "precatur:user";

export type Role = "admin" | "padrao" | "juridico" | "parceiro";

// Nome de exibição dos perfis (a chave no banco é sem acento).
export const ROLE_LABEL: Record<string, string> = {
  admin: "Admin",
  padrao: "Padrão",
  juridico: "Jurídico",
  parceiro: "Parceiro",
};

export function roleLabel(role: string | null | undefined): string {
  return ROLE_LABEL[role ?? ""] ?? "Padrão";
}

// Perfil Jurídico só enxerga a Precificação, então não pode cair em /sales.
// Fonte única do destino pós-login, usada também pela home e pelo middleware.
export function landingFor(role: string | null | undefined): string {
  if (role === "parceiro") return "/parceiro";
  return role === "juridico" ? "/mural" : "/sales";
}

// Parceiro entra numa tela própria (WhatsApp ou e-mail e senha).
export function loginFor(role: string | null | undefined): string {
  return role === "parceiro" ? "/parceiro/entrar" : "/login";
}

export interface SessionUser {
  name: string;
  email: string;
  role: Role;
  phone: string | null;
  avatar?: string | null;
}

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

function writeCookie(name: string, value: string, maxAge: number) {
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAge}; samesite=lax`;
}

function deleteCookie(name: string) {
  document.cookie = `${name}=; path=/; max-age=0; samesite=lax`;
}

export function getToken(): string | null {
  return readCookie(TOKEN);
}

export function setSession(token: string, user: SessionUser): void {
  const maxAge = 12 * 60 * 60; // matches backend token TTL
  writeCookie(TOKEN, token, maxAge);
  writeCookie(ROLE, user.role, maxAge);
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(USER, JSON.stringify(user));
  }
}

export function clearSession(): void {
  deleteCookie(TOKEN);
  deleteCookie(ROLE);
  if (typeof localStorage !== "undefined") localStorage.removeItem(USER);
}

// Atualiza parcialmente o usuário salvo na sessão (ex.: após editar o telefone
// no próprio perfil), sem exigir novo login.
export function patchSessionUser(patch: Partial<SessionUser>): void {
  if (typeof localStorage === "undefined") return;
  const cur = getUser();
  if (!cur) return;
  localStorage.setItem(USER, JSON.stringify({ ...cur, ...patch }));
}

export function getUser(): SessionUser | null {
  if (typeof localStorage === "undefined") return null;
  const raw = localStorage.getItem(USER);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SessionUser;
  } catch {
    return null;
  }
}

export function isAdmin(): boolean {
  return (getUser()?.role ?? readCookie(ROLE)) === "admin";
}
