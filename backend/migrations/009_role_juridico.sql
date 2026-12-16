-- Novo perfil "juridico": enxerga somente a aba Precificação, sem editar nada.
-- A 002 criou a coluna com CHECK (role IN ('admin','padrao')); é preciso trocar
-- a restrição, senão qualquer INSERT/UPDATE com 'juridico' é rejeitado.
--
-- O nome da constraint é o padrão do Postgres para CHECK de coluna
-- (users_role_check). DROP ... IF EXISTS mantém a migration idempotente, já que
-- a pasta inteira é reaplicada a cada boot.

--
-- ATENÇÃO: esta pasta roda inteira a cada boot, em ordem. Por isso a lista
-- aqui precisa ter TODOS os perfis que existem hoje, inclusive os criados por
-- migrations posteriores ('parceiro', da 020): se faltar um, o boot quebra
-- assim que existir um usuário com ele, antes de chegar na migration nova.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('admin', 'padrao', 'juridico', 'parceiro'));
