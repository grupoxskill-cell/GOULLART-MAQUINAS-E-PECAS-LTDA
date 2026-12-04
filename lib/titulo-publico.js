// Título público de uma oferta: só o que descreve a máquina, montado por gramática fechada.
//
// A linha de um anúncio encaminhado traz, junto com a máquina, o nome da revenda ou do vendedor, telefone (com ou sem
// DDD), link, perfil de rede social, preço sem "R$", código de estoque, placa… Nada disso pode ir ao site (regra 3 do
// CLAUDE.md). Filtrar palavra por palavra não segura (nome de gente coincide com marca, sigla de revenda parece sufixo de
// modelo, preço parece número de modelo). Por isso o título é CONSTRUÍDO, não filtrado:
//
//     [tipo]  MARCA  [linha da marca]  [prefixo] NÚMERO-DO-MODELO  [sufixos]  [ano / tração / kVA / motor X…]
//
// - tipo: frase de uma lista fechada ("Pá carregadeira", "Escavadeira hidráulica sobre esteiras"); apelido ("Rolo",
//   "Munck", "Cavalo") sozinho não é tipo.
// - marca: lista fechada; "Kato", "Ford", "Man" também são sobrenomes, então marcas coladas uma na outra são ambíguas e
//   nenhuma ancora o título. Fabricante de motor (MWM, Cummins…) só entra em "motor X" ou colado em "150 kVA".
// - modelo: UM número de formato conhecido logo depois da marca (ou da linha da marca). Número só de algarismos tem de
//   ter 3 ou 4 dígitos, não pode ser igual a um valor em reais do anúncio, nem vir seguido de outro grupo de algarismos
//   (telefone), de "mil", "k", "neg", "à vista"… Letras coladas só da lista fechada ("320D", "R220LC-9", "L60F").
// - cauda: só itens de vocabulário fechado (ano válido, 4x4, "55 kVA", "motor MWM", "GC", "XE", "LCB-BR 10"…) e só se
//   o que vem depois for fim de linha, separador ou outro item da cauda. Qualquer outra palavra ou número interrompe.
// Na dúvida a palavra sai; se não sobrar âncora, a linha é descartada e o ADM pede o título a Júnior.
const baixa = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const lista = (texto) => new Set(texto.split(/\s+/).filter(Boolean));
const DIACRITICO = /[̀-ͯ]/;

// ---------- vocabulário fechado ----------
const MARCAS = lista(`caterpillar cat komatsu hyundai john deere volvo doosan develon jcb case new holland liugong xcmg sany hitachi
  kobelco bobcat randon valtra valmet massey ferguson scania volkswagen vw mercedes benz mb ford iveco dynapac bomag sdlg lonking
  zoomlion mwm cummins perkins yanmar kubota agrale daf sinotruk foton hyster yale toyota jlg genie skyjack haulotte atlas copco
  stemac ammann hamm fiatallis fiat michigan terex tadano manitou wacker neuson yto mahindra shantui liebherr wirtgen vogele ciber
  takeuchi sunward forza lovol chevrolet librelato palfinger xgma yuchai furukawa dressta stara jacto agco claas hidromek changlin
  shacman howo mack hino isuzu kenworth landini chalmers fergusson fendt challenger sumitomo kato evomax mecalac gehl freightliner man deutz heimer ih allis mf jd nh`);
// Fabricantes de motor: só em "motor MWM" ou colados a "150 kVA" (um "MWM 185" seria preço, não modelo).
const SO_MOTOR = lista("mwm cummins perkins yuchai deutz");
// Metade de marca composta só vale ao lado da outra metade.
const PAR_DEPOIS = { john: "deere", new: "holland", atlas: "copco", wacker: "neuson" };
// Segunda palavra opcional: "Case IH", "Valtra Valmet", "Massey Ferguson" (e "Massey" sozinho). A segunda metade conta como parte da marca.
const OPC_DEPOIS = { case: "ih", valtra: "valmet", massey: "ferguson|fergusson", fiat: "allis", allis: "chalmers", sinotruk: "howo" };
const OPC_ANTES = { ih: "case", valmet: "valtra", allis: "fiat", chalmers: "allis", howo: "sinotruk" };
// Sigla que vem logo depois da marca de que é sigla ("Massey Ferguson MF 275") é prefixo do modelo, não segunda marca.
const SIGLA_DE = { mf: "massey", jd: "john", nh: "new" };
// Siglas de marca: só ancoram com número de modelo ("Trator MF 275", "Trator JD 5078E"); "JD Tratores" não é título.
const SIGLAS = lista("mf jd nh");
const PAR_ANTES = { deere: "john", holland: "new", copco: "atlas", neuson: "wacker", ferguson: "massey", fergusson: "massey", benz: "mercedes" };
// Linhas de modelo por marca ("VW Constellation 24.280", "Case Puma 210"): palavra que só vale logo depois da marca dela.
const LINHAS = {
  vw: "constellation meteor delivery worker titan", volkswagen: "constellation meteor delivery worker titan",
  ford: "cargo", mercedes: "atego axor actros accelo atron", iveco: "stralis tector daily eurocargo vertis trakker hiway",
  scania: "streamline highline topline", freightliner: "cascadia columbia", case: "puma magnum farmall maxxum optum", ih: "puma magnum farmall maxxum optum",
  man: "tgx tgs tgl", doosan: "solar", develon: "solar", hyundai: "robex", forza: "fzbr", mack: "granite", fendt: "vario",
};
// Caminhão puro: não ancora um tipo de máquina ("Escavadeira do Hino"), e só estes aceitam NN.NNN como modelo.
const SO_CAMINHAO = lista(`vw volkswagen mercedes benz mb scania iveco daf man hino isuzu freightliner mack sinotruk shacman howo foton kenworth`);
const COM_CAMINHAO = new Set([...SO_CAMINHAO, "ford", "volvo", "agrale"]); // Agrale também faz trator ("Trator Agrale 5075")
// Título sem a palavra do tipo ("Hino 1618", "Ford Cargo 2429", "Volvo FH 460"): a marca de caminhão decide a categoria. Ford e Volvo só
// valem com a linha de caminhão (Cargo; FH, FM, FMX, NH, VM), porque também fazem trator e máquina pesada.
// Equipamento que não é caminhão mesmo com marca de caminhão no nome ("Gerador Mercedes 150 kVA", "Grupo Gerador Scania 400 kVA"): vai para Outros.
const NAO_CAMINHAO = lista("gerador compressor empilhadeira perfuratriz britador vibroacabadora fresadora valetadeira colheitadeira pulverizador plantadeira telehandler manipulador vibratoria");
export function marcaDeCaminhao(titulo) {
  const t = baixa(titulo);
  const palavras = t.split(/[^a-z0-9]+/);
  if (palavras.some((w) => NAO_CAMINHAO.has(w))) return false;
  return palavras.some((w) => SO_CAMINHAO.has(w)) || /(?:^|[^a-z0-9])(?:ford[\s-]+cargo|volvo[\s-]+(?:fh|fm|fmx|nh|vm))(?![a-z0-9])/.test(t);
}
// Letras antes do número do modelo, coladas ou em palavra separada ("EC220", "R 220", "P 420", "CDM835", "A750", "BH 180").
const PREFIXOS = lista(`a b bh bl bm bt bw ca cb cc cdm cf cl clg cp cs cx d da dl dx dz e ec ecr ex f fd fg fh fl fm fmx fr g gc gd gr h hd hl hm hx ih js jz
  kx l la lf lg lk ls lw m mf mt mxm nh nl of oh p pc pw r rk roc rx s se sh sd sk sl sr stc sv sw sy t tl tm tr ts tt tv u vm w wa wb x xas xcr xcs xct xe xf xr xs xz zl zx`);
// Sufixos colados ao número ("320D", "416E", "950K", "210G", "336NGX", "EC210BLC", "R220LC-9").
const SUF_COLADO = lista(`b c d e f g h j l m n p r s t x lc lca lcb lcd lcr lcn lr lrr sl sn dl dll gc ngx blc xe ex hd hr xt xl lt lgp br ln fn fx gx sk st tc ls bl es px z`);
// "NNNk" é preço, a não ser nas séries K que existem de verdade ("580K", "950K").
const K_CAT = lista("120k 140k 160k 903k 914k 924k 928k 930k 938k 950k 962k 966k 972k 980k 982k 986k 988k 990k 992k 993k");
const K_CASE = lista("580k 650k 750k 850k 1150k 1650k");
const SERIE_K = {
  cat: K_CAT, caterpillar: K_CAT, forza: K_CAT, case: K_CASE, ih: K_CASE,
  john: lista("310k 410k 444k 450k 524k 544k 550k 624k 644k 650k 700k 724k 744k 750k 824k 844k 850k"),
};
// Letra + um só algarismo ("A1", "M3", "R3") é sigla de revenda, não modelo; nestas marcas é série de verdade.
const SERIE_1D = {
  volvo: /^(?:f|fm|fl)[5-9]$/, new: /^t[4-9]$/, hamm: /^h[1-9]$/, kubota: /^m[4-9]$/, bobcat: /^[est][2-9]$/, sinotruk: /^[at][5-9]$/, howo: /^[at][5-9]$/,
};
// Séries de dois algarismos que existem de verdade (motoniveladoras Cat "12H", "14M", "16M").
const K_2D = lista("12h 14h 16h 12g 14g 16g 12k 14k 16k 12m 14m 16m");
const SERIE_2D = { cat: K_2D, caterpillar: K_2D };
// Sufixos em palavra separada ("416 E IT", "320 GC Next Gen", "D6 XL", "580 Super M"): só colam se o que vem depois for fim/separador/ano.
const SUF_SOLTO = lista(`cb gc xe it lc lca lcb lcd lcr lrr lgp xl xt ngx blc ex dl ii iii iv globetrotter highline streamline topline sr sv b c d e f g h j l m n p s t x`);
// Palavras de cauda que descrevem a máquina; precisam de fim de linha, separador ou outro item da cauda logo depois
// (senão seriam o começo do nome de uma revenda: "Turbo Diesel Peças", "Hidráulica Goiana").
const CAUDA = lista(`cabinada cabinado cabine articulada articulado hidraulica hidraulico esteira esteiras basculante cacamba turbo eletronico mecanico automatico`);
const UNIDADES = lista("kva cv hp ton toneladas");
const MEDIDA = lista("h hs hr hrs hora horas km l lt lts litro litros m3"); // "Cat 320 500 horas", "Pipa 1718 8000 litros": medida, não pedaço de telefone
const POTENCIA = lista("kva cv hp"); // só a potência entra no título depois do modelo ("150 kVA"); "Ton" solto não
// Depois de um número, indica que ele é preço ou condição de pagamento, não modelo.
// Palavras que, depois de um número, o tornam quantia ("24.280 reais", "250 mil", "140 k"); "neg"/"à vista"/"pix" ficam de fora porque também seguem modelo.
const VALOR_EXPLICITO = lista("mil milhao milhoes reais real k pila pilas conto contos");
// "250 a vista", "250 a combinar": o número é o preço.
const A_PRECO = lista("vista avista combinar negociar consultar");
const PRECO_DEPOIS = lista("mil milhao milhoes reais real k pila pilas conto contos neg negoc negociavel negocia negocio avista vista pix fixo fixos cash");
const cueDePreco = (prox, seg) => PRECO_DEPOIS.has(chave(prox)) || (chave(prox) === "a" && A_PRECO.has(chave(seg)));
const PRECO_ANTES = lista("por valor vlr preco entrada parcela parcelas de aceito pago fipe");

// ---------- tipos (frases fechadas) ----------
const TIPOS = [
  "escavadeira", "escavadeira hidraulica", "escavadeira sobre esteira", "escavadeira de esteira", "escavadeira hidraulica sobre esteira",
  "escavadeira hidraulica de esteira", "escavadeira sobre rodas", "escavadeira de rodas", "escavadeira de pneus", "escavadora", "escavadora hidraulica",
  "mini escavadeira", "miniescavadeira", "micro escavadeira", "midi escavadeira", "mini escavadeira hidraulica",
  "retroescavadeira", "retro escavadeira", "retro", "pa carregadeira", "pa mecanica", "carregadeira", "carregadeira de rodas", "carregadeira sobre rodas",
  "mini carregadeira", "minicarregadeira", "mini pa carregadeira", "trator", "trator de esteira", "trator esteira", "trator sobre esteira",
  "trator agricola", "trator de pneus", "trator de rodas", "trator florestal", "motoniveladora", "patrol", "rolo compactador", "compactador",
  "compactador de solo", "rolo vibratorio", "caminhao", "caminhao basculante", "caminhao cacamba", "caminhao pipa", "caminhao munck", "caminhao toco",
  "caminhao truck", "caminhao trator", "caminhao tanque", "caminhao guindauto", "cavalo mecanico", "carreta", "gerador", "grupo gerador", "compressor",
  "empilhadeira", "guindaste", "guindauto", "perfuratriz", "britador", "betoneira", "usina", "vibroacabadora", "fresadora", "valetadeira", "colheitadeira",
  "pulverizador", "plantadeira", "plataforma elevatoria", "plataforma", "manipulador telescopico", "telehandler", "placa vibratoria", "scraper",
  "motoscraper", "dumper", "prancha",
];
const MAQUINA_PESADA = lista("escavadeira escavadora retroescavadeira retro carregadeira trator motoniveladora patrol rolo compactador");
// Frases por palavra inicial; plural e hífen ("Pá-carregadeira") entram pela normalização das palavras.
const POR_INICIO = new Map();
for (const frase of TIPOS) {
  const palavras = frase.split(" ");
  if (!POR_INICIO.has(palavras[0])) POR_INICIO.set(palavras[0], []);
  POR_INICIO.get(palavras[0]).push(palavras);
}
for (const lst of POR_INICIO.values()) lst.sort((a, b) => b.length - a.length); // frase mais longa primeiro
const singular = (w) => (/(?:[aeiou]res)$/.test(w) ? w.slice(0, -2) : /oes$/.test(w) ? `${w.slice(0, -3)}ao` : /[^s]s$/.test(w) ? w.slice(0, -1) : w);

// ---------- tokens ----------
// Núcleo da palavra: sem pontuação nas pontas ("(2018)," -> "2018"); o resto do token fica como veio.
const nucleo = (tok) => String(tok ?? "").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
const chave = (tok) => baixa(nucleo(tok));
const separador = (tok) => /^[-+|/•·:;,]+$/.test(tok ?? "");
// Token que nunca entra no título: perfil (@x, #x), valor (R$), link ou domínio.
const veneno = (tok) => /[@#$]|:\/\/|www\.|\b\w+\.(?:com|net|org|br|me|ly|co)\b/i.test(tok ?? "");
// Marca colada ao modelo por barra ou hífen ("CAT/320D", "Cat-320D", "Holland-TL75"): vira duas palavras.
const MARCA_COLADA = new RegExp(`(?<![\\p{L}\\p{N}])(${[...MARCAS].join("|")})(?:/|-(?=\\d|[A-Za-z]{1,3}\\d))(?=[\\p{L}\\p{N}])`, "giu");
// Uma linha de máquina tem poucas palavras: o resto é cortado (e o trabalho fica limitado em linha enorme).
const MAX_TOKENS = 80;
function tokens(texto) {
  return String(texto).slice(0, 2000).replace(/[​-‏⁠﻿]/g, "").replace(/[–—−]/g, "-").replace(/[_~*`]/g, " ").replace(MARCA_COLADA, "$1 ").replace(/\s+/g, " ").trim()
    .split(" ").filter(Boolean).slice(0, MAX_TOKENS);
}

const anoMax = () => new Date().getFullYear() + 1;
const anoValido = (s) => /^(?:19|20)\d{2}$/.test(s) && Number(s) >= 1980 && Number(s) <= anoMax();
// "2018", "2012/2013", "2012-2013", "2012/13"
function ehAno(tok) {
  if (veneno(tok)) return false;
  const s = nucleo(tok);
  const m = s.match(/^((?:19|20)\d{2})(?:[/-]((?:19|20)?\d{2}))?$/);
  if (!m || !anoValido(m[1])) return false;
  if (!m[2]) return true;
  const b = m[2].length === 2 ? m[1].slice(0, 2) + m[2] : m[2];
  return anoValido(b) && Number(b) >= Number(m[1]);
}
const ehTracao = (tok) => /^\d[xX]\d$/.test(nucleo(tok));
const soDigitos = (tok) => /^\d+$/.test(nucleo(tok));
const ehUnidade = (t, i) => /^\d{1,4}$/.test(nucleo(t[i])) && UNIDADES.has(chave(t[i + 1])) && !veneno(t[i]);

// ---------- marca ----------
// Quantos tokens a marca ocupa a partir de i (0 se não for marca). "Casé" (com acento) nunca é a marca CASE.
function marcaEm(t, i) {
  if (veneno(t[i])) return 0;
  const bruto = nucleo(t[i]);
  if (!bruto || DIACRITICO.test(bruto.normalize("NFD"))) return 0;
  const ps = bruto.toLowerCase().split("-");
  if (!ps.every((p) => MARCAS.has(p))) return 0;
  if (ps.length === 1) {
    const k = ps[0];
    if (PAR_DEPOIS[k]) return chave(t[i + 1]) === PAR_DEPOIS[k] ? 2 : 0;
    if (PAR_ANTES[k]) return chave(t[i - 1]) === PAR_ANTES[k] ? -1 : 0; // segunda metade da marca composta (já contada)
    if (OPC_ANTES[k] && chave(t[i - 1]) === OPC_ANTES[k]) return -1;
    if (OPC_DEPOIS[k]) return OPC_DEPOIS[k].split("|").includes(chave(t[i + 1])) ? 2 : 1;
    if (k === "mercedes" && chave(t[i + 1]) === "benz") return 2;
    return 1;
  }
  return 1; // "Mercedes-Benz"
}
// Chave da marca para tabelas (a última palavra da composta não importa: "john deere" -> "john").
const chaveMarca = (t, i) => baixa(nucleo(t[i])).split("-")[0];

// Marcas de um trecho já limpo ("Escavadeira Cat 320D 2018" -> {"cat"}), com apelidos reunidos ("Caterpillar" = "Cat", "VW" = "Volkswagen").
// Serve para saber se dois trechos com o mesmo número de modelo ("Cat 320D" e "Hyundai R320LC") são mesmo a mesma máquina.
const APELIDO_MARCA = { caterpillar: "cat", vw: "volkswagen", mb: "mercedes", mf: "massey", fergusson: "massey", jd: "john", nh: "new", valmet: "valtra", ih: "case" };
export function marcasDoTrecho(trecho) {
  const t = tokens(String(trecho ?? ""));
  const achadas = new Set();
  for (let i = 0; i < t.length; i += 1) if (marcaEm(t, i) > 0) { const k = chaveMarca(t, i); achadas.add(APELIDO_MARCA[k] ?? k); }
  return achadas;
}

// ---------- modelo ----------
const PLACA = /^[A-Za-z]{3}-?\d[A-Za-z0-9]\d{2}$/;
const grupoMedio = (tok) => /^\d{3,5}$/.test(nucleo(tok)) && !ehAno(tok); // pedaço de telefone ou de preço: 3 a 5 algarismos
// valores = números em reais que o anúncio cita (preço, entrada, parcela); um número de modelo nunca é igual a eles.
const igualAValor = (n, valores) => valores.some((v) => v === n || v === n * 1000);
// O grupo de 3 a 5 algarismos logo depois do número prova que o número é metade de telefone ou de um valor escrito com espaço?
// "250 000" e "250 500 reais" são o mesmo valor (R$ 250.000 e R$ 250.500): o número da frente nunca é modelo. Quando o número tem
// até 3 algarismos e o grupo tem exatamente 3, a dúvida se resolve contra o modelo (nunca se arrisca parte de um preço no título),
// salvo se o grupo for seguido de "mil" ("125 185 mil": modelo 125, preço 185 mil) ou de "000" ("125 250 000").
// Não prova quando o grupo é a potência ("580 110 cv"), é um valor citado no anúncio ou quando dali em diante há um telefone
// completo por si ("1620 3321 - 4567"); com 4 ou mais algarismos no modelo ("1620 185 à vista") o grupo é o preço em milhares.
// "4500 horas", "120000 km", "5000 litros": o grupo é uma medida, não pedaço de telefone nem de preço. Não vale: inicial de nome ("L. Silva",
// "H. Almeida", com ponto), km/litros abaixo de mil ("250 500 km" é preço e não quilometragem) e dois grupos de 4 algarismos ("3232 4567 horas" é fixo).
const ROTULO_SEGUINTE = /^(?:ano|modelo|mod|fab|fabricacao|horas?|horimetro|km|valor|preco|local|cidade|cor|placa|chassi|serie|motor|tracao|potencia|peso|estado|condicao|documento|ipva|nf|nota|financiamento|entrada)$/;
function ehMedida(grupo, unidade, modelo, caminhao = false, marca = "", seguinte = "") {
  const u = chave(unidade);
  if (!MEDIDA.has(u)) return false;
  // Inicial de nome ("L. Silva", "H. Almeida") tem ponto e vem antes de outra palavra com maiúscula; "4500 h." e "8000 L." no fim da frase são medida.
  // Exceção: palavra de rótulo ("4500 H. Ano 2015", "4500 H. Valor …") não é nome.
  if (u.length === 1 && /\.$/.test(unidade) && /^\p{Lu}/u.test(nucleo(seguinte)) && !ROTULO_SEGUINTE.test(chave(seguinte))) return false;
  const horas = /^(?:h|hs|hr|hrs|hora|horas)$/.test(u);
  if (grupo.length < 4 && !horas) return false;
  // Dois grupos de 4 algarismos são fixo sem DDD. Exceções: caminhão com litros ou km ("Mercedes-Benz 1718 8000 litros") e trator de marca
  // que numera modelo com 4 algarismos seguido de horas ("Massey Ferguson 4283 5400 horas").
  return !(/^\d{4}$/.test(grupo) && /^\d{4}$/.test(nucleo(modelo)) && !(caminhao && /^(?:l|lt|lts|litro|litros|km|m3)$/.test(u)) && !(horas && SERIE_4D.has(marca)));
}
const SERIE_4D = new Set(["massey", "valtra", "ford", "new", "john", "case"]); // marcas de trator com modelo de 4 algarismos puros
function grupoSeguinteRouba(resto, valores, modelo, caminhao = false, marca = "") {
  const g = resto[0];
  if (g === undefined || !grupoMedio(g)) return false;
  const grupo = nucleo(g);
  if (/^0{3}$/.test(grupo)) return true; // o "000" fecha o valor do número que veio antes
  const depois = resto[1];
  if (POTENCIA.has(chave(depois)) || ehMedida(grupo, depois ?? "", modelo, caminhao, marca, resto[2] ?? "")) return false;
  if (igualAValor(Number(grupo), valores)) return false;
  if (chave(depois) === "mil" || /^0{3}$/.test(nucleo(depois ?? ""))) return false; // o grupo é o preço em milhares ou "N 250 000"
  const maisUmGrupoDeMilhar = /^\d{1,3}$/.test(nucleo(modelo)) && /^\d{3}$/.test(grupo);
  if (maisUmGrupoDeMilhar) return !grupoDePotencia(resto, valores, modelo); // "125 250 neg", "250 500 reais": pode ser o mesmo valor
  if (cueDePreco(depois, resto[2])) return false;
  return !telefoneCompleto(resto);
}
// "Scania 124 360 2005", "Volvo FH 12 380 2008": o grupo de 3 algarismos é a potência/versão quando vem seguido do ano e o anúncio cita um
// preço que NÃO é a soma dos dois grupos ("124 360" = R$ 124.360). Sem preço citado, a dúvida continua contra o modelo.
function grupoDePotencia(resto, valores, modelo) {
  const grupo = nucleo(resto[0] ?? "");
  return /^\d{3}$/.test(grupo) && ehAno(resto[1] ?? "") && valores.length > 0 && !valores.includes(Number(`${nucleo(modelo)}${grupo}`));
}
// A partir do início de `resto`, há um telefone completo (grupo de 4–5 algarismos + grupo de 4, com ou sem separador)?
function telefoneCompleto(resto) {
  const r = resto.filter((x) => !separador(x));
  // O ano não vale como segundo grupo: "3232 4567 - 2018" é o fixo 3232-4567 e o ano, não o número 4567-2018 depois do modelo 3232.
  return r.length >= 2 && /^\d{4,5}$/.test(nucleo(r[0])) && /^\d{4}$/.test(nucleo(r[1])) && !ehAno(r[1]);
}
// Celular sem DDD logo depois: 5 algarismos + 4 ("3232 98123 - 4567") ou o nono dígito solto + 4 + 4 ("3232 9 9999 8888", "3232 9 9999-8888",
// "3232 9 99998888"). Só o fixo completo (4 + 4) isenta o número antes dele. O "9 + 4 + 4" não vale se vier ano ou unidade de medida
// depois ("9 5000 3500 horas").
function celularSemDDD(resto) {
  const r = resto.filter((x) => !separador(x));
  if (r.length >= 1 && /^\d{5}-\d{4}$/.test(nucleo(r[0]))) return true;
  if (r.length >= 2 && /^\d{5}$/.test(nucleo(r[0])) && /^\d{4}$/.test(nucleo(r[1]))) return true;
  if (r.length >= 2 && /^9$/.test(nucleo(r[0])) && /^\d{4}-?\d{4}$/.test(nucleo(r[1])) && !ehAno(nucleo(r[1]))) {
    return !(r[2] !== undefined && MEDIDA.has(chave(r[2])));
  }
  if (r.length >= 3 && /^9$/.test(nucleo(r[0])) && /^\d{4}$/.test(nucleo(r[1])) && /^\d{4}$/.test(nucleo(r[2])) && !ehAno(r[1]) && !ehAno(r[2])) {
    return !(r[3] !== undefined && MEDIDA.has(chave(r[3])));
  }
  return false;
}
// PREFIXO NÚMERO SUFIXO [DÍGITO [SUFIXO]] [-GERAÇÃO]: "320D", "R220LC-9S", "313D2L", "226B3", "XE225BR-I", "D65EX-18", "524K-II".
const MODELO_COLADO = /^([A-Za-z]{0,4})(\d{1,4})([A-Za-z]{0,4})(\d)?([A-Za-z]{0,3})(-(?:\d{1,2}[A-Za-z]{0,2}|[IVX]{1,4}))?$/;
// Número do modelo num único token. ctx = { marca, valores, caminhao, proximo }.
function numeroModelo(tok, ctx) {
  if (veneno(tok) || ehAno(tok)) return false;
  const s = nucleo(tok);
  if (!s || s.length > 12 || PLACA.test(s)) return false;
  if (/^\d{1,2}\.\d{3}$/.test(s)) { // VW 24.280 e VW 8.150 são modelo; 85.000 e 8.500 são valor
    const [milhar, resto] = s.split(".");
    const plausivel = milhar.length === 2 ? !/^(?:000|500|5[5-9]\d|[6-9]\d{2})$/.test(resto) : /^[1-4]\d0$/.test(resto);
    return ctx.caminhao && plausivel && !igualAValor(Number(milhar + resto), ctx.valores) && !VALOR_EXPLICITO.has(chave(ctx.proximo)); // "24.280 reais" é quantia
  }
  if (/^\d{2,3}[CcEeSs]\d{2}$/.test(s)) return ctx.caminhao && !igualAValor(Number(s.match(/^\d+/)[0]), ctx.valores); // Iveco Tector 170E22, Stralis 440S46, Daily 55C17
  if (/^\d{2}[A-Za-z]$/.test(s) && SERIE_2D[ctx.marca]?.has(s.toLowerCase())) return !igualAValor(Number(s.slice(0, 2)), ctx.valores); // Cat 12H, 14M
  if (/^[A-Za-z]-\d{4,5}$/.test(s)) return true; // F-12000
  if (/^(?:[6-9]|[1-4]\d)-\d{3}$/.test(s)) return ctx.caminhao; // VW 15-180, 24-280
  const barra = s.match(/^(\d{3,4})\/((?:19|20)\d{2})$/);
  if (barra) return anoValido(barra[2]); // 2429/2012
  if (/^[345]CX?$/i.test(s)) return ctx.marca === "jcb"; // JCB 3C, 3CX, 4CX
  if (/^\d{3}-\d{2,3}$/.test(s)) return ctx.marca === "jcb"; // JCB 540-140
  if (/^\d{2}\/\d{3}$/.test(s)) return ctx.caminhao; // VW 31/320
  if (/^[A-Za-z]\d\.\d{2,3}$/.test(s)) return true; // New Holland T7.175
  const hifen = s.match(/^([A-Za-z]{1,3})-(\d{2,4})([A-Za-z]{0,3})$/); // GR-350XL, SY-215
  if (hifen) return PREFIXOS.has(hifen[1].toLowerCase()) && (!hifen[3] || SUF_COLADO.has(hifen[3].toLowerCase())) && !igualAValor(Number(hifen[2]), ctx.valores);
  const m = s.match(MODELO_COLADO);
  if (!m) return false;
  const [, pre, num, suf, dig, suf2, ger] = m;
  if (num.startsWith("0") && !(pre && pre.toLowerCase() === "kx")) return false; // 062, 0800 (mas Kubota KX040)
  if (pre && !PREFIXOS.has(pre.toLowerCase())) return false; // "edu62", "joao62", "REF5566", "RS250" não são modelo
  // Letra + um só algarismo ("A1", "M3", "R3", "G2") é sigla de revenda ("A1 Tratores"), não modelo. Exceção: Cat D2 a D9 (D6, D8T) e as séries de SERIE_1D (Volvo FM9, New Holland T7, Hamm H7…).
  if (pre && num.length === 1 && !(pre.toLowerCase() === "d" && /^[2-9]$/.test(num)) && !SERIE_1D[ctx.marca]?.test(`${pre}${num}`.toLowerCase())) return false;
  if (!pre && (num.length < 3 || (!suf && num.length > 4))) return false;
  if (dig && !suf) return false;
  if (suf2 && !dig) return false;
  if (!pre && !suf && !ger && !/^\d{3,4}$/.test(num)) return false;
  if (suf) {
    const k = suf.toLowerCase();
    if (k === "k") { if ((dig && !/^d$/i.test(pre)) || (!pre && !SERIE_K[ctx.marca]?.has(`${num}k`)) || igualAValor(Number(num), ctx.valores)) return false; } // "950K" é série da marca; "250k" é preço
    else if (!SUF_COLADO.has(k)) return false;
    if (k === "m" && igualAValor(Number(num), ctx.valores)) return false; // "250M" com preço de 250 mil: o M é "mil"/milhão
    if (k === "x" && num.length < 3) return false; // "12x" de parcelas
  }
  if (suf2 && !SUF_COLADO.has(suf2.toLowerCase())) return false;
  if (!pre && !suf && igualAValor(Number(num), ctx.valores)) return false; // número puro igual ao preço
  if (!pre && !suf) { // número puro: não pode ser pedaço de telefone nem preço
    const prox = nucleo(ctx.proximo);
    // Outro grupo de 4–5 algarismos logo depois = o número pode ser metade de telefone, a não ser que dali em diante haja um
    // telefone completo por si ("1620 3321 - 4567") ou que o grupo seja um valor citado no anúncio.
    // Vale também para grupos de 3 algarismos ("999 999 999", "250 000"), salvo se o grupo for a potência ("580 110 cv").
    const outroGrupo = grupoSeguinteRouba(ctx.resto ?? [], ctx.valores, tok, ctx.caminhao, ctx.marca);
    if (outroGrupo || celularSemDDD(ctx.resto ?? []) || (/^\d{3,4}-\d{4}$/.test(prox) && !ehAno(ctx.proximo))) return false;
    if (cueDePreco(ctx.proximo, ctx.seguinte)) return false;
  }
  return true;
}
// Modelo "forte" (aceito sem tipo ao lado): tem letra, ponto de milhar de modelo ou 3+ algarismos.
const modeloForte = (tok) => /[A-Za-z]/.test(nucleo(tok)) || /[.-]/.test(nucleo(tok)) || nucleo(tok).replace(/\D/g, "").length >= 3;

// Lê o modelo a partir de j: [linha] [prefixo] NÚMERO. Devolve { indices, fim, comNumero } (comNumero=false: só a linha da
// marca, "VW Cargo") ou null se não há nem linha nem número.
function lerModelo(t, j, marca, valores, caminhao) {
  const linhas = lista(LINHAS[marca] ?? "");
  const idx = [];
  let p = j;
  while (p < t.length && idx.length < 2 && linhas.has(chave(t[p])) && !veneno(t[p])) { idx.push(p); p += 1; }
  let q = p;
  // "JCB - 3C", "Cat - 320D": um traço entre a marca (ou a linha) e o modelo.
  let traco = -1;
  if (q + 1 < t.length && /^-$/.test(t[q]) && !separador(t[q + 1])) { traco = q; q += 1; }
  const comTraco = (lst) => (traco >= 0 ? [traco, ...lst] : lst);
  // JCB "3 CX", "4 CX": algarismo e sigla em palavras separadas.
  if (marca === "jcb" && /^[345]$/.test(nucleo(t[q] ?? "")) && /^cx?$/i.test(nucleo(t[q + 1] ?? "")) && !veneno(t[q + 1])) {
    return { indices: [...idx, ...comTraco([q, q + 1])], fim: q + 2, comNumero: true };
  }
  // Gerador sem número de modelo: "Heimer 20 kVA", "Stemac 150 kVA" — a potência é o modelo.
  if (/^\d{2,4}$/.test(nucleo(t[q] ?? "")) && /^(?:kva|cv|hp)$/.test(chave(t[q + 1])) && !veneno(t[q]) && !veneno(t[q + 1]) && !igualAValor(Number(nucleo(t[q])), valores)) {
    return { indices: [...idx, ...comTraco([q, q + 1])], fim: q + 2, comNumero: true };
  }
  let separado = false;
  // "P 420", "EC 220": prefixo conhecido em palavra separada, logo seguido de um número. "a"/"e" são palavras do português ("a 250").
  if (q + 1 < t.length && /^[A-Za-z]{1,3}$/.test(t[q]) && PREFIXOS.has(chave(t[q])) && !/^[ae]$/.test(t[q]) && !(/^[AE]$/.test(t[q]) && ehAno(t[q + 1])) && /^\d/.test(t[q + 1]) && !veneno(t[q + 1])) { separado = true; q += 1; }
  if (q < t.length && !veneno(t[q])) {
    const ctx = { marca, valores, caminhao, proximo: t[q + 1], seguinte: t[q + 2], resto: t.slice(q + 1) };
    let ok;
    if (separado) {
      const m = nucleo(t[q]).match(/^(\d{2,4})([A-Za-z]{0,4})(?:-\d{1,2})?$/);
      const prox = nucleo(t[q + 1] ?? "");
      ok = !!m && (!m[2] || (m[2].toLowerCase() !== "k" && SUF_COLADO.has(m[2].toLowerCase()))) && !m[1].startsWith("0") && !igualAValor(Number(m[1]), valores) &&
        !cueDePreco(t[q + 1], t[q + 2]) &&
        !(m[2].toLowerCase() === "x" && m[1].length < 3) && // "Sr 12x" é parcela
        !(m[1].length === 2 ? grupoMedio(t[q + 1]) && !grupoDePotencia(t.slice(q + 1), valores, m[1]) && !ehMedida(nucleo(t[q + 1]), t[q + 2] ?? "", m[1], caminhao, marca, t[q + 3] ?? "") : grupoSeguinteRouba(t.slice(q + 1), valores, m[1], caminhao, marca)) && !/^\d{3,5}-\d{4}$/.test(prox); // "R 62 99999 8888": DDD e telefone
    } else {
      ok = numeroModelo(t[q], ctx);
    }
    if (ok) {
      const modelo = [...idx, ...comTraco([])];
      for (let k = p; k <= q; k += 1) if (k !== traco) modelo.push(k);
      let fim = q + 1;
      // "150 kVA": a potência faz parte do modelo (e o número sozinho não diria nada).
      if (t[q + 1] !== undefined && POTENCIA.has(chave(t[q + 1])) && !veneno(t[q + 1])) { modelo.push(q + 1); fim = q + 2; }
      return { indices: [...new Set(modelo)].sort((a, b) => a - b), fim, comNumero: true };
    }
  }
  return idx.length ? { indices: idx, fim: p, comNumero: false } : null;
}

// ---------- tipo ----------
// Frase de tipo que começa no token i: { fim (índice do último token), pesada } ou null. Pega a mais longa.
function tipoEm(t, i) {
  if (veneno(t[i])) return null;
  // Palavras (unidades) a partir do token i, cada uma com o token a que pertence.
  const unidades = [];
  for (let k = i; k < t.length && unidades.length < 5; k += 1) {
    if (veneno(t[k]) || separador(t[k]) || !nucleo(t[k])) break; // pontuação solta também encerra (e mantém o custo linear)
    for (const w of baixa(nucleo(t[k])).split("-").filter(Boolean)) unidades.push({ w, k });
  }
  if (!unidades.length) return null;
  for (const palavras of POR_INICIO.get(unidades[0].w) ?? POR_INICIO.get(singular(unidades[0].w)) ?? []) {
    if (palavras.length > unidades.length) continue;
    if (palavras.every((w, n) => unidades[n].w === w || singular(unidades[n].w) === w)) {
      const ultima = unidades[palavras.length - 1];
      // A frase tem que terminar no fim de um token ("Pá-carregadeira" é um token com duas palavras).
      if (unidades[palavras.length]?.k === ultima.k) continue;
      // "Caminhão trator" e "Cavalo mecânico" são caminhão, não máquina pesada. Plural ("Tratores Case") é cabeçalho de loja, não a máquina.
      const pesada = !/^(?:caminhao|cavalo|carreta)$/.test(palavras[0]) && (MAQUINA_PESADA.has(palavras[0]) || MAQUINA_PESADA.has(palavras[palavras.length - 1]));
      return { fim: ultima.k, pesada, plural: palavras.some((w, n) => unidades[n].w !== w) };
    }
  }
  return null;
}
// Tipo que termina até 3 palavras antes do token a (pulando palavras fora do vocabulário: "Escavadeira para terraplenagem Cat").
function tipoAntes(t, a, pulo = 3) {
  let melhor = null;
  for (let s = Math.max(0, a - 5 - pulo); s < a; s += 1) {
    const tp = tipoEm(t, s);
    if (!tp || tp.fim >= a) continue;
    let saltadas = 0;
    for (let k = tp.fim + 1; k < a; k += 1) if (!separador(t[k])) saltadas += 1;
    if (saltadas > pulo) continue;
    if (!melhor || saltadas < melhor.saltadas || (saltadas === melhor.saltadas && s < melhor.s)) melhor = { s, e: tp.fim, saltadas, pesada: tp.pesada, plural: tp.plural };
  }
  return melhor;
}

// ---------- cauda ----------
// Fim de item da cauda: fim da linha, separador ou outro item que a cauda aceita.
function ehFronteira(t, i) {
  if (i >= t.length || separador(t[i])) return true;
  if (veneno(t[i])) return false;
  const w = chave(t[i]);
  return ehAno(t[i]) || ehTracao(t[i]) || ehUnidade(t, i) || /^\d{1,4}(?:kva|cv|hp)$/i.test(nucleo(t[i])) || CAUDA.has(w) || w === "motor" || w === "ano" || w === "modelo" ||
    (w === "serie" && /^[1-9]$/.test(nucleo(t[i + 1] ?? ""))) || /^[A-Za-z]\d[xX]\d$/.test(nucleo(t[i])) || (w === "next" && chave(t[i + 1]) === "gen") || (w === "super" && /^(?:[mnlrk]|sn)$/.test(chave(t[i + 1]))) ||
    (SUF_SOLTO.has(w) && nucleo(t[i]) === t[i].replace(/[,;]+$/, ""));
}
// Depois do modelo só entram itens de vocabulário fechado; o primeiro token fora dele encerra o título.
function lerCauda(t, i) {
  const dentro = [];
  let anoJa = false;
  let pendente = null; // separador visto: só entra se o item seguinte entrar
  const aceitar = (...ix) => { if (pendente !== null) { dentro.push(pendente); pendente = null; } dentro.push(...ix); };
  const puro = (k) => /^\p{L}+[,;]?$/u.test(t[k] ?? ""); // letras soltas, sem "c/", "J.", "#Max"
  while (i < t.length) {
    const tok = t[i];
    if (veneno(tok)) break;
    const w = chave(tok);
    if (separador(tok)) { if (pendente === null) pendente = i; i += 1; continue; }
    if ((w === "ano" || w === "modelo") && i + 1 < t.length && ehAno(t[i + 1]) && !anoJa) { anoJa = true; aceitar(i + 1); i += 2; continue; }
    if (!anoJa && ehAno(tok)) { anoJa = true; aceitar(i); i += 1; continue; }
    if (ehTracao(tok)) { aceitar(i); i += 1; continue; }
    if (ehUnidade(t, i)) { aceitar(i, i + 1); i += 2; continue; } // "55 kVA"
    if (/^\d{1,4}(?:kva|cv|hp)$/i.test(nucleo(tok))) { aceitar(i); i += 1; continue; } // "55kVA"
    if (w === "motor" && marcaEm(t, i + 1) > 0) { const k = marcaEm(t, i + 1); aceitar(i, ...Array.from({ length: k }, (_, d) => i + 1 + d)); i += 1 + k; continue; }
    // Palavra descritiva: só se o que vem depois também for da cauda (ou o fim da linha).
    if (CAUDA.has(w) && puro(i) && ehFronteira(t, i + 1)) { aceitar(i); i += 1; continue; }
    // "Super M", "Next Gen": pares fechados.
    if (w === "next" && chave(t[i + 1]) === "gen" && puro(i) && puro(i + 1) && ehFronteira(t, i + 2)) { aceitar(i, i + 1); i += 2; continue; }
    if (w === "super" && puro(i) && /^(?:[mnlrk]|sn)$/.test(chave(t[i + 1])) && puro(i + 1) && ehFronteira(t, i + 2)) { aceitar(i, i + 1); i += 2; continue; }
    // "Série 2" e configuração de eixos "B6x4" (Scania).
    if (w === "serie" && puro(i) && /^[1-9]$/.test(nucleo(t[i + 1] ?? "")) && ehFronteira(t, i + 2)) { aceitar(i, i + 1); i += 2; continue; }
    if (/^[A-Za-z]\d[xX]\d$/.test(nucleo(tok)) && nucleo(tok) === tok.replace(/[,;]+$/, "")) { aceitar(i); i += 1; continue; }
    // Sufixo em palavra separada ("E", "IT", "GC", "LCB-BR", "LC-9S") e geração 1–10 depois de sufixo de duas letras ou mais.
    const composto = w.split("-");
    const geracaoSoltaOk = (p) => /^\d{1,2}[a-z]{0,2}$/.test(p) || /^[ivx]{1,4}$/.test(p);
    const sufixo = composto.length === 1 ? SUF_SOLTO.has(w) : composto.length === 2 && SUF_SOLTO.has(composto[0]) && (SUF_SOLTO.has(composto[1]) || composto[1] === "br" || geracaoSoltaOk(composto[1]));
    if (sufixo && /^\p{L}+(?:-[\p{L}\p{N}]+)?[,;]?$/u.test(tok) && (ehFronteira(t, i + 1) || (w.length > 1 && /^(?:[1-9]|10)$/.test(nucleo(t[i + 1] ?? "")) && ehFronteira(t, i + 2)))) {
      aceitar(i); i += 1;
      if (w.length > 1 && /^(?:[1-9]|10)$/.test(nucleo(t[i] ?? ""))) { aceitar(i); i += 1; } // "LCB-BR 10"
      continue;
    }
    break;
  }
  return dentro;
}

// ---------- título ----------
// valores: números em reais citados no anúncio (preço, entrada, parcela), para um número de modelo nunca ser igual a um deles.
export function analisarLinha(linha, opcoes) {
  if (typeof linha !== "string") return { trecho: "", comModelo: false };
  const t = tokens(linha);
  if (t.length < 2) return { trecho: "", comModelo: false };
  const valores = opcoes && typeof opcoes === "object" ? opcoes.valores : [];
  const vals = (Array.isArray(valores) ? valores : []).filter((v) => Number.isFinite(v));

  // Marcas (cada uma com o tamanho). Duas marcas coladas ("Cat Ford 320D", "Ford Cat") são ambíguas: nenhuma ancora.
  const marcas = [];
  for (let i = 0; i < t.length; i += 1) {
    const k = marcaEm(t, i);
    if (k <= 0) continue;
    // Fabricante de motor logo depois de outra marca ("Gerador Stemac MWM 100 kVA") é o motor, não uma segunda marca.
    const ant = marcas[marcas.length - 1];
    if (ant && ant.i + ant.k === i && SO_MOTOR.has(chaveMarca(t, i)) && !SO_MOTOR.has(chaveMarca(t, ant.i))) continue;
    if (ant && ant.i + ant.k === i && SIGLA_DE[chaveMarca(t, i)] === chaveMarca(t, ant.i)) continue; // "Massey Ferguson MF 275"
    marcas.push({ i, k });
  }
  // Duas marcas coladas ou separadas só por um sinal ("Cat - Ford 320D", "Cat , Mack 320D") são ambíguas: sobrenome também é marca.
  const ambiguas = new Set();
  for (let n = 0; n + 1 < marcas.length; n += 1) {
    const fim = marcas[n].i + marcas[n].k;
    if (fim === marcas[n + 1].i || (fim + 1 === marcas[n + 1].i && separador(t[fim]))) { ambiguas.add(marcas[n].i); ambiguas.add(marcas[n + 1].i); }
  }

  const ancoras = [];
  for (const { i, k } of marcas) {
    if (ambiguas.has(i)) continue;
    const mc = chaveMarca(t, i);
    if (chave(t[i - 1]) === "motor") continue; // "motor MWM" é cauda
    const marcaIdx = Array.from({ length: k }, (_, d) => i + d);
    const caminhao = COM_CAMINHAO.has(mc);
    const tipo = tipoAntes(t, i);
    const tipoOk = tipo && !(tipo.pesada && SO_CAMINHAO.has(mc)); // "Escavadeira do Hino" não ancora em Hino
    // "Cat: 250", "Cat, 250": pontuação colada na marca corta a ligação com o que vem depois.
    let modelo = /[:;,)]$/.test(t[i + k - 1]) ? null : lerModelo(t, i + k, mc, vals, caminhao);
    if (SO_MOTOR.has(mc)) { // MWM/Cummins só ancoram colados a "150 kVA" com o tipo ao lado
      modelo = tipoOk && tipo.saltadas === 0 && ehUnidade(t, i + k) ? { indices: [i + k, i + k + 1], fim: i + k + 2, comNumero: true } : null;
      if (!modelo) continue;
    }
    // "Escavadeira 320D Cat", "Trator D6T Cat": modelo forte (letras e algarismos) logo ANTES da marca.
    if ((!modelo || !modelo.comNumero) && i > 0 && !SO_MOTOR.has(mc)) {
      const pm = i - 1;
      const forte = nucleo(t[pm]);
      const ctxAntes = { marca: mc, valores: vals, caminhao, proximo: t[pm + 1], seguinte: t[pm + 2], resto: t.slice(pm + 1) };
      if (!separador(t[pm]) && /[A-Za-z]/.test(forte) && /\d/.test(forte) && !veneno(t[pm]) && numeroModelo(t[pm], ctxAntes)) {
        const tipoM = tipoAntes(t, pm);
        const tipoMOk = tipoM && !(tipoM.pesada && SO_CAMINHAO.has(mc));
        modelo = { indices: [pm], fim: i + k, comNumero: true };
        ancoras.push({ marcaIdx, modelo, tipo: tipoMOk ? tipoM : null, i });
        continue;
      }
    }
    if (SIGLAS.has(mc) && !(modelo && modelo.comNumero)) continue; // "JD Tratores" não é título
    if (modelo && (modelo.comNumero || (tipoOk && tipo.saltadas === 0))) ancoras.push({ marcaIdx, modelo, tipo: tipoOk ? tipo : null, i });
    else if (tipoOk && tipo.saltadas === 0) ancoras.push({ marcaIdx, modelo: { indices: [], fim: i + k, comNumero: false }, tipo, i });
  }
  const fortes = (a) => a.modelo.comNumero && (a.tipo || modeloForte(t[a.modelo.indices[a.modelo.indices.length - 1]]));
  // Sem modelo, só vale tipo no singular: "Tratores Case Center" é nome de loja, "Escavadeira Cat" é a máquina.
  let escolhida = ancoras.find((a) => a.tipo && a.modelo.comNumero) ?? ancoras.find(fortes) ?? ancoras.find((a) => a.tipo && !a.tipo.plural && !a.modelo.comNumero);

  // Sem marca: tipo + "55 kVA" ou tipo + modelo com prefixo de letras ("Escavadeira PC200", "Trator de esteira D6").
  if (!escolhida) {
    for (let s = 0; s < t.length && !escolhida; s += 1) {
      const tp = tipoEm(t, s);
      if (!tp) continue;
      const j = tp.fim + 1;
      if (j >= t.length) continue;
      if (ehUnidade(t, j)) { escolhida = { marcaIdx: [], modelo: { indices: [j, j + 1], fim: j + 2, comNumero: true }, tipo: { s, e: tp.fim } }; continue; }
      const m = lerModelo(t, j, "", vals, false);
      const ult = m && nucleo(t[m.indices[m.indices.length - 1]]);
      if (m && m.comNumero && /^[A-Za-z]{1,4}\s?\d|^[A-Za-z]{1,4}\d/.test([t[m.indices[0]], t[m.indices[m.indices.length - 1]]].join(" ").trim()) && ult && !/^\d+$/.test(ult)) {
        escolhida = { marcaIdx: [], modelo: m, tipo: { s, e: tp.fim } };
      }
    }
  }
  if (!escolhida) return { trecho: "", comModelo: false };

  // Monta: tipo + marca + modelo + cauda.
  const manter = [];
  if (escolhida.tipo) for (let k = escolhida.tipo.s; k <= escolhida.tipo.e; k += 1) manter.push(k);
  manter.push(...escolhida.marcaIdx, ...escolhida.modelo.indices);
  if (escolhida.modelo.comNumero) {
    const fimModelo = Math.max(...escolhida.modelo.indices, ...escolhida.marcaIdx) + 1;
    manter.push(...lerCauda(t, fimModelo));
  }
  const ordenado = [...new Set(manter)].sort((a, b) => a - b);
  let saida = "";
  for (let n = 0; n < ordenado.length; n += 1) {
    const k = ordenado[n];
    const palavra = separador(t[k]) ? t[k] : nucleo(t[k]);
    if (!palavra) continue;
    // Só fica um separador entre dois itens mantidos que estavam colados na linha.
    if (separador(t[k]) && (n === ordenado.length - 1 || ordenado[n - 1] !== k - 1 || ordenado[n + 1] !== k + 1)) continue;
    saida += (saida ? " " : "") + palavra;
  }
  saida = saida.replace(/^[\s:;,.|•·+/-]+/, "").replace(/[\s:;,.|•·+/(-]+$/, "").replace(/\s{2,}/g, " ").trim();
  if (saida.split(" ").length < 2 && !/\d/.test(saida)) return { trecho: "", comModelo: false };
  return { trecho: saida, comModelo: escolhida.modelo.comNumero };
}
export const trechoDaMaquina = (linha, opcoes) => analisarLinha(linha, opcoes).trecho;

// A linha inteira é só um tipo ("PÁ CARREGADEIRA", "Escavadeira hidráulica")? Serve para juntar com a linha do modelo.
export function soTipo(linha) {
  if (typeof linha !== "string") return "";
  const t = tokens(linha).filter((x) => !separador(x));
  if (!t.length) return "";
  const tp = tipoEm(t, 0);
  return tp && tp.fim === t.length - 1 ? t.map(nucleo).join(" ") : "";
}
// O texto já traz uma frase de tipo?
export function temTipo(texto) {
  if (typeof texto !== "string") return false;
  const t = tokens(texto);
  for (let i = 0; i < t.length; i += 1) if (tipoEm(t, i)) return true;
  return false;
}

export const TITULO_PROVISORIO = "Máquina (título a confirmar)"; // ficha sem título legível: o ADM não deixa publicar assim

// ---------- título já pronto (digitado no ADM, vindo da API do Radar ou gravado antes) ----------
// Só espaço e pontuação ASCII (e os separadores • ·) são ignorados na comparação: qualquer letra, algarismo ou símbolo
// de outro alfabeto (cirílico, CJK, algarismos largos/árabes) conta como diferença e reprova o título.
const comparavel = (s) => baixa(s).replace(/[\s\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e\u2022\u00b7]+/g, " ").trim();
// O título reduzido ao que a gramática aceita ("" se não sobra nada que seja máquina).
// `opcoes.valores` (preços que chegaram junto do título, em reais) impede que um número igual a eles vire modelo.
export const tituloLimpo = (titulo, opcoes) => (typeof titulo === "string" ? analisarLinha(titulo.slice(0, 200), opcoes).trecho : "");
// O título inteiro já é só a máquina? (vale para o que vai ao site, ao GitHub e à arte)
export function tituloEhLimpo(titulo, opcoes) {
  const c = tituloLimpo(titulo, opcoes);
  return c !== "" && comparavel(c) === comparavel(titulo);
}

// "Escavadeira Cat 320D 2018" + ano "2018" não repete o ano; compara pelos anos de 4 algarismos ("2018/2019" já no título não repete).
export function tituloComAno(titulo, ano) {
  if (!ano) return titulo;
  const anos = String(ano).match(/\d{4}/g) || [];
  const jaTem = anos.length ? anos.some((a) => new RegExp(`(?<!\\d)${a}(?!\\d)`).test(titulo))
    : new RegExp(`(?<!\\d)${String(ano).replace(/\W/g, "")}(?!\\d)`).test(titulo);
  return jaTem ? titulo : `${titulo} ${ano}`;
}

// ---------- ano e horas que vão ao site, ao GitHub e à arte ----------
// Texto livre de ano/horas era um canal aberto (telefone, nome, preço). Só o formato de ano e o de medição passam; o resto vira "".
// Ano: "2018", "2012/2013", "2012/13". Aceita número.
export function anoPublico(v) {
  const s = typeof v === "number" ? String(v) : typeof v === "string" ? v.trim() : "";
  return /^[\d/-]+$/.test(s) && ehAno(s) ? s : "";
}
// Horas ou km: "3.500 h", "7500", "120.000 km", "800 horas". No máximo 1.500.000 e sem texto além da unidade.
export function horasPublicas(v) {
  const s = typeof v === "number" ? String(v) : typeof v === "string" ? v.trim() : "";
  const m = s.match(/^(\d{1,3}(?:\.\d{3}){0,2}|\d{1,7})(?: ?(?:h|hs|hr|hrs|hora|horas|km))?$/i);
  return m && Number(m[1].replace(/\./g, "")) <= 1_500_000 ? s : "";
}
