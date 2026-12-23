-- Forma de entrar do parceiro, definida por quem libera o acesso (admin):
--   'whatsapp' (padrão): telefone + código de 6 dígitos;
--   'senha': e-mail + senha, os dois cadastrados pelo admin.
-- Quem já estava cadastrado continua no WhatsApp. Nos outros perfis a coluna não
-- tem uso.
ALTER TABLE users ADD COLUMN IF NOT EXISTS parceiro_acesso TEXT NOT NULL DEFAULT 'whatsapp';
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_parceiro_acesso_check;
ALTER TABLE users ADD CONSTRAINT users_parceiro_acesso_check
  CHECK (parceiro_acesso IN ('whatsapp', 'senha'));
