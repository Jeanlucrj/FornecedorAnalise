const CNAE_MAP: Record<string, string> = {
  "01": "agricultura", "02": "agricultura", "03": "agricultura",
  "05": "mineracao", "06": "mineracao", "07": "mineracao", "08": "mineracao", "09": "mineracao",
  "10": "industria", "11": "industria", "12": "industria", "13": "industria", "14": "industria",
  "15": "industria", "16": "industria", "17": "industria", "18": "industria", "19": "industria",
  "20": "industria", "21": "industria", "22": "industria", "23": "industria", "24": "industria",
  "25": "industria", "26": "tecnologia", "27": "tecnologia", "28": "industria", "29": "industria",
  "30": "industria", "31": "industria", "32": "industria", "33": "industria",
  "35": "energia", "36": "energia", "37": "energia", "38": "energia", "39": "energia",
  "41": "construcao", "42": "construcao", "43": "construcao",
  "45": "comercio", "46": "comercio", "47": "comercio",
  "49": "transporte", "50": "transporte", "51": "transporte", "52": "transporte", "53": "transporte",
  "55": "turismo", "56": "turismo",
  "58": "tecnologia", "59": "tecnologia", "60": "tecnologia", "61": "tecnologia", "62": "tecnologia", "63": "tecnologia",
  "64": "financeiro", "65": "financeiro", "66": "financeiro",
  "68": "imobiliario",
  "69": "consultoria", "70": "consultoria", "71": "consultoria", "72": "tecnologia", "73": "consultoria",
  "74": "consultoria", "75": "consultoria", "77": "comercio", "78": "consultoria", "79": "turismo",
  "80": "consultoria", "81": "consultoria", "82": "consultoria",
  "84": "governo", "85": "educacao", "86": "saude", "87": "saude", "88": "consultoria",
  "90": "cultura", "91": "cultura", "92": "cultura", "93": "cultura",
  "94": "consultoria", "95": "tecnologia", "96": "consultoria", "97": "consultoria", "99": "consultoria",
};

export function categorizeByCNAE(cnaeCode: string): string {
  if (!cnaeCode) return "general";
  const sector = cnaeCode.replace(/\D/g, "").substring(0, 2);
  return CNAE_MAP[sector] || "general";
}
