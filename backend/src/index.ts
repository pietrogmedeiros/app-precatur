import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { pool } from "./db";
import { runMigrations } from "./migrate";
import { seed, seedAdmin } from "./seed";
import { metricsRouter } from "./routes/metrics";
import { metabaseRouter } from "./routes/metabase";
import { authRouter } from "./routes/auth";
import { usersRouter } from "./routes/users";
import { proposalsRouter } from "./routes/proposals";
import { followupsRouter } from "./routes/followups";
import { pricingRouter } from "./routes/pricing";
import { captacaoRouter } from "./routes/captacao";
import { calculoRouter } from "./routes/calculo";
import { simulacoesRouter } from "./routes/simulacoes";
import { bitrixRouter } from "./routes/bitrix";
import { crmRouter } from "./routes/crm";
import { calculadoraRouter } from "./routes/calculadora";
import { alfredRouter } from "./routes/alfred";
import { muralRouter } from "./routes/mural";
import { parceirosRouter } from "./routes/parceiros";
import { requireAuth, requireAdmin, blockJuridico } from "./auth";
import { avisaQueOAppVoltou } from "./alertas";

dotenv.config();

const app = express();
// Atrás do proxy (EasyPanel + Next), sem isto req.ip seria sempre o do proxy e a
// trava por IP do formulário público não valeria nada.
app.set("trust proxy", 1);
const PORT = Number(process.env.PORT ?? 8080);

// CORS: allow a comma-separated list of origins, or * for any (dev).
const corsOrigin = process.env.CORS_ORIGIN ?? "*";
const allowedOrigins = corsOrigin.split(",").map((o) => o.trim());
app.use(
  cors({
    origin: allowedOrigins.includes("*") ? true : allowedOrigins,
  })
);
// O envio ao CRM leva o memorial em PDF (base64) dentro do JSON, e passa fácil
// dos 100 KB padrão ("request entity too large", 28/10/2026). O limite maior
// vale SÓ nesta rota e só depois do login: as rotas públicas (captação,
// login) continuam com o padrão. O `express.json()` de baixo não relê um
// corpo já lido.
app.use(
  "/api/calculadora/crm/enviar",
  requireAuth,
  express.json({ limit: process.env.JSON_LIMIT_MEMORIAL ?? "15mb" })
);
// Webhook do CRM: a assinatura é sobre o corpo exato, então ele chega cru.
app.use("/api/parceiros/webhook/twenty", express.raw({ type: "*/*", limit: "2mb" }));
app.use(express.json());

// Estado da inicialização. A API passa a escutar na porta ANTES de migrar, para
// que um problema no boot vire uma resposta explicando o que houve — antes, o
// processo ficava pendurado na migration, nunca escutava, e todo /api/* virava
// um "Internal Server Error" opaco vindo do proxy do Next.
let ready = false;
let bootError: string | null = null;

// Liveness: "este processo está de pé e respondendo". NÃO toca no banco de
// propósito — é esta a rota que o HEALTHCHECK do contêiner usa, e se ela
// dependesse do Postgres uma queda do banco viraria contêiner reiniciando em
// laço sem que o problema fosse dele.
app.get("/api/health/live", (_req, res) => {
  res.json({ status: "live", ready, ...(bootError ? { bootError } : {}) });
});

// Readiness: "dá para usar". Inclui o banco, e é a que um monitor de fora deve
// olhar.
app.get("/api/health", async (_req, res) => {
  const base = { ready, ...(bootError ? { bootError } : {}) };
  try {
    await pool.query("SELECT 1");
    res.status(ready ? 200 : 503).json({ status: ready ? "ok" : "starting", db: "up", ...base });
  } catch {
    res.status(503).json({ status: "degraded", db: "down", ...base });
  }
});

// Enquanto o boot não termina, as rotas respondem 503 com motivo — nunca um erro
// genérico. O /api/health acima fica fora do portão de propósito.
app.use("/api", (_req, res, next) => {
  if (ready) return next();
  res.status(503).json({
    error: "starting",
    message: bootError ?? "API ainda inicializando (migrations em andamento). Tente em instantes.",
  });
});

app.use("/api/auth", authRouter);
app.use("/api/metrics", requireAuth, blockJuridico, metricsRouter);
app.use("/api/metabase", requireAuth, blockJuridico, metabaseRouter);
app.use("/api/users", requireAuth, blockJuridico, requireAdmin, usersRouter);
app.use("/api/propostas", requireAuth, blockJuridico, proposalsRouter);
app.use("/api/followups", requireAuth, blockJuridico, followupsRouter);
app.use("/api/pricing", requireAuth, pricingRouter);
// Mural: leitura para todo mundo (o Jurídico inclusive), escrita só do admin.
app.use("/api/mural", requireAuth, muralRouter);
app.use("/api/captacao", captacaoRouter);
// Público: calculadora que o cedente abre por link.
app.use("/api/calculo", calculoRouter);
app.use("/api/simulacoes", simulacoesRouter);
app.use("/api/bitrix", requireAuth, blockJuridico, bitrixRouter);
app.use("/api/crm", requireAuth, blockJuridico, crmRouter);
// Calculadora de precatórios: a tela é nossa, a conta é do motor Python ao lado.
// SEM blockJuridico de propósito — esta é a ferramenta do jurídico; barrá-lo aqui
// barraria justamente quem a usa o dia inteiro.
app.use("/api/calculadora", requireAuth, calculadoraRouter);
// Alfred — consulta da base de precatórios. Sem blockJuridico: é ferramenta
// de análise, e o papel do Alfred (quem vê CPF inteiro) é resolvido na rota.
app.use("/api/alfred", requireAuth, alfredRouter);
// Parceiros: login por WhatsApp e webhook do CRM são públicos; o resto exige
// login (parceiro na própria área, admin no cadastro). Ver routes/parceiros.ts.
app.use("/api/parceiros", parceirosRouter);

// Central error handler so route failures return JSON, not an HTML stack.
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  // Erro do PEDIDO (corpo grande demais, JSON quebrado) é 4xx com mensagem
  // legível — antes virava 500 com o texto do body-parser em inglês
  // ("request entity too large"), que a tela mostrava cru.
  const status = Number(err?.status ?? err?.statusCode);
  if (status >= 400 && status < 500) {
    const message = status === 413
      ? "O envio passa do tamanho aceito. Se for o memorial, avise o suporte."
      : status === 400 && err?.type === "entity.parse.failed"
        ? "O corpo do pedido não é um JSON válido."
        : err?.message ?? "Pedido inválido.";
    return res.status(status).json({ error: err?.type ?? "bad_request", message });
  }
  console.error("[api] error:", err);
  res.status(500).json({ error: "internal_error", message: err?.message ?? "unknown" });
});

async function bootstrap() {
  // Escuta primeiro: assim health e o portão de 503 já respondem enquanto o
  // resto do boot acontece.
  app.listen(PORT, () => {
    console.log(`[api] listening on :${PORT}`);
  });

  if (process.env.MIGRATE_ON_START !== "false") {
    await runMigrations();
  }
  // Always ensure an admin exists so login is possible.
  await seedAdmin();
  if (process.env.SEED_ON_START === "true") {
    await seed();
  }
  ready = true;
  console.log("[api] boot concluído — pronto para receber requisições");

  // Conta que o app voltou. Fica depois do `ready` para o e-mail só sair quando
  // o serviço de fato atende — e sem `await`, porque um Resend lento não pode
  // atrasar o primeiro pedido de quem está esperando a tela abrir.
  void avisaQueOAppVoltou();
}

bootstrap().catch((err) => {
  bootError = `Falha no boot da API: ${err?.message ?? err}`;
  console.error("[api] failed to start", err);
  // Sai para o orquestrador reiniciar: um lock transitório costuma passar na
  // próxima tentativa, e o crash fica visível no painel — ao contrário do
  // travamento silencioso que essa mudança elimina.
  process.exit(1);
});
