-- Parceiros: quem nos envia precatórios e acompanha o andamento pelo app.
--
-- O parceiro é um usuário com o perfil "parceiro", cadastrado à mão pelo admin
-- com nome e telefone. Ele não tem e-mail nem senha: entra pelo telefone, com um
-- código de 6 dígitos que chega no WhatsApp. Telefone que não foi cadastrado não
-- recebe código (é o que barra bots e curiosos).
--
-- O precatório que ele envia vira um negócio no CRM (Twenty), já na etapa
-- Jurídico, e o andamento volta para cá pelo webhook do Twenty
-- (parceiro_casos guarda o espelho). Os documentos que ele envia vão para a
-- aba Arquivos do negócio; aqui fica só o registro do envio.

-- A 009 já aceita 'parceiro' (ela roda antes desta a cada boot; ver o aviso lá).
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('admin', 'padrao', 'juridico', 'parceiro'));

-- Parceiro não tem e-mail. UNIQUE continua valendo para quem tem (NULL não colide).
ALTER TABLE users ALTER COLUMN email DROP NOT NULL;

-- Um telefone, um parceiro: o login é pelo número (só dígitos, com 55).
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_parceiro_telefone
  ON users (phone) WHERE role = 'parceiro';

-- Códigos de acesso pelo WhatsApp. Mesmo cuidado da verificação da calculadora:
-- o código fica como hash, vale 10 minutos, aceita 5 erros e tem intervalo
-- mínimo entre reenvios.
CREATE TABLE IF NOT EXISTS parceiro_codigos (
  id            BIGSERIAL PRIMARY KEY,
  user_id       BIGINT      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  codigo_hash   TEXT        NOT NULL,
  tentativas    INTEGER     NOT NULL DEFAULT 0,
  expira_em     TIMESTAMPTZ NOT NULL,
  usado_em      TIMESTAMPTZ,
  ip            TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_parceiro_codigos_user ON parceiro_codigos (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS parceiro_casos (
  id                  BIGSERIAL PRIMARY KEY,
  parceiro_id         BIGINT         NOT NULL REFERENCES users (id) ON DELETE RESTRICT,

  -- o que o parceiro informou
  nome                TEXT           NOT NULL,
  cpf                 TEXT           NOT NULL,
  numero_processo     TEXT           NOT NULL,
  telefone            TEXT           NOT NULL,
  valor_oficio        NUMERIC(16, 2) NOT NULL,
  credito_em_analise  TEXT           NOT NULL DEFAULT 'PARTE',

  -- o negócio no CRM
  negociacao_id       TEXT UNIQUE,
  analise_id          TEXT,
  precatorio_id       TEXT,
  envio_status        TEXT           NOT NULL DEFAULT 'pendente'
                        CHECK (envio_status IN ('pendente', 'enviado', 'erro')),
  envio_erro          TEXT,

  -- espelho do andamento (atualizado pelo webhook e pela leitura do CRM)
  etapa_negocio       TEXT,
  etapa_negocio_label TEXT,
  etapa_analise       TEXT,
  etapa_analise_label TEXT,
  decisao_juridica    TEXT,
  decisao_label       TEXT,
  pendencias          TEXT,
  docs_faltando       JSONB          NOT NULL DEFAULT '[]'::jsonb,
  docs_enviados       JSONB          NOT NULL DEFAULT '[]'::jsonb,
  sincronizado_em     TIMESTAMPTZ,

  created_at          TIMESTAMPTZ    NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ    NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_parceiro_casos_parceiro ON parceiro_casos (parceiro_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_parceiro_casos_analise  ON parceiro_casos (analise_id);
CREATE INDEX IF NOT EXISTS idx_parceiro_casos_precat   ON parceiro_casos (precatorio_id);

-- Documentos que o parceiro mandou pelo app (o arquivo fica no CRM).
CREATE TABLE IF NOT EXISTS parceiro_documentos (
  id             BIGSERIAL PRIMARY KEY,
  caso_id        BIGINT      NOT NULL REFERENCES parceiro_casos (id) ON DELETE CASCADE,
  parceiro_id    BIGINT      NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  tipo           TEXT        NOT NULL,
  nome_arquivo   TEXT        NOT NULL,
  tamanho        INTEGER     NOT NULL,
  attachment_id  TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_parceiro_documentos_caso ON parceiro_documentos (caso_id, created_at DESC);

-- Simulações feitas pelo parceiro logado (a calculadora é a mesma da /calcular).
ALTER TABLE simulations ADD COLUMN IF NOT EXISTS parceiro_id BIGINT REFERENCES users (id) ON DELETE SET NULL;

-- Histórico do que aconteceu no CRM com o precatório, do jeito que o parceiro
-- lê. Cada leitura do CRM (webhook ou tela) compara com o espelho anterior e
-- grava o que mudou: etapa, decisão, pendências, documento recebido ou pedido.
CREATE TABLE IF NOT EXISTS parceiro_eventos (
  id          BIGSERIAL PRIMARY KEY,
  caso_id     BIGINT      NOT NULL REFERENCES parceiro_casos (id) ON DELETE CASCADE,
  tipo        TEXT        NOT NULL,
  texto       TEXT        NOT NULL,
  detalhe     TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_parceiro_eventos_caso ON parceiro_eventos (caso_id, created_at DESC);
