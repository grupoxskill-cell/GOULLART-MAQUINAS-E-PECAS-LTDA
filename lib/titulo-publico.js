// Título público de uma oferta: só o que descreve a máquina, montado por gramática fechada.
//
// A linha de um anúncio encaminhado traz, junto com a máquina, o nome da revenda ou do vendedor, telefone (com ou sem
// DDD), link, perfil de rede social, preço sem "R$", código de estoque, placa… Nada disso pode ir ao site (regra 3 do
// CLAUDE.md). Filtrar palavra por palavra não segura (nome de gente coincide com marca, sigla de revenda parece sufixo de
// modelo, preço parece número de modelo). Por isso o título é CONSTRUÍDO, não filtrado:
//
//     [tipo]  MARCA  [linha]  [prefixo] NÚMERO-DO-MODELO  [sufixos]  [ano / tração / kVA / motor X…]
//
// O tipo vem de uma lista fechada de frases ("Pá carregadeira", "Escavadeira hidráulica sobre esteiras"), a marca de uma
// lista fechada, o modelo é UM número de formato conhecido logo depois da marca, e a cauda só aceita itens de vocabulário
// fechado (ano válido, 4x4, "55 kVA", "motor MWM", "GC", "XE"…). Qualquer outra palavra ou número interrompe o título.
// Na dúvida a palavra sai; se não sobrar âncora (tipo + marca/modelo), a linha é descartada e o ADM pede o título a Júnior.
const DIACRITICO = /[\u0300-\u036f]/;
const baixa = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const lista = (texto) => new Set(texto.split(/\s+/).filter(Boolean));

// ---------- vocabulário fechado ----------
const MARCAS = lista(`caterpillar cat komatsu hyundai john deere volvo doosan develon jcb case new holland liugong xcmg sany hitachi
  kobelco bobcat randon valtra valmet massey ferguson scania volkswagen vw mercedes benz mb ford iveco dynapac bomag sdlg lonking
  zoomlion mwm cummins perkins yanmar kubota agrale daf sinotruk foton hyster yale toyota jlg genie skyjack haulotte atlas copco
  stemac ammann hamm fiatallis fiat michigan terex tadano manitou wacker neuson yto mahindra shantui liebherr wirtgen vogele ciber
  takeuchi sunward forza lovol chevrolet librelato palfinger xgma yuchai furukawa dressta stara jacto agco claas hidromek changlin
  shacman howo mack hino isuzu fendt challenger sumitomo kato evomax mecalac gehl freightliner man deutz`);
// Fabricantes de motor: só entram na cauda ("motor MWM"), nunca como âncora do título ("MWM 185" seria um preço, não um modelo).
const SO_MOTOR = lista("mwm cummins perkins yuchai deutz");
// Metade de marca composta só vale ao lado da outra metade.
const PAR_DEPOIS = { john: "deere", new: "holland", atlas: "copco", wacker: "neuson", massey: "ferguson" };
const PAR_ANTES = { deere: "john", holland: "new", copco: "atlas", neuson: "wacker", ferguson: "massey", benz: "mercedes" };
// Linha de modelo (vem logo depois da marca): "VW Constellation 24.280", "Case Puma 210".
const LINHAS = lista(`cargo constellation atego axor actros accelo atron worker delivery stralis tector daily eurocargo vertis cursor
  trakker meteor titan fuscao puma magnum advanced cascadia tgx tgs tgl fzbr solar robex`);
// Letras antes do número do modelo ("EC220", "R 220", "P 420", "CDM835").
const PREFIXOS = lista(`bm ec pc dx cx fh fm fl nh nl vm tl tm ts tt lf ca cs cb dz sy sk sh zx ex pw wa wb lg hx hl rx cdm
  p g r s l d e h m t w x f b`);
// Letras depois do número do modelo, em palavra separada ("416 E IT", "320 GC Next Gen", "580 Super M").
const SUFIXOS = lista(`gc next gen xe it lc lca lcb lcd lcr lr lrr dl el ex px ii iii iv super plus max pro evo globetrotter highline br
  m l d e h k t s n x c b`);
// "320K", "580K": modelos de verdade. Outro "NNNk" sem prefixo é preço ("250k").
const SERIE_K = lista("120k 140k 160k 310k 410k 444k 524k 544k 580k 624k 644k 724k 744k 824k 844k 903k 928k 938k 950k 962k 966k 972k 980k 982k");
// Palavras de cauda que descrevem a máquina (nunca nome de gente ou de revenda).
const CAUDA = lista(`cabinada cabinado cabine articulada articulado hidraulica hidraulico esteira esteiras pneu pneus turbo diesel
  basculante cacamba pipa munck kva cv hp ton toneladas eletronico mecanico automatico`);
const UNIDADES = lista("kva cv hp ton toneladas t");
const PRECO_DEPOIS = lista("mil milhao milhoes reais real k pila conto contos");

// Tipos de máquina como frases: MOD* BASE (LIGA? COMPL)*
const T_MOD = lista("mini micro midi pa retro");
const T_BASE = lista(`escavadeira escavadeiras escavadora escavadoras miniescavadeira retroescavadeira retroescavadeiras carregadeira
  carregadeiras minicarregadeira trator tratores motoniveladora motoniveladoras patrol rolo compactador compactadores caminhao
  caminhoes cavalo carreta gerador geradores compressor empilhadeira empilhadeiras guindaste guindauto munck perfuratriz britador
  betoneira usina vibroacabadora fresadora valetadeira colheitadeira pulverizador plantadeira plataforma manipulador placa scraper
  motoscraper dumper prancha comboio telehandler`);
const T_COMPL = lista(`hidraulica hidraulico esteira esteiras pneu pneus roda rodas mecanico agricola florestal articulada articulado
  compactador carregadeira basculante cacamba pipa munck vibratoria vibratorio elevatoria telescopica telescopico truck toco bitruck`);
const T_LIGA = lista("de do da sobre");

// ---------- tokens ----------
const nucleo = (tok) => String(tok ?? "").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
const chave = (tok) => baixa(nucleo(tok));
const partes = (tok) => chave(tok).split("-").filter(Boolean); // "pá-carregadeira" -> pa, carregadeira
const separador = (tok) => /^[-+|/•·:;,]+$/.test(tok);
function tokens(texto) {
  return String(texto).replace(/[​-‏⁠﻿]/g, "").replace(/[–—−]/g, "-").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
}

const anoMax = () => new Date().getFullYear() + 1;
const anoValido = (s) => /^(?:19|20)\d{2}$/.test(s) && Number(s) >= 1980 && Number(s) <= anoMax();
// "2018", "2012/2013", "2012-2013", "2012/13"
function ehAno(tok) {
  const s = nucleo(tok);
  const m = s.match(/^((?:19|20)\d{2})(?:[/-]((?:19|20)?\d{2}))?$/);
  if (!m || !anoValido(m[1])) return false;
  if (!m[2]) return true;
  const b = m[2].length === 2 ? m[1].slice(0, 2) + m[2] : m[2];
  return anoValido(b) && Number(b) >= Number(m[1]);
}
const ehTracao = (tok) => /^\d[xX]\d$/.test(nucleo(tok));

// ---------- marca ----------
// Quantos tokens a marca ocupa a partir de i (0 se não for marca). "Casé" (com acento) nunca é a marca CASE.
function marcaEm(t, i) {
  const bruto = nucleo(t[i]);
  if (!bruto || DIACRITICO.test(bruto.normalize("NFD"))) return 0;
  const ps = bruto.toLowerCase().split("-");
  if (!ps.every((p) => MARCAS.has(p))) return 0;
  if (ps.length === 1) {
    const k = ps[0];
    if (PAR_DEPOIS[k]) return chave(t[i + 1]) === PAR_DEPOIS[k] ? 2 : 0;
    if (PAR_ANTES[k]) return chave(t[i - 1]) === PAR_ANTES[k] ? 1 : 0; // "Benz" só depois de "Mercedes" (já contado lá)
    if (k === "mercedes" && chave(t[i + 1]) === "benz") return 2;
    return 1;
  }
  return 1; // "Mercedes-Benz"
}

// ---------- modelo ----------
const PLACA = /^[A-Za-z]{3}-?\d[A-Za-z0-9]\d{2}$/;
// Número do modelo: "320D", "R220LC-9", "L60F", "CDM835", "24.280", "F-12000", "2429/2012", "320D2", "3CX".
function numeroModelo(tok, comLinha = false) {
  const s = nucleo(tok);
  if (!s || s.length > 12 || PLACA.test(s)) return false;
  if (/^\d{2}\.\d{3}$/.test(s)) return !/^\d{2}\.(?:000|500|5[5-9]\d|[6-9]\d{2})$/.test(s); // 85.000 é valor; 24.280 é modelo
  if (/^[A-Za-z]-\d{4,5}$/.test(s)) return true; // F-12000
  if (/^(?:[6-9]|[1-4]\d)-\d{3}$/.test(s)) return true; // VW 15-180, 24-280
  const barra = s.match(/^(\d{3,4})\/((?:19|20)\d{2})$/);
  if (barra) return anoValido(barra[2]); // 2429/2012
  if (/^[345]CX$/i.test(s)) return true; // JCB 3CX
  const m = s.match(/^([A-Za-z]{0,4})(\d{1,4})([A-Za-z]{0,4})((?<=[A-Za-z])\d{1,2}|-\d{1,2})?$/);
  if (!m) return false;
  const [, pre, num, suf] = m;
  if (pre && !PREFIXOS.has(pre.toLowerCase())) return false; // "edu62", "joao62", "ABC1234" não são modelo
  if (!pre && num.length < 2) return false; // "2R", "3M"
  if (!pre && suf.toLowerCase() === "k" && !comLinha && !SERIE_K.has(`${num}k`)) return false; // "250k" é preço; depois de uma linha ("Forza FZBR 928K") é modelo
  return true;
}
const ehNumeroPuro = (tok) => /^\d+$/.test(nucleo(tok));
// Modelo "forte" (aceito sem tipo ao lado): tem letra, ponto de milhar de modelo, ou 3+ algarismos.
const modeloForte = (tok) => /[A-Za-z]/.test(nucleo(tok)) || /\./.test(nucleo(tok)) || nucleo(tok).replace(/\D/g, "").length >= 3;

// Lê o modelo a partir de j: [linha…] [prefixo] NÚMERO. Devolve { indices, fim } ou null.
function lerModelo(t, j) {
  const idx = [];
  let p = j;
  while (p < t.length && idx.length < 2 && LINHAS.has(chave(t[p]))) { idx.push(p); p += 1; }
  const comLinha = idx.length > 0;
  let q = p;
  if (q + 1 < t.length && PREFIXOS.has(chave(t[q])) && /^\d/.test(nucleo(t[q + 1]))) q += 1; // "P 420", "EC 220"
  if (q < t.length && numeroModelo(t[q], comLinha)) {
    const prox = chave(t[q + 1]);
    if (!(ehNumeroPuro(t[q]) && PRECO_DEPOIS.has(prox))) { // "185 mil" é preço
      for (let k = p; k <= q; k += 1) idx.push(k);
      return { indices: idx, fim: q + 1, comNumero: true };
    }
  }
  return comLinha ? { indices: idx, fim: p, comNumero: false } : null;
}

// ---------- tipo ----------
function etiquetas(tok) {
  const ps = partes(tok);
  if (!ps.length) return null;
  return ps.map((w) => (T_LIGA.has(w) ? "L" : T_BASE.has(w) ? "B" : T_COMPL.has(w) ? "C" : T_MOD.has(w) ? "M" : null));
}
// A sequência de tokens [s..e] é uma frase de tipo? MOD* BASE (LIGA? COMPL)*  — "Pá carregadeira", "Trator de esteira",
// "Escavadeira hidráulica sobre esteiras". Uma segunda palavra-base só vale se também for complemento (carregadeira, compactador…).
function fraseDeTipo(t, s, e) {
  let estado = 0; // 0 = antes da palavra-base, 1 = depois
  let ligou = false;
  for (let i = s; i <= e; i += 1) {
    const ps = partes(t[i]);
    if (!ps.length) return false;
    for (const w of ps) {
      if (estado === 0) {
        if (T_MOD.has(w)) continue;
        if (T_BASE.has(w)) { estado = 1; continue; }
        return false;
      }
      if (T_LIGA.has(w)) { if (ligou) return false; ligou = true; continue; }
      if (!T_COMPL.has(w)) return false;
      ligou = false;
    }
  }
  return estado === 1 && !ligou;
}
// Maior frase de tipo que termina no token e (ou -1). Palavras que são base e complemento ("carregadeira") valem nos dois papéis.
function inicioDoTipo(t, e) {
  for (let s = Math.max(0, e - 5); s <= e; s += 1) if (fraseDeTipo(t, s, e)) return s;
  return -1;
}
// Tipo mais próximo antes do token a, pulando até 3 palavras fora do vocabulário ("Escavadeira para terraplenagem Cat").
function tipoAntes(t, a, pulo = 3) {
  for (let e = a - 1; e >= Math.max(0, a - 1 - pulo); e -= 1) {
    const s = inicioDoTipo(t, e);
    if (s >= 0) return { s, e, pulou: a - 1 - e };
  }
  return null;
}

// ---------- cauda ----------
// Depois do modelo só entram itens de vocabulário fechado; o primeiro token fora dele encerra o título.
function lerCauda(t, i) {
  const dentro = [];
  let anoJa = false;
  let pendente = null; // separador visto, só vale se o item seguinte entrar
  const aceitar = (...ix) => { if (pendente !== null) { dentro.push(pendente); pendente = null; } dentro.push(...ix); };
  const palavraDesconhecida = (k) => {
    if (k >= t.length) return false;
    const w = nucleo(t[k]);
    if (!/^\p{L}{2,}$/u.test(w)) return false;
    const b = baixa(w);
    return !(SUFIXOS.has(b) || CAUDA.has(b) || b === "motor" || b === "ano" || b === "modelo");
  };
  while (i < t.length) {
    const tok = t[i];
    const w = chave(tok);
    if (separador(tok)) { if (pendente === null && dentro.length) pendente = i; i += 1; continue; }
    if ((w === "ano" || w === "modelo") && i + 1 < t.length && ehAno(t[i + 1]) && !anoJa) { anoJa = true; aceitar(i + 1); i += 2; continue; }
    if (!anoJa && ehAno(tok)) { anoJa = true; aceitar(i); i += 1; continue; }
    if (ehTracao(tok)) { aceitar(i); i += 1; continue; }
    if (/^\d{1,4}$/.test(nucleo(tok)) && UNIDADES.has(chave(t[i + 1]))) { aceitar(i, i + 1); i += 2; continue; } // "55 kVA"
    if (/^\d{1,4}(?:kva|cv|hp)$/i.test(nucleo(tok))) { aceitar(i); i += 1; continue; } // "55kVA"
    if (w === "motor" && marcaEm(t, i + 1)) { const k = marcaEm(t, i + 1); aceitar(i, ...Array.from({ length: k }, (_, d) => i + 1 + d)); i += 1 + k; continue; }
    if (CAUDA.has(w)) { aceitar(i); i += 1; continue; }
    const sufixo = w.split("-").every((p) => SUFIXOS.has(p));
    if (sufixo && !/\.$/.test(tok) && !palavraDesconhecida(i + 1) && !(ehNumeroPuro(t[i + 1] ?? "") && !ehTracao(t[i + 1]) && !ehAno(t[i + 1]) && !(w.length > 1 && /^(?:[1-9]|10)$/.test(nucleo(t[i + 1] ?? ""))))) {
      aceitar(i); i += 1;
      // "LCB-BR 10": geração do modelo (1 a 10) logo depois de um sufixo de letras; 11 em diante pode ser DDD.
      if (w.length > 1 && /^(?:[1-9]|10)$/.test(nucleo(t[i] ?? ""))) { aceitar(i); i += 1; }
      continue;
    }
    break;
  }
  return dentro;
}

// ---------- título ----------
export function trechoDaMaquina(linha) {
  if (typeof linha !== "string") return "";
  const t = tokens(linha);
  if (t.length < 2) return "";

  // 1. Âncoras com marca: cada marca seguida de modelo (ou, sem modelo, colada ao tipo).
  const ancoras = [];
  for (let i = 0; i < t.length; i += 1) {
    const k = marcaEm(t, i);
    if (!k || (PAR_ANTES[chave(t[i])] && k === 1 && chave(t[i - 1]) !== PAR_ANTES[chave(t[i])])) continue;
    if (PAR_ANTES[chave(t[i])]) continue; // "Benz" já entrou na marca anterior
    if (SO_MOTOR.has(chave(t[i])) || chave(t[i - 1]) === "motor") continue; // fabricante de motor não ancora o título
    const marcaIdx = Array.from({ length: k }, (_, d) => i + d);
    const modelo = lerModelo(t, i + k);
    const tipo = tipoAntes(t, i);
    if (modelo?.comNumero) ancoras.push({ i, marcaIdx, modelo, tipo, ordem: ancoras.length });
    else if (tipo && tipo.pulou === 0) ancoras.push({ i, marcaIdx, modelo: modelo ?? { indices: [], fim: i + k, comNumero: false }, tipo, ordem: ancoras.length });
  }
  // Sem tipo, só vale marca + modelo forte ("CAT 320D"); com tipo, vale qualquer âncora.
  const boas = ancoras.filter((a) => a.tipo || (a.modelo.comNumero && modeloForte(t[a.modelo.indices[a.modelo.indices.length - 1]])));
  let escolhida = boas.filter((a) => a.tipo && a.modelo.comNumero)[0] ?? boas.filter((a) => a.modelo.comNumero)[0] ?? boas[0];

  // 2. Sem marca: tipo + modelo forte ("Gerador 55 kVA", "Escavadeira PC200").
  if (!escolhida) {
    for (let e = 0; e < t.length; e += 1) {
      const s = inicioDoTipo(t, e);
      if (s < 0) continue;
      const j = e + 1;
      if (j >= t.length) continue;
      const modelo = lerModelo(t, j);
      const unidade = /^\d{1,4}$/.test(nucleo(t[j])) && UNIDADES.has(chave(t[j + 1]));
      const baseTrator = ["trator", "tratores"].includes(chave(t[e]));
      if (modelo?.comNumero && (unidade || (modeloForte(t[modelo.indices[modelo.indices.length - 1]]) && !baseTrator))) {
        escolhida = { i: j, marcaIdx: [], modelo, tipo: { s, e, pulou: 0 }, ordem: 0 };
        break;
      }
      if (unidade) { escolhida = { i: j, marcaIdx: [], modelo: { indices: [j], fim: j + 1, comNumero: true }, tipo: { s, e, pulou: 0 }, ordem: 0 }; break; }
    }
  }
  if (!escolhida) return "";

  // 3. Monta: tipo + marca + modelo + cauda.
  const manter = [];
  if (escolhida.tipo) for (let k = escolhida.tipo.s; k <= escolhida.tipo.e; k += 1) manter.push(k);
  manter.push(...escolhida.marcaIdx, ...escolhida.modelo.indices);
  const fimModelo = escolhida.modelo.indices.length ? Math.max(...escolhida.modelo.indices) + 1 : escolhida.modelo.fim;
  if (escolhida.modelo.comNumero) manter.push(...lerCauda(t, fimModelo));

  const ordenado = [...new Set(manter)].sort((a, b) => a - b);
  let saida = "";
  for (let n = 0; n < ordenado.length; n += 1) {
    const k = ordenado[n];
    const palavra = separador(t[k]) ? t[k] : nucleo(t[k]);
    if (!palavra) continue;
    const anterior = ordenado[n - 1];
    if (n > 0 && separador(t[k]) && (n === ordenado.length - 1)) continue; // separador no fim
    // Só fica um separador onde ele estava entre dois itens mantidos; entre itens separados por palavras descartadas não.
    if (separador(t[k]) && !(anterior !== undefined && anterior === k - 1)) continue;
    saida += (saida ? " " : "") + palavra;
  }
  saida = saida.replace(/^[\s:;,.|•·+/-]+/, "").replace(/[\s:;,.|•·+/(-]+$/, "").replace(/\s{2,}/g, " ").trim();
  if (saida.split(" ").length < 2 && !/\d/.test(saida)) return "";
  return saida;
}

// A linha inteira é só um tipo ("PÁ CARREGADEIRA", "Escavadeira hidráulica")? Serve para juntar com a linha do modelo.
export function soTipo(linha) {
  if (typeof linha !== "string") return "";
  const t = tokens(linha).filter((x) => !separador(x));
  if (!t.length) return "";
  return fraseDeTipo(t, 0, t.length - 1) ? t.map(nucleo).join(" ") : "";
}
// O texto já traz uma frase de tipo?
export function temTipo(texto) {
  if (typeof texto !== "string") return false;
  const t = tokens(texto);
  for (let e = 0; e < t.length; e += 1) if (inicioDoTipo(t, e) >= 0) return true;
  return false;
}
