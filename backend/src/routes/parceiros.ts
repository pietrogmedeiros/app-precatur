import crypto from "crypto";
import { Router, type Response, type NextFunction } from "express";
import multer from "multer";
import { requireAuth, requireAdmin, signToken, type AuthedRequest } from "../auth";
import { recordLogin, type User } from "../users";
import { emailPrimeiroAcesso, enviaEmail, EmailError } from "../email";
import { enviaCodigo, WhatsappError } from "../whatsapp";
import { listPricing } from "../pricing";
import { resolvePraca, escolheLinha, calcular, aplicaAbatimento } from "../calculo";
import { registraSimulacao } from "../simulacoes";
import {
  ParceiroError, CREDITOS, atualizaParceiro, atualizaVelhos, buscaCaso, casosDoRegistro, confereCodigo, confereSenha, criaSenha,
  cpfValido, criaCaso, criaParceiro, documentosDoCaso, enviaAoCrm, eventosDoCaso, listaCasos, listaParceiros, identifica,
  registraDocumento, sincroniza, type Caso, type DadosParceiro,
} from "../parceiros";
import { anexaDocumento, tiposDeDocumento, TwentyError, linkDoNegocio } from "../twenty";

// Área de Parceiros. Três portas:
//   - pública: login (código no WhatsApp ou senha) e o webhook do CRM (assinado);
//   - parceiro logado: os próprios casos, envio de documentos e calculadora;
//   - admin: cadastro de parceiros e visão de todos os casos.
// O perfil "parceiro" não passa de /api/parceiros (trava no requireAuth).
export const parceirosRouter = Router();

function trata(res: Response, next: NextFunction, err: unknown) {
  if (err instanceof ParceiroError || err instanceof TwentyError) {
    const status = err.status >= 500 ? 502 : err.status;
    return res.status(status).json({ error: "parceiros", message: err.message });
  }
  if (err instanceof EmailError) return res.status(502).json({ error: "email", message: err.message });
  if (err instanceof WhatsappError) return res.status(502).json({ error: "whatsapp", message: err.message });
  next(err);
}

const ip = (req: AuthedRequest) => (req.ip ?? "").slice(0, 60) || null;

/* ------------------------------- Login ----------------------------------- */

// Primeiro passo: diz qual tela mostrar e já manda o código, quando há um.
parceirosRouter.post("/login/identificar", async (req, res, next) => {
  try {
    const { etapa, envio, aviso } = await identifica(String(req.body?.login ?? ""), ip(req));
    if (envio?.canal === "whatsapp") await enviaCodigo(envio.destino, envio.codigo);
    if (envio?.canal === "email") {
      const { assunto, html, texto } = emailPrimeiroAcesso(envio.nome, envio.codigo);
      await enviaEmail(envio.destino, assunto, html, texto);
    }
    res.json({ etapa, message: aviso });
  } catch (err) {
    trata(res, next, err);
  }
});

// As três formas de concluir o login terminam igual.
const conclui = (confere: (b: Record<string, string>) => Promise<User>) =>
  async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const b = req.body ?? {};
      const user = await confere({
        login: String(b.login ?? ""), codigo: String(b.codigo ?? ""), senha: String(b.senha ?? ""),
      });
      await recordLogin(user.id);
      res.json({
        token: signToken(user),
        user: { name: user.name, email: user.email ?? "", role: user.role, phone: user.phone },
      });
    } catch (err) {
      trata(res, next, err);
    }
  };

parceirosRouter.post("/login/entrar", conclui((b) => confereCodigo(b.login, b.codigo)));
parceirosRouter.post("/login/senha", conclui((b) => confereSenha(b.login, b.senha)));
parceirosRouter.post("/login/primeiro-acesso", conclui((b) => criaSenha(b.login, b.codigo, b.senha)));

/* -------------------------- Webhook do CRM (Twenty) ---------------------- */

// O Twenty assina `${timestamp}:${corpo}` com HMAC-SHA256 (call-webhook.job.ts).
// O corpo chega cru (express.raw em index.ts) para a conta bater byte a byte.
function assinaturaValida(req: AuthedRequest): boolean {
  const segredo = process.env.TWENTY_WEBHOOK_SECRET;
  const ts = String(req.get("X-Twenty-Webhook-Timestamp") ?? "");
  const assinatura = String(req.get("X-Twenty-Webhook-Signature") ?? "");
  if (!segredo || !ts || !/^[0-9a-f]{64}$/i.test(assinatura) || !Buffer.isBuffer(req.body)) return false;
  if (Math.abs(Date.now() - Number(ts)) > 10 * 60_000) return false;
  const esperado = crypto.createHmac("sha256", segredo).update(`${ts}:`).update(req.body).digest("hex");
  return crypto.timingSafeEqual(Buffer.from(esperado), Buffer.from(assinatura.toLowerCase()));
}

parceirosRouter.post("/webhook/twenty", async (req: AuthedRequest, res) => {
  if (!process.env.TWENTY_WEBHOOK_SECRET) {
    return res.status(503).json({ error: "webhook", message: "TWENTY_WEBHOOK_SECRET não configurado." });
  }
  if (!assinaturaValida(req)) return res.status(401).json({ error: "webhook", message: "Assinatura inválida." });
  let evento: any;
  try {
    evento = JSON.parse((req.body as Buffer).toString("utf8"));
  } catch {
    return res.status(400).json({ error: "webhook", message: "Corpo inválido." });
  }
  // O Twenty espera no máximo 5 s: responde já e relê o CRM depois.
  res.json({ ok: true });
  try {
    const casos = await casosDoRegistro(String(evento?.objectMetadata?.nameSingular ?? ""), evento?.record);
    for (const id of casos) {
      await sincroniza(id).catch((e) => console.error(`[parceiros] webhook, caso ${id}:`, (e as Error).message));
    }
  } catch (e) {
    console.error("[parceiros] webhook:", (e as Error).message);
  }
});

/* ---------------------------- Parceiro logado ---------------------------- */

const area = Router();
parceirosRouter.use("/", (req, res, next) => {
  // As rotas públicas acima já responderam; daqui em diante, login exigido.
  requireAuth(req as AuthedRequest, res, next);
});

function soParceiro(req: AuthedRequest, res: Response, next: NextFunction) {
  if (req.user?.role !== "parceiro") {
    return res.status(403).json({ error: "forbidden", message: "Área exclusiva de parceiros." });
  }
  next();
}

// Detalhe: o caso e os documentos que o próprio parceiro mandou (a pasta do
// processo no CRM tem peças internas, como parecer e espelho fiscal, que ele
// não vê).
async function detalhe(c: Caso) {
  const tipos = await tiposDeDocumento().catch(() => [] as { valor: string; rotulo: string }[]);
  const rotulo = new Map(tipos.map((t) => [t.valor, t.rotulo]));
  const meus = (await documentosDoCaso(c.id)).map((d) => ({ ...d, rotulo: rotulo.get(d.tipo) ?? d.tipo }));
  return { ...paraParceiro(c), meus_documentos: meus, historico: await eventosDoCaso(c.id) };
}

// O que o parceiro vê do caso: sem ids internos além do necessário e sem o
// link do CRM (ele não opera o CRM).
function paraParceiro(c: Caso) {
  return {
    id: c.id,
    nome: c.nome,
    cpf: c.cpf,
    numero_processo: c.numero_processo,
    telefone: c.telefone,
    valor_oficio: Number(c.valor_oficio),
    credito_em_analise: c.credito_em_analise,
    recebido: c.envio_status === "enviado",
    falhou_envio: c.envio_status === "erro",
    etapa_negocio: c.etapa_negocio_label,
    etapa_analise: c.etapa_analise_label,
    etapa_analise_codigo: c.etapa_analise,
    decisao: c.decisao_label,
    pendencias: c.pendencias,
    docs_faltando: c.docs_faltando,
    ultimo_evento: c.ultimo_evento ?? null,
    ultimo_evento_em: c.ultimo_evento_em ?? null,
    atualizado_em: c.sincronizado_em,
    criado_em: c.created_at,
  };
}

area.get("/casos", async (req: AuthedRequest, res, next) => {
  try {
    let casos = await listaCasos(req.user!.sub);
    await atualizaVelhos(casos);
    casos = await listaCasos(req.user!.sub);
    res.json(casos.map(paraParceiro));
  } catch (err) {
    trata(res, next, err);
  }
});

area.get("/casos/:id", async (req: AuthedRequest, res, next) => {
  try {
    let caso = await buscaCaso(Number(req.params.id), req.user!.sub);
    if (!caso) return res.status(404).json({ error: "not_found", message: "Precatório não encontrado." });
    if (caso.negociacao_id) caso = await sincroniza(caso.id).catch(() => caso as Caso);
    res.json(await detalhe(caso));
  } catch (err) {
    trata(res, next, err);
  }
});

area.post("/casos", async (req: AuthedRequest, res, next) => {
  try {
    const b = req.body ?? {};
    const nome = String(b.nome ?? "").trim().replace(/\s+/g, " ");
    const cpf = String(b.cpf ?? "").replace(/\D/g, "");
    const processo = String(b.numero_processo ?? "").trim();
    const digitosProcesso = processo.replace(/\D/g, "");
    let telefone = String(b.telefone ?? "").replace(/\D/g, "");
    if ((telefone.length === 12 || telefone.length === 13) && telefone.startsWith("55")) telefone = telefone.slice(2);
    const valor = Number(String(b.valor_oficio ?? "").toString().replace(",", "."));
    const credito = CREDITOS.includes(b.credito_em_analise) ? b.credito_em_analise : "PARTE";

    const erros: string[] = [];
    if (nome.length < 3 || nome.length > 160 || !nome.includes(" ")) erros.push("nome completo do cedente");
    if (!cpfValido(cpf)) erros.push("CPF válido");
    if (digitosProcesso.length < 15 || digitosProcesso.length > 25) erros.push("número do processo (padrão CNJ, 20 dígitos)");
    if (telefone.length !== 10 && telefone.length !== 11) erros.push("telefone com DDD");
    if (!Number.isFinite(valor) || valor <= 0 || valor > 10_000_000_000) erros.push("valor do ofício");
    if (erros.length) {
      return res.status(400).json({ error: "bad_request", message: `Confira: ${erros.join(", ")}.` });
    }

    const caso = await criaCaso(req.user!.sub, {
      nome, cpf, numero_processo: processo, telefone, valor_oficio: Math.round(valor * 100) / 100,
      credito_em_analise: credito,
    });
    res.status(201).json(await detalhe(await enviaAoCrm(caso)));
  } catch (err) {
    trata(res, next, err);
  }
});

area.post("/casos/:id/reenviar", async (req: AuthedRequest, res, next) => {
  try {
    const caso = await buscaCaso(Number(req.params.id), req.user!.sub);
    if (!caso) return res.status(404).json({ error: "not_found", message: "Precatório não encontrado." });
    res.json(await detalhe(await enviaAoCrm(caso)));
  } catch (err) {
    trata(res, next, err);
  }
});

area.get("/tipos-documento", async (_req, res, next) => {
  try {
    res.json(await tiposDeDocumento());
  } catch (err) {
    trata(res, next, err);
  }
});

const MAX_MB = Number(process.env.PARCEIRO_DOC_MAX_MB ?? 25);
const TIPOS_ARQUIVO = new Map([
  ["application/pdf", ".pdf"], ["image/jpeg", ".jpg"], ["image/png", ".png"],
]);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_MB * 1024 * 1024, files: 1, fields: 5 },
  fileFilter: (_req, file, cb) => {
    if (!TIPOS_ARQUIVO.has(file.mimetype)) return cb(new ParceiroError(400, "Envie PDF, JPG ou PNG."));
    cb(null, true);
  },
});

// Confere o começo do arquivo: o tipo que o navegador declara não basta.
function conteudoBate(buf: Buffer, mime: string): boolean {
  if (mime === "application/pdf") return buf.subarray(0, 5).toString("latin1") === "%PDF-";
  if (mime === "image/png") return buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mime === "image/jpeg") return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  return false;
}

area.post("/casos/:id/documentos", (req: AuthedRequest, res, next) => {
  upload.single("arquivo")(req, res, async (err: any) => {
    try {
      if (err) {
        if (err.code === "LIMIT_FILE_SIZE") throw new ParceiroError(413, `O arquivo passa de ${MAX_MB} MB.`);
        throw err;
      }
      const caso = await buscaCaso(Number(req.params.id), req.user!.sub);
      if (!caso) throw new ParceiroError(404, "Precatório não encontrado.");
      if (!caso.negociacao_id) throw new ParceiroError(409, "Este precatório ainda não chegou ao nosso time. Tente reenviar antes.");
      const arquivo = (req as any).file as Express.Multer.File | undefined;
      if (!arquivo) throw new ParceiroError(400, "Escolha o arquivo.");
      if (!conteudoBate(arquivo.buffer, arquivo.mimetype)) throw new ParceiroError(400, "O arquivo não é um PDF ou imagem válido.");
      const tipos = await tiposDeDocumento();
      const tipo = String(req.body?.tipo ?? "");
      if (!tipos.some((t) => t.valor === tipo)) throw new ParceiroError(400, "Escolha o tipo do documento.");

      const ext = TIPOS_ARQUIVO.get(arquivo.mimetype)!;
      const base = arquivo.originalname.replace(/\.[^.]+$/, "").replace(/[^\p{L}\p{N} ._-]/gu, "").trim().slice(0, 120) || "documento";
      const nome = `${base}${ext}`;
      const attachmentId = await anexaDocumento({
        negociacaoId: caso.negociacao_id,
        precatorioId: caso.precatorio_id,
        tipo,
        nome,
        conteudo: arquivo.buffer,
        contentType: arquivo.mimetype,
      });
      await registraDocumento({
        caso_id: caso.id, parceiro_id: req.user!.sub, tipo, nome_arquivo: nome, tamanho: arquivo.size,
        attachment_id: attachmentId,
      });
      res.status(201).json(await detalhe(await sincroniza(caso.id)));
    } catch (e) {
      trata(res, next, e);
    }
  });
});

// Calculadora: a mesma conta da /calcular, sem pedir contato nem código (o
// parceiro já entrou pelo WhatsApp). A simulação fica registrada com o parceiro.
area.post("/calculo", async (req: AuthedRequest, res, next) => {
  try {
    const b = req.body ?? {};
    const esfera = String(b.esfera ?? "").toLowerCase();
    if (!["federal", "estadual", "municipal"].includes(esfera)) throw new ParceiroError(400, "Informe a esfera.");
    const uf = String(b.uf ?? "").trim().toUpperCase().slice(0, 2) || null;
    if (esfera !== "federal" && !/^[A-Z]{2}$/.test(uf ?? "")) throw new ParceiroError(400, "Informe a UF.");
    const praca = { esfera: esfera as "federal" | "estadual" | "municipal", uf, municipio: String(b.municipio ?? "").trim().slice(0, 120) || null };
    const safra = String(b.safra ?? "").trim();
    if (!safra) throw new ParceiroError(400, "Escolha a safra (ano previsto de pagamento).");
    const n = (v: unknown, max = 1_000_000_000) => {
      const x = Number(String(v ?? "0").replace(",", "."));
      return Number.isFinite(x) && x > 0 ? Math.min(x, max) : 0;
    };
    const entrada = {
      principal: n(b.principal), juros: n(b.juros), selic: n(b.selic),
      honorarios_pct: n(b.honorarios_pct, 100), ir_pct: n(b.ir_pct, 100),
      ir_base: b.ir_base === "bruto" ? ("bruto" as const) : ("principal" as const),
      pss: n(b.pss), preferencia: n(b.preferencia), outras_despesas: n(b.outras_despesas),
    };
    const bruto = entrada.principal + entrada.juros + entrada.selic;
    if (bruto <= 0) throw new ParceiroError(400, "Informe ao menos o valor principal.");
    const resolvida = resolvePraca(await listPricing(), praca);
    if (!resolvida) throw new ParceiroError(404, "Não há tabela para essa esfera.");
    const natureza = b.natureza === "comum" ? "comum" : b.natureza === "alimentar" ? "alimentar" : null;
    const linha = escolheLinha(resolvida.entity, { safra, ativo: b.ativo ? String(b.ativo) : null, natureza, valorBruto: bruto });
    if (!linha) throw new ParceiroError(422, "Não temos preço para essa combinação de safra e tipo de ativo.");
    const r = calcular(entrada, linha.values[Math.floor(new Date().getMonth() / 3)]);
    const proposta = aplicaAbatimento(r.proposta, resolvida.entity.fixed_deduction);
    const parceiro = req.user!;
    const s = await registraSimulacao({
      esfera: praca.esfera, uf: praca.uf, municipio: praca.municipio,
      praca_label: resolvida.entity.label, estimativa: resolvida.estimativa,
      safra: linha.year, ativo: linha.asset, natureza, ...entrada,
      bruto: r.bruto, honorarios: r.honorarios, ir: r.ir, liquido: r.liquido, percentual: r.percentual,
      abatimento: resolvida.entity.fixed_deduction, proposta,
      ip: ip(req), user_agent: (req.get("user-agent") ?? "").slice(0, 300) || null,
      nome: `Parceiro: ${parceiro.name}`, processo: String(b.processo ?? "").trim().slice(0, 120) || null,
      parceiro_id: parceiro.sub,
    });
    res.json({
      id: s.id, praca: { label: resolvida.entity.label, estimativa: resolvida.estimativa },
      safra: linha.year, ativo: linha.asset, abatimento: resolvida.entity.fixed_deduction,
      bruto: r.bruto, honorarios: r.honorarios, honorarios_pct: entrada.honorarios_pct, ir: r.ir,
      pss: entrada.pss, preferencia: entrada.preferencia, outras_despesas: entrada.outras_despesas,
      liquido: r.liquido, percentual: r.percentual, proposta,
    });
  } catch (err) {
    trata(res, next, err);
  }
});

/* --------------------------------- Admin --------------------------------- */

const admin = Router();

admin.get("/parceiros", async (_req, res, next) => {
  try {
    const lista = await listaParceiros();
    res.json(lista);
  } catch (err) {
    trata(res, next, err);
  }
});

function dadosDoParceiro(b: any): DadosParceiro {
  const texto = (v: unknown) => (v !== undefined && v !== null ? String(v) : undefined);
  return {
    nome: texto(b?.nome),
    telefone: texto(b?.telefone),
    acesso: texto(b?.acesso),
    email: texto(b?.email),
    ativo: typeof b?.ativo === "boolean" ? b.ativo : undefined,
  };
}

admin.post("/parceiros", async (req, res, next) => {
  try {
    res.status(201).json(await criaParceiro(dadosDoParceiro(req.body)));
  } catch (err) {
    trata(res, next, err);
  }
});

admin.patch("/parceiros/:id", async (req, res, next) => {
  try {
    const p = await atualizaParceiro(Number(req.params.id), dadosDoParceiro(req.body));
    if (!p) return res.status(404).json({ error: "not_found", message: "Parceiro não encontrado." });
    res.json(p);
  } catch (err) {
    trata(res, next, err);
  }
});

const paraAdmin = (c: Caso) => ({
  ...paraParceiro(c),
  docs_no_crm: c.docs_enviados,
  parceiro: c.parceiro_nome,
  envio_erro: c.envio_erro,
  link_crm: c.negociacao_id ? linkDoNegocio(c.negociacao_id) : null,
});

admin.get("/casos", async (_req, res, next) => {
  try {
    res.json((await listaCasos(null)).map(paraAdmin));
  } catch (err) {
    trata(res, next, err);
  }
});

admin.post("/casos/:id/reenviar", async (req, res, next) => {
  try {
    const caso = await buscaCaso(Number(req.params.id), null);
    if (!caso) return res.status(404).json({ error: "not_found", message: "Caso não encontrado." });
    res.json(paraAdmin(await enviaAoCrm(caso)));
  } catch (err) {
    trata(res, next, err);
  }
});

admin.post("/casos/:id/sincronizar", async (req, res, next) => {
  try {
    res.json(paraAdmin(await sincroniza(Number(req.params.id))));
  } catch (err) {
    trata(res, next, err);
  }
});

parceirosRouter.use("/admin", requireAdmin, admin);
parceirosRouter.use("/", soParceiro, area);

