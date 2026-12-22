import { Router } from "express";
import { tribunalFromCNJ } from "../cnj";
import { lerRefNegocio, negocioParaDocumento, TwentyError } from "../twenty";

// Importação do CRM (Twenty) para a Proposta, o Termo de Vista e o Contrato
// Preliminar. Substitui o /api/bitrix/deal: a resposta mantém os nomes de campo
// de lá, para as telas mudarem pouco.
export const crmRouter = Router();

// GET /api/crm/negocio?ref=<link do negócio | id | nº do card do Bitrix>
crmRouter.get("/negocio", async (req, res) => {
  const ref = lerRefNegocio(typeof req.query.ref === "string" ? req.query.ref : "");
  if (!ref) {
    return res.status(400).json({
      error: {
        code: "INVALID_REF",
        message: "Cole o link do negócio no CRM (ou do precatório, da análise jurídica, ou o nº do card do Bitrix).",
      },
    });
  }
  try {
    const n = await negocioParaDocumento(ref);
    return res.json({
      negociacaoId: n.negociacaoId,
      idBitrix: n.idBitrix,
      link: n.link,
      clientName: n.nomeNegocio ?? n.nomeCedente,
      nomeCompleto: n.nomeCedente,
      clientDoc: n.cpfCnpj,
      clientContact: n.contato,
      precatorioNumber: n.numeroPrecatorio,
      numeroOficio: n.numeroOficio,
      processo: n.processo,
      vara: n.vara,
      tribunal: tribunalFromCNJ(n.processo),
      enteDevedor: n.enteDevedor,
      natureza: n.natureza,
      valorFace: n.valorAtualizado,
      valorProposta: n.propostaInicial,
      incompleto: n.incompleto,
      meta: { fetchedAt: new Date().toISOString(), source: "twenty" },
    });
  } catch (err) {
    if (err instanceof TwentyError) {
      // 404 (não achou), 409 (referência ambígua) e 503 (sem configuração) têm
      // mensagem própria. O resto é recusa do CRM: a mensagem dele vai junto
      // ("CRM respondeu 401: ..."), para não parecer queda quando é chave ou filtro.
      const status = [404, 409, 503].includes(err.status) ? err.status : 502;
      const code = status === 404 ? "NOT_FOUND" : status === 409 ? "AMBIGUOUS_REF" : "CRM_ERROR";
      return res.status(status).json({ error: { code, message: err.message } });
    }
    console.error("[crm] importação falhou:", err);
    return res.status(502).json({ error: { code: "CRM_UNAVAILABLE", message: "CRM indisponível ou tempo esgotado." } });
  }
});
