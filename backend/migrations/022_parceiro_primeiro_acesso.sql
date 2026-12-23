-- Primeiro acesso do parceiro que entra com e-mail e senha: o admin cadastra só o
-- e-mail, e o parceiro cria a senha. NULL = ainda não criou.
--
-- A pasta roda inteira a cada boot, então o acerto de quem já tinha senha dada
-- pelo admin só pode acontecer junto com a criação da coluna.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = current_schema() AND table_name = 'users'
                    AND column_name = 'parceiro_senha_em') THEN
    ALTER TABLE users ADD COLUMN parceiro_senha_em TIMESTAMPTZ;
    UPDATE users SET parceiro_senha_em = now() WHERE role = 'parceiro' AND parceiro_acesso = 'senha';
  END IF;
END $$;
