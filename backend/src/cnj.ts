// Sigla do tribunal a partir do nº CNJ NNNNNNN-DD.AAAA.J.TR.OOOO (segmento J.TR).

// Mapa TR (código do estado no CNJ) → sigla do tribunal estadual (J = 8).
const TJ_POR_TR: Record<string, string> = {
  "01": "TJAC", "02": "TJAL", "03": "TJAP", "04": "TJAM", "05": "TJBA",
  "06": "TJCE", "07": "TJDFT", "08": "TJES", "09": "TJGO", "10": "TJMA",
  "11": "TJMT", "12": "TJMS", "13": "TJMG", "14": "TJPA", "15": "TJPB",
  "16": "TJPR", "17": "TJPE", "18": "TJPI", "19": "TJRJ", "20": "TJRN",
  "21": "TJRS", "22": "TJRO", "23": "TJRR", "24": "TJSC", "25": "TJSE",
  "26": "TJSP", "27": "TJTO",
};

export function tribunalFromCNJ(proc: string | null): string | null {
  if (!proc) return null;
  // Com máscara, ou os 20 dígitos colados (Parceiros e a migração gravam como
  // veio): NNNNNNN DD AAAA J TR OOOO.
  const m =
    proc.match(/\d{7}-\d{2}\.\d{4}\.(\d)\.(\d{2})\.\d{4}/) ??
    (/^\d{20}$/.test(proc.replace(/\D/g, "")) ? proc.replace(/\D/g, "").match(/^\d{13}(\d)(\d{2})\d{4}$/) : null);
  if (!m) return null;
  const J = m[1];
  const TR = m[2];
  if (J === "8") return TJ_POR_TR[TR] ?? null;          // estadual
  if (J === "4") return `TRF${parseInt(TR, 10)}`;       // federal
  if (J === "5") return `TRT${parseInt(TR, 10)}`;       // trabalho
  return null;
}
