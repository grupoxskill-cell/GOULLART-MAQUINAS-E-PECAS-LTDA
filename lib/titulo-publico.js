// Título público de uma oferta: só o trecho da linha que descreve a máquina.
//
// A linha de um anúncio encaminhado pode trazer, junto com a máquina, o nome da revenda, o nome ou o telefone do
// vendedor (com ou sem DDD), um link, um perfil de rede social ou um valor sem "R$". Nada disso pode aparecer no
// site (regra 3 do CLAUDE.md). Por isso o título é montado por lista de permissão: fica o que é reconhecido como
// parte da máquina (tipo, marca, modelo, ano, tração) e o resto sai. Na dúvida, a palavra sai; se não sobrar nada
// que fale da máquina, a linha é descartada e o ADM pede o título a Júnior.
import { marcaDe } from "./radar.js";
import { tipoDe } from "./encontros.js";

const normal = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const lista = (palavras) => new RegExp(`^(?:${palavras.join("|")})$`);

// Marcas conhecidas. Nomes que também são sobrenome ou apelido comum (Muller, Clark, Guerra…) ficam de fora.
const MARCA = lista([
  "caterpillar", "cat", "komatsu", "hyundai", "john", "deere", "volvo", "doosan", "develon", "jcb", "case", "new", "holland",
  "liugong", "xcmg", "sany", "hitachi", "kobelco", "bobcat", "randon", "valtra", "valmet", "massey", "ferguson", "scania",
  "volkswagen", "vw", "mercedes", "benz", "mb", "ford", "iveco", "dynapac", "bomag", "sdlg", "lonking", "zoomlion", "mwm",
  "cummins", "perkins", "yanmar", "kubota", "agrale", "daf", "sinotruk", "foton", "hyster", "yale", "toyota", "jlg", "genie",
  "skyjack", "haulotte", "atlas", "copco", "stemac", "ammann", "hamm", "fiatallis", "fiat", "michigan", "terex", "tadano",
  "manitou", "wacker", "neuson", "yto", "mahindra", "shantui", "liebherr", "wirtgen", "vogele", "ciber", "takeuchi", "sunward",
  "forza", "lovol", "chevrolet", "librelato", "palfinger", "xgma", "yuchai", "furukawa", "dressta", "stara", "jacto", "agco", "claas",
  "hidromek", "changlin", "shacman", "howo", "mack", "hino", "isuzu", "fendt", "challenger", "sumitomo", "kato", "evomax", "mecalac", "gehl",
]);
// Metade de marca composta só vale ao lado da outra metade ("John" sozinho é nome de gente).
const PAR_DEPOIS = { john: "deere", new: "holland", atlas: "copco", wacker: "neuson" };
const PAR_ANTES = { holland: "new", ferguson: "massey", benz: "mercedes", copco: "atlas", neuson: "wacker" };
const LINHA_DE_MODELO = lista([
  "cargo", "constellation", "atego", "axor", "actros", "accelo", "atron", "worker", "delivery", "stralis", "tector", "daily",
  "eurocargo", "vertis", "cursor", "trakker", "meteor", "titan", "fuscao", "advanced", "fzbr",
]);
// Palavras que descrevem máquina (ficam no título mesmo sem número ao lado).
const DESCRICAO = lista([
  "mini", "micro", "midi", "pa", "retro", "escavadeiras?", "escavadoras?", "retroescavadeiras?", "miniescavadeiras?", "carregadeiras?",
  "minicarregadeiras?", "trator(?:es)?", "esteiras?", "pneus?", "rodas?", "rolo", "compactador(?:es)?", "motoniveladoras?", "patrol",
  "caminh(?:ao|oes)", "cavalo", "mecanico", "basculante", "cacamba", "pipa", "munck", "guindaste", "guindauto", "empilhadeiras?",
  "plataforma", "elevatoria", "manipulador", "telescopic[oa]", "gerador(?:es)?", "compressor", "perfuratriz", "britador", "prancha",
  "carreta", "comboio", "betoneira", "usina", "vibroacabadora", "fresadora", "valetadeira", "colheitadeira", "pulverizador",
  "plantadeira", "tesoura", "articulad[oa]", "hidraulic[oa]", "agricola", "florestal", "scraper", "motoscraper", "dumper", "fora",
  "roll", "on", "off", "truck", "toco", "bitruck", "tracad[oa]", "cabinad[oa]", "cabine", "fechada", "aberta", "turbo", "serie", "motor",
  "diesel", "eletric[oa]", "eletronic[oa]", "kva", "cv", "hp", "ton", "toneladas?", "horas?", "hrs?", "km", "ano", "modelo", "conjunto",
  "kit", "lamina", "frontal", "concha", "garfo", "rompedor", "braco", "sider", "graneleiro", "tanque", "eixos?", "vibratorio",
]);
// Só valem depois da palavra que completam: "fora de estrada", "braço longo".
const SO_DEPOIS_DE = { estrada: "fora", longo: "braco" };
const CONECTOR = /^(?:de|do|da|dos|das|e|com|sem|sobre|para|no|na|em)$/;

const semPontuacao = (p) => p.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
const palavras = (texto) => texto.split(/\s+/).filter(Boolean);
const nucleo = (p) => normal(semPontuacao(p ?? ""));
// "Mercedes-Benz" e "pá-carregadeira" valem pelas partes.
const emPartes = (p, re) => { const n = nucleo(p); return Boolean(n) && n.split(/[-/]/).every((x) => x && re.test(x)); };
const MARCA_OU_DESCRICAO = new RegExp(`${MARCA.source}|${DESCRICAO.source}`);
function marca(p, i) {
  if (!emPartes(p[i], MARCA)) return false;
  const n = nucleo(p[i]);
  if (PAR_DEPOIS[n]) return nucleo(p[i + 1]) === PAR_DEPOIS[n];
  if (PAR_ANTES[n]) return nucleo(p[i - 1]) === PAR_ANTES[n];
  return true;
}
function descricao(p, i) {
  const n = nucleo(p[i]);
  if (SO_DEPOIS_DE[n]) return [nucleo(p[i - 1]), nucleo(p[i - 2])].includes(SO_DEPOIS_DE[n]);
  return emPartes(p[i], MARCA_OU_DESCRICAO) && !emPartes(p[i], MARCA) || emPartes(p[i], LINHA_DE_MODELO);
}
const deMaquina = (p, i) => marca(p, i) || (descricao(p, i) && !emPartes(p[i], LINHA_DE_MODELO));

const anoMax = () => new Date().getFullYear() + 1;
const pareceAno = (s) => { const n = Number(s); return n >= 1950 && n <= anoMax(); };
const ANO = /^(?:19|20)\d{2}(?:\/(?:\d{4}|\d{2}))?$/;
const ano = (palavra) => { const s = semPontuacao(palavra ?? ""); return ANO.test(s) && pareceAno(s.slice(0, 4)); };
// Modelo, ano ou tração: tem número, poucos algarismos e nenhuma palavra comprida colada ("R220LC-9", "31.330",
// "6X4", "2018/2019"). "tratorbras62" e "carlos_2020" são perfis; oito algarismos seguidos são telefone.
function numero(palavra) {
  const s = semPontuacao(palavra ?? "");
  if (!/\d/.test(s) || s.length > 14 || /[A-Za-zÀ-ÿ]{6,}|_|@/.test(s)) return false;
  return ano(s) || s.replace(/\D/g, "").length <= 6;
}
const soLetras = (palavra) => /^[\p{L}-]+$/u.test(semPontuacao(palavra));
// Sigla de modelo: "BM", "P", "FH" antes do número; depois dele, só consoantes ("S", "RS", "LC", "LCB-BR") ou uma letra.
const prefixo = (palavra) => /^[A-Za-z]{1,3}$/.test(semPontuacao(palavra));
const SUFIXO_CONHECIDO = /^(?:ex|px|xe|ii|iii|iv|plus|max|super|pro|evo)$/;
const sufixo = (palavra) => { const s = semPontuacao(palavra); return /^[A-Za-z]$/.test(s) || SUFIXO_CONHECIDO.test(normal(s)) || /^[B-DF-HJ-NP-TV-Zb-df-hj-np-tv-z]{1,3}(?:-[B-DF-HJ-NP-TV-Zb-df-hj-np-tv-z]{1,3})?$/.test(s); };
// Tipos que o Radar não classifica sozinho mas que o catálogo vende ("Gerador 55 kVA - motor MWM").
const TIPO_EXTRA = /(?<![\p{L}\p{N}])(?:gerador(?:es)?|compressor|perfuratriz|britador|betoneira|usina|prancha|munck|guindaste|guindauto|empilhadeiras?|plataforma|elevatoria|manipulador|vibroacabadora|fresadora|valetadeira|colheitadeira|pulverizador|plantadeira|tesoura|comboio)(?![\p{L}\p{N}])/u;
const falaDeMaquina = (texto) => Boolean(tipoDe(texto) || marcaDe(texto) || TIPO_EXTRA.test(normal(texto)));

// Sinais de origem: link, domínio, perfil, palavra de revenda, de contato ou de valor. Do primeiro em diante, a linha sai.
const SINAL_DE_ORIGEM = new RegExp([
  String.raw`https?:\/\/`, String.raw`\bwww\.`,
  String.raw`\b[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|me|ee|io|app|site|store|shop|br)\b`, // olx.com.br, wa.me, loja.com
  String.raw`[A-Za-zÀ-ÿ_]{3,}\.[A-Za-zÀ-ÿ_]{3,}`, // perfil com ponto: tratorbras.maquinas
  "@",
  String.raw`(?<![\p{L}\p{N}])(?:revend\p{L}*|loj\p{L}*|insta(?:gram)?|face(?:book)?|olx|mercado\s?livre|marketplace|ligue|ligar|liga|` +
    String.raw`chama\p{L}*|chame|tratar|falar|fale|contatos?|vendedor\p{L}*|propriet[áa]ri[oa]|dono|whats\p{L}*|wpp|wts|zap|fone|tel|telefone|` +
    String.raw`cel|celular|ltda|eireli|com[ée]rcio|m[áa]quinas|equipamentos|pe[çc]as|loca[çc][õo]es|locadora|terraplenagem|transportes?|` +
    String.raw`transportadora|representa[çc][õo]es|implementos|pago|paguei|valor|pre[çc]o|placa|chassi|renavam|cpf|cnpj)(?![\p{L}\p{N}])`,
  String.raw`(?<![\p{L}\p{N}])(?:por|apenas|somente|s[óo])\s+(?:r\$\s*)?\d`, // "por 185", "só 90"
].join("|"), "iu");

// Número que não é de máquina: telefone sem DDD ("9 9999 8888", "3333 4444"), valor ("250.000", "89.900", "85000"),
// CEP, placa. Modelos com ponto (VW 31.330, 29.520) e pares "modelo ano" ("2429 2014") não entram.
function numeroDeFora(texto) {
  const achados = [];
  for (const m of texto.matchAll(/\b9[\s./-]?(\d{4})[\s./-]?(\d{4})\b/g)) if (!(pareceAno(m[1]) && pareceAno(m[2]))) achados.push(m.index);
  for (const m of texto.matchAll(/\b(\d{4})[\s./-](\d{4})\b/g)) if (!pareceAno(m[2])) achados.push(m.index);
  for (const re of [/\b\d{1,3}(?:\.\d{3}){2,}\b/, /\b\d{3}\.\d{3}\b/, /\b\d{2}\.(?:000|500|5[5-9]\d|[6-9]\d{2})\b/, /\b\d{2,3}(?:000|500)\b/,
    /\b\d{7,}\b/, /\b\d{5}-\d{3}\b/, /\b[A-Za-z]{3}-\d{4}\b/, /\b[A-Za-z]{3}\d[A-Za-z]\d{2}\b/]) {
    const m = texto.match(re);
    if (m) achados.push(m.index);
  }
  // Algarismos espalhados em várias palavras ("9 9 9 9 9 8 8 8 8", "62 9 9999 8888"): oito ou mais, sem contar o ano do fim.
  for (const m of texto.matchAll(/(?<!\S)[\d().+-]*\d[\d().+-]*(?:\s+[\d().+-]*\d[\d().+-]*)+(?!\S)/g)) {
    const grupo = m[0].split(/\s+/);
    while (grupo.length && ano(grupo[grupo.length - 1])) grupo.pop();
    if (grupo.join("").replace(/\D/g, "").length >= 8 || grupo.length >= 4) achados.push(m.index);
  }
  return achados.length ? Math.min(...achados) : -1;
}

// Primeiro ponto do texto a partir do qual há sinal de origem ou número de fora; -1 quando está limpo.
function corte(texto) {
  const pontos = [texto.search(SINAL_DE_ORIGEM), numeroDeFora(texto)].filter((i) => i >= 0);
  return pontos.length ? Math.min(...pontos) : -1;
}

export function trechoDaMaquina(linha) {
  let texto = String(linha ?? "").replace(/\s+/g, " ").trim();
  if (!texto) return "";

  // 1. Sinal de origem antes da máquina ("Revenda X: ESCAVADEIRA…", "Loja X | Escavadeira…"): a linha passa a
  //    começar na primeira palavra de máquina depois desse sinal.
  for (let volta = 0; volta < 4; volta += 1) {
    const p = palavras(texto);
    const primeira = p.findIndex((_, i) => deMaquina(p, i));
    if (primeira < 0) return "";
    const antes = p.slice(0, primeira).join(" ");
    const ponto = corte(texto);
    if (ponto < 0 || ponto > antes.length) break; // sem sinal, ou sinal depois de a máquina começar
    const resto = palavras(texto.slice(ponto).replace(/^\S+\s*/, ""));
    const seguinte = resto.findIndex((_, i) => deMaquina(resto, i));
    if (seguinte < 0) return "";
    texto = resto.slice(seguinte).join(" ");
  }

  // 2. Do primeiro sinal de origem ou número de fora em diante, tudo sai.
  const ponto = corte(texto);
  if (ponto >= 0) texto = texto.slice(0, ponto);
  const p = palavras(texto);

  // 3. Lista de permissão, palavra por palavra.
  const fica = p.map(() => false);
  for (let i = 0; i < p.length; i += 1) {
    const s = semPontuacao(p[i]);
    if (!s) continue;
    if (numero(p[i])) { fica[i] = true; continue; }
    if (marca(p, i) || descricao(p, i)) { fica[i] = true; continue; }
    if (CONECTOR.test(normal(s)) || !soLetras(p[i])) continue; // conector: decidido depois, pelos vizinhos
    const modeloDepois = i + 1 < p.length && numero(p[i + 1]) && !ano(p[i + 1]);
    // Palavra que a lista não conhece nunca fica, nem antes de um número: "CAT Carlos 320" não pode levar o nome do vendedor.
    // Prefixo ou sufixo de modelo: "BM 125", "P 420", "FH 540" (antes do número) e "2035 S", "325 RS" (depois).
    if (prefixo(p[i]) && modeloDepois) { fica[i] = true; continue; }
    if (sufixo(p[i]) && fica[i - 1] && numero(p[i - 1]) && !ano(p[i - 1])) { fica[i] = true; continue; }
  }

  // 4. Conectores e separadores ("de", "com", "-", "+") ficam só entre duas palavras que ficaram.
  const meio = (i) => { const s = semPontuacao(p[i]); return !s || CONECTOR.test(normal(s)); };
  for (let i = 0; i < p.length; i += 1) {
    if (fica[i] || !meio(i)) continue;
    let j = i + 1;
    while (j < p.length && !fica[j] && meio(j)) j += 1;
    const liga = i > 0 && fica[i - 1] && j < p.length && fica[j];
    for (let k = i; k < j; k += 1) fica[k] = liga && (Boolean(semPontuacao(p[k])) || /^[-–—+/|•·]$/.test(p[k]));
    i = j - 1;
  }

  const final = p.filter((_, i) => fica[i]).join(" ").replace(/^[\s:;,.–—|•·+/-]+/, "").replace(/[\s:;,.–—|•·+/(-]+$/, "").trim();
  // Uma palavra só, sem modelo ("Tratores", "Caterpillar"), não é título.
  if (palavras(final).length < 2 && !/\d/.test(final)) return "";
  return falaDeMaquina(final) ? final : "";
}
