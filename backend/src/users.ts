import crypto from "crypto";
import { query } from "./db";

// "juridico" só consulta a aba Precificação (ver blockJuridico em auth.ts).
// "parceiro" entra pela tela própria (WhatsApp ou senha) e só vê a área de Parceiros (ver routes/parceiros.ts).
export type Role = "admin" | "padrao" | "juridico" | "parceiro";

export interface User {
  avatar?: string | null;
  id: number;
  name: string;
  email: string;
  role: Role;
  phone: string | null;
  /** Desativado não entra no app, mas segue visível para o admin. */
  ativo: boolean;
  created_at: string;
  last_login_at: string | null;
}

interface UserWithHash extends User {
  password: string;
}

// SHA-256 (hex) — matches the `password` column format.
export function hashPassword(plain: string): string {
  return crypto.createHash("sha256").update(plain).digest("hex");
}

export async function findByEmail(email: string): Promise<UserWithHash | null> {
  const rows = await query<UserWithHash>(
    `SELECT id, name, email, password, role, phone, avatar, ativo, created_at, last_login_at FROM users WHERE email = $1`,
    [email.toLowerCase()]
  );
  return rows[0] ?? null;
}

export async function listUsers(): Promise<User[]> {
  return query<User>(
    `SELECT id, name, email, role, phone, ativo, created_at, last_login_at FROM users
      WHERE role <> 'parceiro' ORDER BY created_at ASC`
  );
}

export async function createUser(input: {
  name: string;
  email: string;
  password: string;
  role: Role;
  phone: string;
}): Promise<User> {
  const rows = await query<User>(
    `INSERT INTO users (name, email, password, role, phone)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, name, email, role, phone, ativo, created_at, last_login_at`,
    [input.name, input.email.toLowerCase(), hashPassword(input.password), input.role, input.phone]
  );
  return rows[0];
}

// Atualiza o telefone de um usuário (edição pelo admin ou pelo próprio no perfil).
// Atualiza o que o próprio usuário pode mudar no perfil. Campo ausente fica
// como está — por isso o COALESCE em cada um.
export async function updateProfile(
  id: number,
  dados: { name?: string | null; phone?: string | null; avatar?: string | null; removerAvatar?: boolean }
): Promise<User | null> {
  const rows = await query<User>(
    `UPDATE users
        SET name   = COALESCE($2, name),
            phone  = COALESCE($3, phone),
            avatar = CASE WHEN $5::boolean THEN NULL ELSE COALESCE($4, avatar) END
      WHERE id = $1
      RETURNING id, name, email, role, phone, avatar, ativo, created_at, last_login_at`,
    [id, dados.name ?? null, dados.phone ?? null, dados.avatar ?? null, dados.removerAvatar ?? false]
  );
  return rows[0] ?? null;
}

export async function updateUserPhone(id: number, phone: string): Promise<User | null> {
  const rows = await query<User>(
    `UPDATE users SET phone = $2 WHERE id = $1
     RETURNING id, name, email, role, phone, ativo, created_at, last_login_at`,
    [id, phone]
  );
  return rows[0] ?? null;
}

// Carimba o horário do último acesso. Chamado após um login bem-sucedido.
export async function recordLogin(id: number): Promise<void> {
  await query(`UPDATE users SET last_login_at = now() WHERE id = $1`, [id]);
}

export async function findById(id: number): Promise<UserWithHash | null> {
  const rows = await query<UserWithHash>(
    `SELECT id, name, email, password, role, phone, avatar, ativo, created_at, last_login_at FROM users WHERE id = $1`,
    [id]
  );
  return rows[0] ?? null;
}

export async function updatePassword(id: number, newPlain: string): Promise<void> {
  // A data só é lida nos parceiros: marca que o primeiro acesso já foi feito.
  await query(`UPDATE users SET password = $2, parceiro_senha_em = now() WHERE id = $1`, [id, hashPassword(newPlain)]);
}

// Liga/desliga o acesso. Devolve null quando o id não existe.
export async function setUserAtivo(id: number, ativo: boolean): Promise<User | null> {
  const rows = await query<User>(
    `UPDATE users SET ativo = $2 WHERE id = $1
     RETURNING id, name, email, role, phone, ativo, created_at, last_login_at`,
    [id, ativo]
  );
  return rows[0] ?? null;
}

// Só o necessário para o porteiro de cada requisição: o token já diz quem é,
// falta saber se a conta continua valendo. Devolve null se o usuário sumiu.
export async function usuarioAtivo(id: number): Promise<boolean | null> {
  const rows = await query<{ ativo: boolean }>(`SELECT ativo FROM users WHERE id = $1`, [id]);
  return rows[0] ? rows[0].ativo : null;
}

export async function deleteUser(id: number): Promise<void> {
  await query(`DELETE FROM users WHERE id = $1`, [id]);
}

export async function countUsers(): Promise<number> {
  const rows = await query<{ count: string }>(`SELECT COUNT(*)::int AS count FROM users`);
  return Number(rows[0]?.count ?? 0);
}
