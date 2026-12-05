// WhatsApp do Radar pela API oficial da Meta (Cloud API), direto no servidor — sem iZap.
//
// Fluxo (docs/WHATSAPP-RADAR.md):
//  1. O aprovador (Júnior, número configurado no ADM) encaminha anúncios para o número da empresa.
//  2. A Meta entrega cada mensagem em POST /adm/entrada/whatsapp (assinada com o App Secret).
//  3. Mensagens seguidas do aprovador (texto + fotos) viram UMA oferta no Radar ("Aguardando você").
//  4. Se a oferta passa nas regras (preço, cidade/UF, foto, 15% abaixo das parecidas), o servidor manda
//     a foto + o código RADAR-AAMMDD-NN para o aprovador. Senão, avisa o motivo; a oferta fica no ADM.
//  5. "SIM RADAR-…" vindo do aprovador publica no site; "NÃO RADAR-…" descarta.
//
// Regras fixas: só o aprovador é atendido; mensagens de clientes são ignoradas e não são guardadas;
// nada é publicado sem o SIM com o código exato; fonte, link e preço de origem nunca vão para o site.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { ler, atualizar } from "./dados.js";
import { anuncioAprovado, avaliar, localValido, precoEmReais, formatarReais } from "./radar.js";
import { cidadeConhecida, nomeDeMunicipio } from "./municipios.js";
import { tipoDe } from "./encontros.js";
import { analisarLinha, marcasDoTrecho, soTipo, temTipo, tituloComAno, tituloEhLimpo, TITULO_PROVISORIO } from "./titulo-publico.js";
import { descontoPct, classificar } from "./radar-entrada.js";

const API = () => (process.env.WHATSAPP_API_BASE || "https://graph.facebook.com").replace(/\/$/, "");
const JUNTAR_MS = () => Number(process.env.WHATSAPP_JUNTAR_MS || 90_000); // espera fotos e texto do mesmo anúncio
const LIMITE_CORPO = 1024 * 1024;
const LIMITE_FOTO = 4 * 1024 * 1024;
const VISTOS_MAX = 2000;
export const CODIGO_RE = /^RADAR-\d{6}-\d{2}$/;
const so = (v) => String(v ?? "").replace(/\D/g, "");

// ---------- Configuração (guardada em config.json, 0600; segredos nunca voltam para o navegador) ----------
export function configWhatsapp(cfg) {
  const w = cfg?.whatsapp || {};
  return {
    phoneNumberId: so(w.phoneNumberId), token: w.token || "", appSecret: w.appSecret || "",
    verifyToken: w.verifyToken || "", aprovador: so(w.aprovador), versao: /^v\d{1,2}\.\d$/.test(w.versao || "") ? w.versao : "v23.0",
  };
}
export function statusPublico(cfg, estado = {}) {
  const w = configWhatsapp(cfg);
  return {
    phoneNumberId: w.phoneNumberId, aprovadorFinal: w.aprovador ? w.aprovador.slice(-4) : "", versao: w.versao,
    tokenSalvo: Boolean(w.token), appSecretSalvo: Boolean(w.appSecret), verifyToken: w.verifyToken,
    pronto: Boolean(w.phoneNumberId && w.token && w.appSecret && w.verifyToken && w.aprovador),
    ultimoRecebido: estado.ultimoRecebido || null, ultimoEnvio: estado.ultimoEnvio || null, ultimoErro: estado.ultimoErro || null,
  };
}
// Aplica o que veio do ADM. Campo secreto vazio = manter o que já estava.
export function aplicarConfig(atual, e) {
  const w = { ...(atual.whatsapp || {}) };
  if ("phoneNumberId" in e) { const v = so(e.phoneNumberId); if (v && v.length < 6) throw erro(400, "ID do número inválido."); w.phoneNumberId = v || undefined; }
  if ("aprovador" in e) {
    const v = so(e.aprovador);
    if (v && (v.length < 12 || v.length > 13 || !v.startsWith("55"))) throw erro(400, "Aprovador: use o número com 55 e DDD, ex.: 55 62 9xxxx-xxxx.");
    w.aprovador = v || undefined;
  }
  if ("versao" in e && e.versao) { if (!/^v\d{1,2}\.\d$/.test(e.versao)) throw erro(400, "Versão da API inválida (ex.: v23.0)."); w.versao = e.versao; }
  if (typeof e.token === "string" && e.token.trim()) { if (e.token.trim().length < 20) throw erro(400, "Token curto demais."); w.token = e.token.trim(); }
  if (typeof e.appSecret === "string" && e.appSecret.trim()) { if (!/^[a-f0-9]{32}$/i.test(e.appSecret.trim())) throw erro(400, "App Secret tem 32 letras/números (a-f, 0-9)."); w.appSecret = e.appSecret.trim(); }
  if (e.gerarVerifyToken || !w.verifyToken) w.verifyToken = randomBytes(18).toString("base64url");
  if (e.desligar) { delete w.token; delete w.appSecret; }
  atual.whatsapp = w;
}
function erro(status, msg) { return Object.assign(new Error(msg), { status }); }

// ---------- Chamadas à Graph API ----------
async function graph(w, caminho, opcoes = {}) {
  const r = await fetch(`${API()}/${w.versao}/${caminho}`, {
    ...opcoes, signal: AbortSignal.timeout(20_000),
    headers: { Authorization: `Bearer ${w.token}`, ...(opcoes.headers || {}) },
  });
  const corpo = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`WhatsApp respondeu ${r.status}: ${corpo?.error?.message || "erro"}`.slice(0, 300));
  return corpo;
}
export async function enviarTexto(w, para, texto) {
  return graph(w, `${w.phoneNumberId}/messages`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: so(para), type: "text", text: { body: String(texto).slice(0, 4000), preview_url: false } }),
  });
}
async function enviarFoto(w, para, jpeg, legenda) {
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", "image/jpeg");
  form.append("file", new Blob([jpeg], { type: "image/jpeg" }), "radar.jpg");
  const { id } = await graph(w, `${w.phoneNumberId}/media`, { method: "POST", body: form });
  return graph(w, `${w.phoneNumberId}/messages`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: so(para), type: "image", image: { id, caption: String(legenda).slice(0, 1024) } }),
  });
}
// Baixa a foto que chegou: a Graph devolve um link temporário que só abre com o token.
const HOSTS_MIDIA = /(^|\.)(fbsbx\.com|facebook\.com|fbcdn\.net|whatsapp\.net)$/;
async function baixarMidia(w, mediaId) {
  if (!/^\d{5,30}$/.test(String(mediaId))) throw new Error("mídia inválida");
  const info = await graph(w, String(mediaId));
  const u = new URL(info.url);
  const permitido = HOSTS_MIDIA.test(u.hostname) || (process.env.WHATSAPP_API_BASE && u.origin === new URL(API()).origin);
  // O token nunca vai por http; a única exceção é o servidor falso da Meta dos testes, em 127.0.0.1.
  const testeLocal = process.env.WHATSAPP_API_BASE && u.origin === new URL(API()).origin && /^(127\.0\.0\.1|localhost)$/.test(u.hostname);
  if (u.protocol !== "https:" && !testeLocal) throw new Error("link de mídia inválido");
  if (!permitido) throw new Error("link de mídia fora da Meta");
  const r = await fetch(u, { headers: { Authorization: `Bearer ${w.token}` }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`mídia respondeu ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > LIMITE_FOTO) throw new Error("foto grande demais");
  return buf;
}

// ---------- Leitura do anúncio (texto livre do WhatsApp) ----------
// Telefone em qualquer formato: "+55 62 99999 8888", "(62) 99999-8888", "62999998888", "9 9999 8888", "62 98123 - 4567".
const SEP = String.raw`[\s.\-·•]`;
const TELEFONE_FONTE = String.raw`(?:\+?55${SEP}*)?\(?\b\d{2}\)?${SEP}{0,3}9?${SEP}{0,3}\d{4}${SEP}{0,3}\d{4}\b`;
const TELEFONE = new RegExp(TELEFONE_FONTE);
const TELEFONE_G = new RegExp(TELEFONE_FONTE, "g");
// Travessões viram hífen; marcas de formatação e emojis viram espaço ("320D_Edu" não vira "320DEdu").
// Emoji de pessoa/telefone/mensagem marca contato: vira a palavra "contato" no lugar, e a linha é cortada dali ("Cat 320D 📞 Carlos").
const EMOJI_CONTATO = /[\u{1F464}\u{1F465}\u{1F9D1}\u{1F468}\u{1F469}\u{1F64B}\u{1F4DE}\u{260E}\u{1F4F1}\u{1F4F2}\u{1F4AC}\u{2709}\u{1F4E7}]\uFE0F?/gu;
const basica = (l) => l.replace(/[–—−]/g, "-").replace(/[*_~`]/g, " ").replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}‍]/gu, " ").replace(/\s{2,}/g, " ").trim();
// Emoji de contato logo no INÍCIO da linha, com ou sem enfeite antes/depois ("🔥📞", "*📞*", "👨‍🌾", "📞 ⭐", "📞 -", marca invisível do
// WhatsApp): se o que vem depois já começa pela máquina COM modelo ("💬 ESCAVADEIRA CAT 320D"), é enfeite de anúncio e a linha segue;
// se começa por nome ("👤 Carlos Machado - MG"), por nome de loja ("👤 Trator Valtra Peças") ou por troca/compra, é contato.
// Emoji de contato que aparece depois, no meio da linha, continua virando "contato" e corta dali.
const DECORACAO = String.raw`(?:[\s\u{200B}\u{200C}\u{200E}\u{200F}\u{2060}\u{FEFF}*_~>•·.#\u{2013}\u{2014}-]|\p{Extended_Pictographic}\u{FE0F}?(?:\u{200D}\p{Extended_Pictographic}\u{FE0F}?)*|\p{Emoji_Modifier})`;
const EMOJI_INICIO = new RegExp(String.raw`^(?:${DECORACAO})*?(?:${EMOJI_CONTATO.source})(?:\u{200D}\p{Extended_Pictographic}\u{FE0F}?|\p{Emoji_Modifier})*(?:${DECORACAO}|:)*`, "u");
const primeiraPalavra = (s) => s.split(/\s+/)[0].toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
const SO_RUIDO_NO_INICIO = /^(?:vendo|vende-se|vende|oportunidade|repasse|promo[çc][ãa]o|aten[çc][ãa]o)[!.:,-]*\s+(?:(?:uma?|essa|esta)\s+)?/i;
// Nome de loja ou de revenda: depois do emoji de pessoa/telefone não é a máquina à venda.
const NOME_DE_NEGOCIO = /^(?:pe[çc]as|m[áa]quinas|loca[çc][õo]es|locadora|equipamentos|com[ée]rcio|servi[çc]os|ltda|eireli|implementos|autope[çc]as|ve[íi]culos|multimarcas|distribuidora|transportes?|transportadora|terraplenagem|revenda|concession[áa]ria|oficina|tratores|escavadeiras|retroescavadeiras|carregadeiras|caminh[õo]es)$/i;
// O trecho é seguido de nome de revenda? "Volvo F7 - Peças e Serviços", "👤 Case 580 Agro Peças e Serviços", "New Holland T7 Tratores".
// Palavras separadas por espaço, barra, hífen, travessão, | e & ("Cat-320D", "New Holland/TL75"). Olha as 3 palavras depois do trecho: a primeira
// palavra de negócio só denuncia loja se vier seguida de fim de linha, "ltda/eireli/me", outra palavra de negócio ou "e/de + palavra de negócio"
// ("Peças e Serviços"); "peças novas", "serviços em dia", "transporte não incluso", "Máquinas Agrícolas" são descrição da máquina. Trecho que
// não aparece no texto (reescrito pela gramática) não prova nada: vale o título.
const normaliza = (x) => x.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
const ehLoja = (w) => NOME_DE_NEGOCIO.test(String(w ?? "").replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, ""));
const palavras = (x) => x.split(/[\s/\-–—|&]+/).filter(Boolean);
const RAZAO_SOCIAL = /^(?:ltda|eireli|me|epp|sa|s\/a)$/i;
const LIGACAO_DE_LOJA = /^(?:e|de|do|da|dos|das)$/i;
const PREPOSICAO = /^(?:ex|com|sem|de|do|da|dos|das|em|por|para|e|ou|na|nas|no|nos|tem|bom|boa|boas|bons|novas?|novos?|originais?)$/i;
const DESCRITOR_DE_MAQUINA = /^(?:agr[íi]colas?|pesad[ao]s?|usad[ao]s?|seminov[ao]s?|nov[ao]s?|revisad[ao]s?|rurais|florestais|leves?|importad[ao]s?|originais|conservad[ao]s?|[óo]tim[ao]s?|boas?|bons?)$/i;
function lojaLogoDepois(texto, trecho, largo = false) {
  const t = palavras(texto), u = palavras(trecho);
  if (!u.length) return false;
  const ultimo = normaliza(u[u.length - 1]);
  const i = t.findIndex((x, k) => k >= u.length - 1 && normaliza(x) === ultimo);
  if (i < 0) return false;
  const resto = t.slice(i + 1, i + 5);
  const j = resto.findIndex((x, k) => k < (largo ? 3 : 1) && ehLoja(x));
  if (j < 0 || (j > 0 && PREPOSICAO.test(resto[j - 1]))) return false;
  if (resto.length > j + 1 && resto.slice(j + 1).every((w) => DESCRITOR_DE_MAQUINA.test(w.replace(/[^\p{L}]/gu, "")))) return false; // "Máquinas agrícolas", "Tratores usados": descrição
  if (largo && resto.length - (j + 1) <= 2 && !resto.slice(j + 1).some((w) => PREPOSICAO.test(w))) return true; // linha de emoji de contato: "👤 Case 580 Peças Goiás"; "peças novas" é descrição
  const a = resto[j + 1], b = resto[j + 2];
  return a === undefined || RAZAO_SOCIAL.test(a) || ehLoja(a) || (LIGACAO_DE_LOJA.test(a) && (b === undefined || ehLoja(b))) || RAZAO_SOCIAL.test(b ?? "");
}
// "Vendo ou troco Escavadeira Cat 320D" no começo da linha é slogan: o marcador sai e a linha segue como "Vendo Escavadeira Cat 320D".
// Com objeto de troca (logo depois: "troco por/em/com…", ou adiante: "… por caminhão Mercedes", "… pela Hilux") a linha fica como está e a troca corta.
const SLOGAN_VENDO_OU_TROCO = /^((?:[^\p{L}\d]*(?:\d{1,2}[.)]|\p{L}+(?:\s+\p{L}+){0,3}\s*[!.:\u{2013}\u{2014}-]+|(?:aten[çc][ãa]o|oportunidade(?:\s+[úu]nica)?|urgente|promo[çc][ãa]o|repasse|aproveite|imperd[íi]vel|novidade|destaque|(?:bom\s+dia|boa\s+tarde|boa\s+noite)(?:\s+(?:a\s+todos|a\s+todas|pessoal|galera|amigos|gente|turma|senhores|meus\s+amigos))?)(?![\p{L}\d]))){0,3}[^\p{L}\d]*)(vendo|vende-se|vendemos)\s+ou\s+troc(?:o|amos|a)(?:-se)?(?![\p{L}\d])[\s,:;.\u{2013}\u{2014}-]*/iu; // aceita "Bom dia!", "OPORTUNIDADE!", "REPASSE -", "1)" antes
const SLOGAN_NO_MEIO = /([|•·,;]\s*|\s[\u{2013}\u{2014}-]\s+)(?:vendo|vende-se|vendemos)\s+ou\s+troc(?:o|amos|a)(?:-se)?(?![\p{L}\d])[\s,:;.\u{2013}\u{2014}-]*/iu; // "Cat 320D 2018 - vendo ou troco - 4.500 horas"
const TROCA_LOGO_DEPOIS = /^(?:(?:por|pra|para|pel[ao]s?|em|com|na|no|nesta|nessa|num|numa|nuns|numas)(?![\p{L}\d])|p\/)/iu;
const barraComObjeto = (resto) => P_BARRA_APOS_PIPE.test(resto) && !sloganBenigno(resto); // "| p/ trator" é objeto; "p/ urgência", "por pix" e outros motivos do slogan não
const semSloganDeTroca = (l) => {
  const m = SLOGAN_VENDO_OU_TROCO.exec(l);
  if (m) {
    const resto = l.slice(m[0].length);
    return TROCA_LOGO_DEPOIS.test(resto) || TROCA_ADIANTE.test(resto) || PEGO_NO_INICIO.test(resto) || barraComObjeto(resto) ? l : /-se$/i.test(m[2]) ? (/[\p{L}\d]/u.test(resto) ? `${m[1]}${m[2]}${(sep => /[\u{2013}\u{2014}-]/u.test(sep) ? " - " : /,/.test(sep) ? ", " : /^[|•·]/u.test(resto) ? " " : " - ")(m[0].replace(/^[^]*?troc(?:o|amos|a)-se/iu, ""))}${resto}` : m[1]) : `${m[1]}${m[2]}${/^(?:entrada|condi[çc](?:[õo]es|[ãa]o))\s*:/iu.test(resto) ? "." : /^[\p{L}\d]/u.test(resto) ? (sep => /[\u{2013}\u{2014}-]/u.test(sep) ? " -" : /,/.test(sep) ? "," : "")(m[0].replace(/^[^]*?troc(?:o|amos|a)/iu, "")) : ""} ${resto}`; // "Vende-se ou troca-se" sozinho na linha some (não pode virar a cidade "Vende", UF SE); com cidade ou título depois ("Vende-se ou troca-se - Rio Verde - GO") a linha segue como "Vende-se - …" com o mesmo separador
  }
  const meio = SLOGAN_NO_MEIO.exec(l);
  if (!meio) return l;
  const resto = l.slice(meio.index + meio[0].length);
  return TROCA_LOGO_DEPOIS.test(resto) || TROCA_ADIANTE.test(resto) || PEGO_NO_INICIO.test(resto) || barraComObjeto(resto) ? l : `${l.slice(0, meio.index)}${meio[1]}${resto}`;
};
const contatoNoMeio = (l) => l.replace(EMOJI_CONTATO, " contato ").replace(/(?:\bcontato\s+){2,}/gi, "contato ");
function limparLinha(l) {
  const ini = l.match(EMOJI_INICIO);
  if (ini) {
    const resto = basica(contatoNoMeio(l.slice(ini[0].length)));
    const semRuido = resto.replace(SO_RUIDO_NO_INICIO, "");
    const a = semRuido && !TROCA_DA_MAQUINA.test(semRuido) ? analisarLinha(semRuido) : null;
    // A palavra logo depois do trecho não pode ser nome de loja ("👤 Volvo F7 Peças"); "com peças novas" mais adiante não conta.
    if (a?.comModelo && a.trecho && primeiraPalavra(a.trecho) === primeiraPalavra(semRuido) && !lojaLogoDepois(semRuido, a.trecho, true)) return semSloganDeTroca(resto);
  }
  return semSloganDeTroca(basica(contatoNoMeio(l)));
}
// Linha de contato: telefone (com ou sem DDD), @, "falar com", "vendedor"… Nunca vira título, ano, horas nem cidade.
const ROTULO_CONTATO = /(vendedor|contato|falar com|tratar|respons[áa]vel|propriet[áa]rio|whats|zap|\btel\b|telefone|ligue|ligar|@)/i;
const FONE_HIFEN = /(?<![\d/])(?!(?:19|20)\d{2}-(?:19|20)\d{2}(?!\d))\d{4,5}-\d{4}(?!\d)/;
const DDD = /\(\d{2}\)/;
const CONTATO = new RegExp(`${ROTULO_CONTATO.source}|${DDD.source}|${FONE_HIFEN.source}`, "i");
// Troca, compra e condição de pagamento: o que vem depois não descreve a máquina à venda ("Vendo ou troco por Cat 320D").
// Corta em qualquer ponto da linha, sem exceção. A única exceção é o cabeçalho de loja NO COMEÇO da linha, com dois pontos
// ("Aceita financiamento: ESCAVADEIRA CAT 320D 2018"), tratado no laço do título e só quando o resto não fala de troca, contato nem lista.
const SUBSTANTIVO_DE_TROCA = String.raw`(?:carr[oa]s?|motos?|caminh\p{L}*|trator(?:es)?|escavadeiras?|retro[\p{L}-]*|(?:p[áa]s?\s+)?carregadeiras?|empilhadeiras?|m[áa]quinas?|ve[íi]culos?|im[óo]ve(?:l|is)|terrenos?|casas?|gado|patrol(?:as?)?|esteiras?(?!\s+(?:nov[ao]s?|reservas?|extras?|sobressalentes?|de\s+(?:borracha|a[çc]o))(?![\p{L}\d]))|carretas?|bitrem|bitrens|rodotrem|rodotrens|cavalos?(?:\s+mec[âa]nic\p{L}*)?|[ôo]nibus|vans?|kombis?|lotes?(?!\s+de\s+(?:pe[çc]as?|pneus?|ferramentas?|acess[óo]rios?|filtros?|[óo]leo|brindes?|mangueiras?|correntes?|dentes?|parafusos?|rolamentos?)(?![\p{L}\d]))|apartamentos?|fazendas?|s[íi]tios?|ch[áa]caras?|dumpers?|rolos?|geradores?|gerador|scanias?|ivecos?|dafs?|mercedes|kenworths?|pulverizador(?:es)?|plantadeiras?|colheitadeiras?|motoniveladoras?|compactador(?:es)?|guinchos?|munck|betoneiras?|compressor(?:es)?|reboques?|mini-?\p{L}+|lanchas?|barcos?|jet\s?skis?|quadriciclos?|hilux|s-?10|ranger|strada|saveiro|l200|amarok|toro|caminhonetes?|picapes?|pick-?ups?|fiat|ford|chevrolet|volkswagen|vw|toyota|honda|nissan|hyundai|renault|mitsubishi|kobelcos?|cases?|cat|valtras?|masseys?|john|new|jcbs?|volvos?|komatsus?|hitachis?|bell|corolla|civic|gol|uno|palio|p[áa]lio|corsa|celta|biz|fusca|fiorino|kadett|monza|opala|belina|[ôo]nix|prisma|sandero|logan|etios|fiesta|polo|kicks|mf|ferguson|valmet|bm|ls|yanmar|bobcat|stara|jacto|mahindra|agrale)(?![\p{L}\d])`; // substantivo de veículo, máquina, imóvel ou marca que, depois de "dou"/"pego", é objeto de troca
const OBJETO_APOS_DOU = String.raw`(?:(?:(?:um|uma|uns|umas|dois|duas|tr[êe]s|quatro|cinco|seis|\d{1,2}|mais|outr[oa]s?|velh[oa]s?|o|a|os|as|meu|minha|meus|minhas|seu|sua|seus|suas)\s+){0,3}${SUBSTANTIVO_DE_TROCA}|(?:um|uma|o|a|meu|minha|seu|sua)\s+(?!nr[\s-]?\d)(?:\d{3}[a-z]{1,2}|\d[a-z]{2}|[a-z]{1,3}\d{1,4}[a-z]{0,2}|(?!(?:km|nr|nf|ip|hp|cv|kg)[\s-])[a-z]{2}[\s-]\d{2,4}[a-z]?)(?![\p{L}\d])|(?!nr\d)[a-z]{1,3}\d{1,4}[a-z]{0,2}(?![\p{L}\d]))`; // "Dou Hilux", "Pago com Hilux": o verbo só é marcador de troca quando o que vem depois é veículo ou máquina
const BENIGNO_APOS_DOU = String.raw`(?:(?:(?:um|uma|uns|umas|o|a|os|as|mais|toda|todo|todos|todas|total|plen[oa]|ampl[oa]|baita|maiores|melhores|menores|certo|certa|meu|minha|meus|minhas|dois|duas|tr[êe]s|\d{1,2}|boa|bom|boas|bons|[óo]tim[oa]s?|excelentes?|melhor|maior|m[áa]xim[oa]|especial|especiais|extra)\s+){0,3}(?:garantias?|descontos?|descontinho|descont[ãa]o|brindes?|b[ôo]nus|cortesia|presente|notas?|nfe?|frete|prazo|prefer[êe]ncia|prioridade|apoio|suporte|assist[êe]ncia|treinamento|revis[ãa]o|laudos?|fotos?|v[íi]deos?|informa[çc][õo]es|detalhes|visita|test[- ]?drive|testes?|demonstra[çc][ãa]o|ajuda|for[çc]a|condi[çc](?:[ãa]o|[õo]es)|facilidades?|financiamento|parcelamento|contato|whats\p{L}*|zap|telefone|n[úu]mero|palavra|retorno|resposta|respostas|chance|jeito|m[ãa]o|certid[ãa]o|documenta[çc][ãa]o|documentos?|recibos?|manuais?|manual|chaves?|certificados?|comprovantes?|or[çc]amentos?|propostas?|op[çc][ãa]o|op[çc][õo]es|pre[çc]o|abatimentos?|vantagens?|benef[íi]cios?|orienta[çc][ãa]o|orienta[çc][õo]es|aten[çc][ãa]o|atendimento|anos?|m[êe]s|meses|dias?|semanas?|parcelas?|vezes|pe[çc]as|ferramentas|acess[óo]rios|pneus|filtros|[óo]leo|mangueiras|(?:nr|nf|iso|ip)[\s-]?\d+)(?![\p{L}\d])|\d+(?:[.,]\d+)?\s*(?:%|x|vezes|meses|m[êe]s|anos?|dias?|semanas?|parcelas?)(?![\p{L}\d])|(?:(?:um|uma|uns|umas|dois|duas|\d{1,2})\s+)?(?:esteiras?|sapatas?|pneus?|rodas?|motor(?:es)?|baterias?|filtros?|cilindros?|ca[çc]ambas?|conchas?|l[âa]minas?|martelos?|rompedores?|garfos?|implementos?|bicos?|pinos?|buchas?|dentes?|correntes?|mangueiras?|cabos?)\s+(?:nov[ao]s?|reservas?|extras?|sobressalentes?|de\s+(?:borracha|a[çc]o|brinde))(?![\p{L}\d])|(?:(?:um|uma)\s+)?(?:lote|kit|jogo|par|conjunto)s?\s+de\s+(?:pe[çc]as?|pneus?|ferramentas?|acess[óo]rios?|filtros?|[óo]leo|brindes?|mangueiras?|correntes?|dentes?|parafusos?|rolamentos?|esteiras?|sapatas?|chaves?|baterias?)(?![\p{L}\d])|(?:de|como)\s+(?:brinde|b[ôo]nus|presente|cortesia)(?![\p{L}\d])(?=(?:(?!\s[\u{2013}\u{2014}-]\s)[^\d,;|•·\n.!?])*(?:[,;|•·\n.!?]|\s[\u{2013}\u{2014}-]\s|$))|(?:(?:mais|at[ée]|uns|cerca\s+de)\s+)?(?:r\$\s*)?\d[\d.,]*\s*(?:mil|k|reais|real|%|por\s+cento)?\s+(?:de|em|no|na)\s+(?:desconto|brinde|b[ôo]nus|abatimento|cortesia|garantia|presente)(?![\p{L}\d])|[^,;|•·\n.!?\d]{0,40}?\s(?:de|como)\s+(?:brinde|b[ôo]nus|cortesia|presente|garantia|desconto)(?![\p{L}\d])(?=(?:(?!\s[\u{2013}\u{2014}-]\s)[^\d,;|•·\n.!?])*(?:[,;|•·\n.!?]|\s[\u{2013}\u{2014}-]\s|$)))`; // "Dou garantia", "Dou 6 meses de garantia", "Dou lote de pneus novos", "Dou esteira nova", "Dou a NR12", "Dou um guincho de brinde": o que vem depois de "dou" não é troca; qualquer outra coisa é objeto (carro, máquina, gado, imóvel…)
const BENIGNO_APOS_PEGO = String.raw`(?:(?:(?:o|a|os|as|um|uma|todo|toda|todos|todas|sua|seu|suas|seus|no|na|nos|nas|com|em|por|pelo|pela|via|s[óo]|apenas|tamb[ée]m)\s+){0,2}(?:pix|cart[ãa]o|cart[õo]es|d[ée]bito|cr[ée]dito|carta\s+(?:de\s+)?(?:cr[ée]dito|cons[óo]rcio|contemplada)|financ\p{L}*|cons[óo]rcio|cheque|boleto|ted|dinheiro|[àa]\s+vista|avista|entrada|sinal|formas?\s+de\s+pagamento|pagamentos?|parcel\p{L}*|propostas?|ofertas?|negoci\p{L}*|contato|pedidos?|visita|encomendas?|servi[çc]os?|obras?|trabalhos?|empreitadas?|fretes?|cargas?|loca[çc][ãa]o|aluguel|terraplenagem|or[çc]amentos?|sem\s+(?:problema|burocracia|enrola[çc][ãa]o)|no\s+local|onde\s+estiver|de\s+primeira|bem|mal|tudo|r[áa]pido|f[áa]cil|firme|direto|sempre|logo|at[ée]|pra\s+valer|forte|pesad[oa]|lis[oa]|leve|redond[oa]|suave|macio|normal|tranquilo|peso|no\s+tranco|e\s+(?:trabalha(?:ndo)?|roda|anda)|e\s+(?:entrego|envio|despacho|transporto|levo|busco|trago|monto|parcelo|financio)(?:\s+(?:de|com|em|na|no|numa|num|pela|pelo|por)\s+(?:(?:um|uma|o|a|meu|minha|seu|sua)\s+)?(?:caminh\p{L}*|carretas?|pranchas?|guinchos?|cegonhas?|bitrem|bitrens|munck|reboques?))?|na\s+(?:hora|primeira|(?:sua\s+)?(?:cidade|regi[ãa]o|casa|porta|obra))|em\s+(?:qualquer|tudo|todo)|qualquer\s+(?:proposta|oferta|servi[çc]o|trabalho|obra|frete|carga|forma\s+de\s+pagamento))(?![\p{L}\d])|(?:a|sua)\s+m[áa]quina\s+(?:onde\s+estiver|no\s+local|na\s+(?:sua\s+)?obra)(?![\p{L}\d])|(?:em\s+)?\d+\s*x(?![\p{L}\d]))`; // "Pego e entrego", "Pego no pix", "Pego carta de crédito", "motor pegando forte", "Pego a máquina onde estiver": o que vem depois de "pego" não é troca; qualquer outra coisa é objeto
const ARTIGO_INDEFINIDO = String.raw`(?:um|uma|uns|umas|dois|duas|tr[êe]s|quatro|cinco|seis|\d{1,2}|mais|outr[oa]s?|velh[oa]s?|meu|minha|meus|minhas|seu|sua|seus|suas)`;
const MODELO_SOLTO = String.raw`(?!nr\d)[a-z]{1,3}\d{1,4}[a-z]{0,2}(?![\p{L}\d])`;
const OBJETO_INDEFINIDO = String.raw`(?:(?:${ARTIGO_INDEFINIDO}\s+){0,3}${SUBSTANTIVO_DE_TROCA}|(?:um|uma|meu|minha|seu|sua)\s+(?!nr[\s-]?\d)(?:\d{3}[a-z]{1,2}|\d[a-z]{2}|[a-z]{1,3}\d{1,4}[a-z]{0,2}|(?!(?:km|nr|nf|ip|hp|cv|kg)[\s-])[a-z]{2}[\s-]\d{2,4}[a-z]?)(?![\p{L}\d])|${MODELO_SOLTO})`; // objeto de troca sem artigo definido: "o trator" e "a máquina" descrevem a máquina à venda, "um trator", "meu Corsa", "Hilux" não
const MAQ_DEFINIDA = String.raw`(?:escavadeiras?|tratores?|retro[\p{L}-]*|(?:p[áa]\s+)?carregadeiras?|motoniveladoras?|patrol(?:as?)?|rolos?|compactador(?:es)?|empilhadeiras?|m[áa]quinas?|equipamentos?)`; // "na Escavadeira Cat 320D 2018", "no trator": com "na/no/da/do" a máquina é a que está à venda; objeto de troca vem com "um/uma/meu/outro"
const SINAL_DE_OBJETO = String.raw`(?:(?<![\p{L}\d.,])(?<!(?<![\p{L}\d])(?:na|no|nas|nos|da|do|pela|pelo|nesta|neste)\s+${MAQ_DEFINIDA}\s+[\p{L}\d ./-]{0,30})(?:19|20)\d{2}(?![\p{L}\d])|(?<!(?:at[ée]|raio\s+de|cada|dist[âa]ncia\s+de|garantias?\s+de)\s+)(?<![\p{L}\d])\d[\d.,]*\s*(?:mil\s*)?(?:km|quil[ôo]metros?)(?![\p{L}\d])|(?<![\p{L}\d])(?:km|quilometragem|hor[íi]metro|hod[ôo]metro)\s*:?\s*\d|(?<!garantias?\s+(?:de|por|at[ée]|com)\s+)(?<![\p{L}\d])\d[\d.,]*\s*(?:h|hs|hrs?|horas?)(?![\p{L}\d])|(?<![\p{L}\d])(?!(?<=(?:at[ée]|para|pra|na|no|em|[àa]|ao)\s)(?:seu|sua)\s+(?:fazendas?|s[íi]tios?|ch[áa]caras?|casas?|lotes?|terrenos?|im[óo]veis|obras?)(?![\p{L}\d]))(?:${ARTIGO_INDEFINIDO}\s+){1,3}${SUBSTANTIVO_DE_TROCA}|(?<![\p{L}\d])${MODELO_SOLTO})`; // ano, km, horas, "um trator", "CA250"
const MARCA_OBJETO = String.raw`(?:(?:o|a|um|uma|meu|minha|seu|sua)\s+)?(?:kia|ford|fiat|volkswagen|vw|chevrolet|gm|toyota|honda|yamaha|hyundai|renault|nissan|mitsubishi|jeep|peugeot|citro[eë]n|dodge|bmw|audi|mercedes|scania|volvo|iveco|daf|hilux|ranger|s-?10|strada|saveiro|amarok|corolla|civic|gol|palio|onix|compass|sportage|duster|xre|nmax|case|valtra|massey|john\s+deere|new\s+holland|jcb|komatsu|caterpillar|cat|xcmg|sany|dynapac|bomag|bobcat|hitachi|doosan|liu-?gong|sdlg)(?![\p{L}\d])`; // marca ou modelo de carro, caminhão ou máquina logo depois de "e", "ou", vírgula, "se levar": é o objeto, mesmo sem ano ("Pego pix e Kia Sportage, ano 2014", "Dou 5% de desconto e Volvo FH")
const NA_FRASE_80 = String.raw`(?:(?!(?:,|\s[\u{2013}\u{2014}-])\s*(?:(?:com|c\/|de|total\s+de|apenas|somente|s[óo]|tem|possui)\s+)?(?:(?:ano|modelo|mod|hor[íi]metro|hod[ôo]metro|horas?|km)(?![\p{L}])|\d[\d.,]*\s*(?:h|hs|hrs?|horas?|km)(?![\p{L}\d])))(?!\s\/\s)[^.!?|•·\n]|(?<=\d)\.(?=\d)){0,80}?`; // até 80 caracteres da mesma frase (o ponto de milhar não fecha a frase; vírgula ou traço que abre rótulo ou número de horas/km é dado da máquina à venda e fecha a varredura)
const NA_FRASE_80_DOU = NA_FRASE_80.replace(String.raw`[^.!?|•·\n]`, String.raw`(?!\s[\u{2013}\u{2014}-]\s)[^.!?|•·\n]`);
const SEM_OBJETO_ADIANTE_DOU = String.raw`(?!${NA_FRASE_80_DOU}${SINAL_DE_OBJETO}|(?:\s*[,;/&+]\s*|(?<=\S)-\s*|\s+[\u{2013}\u{2014}-]\s+(?=${ARTIGO_INDEFINIDO}\s)|\s+(?:(?:e|ou|mais|em|de|com|por|pelo|pela)\s+|(?:na|no|nas|nos)\s+(?!${MAQ_DEFINIDA}(?![\p{L}\d])))?)${OBJETO_INDEFINIDO}|(?:\s*[,;/&+]\s*|\s+(?:(?:e|ou|mais|em|de|com|por|pelo|pela|na|no|se\s+levar|levando|levar|tamb[ée]m)\s+)?)${MARCA_OBJETO}|(?:(?!\s[\u{2013}\u{2014}-]\s)[^.!?|•·\n]){0,60}?(?:\s(?:e|ou|mais|se\s+levar|levando|levar|tamb[ée]m)\s+|\s*[,;/&+]\s*)${MARCA_OBJETO})`; // para \"Dou\": \" - \" fecha a frase (\"Dou garantia - Escavadeira Cat 320D 2018 - 4.500 horas\")
const SEM_OBJETO_ADIANTE = String.raw`(?!${NA_FRASE_80}${SINAL_DE_OBJETO}|(?:\s*[,;/&+-]\s*|\s+(?:(?:e|ou|mais|em|de|com|por|pelo|pela)\s+|(?:na|no|nas|nos)\s+(?!${MAQ_DEFINIDA}(?![\p{L}\d])))?)${OBJETO_INDEFINIDO}|(?:\s*[,;/&+-]\s*|\s+(?:(?:e|ou|mais|em|de|com|por|pelo|pela|na|no|se\s+levar|levando|levar|tamb[ée]m)\s+)?)${MARCA_OBJETO}|[^.!?|•·\n]{0,60}?(?:\s(?:e|ou|mais|se\s+levar|levando|levar|tamb[ée]m)\s+|\s*[,;/&+-]\s*)${MARCA_OBJETO})`; // depois da forma de pagamento / do desconto não vem objeto: nem ano, km ou horas na mesma frase, nem "um trator", "Hilux", "CA250" logo adiante
const SEM_OBJETO_APOS_CONECTOR = String.raw`(?!${NA_FRASE_80}\s(?:e|ou|\+)\s+${OBJETO_INDEFINIDO}|(?:\s*[,;/&+-]\s*|\s+(?:(?:e|ou|mais|em|de|com|por|pelo|pela)\s+|(?:na|no|nas|nos)\s+(?!${MAQ_DEFINIDA}(?![\p{L}\d])))?)${OBJETO_INDEFINIDO})`; // palavra benigna do slogan (motivo, valor): o objeto não vem logo adiante nem depois de \"ou\"/\"e\"
const PEGO_BENIGNO = String.raw`${BENIGNO_APOS_PEGO}${SEM_OBJETO_ADIANTE}`; // "Pego pix e Case 580N 2012", "Pego na entrada Hilux 2016", "Pego entrada e Kia Sportage 2014": a forma de pagamento não fecha a frase quando traz objeto de troca
const DOU_BENIGNO = String.raw`${BENIGNO_APOS_DOU}${SEM_OBJETO_ADIANTE_DOU}`; // "Dou 10 mil de desconto se levar a carreta 2012", "Dou todos os documentos e meu Corsa 2008"
const TROCA_ADIANTE = new RegExp(String.raw`(?<![\p{L}\d])(?:por\s+(?!(?:r\$|\d|apenas|somente|valor|us\$)${SEM_OBJETO_APOS_CONECTOR}|motivo|(?:favor|pix|transfer\p{L}*|dinheiro|cart[ãa]o|cheque|boleto)(?![\p{L}\d])${SEM_OBJETO_ADIANTE}|ser(?![\p{L}])|estar|ter(?![\p{L}])|n[ãa]o|causa|conta|falta|isso|ess[ea]|est[ea])\p{L}|pel[ao]s?\s+(?!melhor|menor|qualidade|pre[çc]o|valor|combina|(?:pix|cart[ãa]o|cheque|boleto|dinheiro|favor|transfer\p{L}*)(?![\p{L}\d])${SEM_OBJETO_ADIANTE})|nu(?:m|ma|ns|mas)\s+(?!estado|bom|[óo]tim|excelente|momento|lugar|local|pre[çc]o|valor)|(?<!(?:aceit\p{L}*|receb\p{L}*|peg\p{L}*|troca\p{L}*|permut\p{L}*|pag\p{L}*|diferen[çc]a)\s+)em\s+(?:caminh(?:[ãa]o|[õo]es)|caminhonetes?|camion(?:ete|eta)s?|carr[oa]s?|motos?|ve[íi]culos?|picapes?|pick-?ups?|trator(?:es)?|escavadeiras?|m[áa]quinas?|im[óo]ve(?:l|is)|terrenos?|casas?|gado)(?![\p{L}\d])(?=[^,;|\n]*\d))`, "iu");
const P_BARRA_APOS_PIPE = new RegExp(String.raw`^[^\p{L}\d]+(?:(?:por|pra|para|pel[ao]s?)(?![\p{L}\d])|p\/)\s*(?!(?:(?:favor|pix|transfer\p{L}*|dinheiro|cart[ãa]o|cheque|boleto)(?![\p{L}\d])${SEM_OBJETO_ADIANTE}|(?:isso|vc|voc[êe]s?|quem|levar|pagar|retirar|buscar|vender|hoje|agora|mais(?!\s+(?:um|uma|uns|umas|outr[oa]s?)(?![\p{L}\d]))|motivo|urgente|facilitar|ajudar|negociar|logo|j[áa]|ser|estar|ter|n[ãa]o|causa|conta|falta|apenas|somente|valor|r\$|\d)(?![\p{L}\d])${SEM_OBJETO_APOS_CONECTOR}))\p{L}`, "iu"); // "Vendo ou troco | pra trator | 7.777 h", "Vendo ou troco! p/ trator", "| por pix ou Case 580N 2012": preposição depois do separador que segue o slogan é objeto de troca; os separadores são os mesmos que o resto do código conhece
const TROCA = new RegExp(String.raw`(?<![\p{L}\d])(?:troco|trocas?|trocamos|troque\s+(?:por|com|pel[ao])|t\/\s+(?:por|com|pel[ao])|compro|compramos|permut[ao]|permutamos|permutando|permuta|procuro|procura-se|busco|quero comprar|aceito|aceita|aceitamos|aceitando|(?:pego|pegamos|pega-se|pegam-se)(?=\s+[\p{L}\d])(?!\s+${PEGO_BENIGNO})|(?<=(?:^|[|•·:;,.!?]|\s[-–—])[\s\p{Extended_Pictographic}\u{FE0F}]*)pegando(?=\s+[\p{L}\d])(?!\s+${PEGO_BENIGNO})|pega(?=\s+(?:outr[oa]s?\s+)?(?:troca|carr[oa]s?|motos?|caminh|trator(?:es)?|escavadeiras?|retro(?:escavadeiras?)?|(?:p[áa]s?\s+)?carregadeiras?|empilhadeiras?|m[áa]quinas?|ve[íi]culos?|im[óo]ve(?:l|is)|terrenos?|casas?|gado|hilux|s-?10|ranger|strada|saveiro|l200|amarok|toro|caminhonetes?|picapes?|pick-?ups?|fiat|ford|chevrolet|volkswagen|vw|toyota|honda|nissan|hyundai|renault|mitsubishi|em\s+troca|na\s+troca|como\s+(?:entrada|parte)|de\s+entrada))|(?:pego|pega|pegamos|pegando)(?![\p{L}\d])(?!\s+(?:de\s+primeira|bem|mal|tudo|qualquer|r[áa]pido|f[áa]cil|no\s+tranco|e\s+(?:trabalha|roda|anda)|firme|pesad[oa]|lis[oa]|forte|leve|direto|sempre|logo|at[ée]|todo|toda|servi[çc]os?|trabalhos?|obras?|carga|peso|na\s+(?:hora|primeira)|pra\s+valer|em\s+(?:qualquer|tudo|todo)))(?!\s+${PEGO_BENIGNO})(?!\s*[:：]?\s*(?:ano|modelo|mod|hor[íi]metro|horas?|km|valor|pre[çc]o|r\$)(?![\p{L}]))(?=[^|•·\n]*\d|\s*(?:[|•·]|$))(?<=(?:^|[|•·:;,]|\s[-–—])[\s\p{Extended_Pictographic}\u{FE0F}]*(?:pego|pega|pegamos|pegando))|recebo|recebemos|recebendo|dou (?:como |de )?entrada|dou\s[^,;\n]{1,60}?\s(?:de|como|na)\s+entrada|dou minh[ao]|dou(?=\s+[\p{L}\d])(?!\s+${DOU_BENIGNO})|pag(?:o|amos|ando)\s+com(?=\s+${OBJETO_APOS_DOU})|entra na negocia[çc][ãa]o|entra no neg[óo]cio|pag(?:o|amos)\s+(?:a\s+)?diferen[çc]a|financio|na troca|em troca|para troca|na permuta|como entrada|como parte do pagamento|tenho tamb[ée]m|tamb[ée]m tenho|temos tamb[ée]m|tamb[ée]m temos|vendo tamb[ée]m|tamb[ée]m vendo|veja tamb[ée]m|outras ofertas)(?![\p{L}\d])`, "iu");
const PEGO_NO_INICIO = new RegExp(String.raw`^[\s,:;.!?\u{2013}\u{2014}-]*(?:pego|pegamos|pegando|pega-se|pegam-se)(?=\s+[\p{L}\d])(?!\s+${PEGO_BENIGNO})`, "iu"); // "Vendo ou troco. Pego Case 580L 2008 9.500 h": quem pega é a troca; a linha fica com o slogan e a troca corta
// Marcas de troca como entrada de pagamento: a linha inteira fala de outra máquina ("na troca", "como parte do pagamento").
const TROCA_DA_MAQUINA = /(?<![\p{L}\d])(?:na troca|como parte do pagamento|pago a diferen[çc]a)(?![\p{L}\d])/iu;
// Rodapé de loja ("Confira nosso estoque: …", "Mais máquinas: …", "Trabalhamos com …"): o que vem dali em diante são OUTRAS máquinas. Corta como a troca.
const RODAPE = new RegExp(String.raw`(?<![\p{L}\d])(?:(?:confira|veja|consulte|conhe[çc]a|acesse)\s+(?:(?:nosso|nossa|nossos|nossas|o|a|os|as|mais|outras?|outros?|demais)\s+){0,2}(?:estoque|m[áa]quinas|modelos|an[úu]ncios|ofertas|cat[áa]logo|site|perfil|p[áa]gina)|^[^\p{L}\d]*(?:nosso|nossa|nossos|nossas)\s+(?:estoque|m[áa]quinas|modelos|ofertas|an[úu]ncios)|(?:outras?|mais|demais)\s+(?:m[áa]quinas|modelos|an[úu]ncios|ofertas)|^[^\p{L}\d]*estoque\s*:|confira\s+tamb[ée]m|trabalhamos com|tamb[ée]m vendemos|vendemos tamb[ée]m|veja mais|mais an[úu]ncios|outros an[úu]ncios|visite\s+(?:nosso|nossa|o|a)\s+(?:site|loja|p[áa]gina|perfil|instagram|insta)|siga-?nos|siga o perfil|acompanhe\s+(?:nosso|nossa)\s+(?:instagram|insta|perfil|p[áa]gina|redes|canal|site)|cat[áa]logo)(?![\p{L}\d])`, "iu");
// "Em estoque", "Disponíveis", "Pronta entrega" no começo da linha: abertura de anúncio de uma máquina só ("EM ESTOQUE ESCAVADEIRA CAT 320D") OU
// rodapé ("Disponíveis: Cat 330B"). Só vale como título se nenhuma outra linha der título; nunca dá ano, horas nem km.
const ABERTURA_SOFT = /^(?:em estoque|dispon[íi]veis|dispon[íi]vel)(?![\p{L}\d])[\s:,.!-]*(?:(?:para|em)\s+pronta entrega[\s:,.!-]*)?/iu;
// Linha "Entrada: …" / "Dou de entrada …": é a máquina que o cliente entrega, nunca a que está à venda.
const ENTRADA = /^[^\p{L}\d]*(?:dou\s+(?:de\s+)?)?entrada(?![\p{L}\d])/iu;
const ENTRADA_FACILITADA = /^[^\p{L}\d]*entrada\s+(?:facilitad[ao]|reduzid[ao]|m[íi]nim[ao]|parcelad[ao]|zero|baixa|a\s+combinar|combinar)(?![\p{L}\d])/iu; // condição de pagamento da máquina à venda
// Frase de troca em que o que vem ANTES é a máquina oferecida pelo comprador ("Hilux 2015 80.000 km na troca", "Case 580 2012 aceito como entrada"):
// a linha inteira sai, mesmo com um resto curto depois ("na troca e pago a diferença", "na troca - R$ 250.000"), desde que não introduza objeto ("na troca por trator"). Com verbo de aceitar ("aceito troca", "aceito na troca") o que vem antes é a máquina à venda e só o resto sai.
const POS_FRASE = /^(?:(?:aceit[oa]s?|aceitamos|pego|pegamos|recebo|recebemos)\s+(?:como|de)\s+(?:entrada|parte do pagamento)|dou\s+(?:como\s+|de\s+)?entrada(?!\s*(?:de\s+)?(?:r\$|\d))|na troca|em troca|para troca|na permuta|como entrada|como parte do pagamento|entra\s+no\s+neg[óo]cio|entra\s+na\s+negocia[çc][ãa]o)(?![\p{L}\d])(?!\s*(?:por|pra|para|pel[ao]s?|num|numa|nuns|numas|em|com|no|na|aceit[oa]s?|aceitamos|de|pego|pega|pegamos|recebo|recebemos|compro|compramos|troco|trocamos|procuro|busco|quero|tenho|temos|entra|dou)(?![\p{L}\d]))(?=.{0,120}$)/iu;
// "Vendo Escavadeira Cat 320D 2018 4.500 h na troca": linha de venda; a máquina de antes é a que está à venda.
const COM_VENDA = /^[^\p{L}\d]*(?:vendo|vende-se|vendemos|[àa]\s+venda)(?![\p{L}\d])(?!\s+tamb[ée]m)/iu;
const OBJETO_DEPOIS_DE_SEPARADOR = /(?:[,;+]|\s(?:e|ou)\s|\s[\u{2013}\u{2014}-]\s)\s*(?!(?:ano|modelo|mod|hor[íi]metro|horas?|hrs?|km|valor|pre[çc]o)(?![\p{L}])|r\$|\d)\p{L}[^,;+]*\d[^,;+]*$/iu;
const OBJETO_GENERICO = /(?<![\p{L}\d])(?:carros?|motos?|ve[íi]culos?|caminhonetes?|picapes?|im[óo]ve(?:l|is)|terrenos?|casas?|apartamentos?|gado|autom[óo]veis?)[^\p{L}\d]*$/iu;
const posTrocaDe = (l, corte) => {
  if (corte <= 0 || COM_VENDA.test(l) || OBJETO_GENERICO.test(l.slice(0, corte))) return false;
  const m = POS_FRASE.exec(l.slice(corte));
  if (!m) return false;
  // "Case 580N 2016 3.200 h, na troca avalio": depois de vírgula, o marcador com cauda é condição da máquina à venda; só fecha a linha quando termina nela ("Hilux 2015, na troca")
  // O mesmo depois de " - " ou " / " quando a cauda é um verbo de avaliação ("Cat 320D 2018 - Na troca avalio"); "Hilux 2015 - na troca" continua sendo o objeto.
  const antes = l.slice(0, corte), cauda = l.slice(corte + m[0].length);
  return !((/[,;]\s*$/.test(antes) && /[\p{L}\d]/u.test(cauda)) || (/(?:\s[-\u{2013}\u{2014}]|\/)\s*$/u.test(antes) && /^\s*(?:avali|consider|negoci|estud|analis)\p{L}*/iu.test(cauda)));
}; // "Escavadeira Cat 320D 2015 carro na troca": a máquina é a da linha
// Condição no COMEÇO da linha ("Aceito troca - Hilux 2015 80.000 km", "Aceito pix, Valtra BM 125"): o que vem depois é o objeto, a linha toda sai.
// Condição simples, sem objeto, entre separadores ("- aceito troca -", "financio em 60x,", "recebo propostas."): só ela sai; o resto da linha continua valendo.
const CONDICAO_SIMPLES = /(?<![\p{L}\d])(?:(?:aceit(?:o|a|amos|ando)|recebo|recebemos|pego|pegamos)\s+(?:trocas?|permutas?|propostas?|financiamento|cart[ãa]o|pix)(?:\s*(?:,|;|\/|e|ou)\s*(?:pix|cart[ãa]o|cart[õo]es|financiamento|dinheiro|cheque|boleto|cons[óo]rcio|carta|[àa]\s+vista|avista|d[ée]bito|cr[ée]dito))*|(?:financio|financiamos|financiamento)(?:\s+(?:at[ée]\s+)?(?:\d{1,3}\s*%|(?:o\s+|todo\s+o\s+)?(?:restante|resto|saldo|tudo)|parte|total|integral|conforme\s+an[áa]lise))?|recebo propostas|entrada\s+(?:facilitad[ao]|reduzid[ao]|m[íi]nim[ao]|parcelad[ao]|zero|baixa|a\s+combinar))(?:\s+em(?:\s+at[ée])?\s+\d{1,3}\s*(?:x|vezes))?(?=\s*(?:[,;|•·.!]|\s-\s|$))/giu;
const INICIO_CONDICAO = new RegExp(CONDICAO_SIMPLES.source, "iu");
// Linha que abre uma lista de troca ou de estoque e termina em ":" ou em seta ("Aceito troca em:", "Confira nossas outras máquinas 👇"): as linhas
// seguintes, até o preço ou a cidade, são de OUTRAS máquinas (linha em branco não encerra). "Aceito pix:", "Confira:" e "Veja a máquina:" não abrem bloco.
const PAGTO = String.raw`(?:pix|cart[ãa]o|financiamento|financiado|cons[óo]rcio|cheque|boleto|dinheiro|carta|propostas?)`;
const ABRE_BLOCO = new RegExp(String.raw`(?<![\p{L}\d])(?:(?:aceit(?:o|a|amos|ando)|receb(?:o|emos|endo)|peg(?:o|a|amos|ando)|troc(?:o|amos|a|as|ando)|permut(?:o|a|as|amos|ando)|compr(?:o|amos|ando)|procur(?:o|a|amos|ando)|busc(?:o|amos|ando))(?![\p{L}\d])(?!\s+${PAGTO}(?![\p{L}\d]))|dou\s+(?:como\s+|de\s+)?entrada|(?:na|em|para)\s+troca|na\s+permuta|como\s+(?:entrada|parte\s+do\s+pagamento)|(?:confira|veja|conhe[çc]a|acesse|consulte)\s+(?:tamb[ée]m|(?:(?:nossas?|nossos?|outras?|outros?|demais|mais)\s+){1,2}(?!(?:fotos?|imagens?|v[ií]deos?|detalhes?|informa[çc][õo]es|fotografias?)(?![\p{L}\d]))\p{L}+)|(?:nosso|nossa|nossos|nossas|meu|minhas?)\s+(?:estoque|ofertas|m[áa]quinas)|estoque|em\s+estoque|(?<!(?:fotos?|imagens?|v[ií]deos?|detalhes|informa[çc][õo]es)\s+)dispon[íi]veis|trabalhamos\s+com|tamb[ée]m\s+(?:temos|vendemos|tenho)|(?:temos|vendemos|tenho|vendo)\s+tamb[ée]m|(?:outras?|mais|demais)\s+(?:m[áa]quinas|modelos|an[úu]ncios|ofertas)|veja\s+mais\s+(?:m[áa]quinas|modelos|an[úu]ncios|ofertas|equipamentos|op[çc][õo]es|d[oa]\s+nosso|n[oa]\s+nosso)|outras\s+ofertas)`, "iu");
const ABRE_BLOCO_G = new RegExp(ABRE_BLOCO.source, "giu");
// A linha aponta para uma lista: termina em ":" (ou "：") ou em seta/dedo, na linha crua (o emoji já saiu da linha limpa). Só olha o fim.
const SETA_OU_DOIS_PONTOS = /^[:：\u{1F447}\u{2B07}\u{23EC}\u{1F53D}\u{27A1}\u{1F449}]$/u;
const apontaParaLista = (s) => {
  const fim = Array.from(String(s).slice(-200));
  for (let i = fim.length - 1; i >= 0; i--) {
    if (/[\p{L}\d]/u.test(fim[i])) return false;
    if (SETA_OU_DOIS_PONTOS.test(fim[i])) return true;
  }
  return false;
};
const ESTOQUE_AMBIGUO = /^(?:em\s+estoque|estoque|dispon[íi]veis)$/iu; // pode ser a própria máquina ("Cat 320D em estoque 👇 Ano 2018…") ou o rodapé
const TROCA_TIPO = /^(?:aceit|receb|peg|troc|permut|compr|procur|busc|dou(?![\p{L}\d])|pag(?:o|amos|ando)\s+com(?![\p{L}\d])|na\s+(?:troca|permuta)|em\s+troca|para\s+troca|como\s)/iu;
// Marcador que vem DEPOIS da máquina do anúncio ("Escavadeira Cat 320D aceita troca 👇", "Cat 320D em estoque 👇") aponta para os detalhes dela, não para outra lista;
// só abre bloco se for troca com objeto ("… aceito troca em:", "… troco por:", "… aceito troca:").
function abreLista(l, crua) {
  let condicional = false;
  let n = 0;
  for (const m of l.matchAll(ABRE_BLOCO_G)) {
    if (++n > 6) break; // texto patológico ("aceito pix, " repetido): só os primeiros marcadores contam
    const antes = l.slice(0, m.index);
    if (antes.length < 4 || !analisarLinha(antes, { valores: [] }).comModelo) return true;
    // Marcador depois da máquina do anúncio, com seta ou dois-pontos no fim ("Cat 320D aceito troca 👇", "Cat 320D em estoque 👇", "Cat 320D. Também tenho:"):
    // com preposição ou dois-pontos depois de verbo de troca ("aceito troca em:", "troco por:") a lista abre; nos demais, a linha seguinte decide (dado da máquina = não abre).
    if (TROCA_TIPO.test(m[0]) && /(?:[:：]|(?<![\p{L}\d])(?:em|de|por|como|na|no)(?![\p{L}\d]))[^\p{L}\d]*$/iu.test(crua.slice(-60))) return true;
    if (!TROCA_TIPO.test(m[0]) && !ESTOQUE_AMBIGUO.test(m[0])) return true; // "confira nossas outras máquinas 👇", "também temos:": só pode ser outra máquina
    condicional = true;
  }
  return condicional ? "condicional" : false;
}
// Lista de duas ou mais máquinas ("Cat 330B 2015, Case 580 2012"); uma só ("Cat 320D 2018, 4.500 horas", "2018/2019") é anúncio.
const SEPARA_ITENS = /[,;/+|•·]|\s(?:e|ou)\s/i;
const maisDeUmaMaquina = (x) => {
  let n = 0;
  for (const seg of x.split(SEPARA_ITENS)) if (seg && analisarLinha(seg, { valores: [] }).trecho && ++n >= 2) return true;
  return false;
};
const DADO_ROTULADO = /^[^\p{L}\d]*(?:(?:ano|modelo|mod|hor[íi]metro|horas?|hrs?|valor|pre[çc]o)(?![\p{L}]|-\p{L})|r\$)/iu; // "HR-V 2013 60.000 km" não é o rótulo "HR"
const DADO_NO_INICIO = /^[^\p{L}\d]*(?:(?:ano|modelo|mod|hor[íi]metro|horas?|hrs?|km|valor|pre[çc]o)(?![\p{L}]|-\p{L})|r\$|\d|(?:com|apenas|somente|s[óo]|aprox\.?|cerca\s+de|mais\s+de)\s+\d[\d.,]*\s*(?:h|hs|hrs?|horas?)(?![\p{L}\d]))/iu;
const NUMERO_DE_ITEM = /(?<![\p{L}\d])(?:(?:19|20)\d{2}(?![\p{L}\d])|\d{1,3}(?:[.,]\d{3})+(?!\d)|\d{4,}(?!\d)|\d{1,3}\s*mil(?![\p{L}\d])|\d{3}\s*(?:h|hs|hrs?|horas)(?![\p{L}\d]))/iu; // número de outra máquina ou veículo: ano, "80.000", "80.000km", "80,000 km", "80 mil", "600 h"; "6 meses", "8h às 18h" não são
// O bloco só termina em linha de preço com R$ ("R$ …", "Valor: R$ …") ou de cidade pura ("Rio Verde - GO"); "Valor 120 mil" é preço de item da lista, e item
// com R$ ou com cidade no fim continua no bloco.
const PRECO_COM_CIDADE = /^[^\p{L}\d]*(?:valor|pre[çc]o)(?![\p{L}\d])[^\n]*?\s[\u{2013}\u{2014}-]\s+([^\n]+)$/iu; // "Valor 140 mil - Anápolis - GO"
const PRECO_NO_INICIO = /^[^\p{L}\d]*(?:r\$|(?:valor|pre[çc]o)(?![\p{L}\d])[\s:=\u{2013}\u{2014}-]*(?:de\s+|por\s+)?r\$|(?:por|de)\s+(?:apenas\s+)?r\$)/iu;
// Cabeçalho de loja no começo da linha, com dois pontos. Forma de pagamento ("Aceito pix: ESCAVADEIRA CAT 320D") é linha normal da
// máquina; slogan de revenda ("Compro e vendo: …") só vale se nenhuma outra linha der título. Tolera enfeite/numeração antes.
const PAGTO_G = String.raw`(?:financiamento|financiado|cart[ãa]o|pix|cons[óo]rcio|cheque|boleto|dinheiro|carta)`;
const CABECALHO = new RegExp(String.raw`^[^\p{L}\d]*(?:\d{1,2}[.)]\s*)?(?:(aceit(?:o|a|amos)\s+${PAGTO_G}(?:\s*(?:,|;|\/|e|ou)\s*${PAGTO_G})*)|(compramos e vendemos|compro e vendo)|((?:formas?\s+de\s+pagamento|forma\s+de\s+pagto|pagamento|condi[çc](?:[õo]es|[ãa]o)\s+de\s+pagamento))|(condi[çc](?:[õo]es|[ãa]o)))\s*:`, "iu");
const PAGAMENTO_NO_RESTO = /(?<![\p{L}\d])(?:pix|cart[ãa]o|financ\p{L}*|entrada|parcel\p{L}*|[àa]\s+vista|avista|cons[óo]rcio|cheque|boleto|dinheiro|carta|propostas?|troca|permuta|diferen[çc]a|volta|torna|saldo|\d{1,3}\s*x)(?![\p{L}\d])|r\$|\+\s*\d/iu;
const COMPOSICAO = /\+|\bmetade\b|^\s*\d{1,3}\s*%|\bmais\s+(?:um|uma|o|a|minha|meu)\b|\bcomplemento\b|(?<![\p{L}\d])\d{1,3}\s*mil(?![\p{L}\d])(?!\s*(?:h\b|hs\b|hrs?\b|horas|km))(?=[\s\S]*(?<![\d.])(?:19|20)\d{2}(?![\d.]))/iu; // "100 mil e Valtra BM 125 2010", "metade em máquina"; "350 mil" no fim da linha da máquina é o preço
// Palavras de estado da máquina ("ótimo estado", "revisada", "seminova"): descrevem a máquina à venda, não são objeto de troca nem de rodapé.
const ESTADO_PALAVRAS = String.raw`(?:[óo]tim[ao]s?|bo[ma]s?|excelente|perfeit[ao]s?|seminov[ao]s?|nov[ao]s?|usad[ao]s?|conservad[ao]s?|revisad[ao]s?|impec[áa]vel|original|complet[ao]s?|pront[ao]s?|muito\s+bo[ma]s?|[úu]nico\s+dono|pouco\s+uso|tudo\s+ok|funcionando(?:\s+perfeitamente)?|toda\s+revisada|novinh[ao]s?|bem\s+conservad[ao]s?|em\s+(?:perfeito|bom|[óo]tim[oa]|excelente)\s+estado)`;
const ESTADO_INICIO = new RegExp(String.raw`^[^\p{L}\d]*${ESTADO_PALAVRAS}(?![\p{L}\d])`, "iu");
const SO_ESTADO = new RegExp(String.raw`^[^\p{L}\d]*${ESTADO_PALAVRAS}(?:\s+(?:estado|conserva[çc][ãa]o))?[^\p{L}\d]*$`, "iu");
// "Entrada facilitada" é condição de pagamento da máquina à venda; entre ela e o dado podem vir enfeites ("Oportunidade!", "Único dono", "Garantia de 6 meses"), mas nunca o veículo do cliente.
const FACILITADA_NO_FIM = /(?<![\p{L}\d])entrada\s+(?:facilitad[ao]|reduzid[ao]|m[íi]nim[ao]|parcelad[ao]|zero|baixa|a\s+combinar)[^\p{L}\d]*$/iu;
const ADORNO_COM_NUMERO = /^[^\p{L}\d]*(?:garantia|revis[ãa]o|manuten[çc][ãa]o)(?![\p{L}])/iu;
const OBJETO_PALAVRAS = String.raw`hilux|strada|saveiro|ranger|amarok|toro|montana|oroch|s10|fiat|volkswagen|vw|chevrolet|ford|toyota|honda|yamaha|carros?|motos?|ve[íi]culos?|caminhonetes?|camionetes?|camionetas?|picapes?|pick-?ups?|caminh[ãa]o|autom[óo]ve(?:l|is)|im[óo]ve(?:l|is)|terrenos?|casas?|gado`;
const OBJETO_SEM_NUMERO = new RegExp(String.raw`(?<![\p{L}\d])(?:${OBJETO_PALAVRAS})(?![\p{L}\d])`, "iu");
const KM_NA_LINHA = /(?<![\p{L}\d])\d[\d.,]*\s*(?:mil\s*)?(?:km|quil[ôo]metros?)(?![\p{L}\d])|(?<![\p{L}\d])km\s*[:.]?\s*\d/iu; // quilometragem: de veículo, não de máquina (máquina tem horímetro)
const HORAS_NA_LINHA = /(?<![\p{L}\d])\d[\d.,]*\s*(?:h|hs|hrs?|horas?)(?![\p{L}\d])/iu;
const MAQUINA_NA_TROCA = /(?<![\p{L}\d])(?:trator(?:es)?|(?:mini\s*)?escavadeiras?|retro(?:escavadeiras?)?|(?:p[áa]s?\s+)?(?:mini\s*)?carregadeiras?|p[áa]s?\s+mec[âa]nicas?|p[áa]s?|patrol(?:as?)?|esteiras?(?!\s+(?:nov[ao]s?|boas?|revisad[ao]s?|inteir[ao]s?|trocad[ao]s?|em\s+(?:bom|[óo]tim[oa]))(?![\p{L}\d]))|motoniveladoras?|rolos?|empilhadeiras?|colheitadeiras?|colhedoras?|pulverizador(?:es)?|plantadeiras?|semeadoras?|gerador(?:es)?|compressor(?:es)?|guindastes?|munck|betoneiras?|bobcat|rompedor)(?![\p{L}\d])/iu; // "Troco por trator | 7.777 h": horas do trator
const PREPOSICAO_NO_SLOGAN = /^(?:\s*[,;:\u{FF1A}]?\s*(?:(?:por|em|pra|para|pel[ao]s?|com|na|no|num|numa)(?![\p{L}\d])|p\/)|[\s,;:\u{FF1A}!.()+>|•·\u{2013}\u{2014}-]*(?:(?:por|pra|para|pel[ao]s?)(?![\p{L}\d])|p\/))/iu; // "Vendo ou troco por trator", "Vendo ou troco p/trator", "Vendo ou troco - por trator", "Vendo ou troco, em trator": o objeto vem junto
const SLOGAN_VENDA_TROCA = /(?<![\p{L}\d])(?:vende-se|vend\p{L}*)\s*(?:ou|e|\/|-|\+|&)\s*(?:troc\p{L}*|permut\p{L}*)(?![\p{L}\d])|(?<![\p{L}\d])(?:troc\p{L}*|permut\p{L}*)\s*(?:ou|e|\/|-|\+|&)\s*vend\p{L}*(?![\p{L}\d])/giu; // "VENDA OU TROCA - Escavadeira Cat 320D": a máquina depois do slogan é a que está à venda
const SE_PASSIVO = /(?<![\p{L}\d])((?:troc|permut|vend|aceit)\p{L}*)-se(?![\p{L}\d])/giu; // "Vende-se ou troca-se por trator": "-se" não muda o sentido
const clausulaDoSlogan = (r) => r.replace(/^[^\p{L}\d]+/u, "").split(/[|•·\n]|[.!?;](?=\s|$)/u)[0]; // a pontuação logo depois do slogan ("Vendo ou troco; em trator") não encerra a cláusula
const objetoNoSlogan = (t) => MAQUINA_NA_TROCA.test(t) || MARCA_DE_MAQUINA.test(t.replace(CARRO_DE_MARCA_DUPLA, " ")) || OBJETO_SEM_NUMERO.test(t) || VEICULO_NOMEADO.test(t) || MAQUINA_GENERICA.test(t) || /(?<![\p{L}\d])outr[oa]s?\s+(?:m[áa]quinas?|equipamentos?|implementos?|tratores?)(?![\p{L}\d])/iu.test(t) || modeloNaTroca(t);
const BENIGNO_NO_SLOGAN = /^(?:(?:o|a|os|as|um|uma|no|em)\s+)?(?:motivos?|urg[êe]ncia|urgente|necessidade|causa|favor|quem|investidor|melhor|maior|menor|pre[çc]o|valor|hora|pressa|viagem|mudan[çc]a|sa[úu]de|doen[çc]a|falta|dinheiro|oportunidade|cliente|interessad\p{L}*|voc[êe]|vc|nota|garantia|document\p{L}*|entrada|pix|vista|prazo|financ\p{L}*|condi[çc][õo]es|sem|todos?|qualquer|propostas?|ofertas?|[óo]tim\p{L}*|bom|boa|excelente|perfeit\p{L}*|estado|funcionamento|uso|ser|estar|ter|n[ãa]o|her[aá]n[çc]a|aposentadoria|fim|parado|cart[ãa]o|cheque|boleto|cons[óo]rcio|fechar|neg[óo]cio|negoci\p{L}*|vender|venda|reforma|investimento|obra|projeto|quita\p{L}*|d[íi]vida|menos|\d[\d.,]*|r\$|cima|cerca|aprox\p{L}*|baixo|conta|problemas?|dificuldades?|invent[áa]rio|separa[çc][ãa]o|redu[çc][ãa]o|sair|liberar|libera[çc][ãa]o|investir|viajar|renovar|desocupar|reformar|construir|abrir|expandir|capitalizar|reduzir|diminuir|descapitalizar|reinvestir|fazer|custear|cobrir|manter|aproveitar|dividir|resolver|acertar|giro|capital|caixa|frota|empresa|ramo|tratamento|cirurgia|faculdade|estudos?|ato|m[íi]nimo|torno|tempo|espa[çc]o|compra|substitui[çc][ãa]o|renova[çc][ãa]o|ampliar|expans[ãa]o|mudar|encerr\p{L}*|desist\p{L}*|contrato|safra|falecimento|casamento|filh\p{L}*|fam[íi]lia|sobra|excesso|dispensar|aposentar\p{L}*)(?![\p{L}\d])/iu; // o que costuma vir depois de "vendo ou troco por/em/p/": motivo, preço, forma de pagamento, estado
const MOTIVO_NO_SLOGAN = /^(?:(?:o|a|os|as|um|uma)\s+)?(?:motivos?|urg[êe]ncia|urgente|necessidade|causa|sa[úu]de|doen[çc]a|viagem|mudan[çc]a|falta|her[aá]n[çc]a|aposentadoria|fim|parado|ser|estar|ter|n[ãa]o|investir|viajar|renovar|desocupar|reformar|construir|abrir|expandir|capitalizar|reduzir|diminuir|descapitalizar|reinvestir|fazer|custear|cobrir|manter|aproveitar|dividir|resolver|acertar)(?![\p{L}\d])/iu; // "por motivo de viagem, escavadeira revisada": o motivo termina na vírgula
const PREPOSICAO_INICIAL = /^(?:(por|em|pra|para|pel[ao]s?|com|na|no|num|numa)(?![\p{L}\d])|p\/)\s*/iu;
const UF_SIGLA = /^[\s,\/\u{2013}\u{2014}-]*\(?(?:AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO|acre|alagoas|amap[áa]|amazonas|bahia|cear[áa]|distrito\s+federal|esp[íi]rito\s+santo|goi[áa]s|maranh[ãa]o|mato\s+grosso(?:\s+do\s+sul)?|minas\s+gerais|par[á]|para[íi]ba|paran[áa]|pernambuco|piau[íi]|rio\s+de\s+janeiro|rio\s+grande\s+do\s+(?:norte|sul)|rond[ôo]nia|roraima|santa\s+catarina|s[ãa]o\s+paulo|sergipe|tocantins)\)?(?![\p{L}\d])/iu; // "Rio Verde GO", "rio verde go", "Rio Verde, GO", "Rio Verde (GO)", "Rio Verde Goiás": a UF (sigla ou nome) faz parte da cidade; o que vier depois continua sendo examinado
const LOCAL_POR_EXTENSO = /^(?:(?:o|a)\s+)?(?:interior|regi[ãa]o|cidade|zona\s+rural|munic[íi]pio|estado)\s+(?:de|do|da)\s+/iu;
const cidadeNoInicio = (c0) => { // devolve onde o nome da cidade termina em c0, ou -1: "Rio Verde", "Rio Verde/GO", "Cuiabá-MT", "interior de Goiás"; nome de carro que também é município ("Santana", "Mercedes", "Santa Fé", "Brasília") ou município seguido de número não vale
  const pref = c0.length - c0.replace(LOCAL_POR_EXTENSO, "").length, c = c0.slice(pref), ini = c.search(/[\p{L}\d]/u);
  if (ini < 0) return -1;
  const re = /\S+/gu, fins = [];
  re.lastIndex = ini;
  for (let m, n = 0; n < 6 && (m = re.exec(c)); n++) fins.push(m.index + m[0].length); // até seis palavras ("São José do Rio Preto")
  for (let n = fins.length; n >= 1; n--) {
    const t = c.slice(ini, fins[n - 1]).replace(/[^\p{L}\d]+$/u, ""), t2 = t.replace(/\s*[\/\u{2013}\u{2014}-]\s*[A-Za-z]{2}$/u, "");
    if (!(nomeDeMunicipio(t) || nomeDeMunicipio(t2))) continue;
    if ((!/\s/.test(t2) && objetoNoSlogan(t2)) || /^santa\s+f[eé]$/iu.test(t2)) return -1; // só o nome que é UMA palavra de carro ("Santana", "Mercedes", "Brasília") ou "Santa Fé"; "Feira de Santana", "Lagoa Santa" e "Casa Branca" são cidades
    let fimC = ini + t.length; // onde o nome termina de verdade (sem o hífen ou a vírgula que vinham colados)
    const uf = UF_SIGLA.exec(c.slice(fimC));
    if (uf) fimC += uf[0].length;
    if (/^\s*\d/.test(c.slice(fimC))) return -1;
    return pref + fimC;
  }
  return -1;
};
// "Vendo ou troco por/p/ X": com preposição forte (por, pra, para, pelo, p/) ou sem vírgula antes, X é objeto de troca a menos que seja motivo, preço, forma de pagamento, estado ou cidade conhecida (nega por padrão:
// "por Ferguson", "por patrola", "por Scania" bloqueiam); depois de vírgula ou ponto e vírgula, "em/com/na/no" só bloqueiam se X for máquina, marca ou veículo reconhecido.
const COMPLEMENTO_DO_LOCAL = /^\s*(?:(?:e|ou)\s+)?(?:regi[ãa]o|regi[õo]es|arredores|redondezas|vizinhan[çc]a|cidades?\s+(?:vizinhas?|pr[óo]ximas?)|urgente|urg[êe]ncia)(?![\p{L}\d])/iu; // "em Rio Verde e região", "em Rio Verde GO urgente"
const BENIGNO_APOS_LOCAL = /^\s*(?:(?:ano|modelo|hor[íi]metro|horas?|hrs?|km|valor|pre[çc]o|placa|cor|motor|s[ée]rie|chassi|marca)(?![\p{L}])|(?:[àa]\s+vista|a\s+combinar|sem\s+troca|s[óo]\s+hoje)(?![\p{L}\d]))/iu; // "em Rio Verde GO Ano 2018 Horímetro 4.500 h", "em Rio Verde à vista Horímetro 4.500": rótulo da máquina ou forma de pagamento logo depois do local
const SEPARADOR_DO_MOTIVO = /[,;:\u{2013}\u{2014}]|\s-\s/u;
const semBenignosNoSlogan = (t) => { let r = t; for (let k = 0; k < 5; k++) { const n = r.replace(/^\s+/, "").replace(BENIGNO_NO_SLOGAN, " "); if (n === r) break; r = n; } return r; }; // "pra fazer caixa": cada palavra benigna sai, o que sobra é que pode ser nome de objeto
const sloganFim = (resto, prof = 0) => { // onde termina o trecho benigno do slogan (motivo, preço, forma de pagamento, estado, cidade), ou -1 se traz objeto ou não é reconhecido
  if (prof > 4) return -1; // custo: slogan de verdade não encadeia mais que quatro "por/em/com…"
  const off = resto.search(/[\p{L}\d]/u);
  if (off < 0) return -1;
  const c = clausulaDoSlogan(resto.slice(0, 600)), m = PREPOSICAO_INICIAL.exec(c); // só o começo da cláusula conta: custo linear
  if (!m) return -1;
  const c1 = c.slice(m[0].length), base = off + m[0].length, forte = /^(?:por|pra|para|pel[ao]s?)$/i.test(m[1] ?? "") || /^p\//i.test(m[0]);
  if (/^[\s]*[,;:\u{FF1A}]/u.test(resto) && !forte) return objetoNoSlogan(semComponente(c1)) ? -1 : off + c.length;
  let fim = -1;
  const cid = /^(?:em|na|no|num|numa)$/i.test(m[1] ?? "") ? cidadeNoInicio(c1) : -1;
  if (cid >= 0) {
    fim = base + cid;
    for (let n = 0; n < 4; n++) { // "Rio Verde/GO ou Goiânia/GO", "Rio Verde e região, Goiás", "Rio Verde GO, Jataí", "Rio Verde ou em Jataí": mais uma cidade, estado ou complemento do local
      const r = resto.slice(fim), u = UF_SIGLA.exec(r);
      if (u) { fim += u[0].length; continue; }
      const g = /^\s*(?:(?:e|ou)\s+(?:em\s+)?|[\/,]\s*)/iu.exec(r), x = g ? cidadeNoInicio(r.slice(g[0].length)) : -1;
      if (x >= 0) { fim += g[0].length + x; continue; }
      const w = COMPLEMENTO_DO_LOCAL.exec(r);
      if (!w) break;
      fim += w[0].length;
    }
    const sobraC = resto.slice(fim);
    if (/^\s*[\p{L}\d]/u.test(sobraC) && !PREPOSICAO_NO_SLOGAN.test(sobraC) && (!BENIGNO_APOS_LOCAL.test(sobraC) || TROCA_ADIANTE.test(sobraC.slice(0, 200)))) return -1; // "em Rio Verde ou Hilux", "em Cuiabá-MT tipo trator", "em Rio Verde GO Hilux": palavra solta depois da cidade que não é preposição (a recursão examina) nem complemento do local
    const d = sobraC.replace(/^[^\p{L}\d]+/u, "").slice(0, 200);
    if (d && objetoNoSlogan(semComponente(d)) && cidadeNoInicio(d) < 0 && !analisarLinha(d).comModelo) return -1; // "em Rio Verde, Hilux 2016": objeto depois da cidade; "em Rio Verde - Escavadeira Cat 320D 2018" é o título
  } else {
    if (!BENIGNO_NO_SLOGAN.test(c1)) return -1;
    const motivo = MOTIVO_NO_SLOGAN.test(c1), curto = c1.split(SEPARADOR_DO_MOTIVO)[0], depois = c1.slice(curto.length);
    if (objetoNoSlogan(semComponente(curto)) || nomeCapitalizadoNaTroca(semBenignosNoSlogan(curto))) return -1;
    if (!motivo && objetoNoSlogan(semComponente(depois)) && cidadeNoInicio(depois.replace(/^[^\p{L}\d]+/u, "")) < 0) return -1; // "por dinheiro, Hilux 2016": o que vem depois da vírgula é objeto; depois de motivo ("por saúde, escavadeira revisada") é descrição da máquina
    fim = base + curto.length;
  }
  const sobra = resto.slice(fim);
  return PREPOSICAO_NO_SLOGAN.test(sobra) && sloganFim(sobra, prof + 1) < 0 ? -1 : fim; // "por saúde, em Case 580", "em Rio Verde por Scania", "em Rio Verde com Hilux": outra preposição com objeto depois do trecho benigno
};
const sloganBenigno = (resto) => sloganFim(resto) >= 0;
const SEGMENTO_NEUTRO = (x) => { const t = x.trim(), c = cidadeNoInicio(t); return (c >= 0 && !/[\p{L}\d]/u.test(t.slice(c))) || (/^[^\p{L}\d]*(?:atendimento|hor[áa]rios?|funcionamento|frete|garantia|entrega|financiamento)(?![\p{L}\d])/iu.test(t) && !objetoNoSlogan(semComponente(t))); }; // "Rio Verde - GO", "Frete grátis", "Atendimento Seg a Sex": segmento de anúncio no meio de uma "Condição:" 
const sloganComObjeto = (resto) => PREPOSICAO_NO_SLOGAN.test(resto) && !sloganBenigno(resto);
const tiraSlogan = (x) => x.replace(SLOGAN_VENDA_TROCA, (m, ...r) => { // com preposição, só some se o que vem depois NÃO é objeto ("por motivo de viagem", ", em Rio Verde", "por dinheiro"); "por trator", "em outro trator", "por qualquer Case" ficam como objeto
  const resto = r[r.length - 1].slice(r[r.length - 2] + m.length);
  return !sloganComObjeto(resto) ? " " : m;
});
const MARCA_DE_MAQUINA = /(?<![\p{L}\d])(?:case|valtra|massey|john\s+deere|new\s+holland|jcb|cat|caterpillar|komatsu|xcmg|sany|liebherr|michigan|randon|bobcat|hitachi|doosan|yanmar|stara|jacto|mahindra|agrale|vibromaq|dynapac|bomag|mf|jd|nh|kobelco|liu-?gong|lonking|sdlg|terex|ammann|hamm|wirtgen|manitou|merlo|haulotte|jlg|dieci|shantui|foton|lovol|zoomlion|valmet|ursus|zetor|yto|cbt|ihi|tcm|heli|kubota|takeuchi|fendt|claas|agco|challenger|hyster|fiat[-\s]?allis|ferguson|kioti|tym|gehl|yale|linde|genie|skyjack|sullair|ingersoll|iseki|wacker|hidromek|carraro|belarus|mccormick|maxion|develon|dressta|changlin|evomax|heimer|chalmers|mwm|perkins|cummins|stemac|cnh|daf|scania|iveco|kamaz|sinotruk|howo|shacman|kenworth|freightliner|palfinger|ciber|vogele|facchini|librelato|comil|rossetti|madal|noma|pitbull|gradall|link-?belt|dresser|champion|sakai|sandvik|metso|isuzu|tatra|volvo|bell|ausa|atlas|kato|tadano|demag|daewoo|samsung|sumitomo|hanix|mecalac|clark|dozer|hiab|same|mack|xgma|lgmg|tatu|marchesan|jumil|baldan|deutz|landini|furukawa|sunward|hyundai|mustang|lamborghini)(?![\p{L}\d])/iu; // "Troco por Case 580 | 8.100 h": horas do Case
// O que vem DEPOIS do marcador de troca do segmento (o título da máquina à venda não conta). O slogan "venda ou troca" não é marcador com objeto, e depois de ponto
// final ou exclamação ("Aceito troca! Escavadeira Cat 320D") começa outra frase: o que vem ali é a máquina do anúncio, a menos que a frase nova traga outro marcador
// ("Financio! Aceito troca em trator", "Aceito troca! Troco por trator"). Em "Dou Hilux de entrada" o objeto está dentro do próprio marcador e conta como objeto.
const TROCA_G = new RegExp(TROCA.source, "giu");
const semComponente = (t) => t.replace(/(?<![\p{L}\d])(?:motor(?:es)?|c[âa]mbio|transmiss[ãa]o|eixos?)\s+([\p{L}\d-]+)/giu, (m, w) => (/^(?:trator(?:es)?|escavadeiras?|retro\p{L}*|carregadeiras?|p[áa]s?|patrol\p{L}*|esteiras?|colheitadeiras?|empilhadeiras?|carros?|motos?|caminh\p{L}*|hilux|s-?10|ranger|strada)$/iu.test(w) ? m : " ")); // "Vendo ou troco, motor Perkins", "Aceito carro, motor Cummins": peça da máquina à venda, não objeto de troca
const objetoDaTroca = (seg) => semComponente(objetoDaTrocaBruto(seg));
const objetoDaTrocaBruto = (seg) => {
  const x = tiraSlogan(seg.replace(SE_PASSIVO, "$1"));
  TROCA_G.lastIndex = 0;
  const partes = [];
  for (let m, n = 0; n < 8 && (m = TROCA_G.exec(x)); n++) {
    const dentro = /^dou\s/i.test(m[0]) ? m[0].slice(3) : ""; // "Dou Hilux de entrada": o objeto está dentro do próprio marcador
    const resto = x.slice(m.index + m[0].length).replace(/^\s*(?:trocas?|permutas?)(?![\p{L}\d])/iu, ""); // "Aceito troca! Escavadeira…": depois do verbo vem a palavra "troca"
    const novaFrase = /^\s*[!.]\s*(?=[\p{L}\d])/u.test(resto) && !sloganComObjeto(resto); // "Vendo ou troco. Por trator": a preposição de troca depois do ponto ainda traz o objeto
    if (dentro) partes.push(dentro);
    if (!novaFrase) return [...partes, resto].join(" "); // "Dou Hilux de entrada. Aceito troca em trator": o objeto de dentro e o da frase seguinte contam
  }
  return partes.join(" ");
};
// Objeto de troca "sem nome próprio": categoria de veículo ou bem ("carro", "moto", "carro até 100 mil", "caminhão toco", "imóvel urbano", "gado"), carros e motos populares, valores e
// palavras de pagamento. Em modo "objeto" qualquer outra palavra (Volvo L60, Bell 20D, LiuGong, Kobelco, MF 275…) pode ser máquina, e o dado seguinte é dela: fica em branco, Júnior completa no ADM.
const VEICULOS_COMUNS = String.raw`caminh[õo]es|caminh[ãa]ozinho|carretas?|reboques?|semi-?reboques?|ca[çc]ambas?|autom[óo]ve(?:l|is)|[ôo]nibus|micro-?[ôo]nibus|vans?|kombi|furg[ãa]o|utilit[áa]rios?|sedan|hatch|suv|trailers?|lanchas?|barcos?|jet[- ]?skis?|quadriciclos?|bicicletas?|bikes?|scooters?|gol|golf|jetta|polo|virtus|voyage|parati|santana|fusca|p[áa]lio|uno|siena|argo|mobi|cronos|fiorino|doblo|celta|corsa|prisma|[ôo]nix|cobalt|spin|cruze|tracker|captiva|trailblazer|s-?10|d-?20|a-?20|c-?20|opala|chevette|monza|kadett|fox|up|ka|fiesta|focus|fusion|ecosport|courier|belina|escort|maverick|corcel|civic|corolla|fit|city|hrv|hr-v|crv|cr-v|accord|etios|yaris|sw4|l-?200|triton|pajero|tr4|outlander|asx|frontier|versa|march|sentra|tiida|kicks|logan|sandero|duster|captur|kwid|clio|megane|master|creta|hb20s?|i30|tucson|ix35|santa-?fe|azera|t-?cross|nivus|taos|tiguan|jeep|compass|renegade|wrangler|kia|bmw|mercedes|audi|nissan|renault|peugeot|citro[ëe]n|mitsubishi|subaru|suzuki|biz|fazer|xre|bros|titan|pop|factor|hornet|pcx|cg|nxr|cb|twister|lander|tenere|ninja|nmax|burgman|intruder|ram|f-?250|f-?350|f-?1000|f-?4000`;
const PALAVRAS_SEM_NOME = String.raw`troc\p{L}*|permut\p{L}*|aceit\p{L}*|receb\p{L}*|peg(?:o|a|ar|amos|ando|am|ue|uem|ou)|vend\p{L}*|compr\p{L}*|entradas?|pagamentos?|parte|neg[óo]cios?|negoci\p{L}*|avali\p{L}*|combin(?:ar|o|amos|ad[oa]s?|a[çc][ãa]o|[áa]ve(?:l|is))|conversar|propostas?|ofertas?|m[áa]quinas?|maquin[áa]rio|equipamentos?|apartamentos?|lotes?|fazendas?|s[íi]tios?|ch[áa]caras?|animais|bois?|vacas?|cavalos?|gados?|bovinos?|toco|truck|trucad[oa]|ba[úu]|graneleiro|basculante|bitrem|rodotrem|mec[âa]nico|passeio|popular(?:es)?|diesel|flex|gasolina|[áa]lcool|etanol|el[ée]trico|h[íi]brido|autom[áa]tic[oa]|manual|complet[oa]|b[áa]sic[oa]|quitad[oa]s?|financi\p{L}*|zero|seminov[oa]s?|semi-?nov[oa]s?|cabine|dupla|simples|estendida|turbo|portas?|eixos?|anos?|uso|litros?|cilindradas?|urbanos?|rurais|rural|comerciais|comercial|residenciais|residencial|galp[ãa]o|barrac[ãa]o|terrenos?|alqueires?|hectares?|cotas?|cr[ée]dito|d[ée]bito|cons[óo]rcio|cheques?|boleto|carta|rodovi[áa]ri[oa]s?|leves?|m[ée]di[oa]s?|pequen[oa]s?|grandes?|4x4|4x2|6x2|6x4|8x4|como|mas|dou|pago|pagar|pagamos|paga|restante|resto|saldo|vista|parcel\p{L}*|mediante|ver|depende|dependendo|conforme|caso|precisar|preciso|precisa|quiser|queira|interess\p{L}*|necess\p{L}*|desde|entre|cerca|aproximadamente|uns|umas|total|parcial|valor|valores|reais|real|mil|milh[ãa]o|milh[õo]es|diferen[çc]a|volta|torna|cobrir|cubro|cubra|complemento|completar|inclusive|inclusos?|junto|tamb[ée]m|ainda|bem|muito|pouco|pouca|tudo|todo|toda|todos|todas|esse|essa|este|esta|isso|aquele|aquela|desta|deste|nesse|nessa|nesta|neste|facilitad[oa]s?|livre|liberad[oa]|documentad[oa]|documenta[çc][ãa]o|regularizad[oa]|ipva|garantia|revisad[oa]|conservad[oa]|[óo]tim[oa]|excelente|perfeit[oa]|estado|conserva[çc][ãa]o|original|originais|nacional|importad[oa]|particular|empresa|pessoal|vez|vezes|dia|dias|m[êe]s|meses|prazo|presta[çc][ãa]o|presta[çc][õo]es|outro|outra|outros|outras|qualquer|algum|alguma|algo|tipo|porte|ano|modelo|menor|maior|melhor|pior|igual|similar|equivalente|inferior|superior|mais|menos|nova|novo|novas|novos|usada|usado|usadas|usados|antiga|antigo|velha|velho|boa|bom|mesmo|mesma|apenas|somente|at[ée]|que|tiver|tenha|seja|voc[êe]|seu|sua|seus|suas|meu|minha|nosso|nossa|ate|com|sem|por|pra|para|pelo|pela|dos|das|nas|nos|num|numa|nuns|numas|uma|nao|n[ãa]o|dinheiro|pix|cart[ãa]o|cart[õo]es|ou|aqui|acima|abaixo|conosco|comigo|consigo|ideal|ideais|interessante|interessantes|boas|bons|casos|negociavel|negoci[áa]vel|sob|acordo|consult(?:e|em|ar|a|o|amos|ando|ores?)|vej(?:a|am|o|amos|ar)|detalhes?|cham(?:e|ar|o|a|amos|em|ado|ada|ando|ou)|contato|whatsapp|zap|pagando|pagand\p{L}*|direto|estud(?:o|a|amos|ar|ando)|an[áa]lis\p{L}*|lig(?:ue|uem|ar|o|a|amos|ando|ou)|agora|venha|conferir|confira|interessad[oa]s?|aten[çc][ãa]o|favor|obrigado|garant\p{L}*|dispon[íi]ve(?:l|is)`;
const CARROS_MODELOS = String.raw`santa|tiggo|arrizo|vitara|jimny|swift|cherokee|journey|discovery|defender|evoque|sportage|sorento|picanto|cerato|elantra|sonata|venue|bronco|territory|edge|punto|bravo|linea|brava|marea|tempra|tipo|elba|pr[êe]mio|ducato|scudo|idea|fastback|passat|bras[íi]lia|variant|spacefox|crossfox|touareg|equinox|astra|vectra|zafira|meriva|[áa]gile|classic|ipanema|[ôo]mega|blazer|silverado|c-?10|a-?10|camry|prius|rav4|bandeirante|sprinter|rural`;
const PALAVRAS_DE_ANUNCIO = String.raw`atendimento|hor[áa]rios?|funcionamento|neg|lugares|multim[íi]dia|couro|dire[çc][ãa]o|vidros|travas|alarme|airbag|gnv|emplacad[oa]s?|licenciad[oa]s?|leil[ãa]o|sucata|batid[oa]s?|retomad[oa]s?|dpvat|crlv|cpf|cnpj|fipe|cdi|abs|gps|doc|multas?|econ[ôo]mic[oa]s?|potente|confort[áa]ve(?:l|is)|bonit[oa]s?|lind[oa]s?|impec[áa]ve(?:l|is)|rodando|funciona\p{L}*|pesad[oa]s?|sim|talvez|venha|conhec\p{L}*|oportunidade|aproveit\p{L}*|confir\p{L}*|imperd[íi]ve(?:l|is)|poss[íi]ve(?:l|is)|claro|urgente|urg[êe]ncia|pronta|entrega|imediata|fale|pergunt\p{L}*|chame|condi[çc][õo]es|especiais?|verific\p{L}*|fa[çc]a|pr[óo]prio|ofert\p{L}*|dono|[úu]nic[oa]s?|burocracia|nota|fiscal|vistoria|visita|laudo|inspe[çc][ãa]o|transfer[êe]ncia|ted|contraproposta|cartas?|bndes|finame|cdc|pronampe|ban[ck]\p{L}*|ita[úu]|bradesco|santander|caixa|sicredi|sicoob|safra|motivo|viagem|mudan[çc]a|sa[úu]de|doen[çc]a|falta|necessidade|hora|pressa|investidor|cliente|interessad[oa]s?|pode|podem|poder|ser|sendo|est[áa]|estar|tem|tenho|temos|fazer|fa[çc]o|fazemos|olhar|olho|aceitar|topo|topamos|analiso|analisamos|vejo|vemos|quartos?|su[íi]tes?|cidade|praia|litoral|piscina|condom[íi]nio|metros?|faixa|alta|luxo|centro|bairro|apto|apartamento|kitnet|salas?|lojas?|escrit[óo]rio|pr[ée]dio|edif[íi]cio|terras?|ro[çc]a|pasto|planta[çc][ãa]o|lavoura|reserva|propriedade|sede|beira|rio|represa|lago|mar|serra|campo|cabe[çc]as?|nelore|girolando|angus|brahman|holand\p{L}*|bezerr\p{L}*|novilh\p{L}*|ovelhas?|porcos?|su[íi]nos?|aves?|frangos?|galinhas?|[ée]guas?|potros?|burros?|jumentos?|mulas?|jet|skis?|juros|escritura|taxas?|car[êe]ncia|contemplad\p{L}*|cautelar|desconto|b[ôo]nus|brinde|gr[áa]tis|gr[áa]tuit\p{L}*|trabalh\p{L}*|rodou|possui|cuidad\p{L}*|marcand\p{L}*|marcou|${CARROS_MODELOS}|srv|srx|sr|xls|xlt|xl|xei|gli|altis|ltz|lt|ls|tdi|tsi|tfsi|limited|freedom|volcano|working|endurance|trend|trendline|comfortline|highline|mille|fire|way|plus|premier|pulse|track|sport|cross|stepway|power|pack|exl|exs|lx|ex|dx|gl|gls|glx|se|sel|sl|slx|rs|gt|gti|ss|cd|cs|ce|lariat|platinum|titanium|storm|wildtrak|raptor|xtr|dakar|outlaw|sahara|rubicon|overland|longitude|trailhawk|blackhawk|ultra|adventure|attitude|style|design|premium|executive|luxury|elite|prime|active|dynamic|special|comfort|advance|connect|top|base|full|chery|caoa|jac|lifan|effa|troller|jaguar|porsche|ferrari|maserati|smart|dodge|chrysler|cadillac|buick|lincoln|tesla|byd|gwm|haval|geely|lexus|infiniti|acura|saab|seat|skoda|opel|daihatsu|land|rover|range`;
const PALAVRA_INOFENSIVA_NA_TROCA = new RegExp(String.raw`^(?:${OBJETO_PALAVRAS}|${VEICULOS_COMUNS}|${PALAVRAS_SEM_NOME}|${PALAVRAS_DE_ANUNCIO})$`, "iu");
const CARRO_DE_LISTA = String.raw`gol|golf|jetta|polo|virtus|voyage|parati|santana|fusca|p[áa]lio|uno|siena|argo|mobi|cronos|fiorino|doblo|celta|corsa|prisma|[ôo]nix|cobalt|spin|cruze|tracker|captiva|trailblazer|opala|chevette|monza|kadett|fiesta|focus|fusion|ecosport|courier|belina|escort|maverick|corcel|civic|corolla|fit|city|hrv|hr-v|crv|cr-v|accord|etios|yaris|sw4|l-?200|triton|pajero|outlander|frontier|versa|march|sentra|kicks|logan|sandero|duster|captur|kwid|clio|megane|creta|hb20s?|i30|tucson|ix35|t-?cross|nivus|taos|tiguan|jeep|compass|renegade|wrangler|bmw|mercedes|audi|nissan|renault|peugeot|citro[ëe]n|mitsubishi|subaru|suzuki|fazer|xre|bros|hornet|pcx|nxr|twister|lander|tenere|ninja|nmax|burgman|intruder|biz|titan|s-?10|f-?250|ka|kia`;
const CARRO_DE_MARCA_DUPLA = /(?<![\p{L}\d])(?:hyundai\s+(?:hb20s?|creta|i30|tucson|ix35|santa|azera|elantra|sonata|veloster|venue|hr)|volvo\s+(?:xc\d{2}|[vsc]\d0))(?![\p{L}\d])/giu; // "Dou Hyundai HB20", "Volvo XC60": o carro, não a máquina
const MARCAS_DE_CARRO_TXT = String.raw`peugeot|citro[ëe]n|audi|bmw|renault|nissan|kia|jeep|mitsubishi|suzuki|porsche|chery|caoa|jac|lifan|effa|troller|jaguar|ferrari|maserati|tesla|byd|lexus|opel|skoda|land\s+rover|range\s+rover|dodge|ram|subaru|triumph|ducati|harley|kawasaki|yamaha|honda|toyota|chevrolet|gm|volkswagen|vw|haojue|shineray|dafra`; // marca de carro ou moto: o km que vem junto é do veículo
const VEICULO_NOMEADO = new RegExp(String.raw`(?<![\p{L}\d])(?:${OBJETO_PALAVRAS}|${VEICULOS_COMUNS}|${CARROS_MODELOS}|${CARRO_DE_LISTA}|${MARCAS_DE_CARRO_TXT}|${CARRO_DE_MARCA_DUPLA.source.replace(/^\(\?<!\[\\p\{L\}\\d\]\)/, "")})(?![\p{L}\d])`, "iu"); // carro, moto, Hilux, Corolla: o km que vem junto é dele
const MODELO_POPULAR = /^(?:motos?|carros?|scooters?|cg|biz|fazer|xre|bros|titan|pop|factor|hornet|pcx|nxr|cb|twister|gol|p[áa]lio|uno|[ôo]nix|celta|corsa|prisma|fox|polo|up|ka|civic|corolla|fit|city|siena|logan|sandero|duster|argo|mobi|cronos|kicks|creta|tracker|cruze|ranger|toro|montana|oroch|amarok|hilux|strada|saveiro|jeep|renegade|compass|fiesta|focus|ecosport)$/i; // "Honda CG 160", "Gol 1000": o número é a cilindrada
const DINHEIRO_OU_MEDIDA = /R\$\s*[\d.,]+(?:\s*(?:mil|k|reais|milh\p{L}+))?|(?<![\p{L}\d.,])\d[\d.,]*\s*(?:mil|k|reais?|milh\p{L}+|%|cilindradas?|portas?|eixos?|anos?|meses|m[²2]|alqueires?|hectares?|ha|litros?|km|x\d*)(?![\p{L}\d])|(?<![\d.,])(?:\d{2,3}(?:[.,]\d{3})+|\d(?:[.,]\d{3}){2,})(?![\d])|(?<=(?:\+|(?<![\p{L}\d])(?:at[ée]|mais|volta|torna|diferen[çc]a|valor|uns|de|e|com|ou|entrada|dou|pago|pagamos|pagando)|[,;(\u{2013}\u{2014}-]|(?:(?<!\p{L})|(?<=\d\s*k))\/)\s*)\d[.,]\d{3}(?:,\d{2})?(?![\d.,])|(?<![\p{L}\d.,])\d[.,]\d{3}(?:,\d{2})?(?=\s+de\s+(?:volta|entrada)(?![\p{L}\d])|\s*reais)/giu; // "100 mil", "R$ 200.000", "50k", "4 portas", "0km", "6x2", "1.200.000": dinheiro ou medida; "950K", "140H", "100cv" ficam (são modelo), "6.600" também (4 algarismos com ponto de milhar não é valor)
const DINHEIRO_ANTES = /(?:R\$|\+|~|(?<![\p{L}\d])(?:at[ée]|mais|volta|torna|diferen[çc]a|valor|uns|cerca\s+de|de|e|com|ou|dou|pago|pagamos|pagando|reais?|carros?|motos?|caminhonetes?|ve[íi]culos?|picapes?|pick-?ups?|avaliad\p{L}*(?:\s+em)?|aprox\p{L}*|entre|m[áa]x\p{L}*)|(?<![\p{L}\d])(?<!(?:como|de|na|para|em)\s+)entrada|(?<=\d\s*)(?:a|\u00e0)|[,;(\u{2013}\u{2014}-]|(?:(?<!\p{L})|(?<=\d\s*k))\/)\s*$/iu;
const DINHEIRO_DEPOIS = /^\s*(?:de\s+volta|reais|na\s+m[ãa]o|em\s+dinheiro)(?![\p{L}\d])/iu;
const DINHEIRO_DEPOIS_ENTRADA = /^\s*de\s+entrada(?![\p{L}\d])/iu; // "carro 100k de entrada" é valor; "Dou 140K de entrada" (K maiúsculo) é modelo
const semDinheiro = (x) => x.replace(DINHEIRO_OU_MEDIDA, (m, ...r) => { // "50k", "até 100k" são valor; "950K", "140 K", "950k" sem palavra de valor antes são modelo de máquina
  if (!/^\d{3}\s*k$/i.test(m)) return " ";
  const todo = r[r.length - 1], ini = r[r.length - 2], antes = todo.slice(Math.max(0, ini - 64), ini), depois = todo.slice(ini + m.length, ini + m.length + 24); // só o começo e o fim em volta: custo linear
  const artigo = /(?<![\p{L}\d])(?:uma?|minha|meu|sua|seu)\s+$/iu.test(antes); // "Aceito sua 580k de entrada": artigo ou possessivo antes do número mostra que é a máquina
  const dinheiro = DINHEIRO_ANTES.test(antes) || DINHEIRO_DEPOIS.test(depois) || (/k$/.test(m) && !artigo && DINHEIRO_DEPOIS_ENTRADA.test(depois));
  return dinheiro ? " " : m;
});
const primeiraOracao = (obj) => obj.replace(/^\s*[,;:\-\u{2013}\u{2014}]+\s*/u, "").split(/[!?;:]|\.(?=\s|$)|,(?=\s)/u)[0]; // "Aceito troca Volvo, financio": o objeto é a primeira oração; "Aceito troca, pago diferença Kobelco": a vírgula logo depois da etiqueta não esvazia o objeto; "50.000 e Kobelco": o ponto de milhar não termina a oração
const inofensiva = (t) => PALAVRA_INOFENSIVA_NA_TROCA.test(t) || (t.includes("-") && t.split("-").every((p) => !p || PALAVRA_INOFENSIVA_NA_TROCA.test(p))); // "consulte-nos"
const tokensDoObjeto = (obj) => semDinheiro(obj.replace(CARRO_DE_MARCA_DUPLA, " ").replace(/(?<![\p{L}\d])(?:dire[çc][ãa]o\s+|(?:com|c\/|e|\+|,)\s+)hidr[áa]ulic[ao](?![\p{L}\d])|(?<![\p{L}\d])rodad[oa]s?\s+(?:nov[oa]s?|duplo|simples)(?![\p{L}\d])|(?<=(?:carros?|ve[íi]culos?|motos?)\s)rodad[oa]s?(?![\p{L}\d])/giu, " ")).match(/[\p{L}\d][\p{L}\d-]*/gu) ?? [];
const NUMERO_DE_MODELO_POPULAR = /^(?:[a-z]{1,2}\d{1,3}|\d{1,3}|(?:1\d|2[0-46-9]|3[0-6])00)(?:cc|cv|hp|kg|v)?$/i; // "Honda CG 160", "moto 300cc", "Gol 1000", "BMW X1": o número é a cilindrada ou o modelo (2500 e 6600 são de trator)
const MARCA_DE_CARRO = /^(?:peugeot|citro[ëe]n|audi|bmw|renault|nissan|kia|jeep|mitsubishi|suzuki|porsche|chery|jac|byd|lifan|dodge|ram|subaru|jaguar|lexus|triumph|ducati|harley|kawasaki|yamaha|honda|toyota|chevrolet|gm|volkswagen|vw|haojue|shineray|dafra)$/i;
const modeloDoCarro = (tokens, i) => { // "Hilux 2.8 177cv", "Honda 150cc", "Peugeot 208": o número é do modelo do carro ou da moto (só números no meio)
  if (!NUMERO_DE_MODELO_POPULAR.test(tokens[i])) return false;
  let k = i - 1;
  for (let n = 0; n < 3 && k >= 0 && /^\d{1,3}$/.test(tokens[k]); n++) k--;
  const alfa = /^[a-z]{1,2}\d/i.test(tokens[i]) && !MODELO_POPULAR.test(tokens[i].match(/^[a-z]+/i)[0]); // "HB20", "X1", "C3": só depois de marca ou modelo de carro; "carro EC210", "moto D5" são máquina
  return k >= 0 && k < i && ((MODELO_POPULAR.test(tokens[k]) && !(alfa && /^(?:motos?|carros?|scooters?|jeep)$/i.test(tokens[k]))) || MARCA_DE_CARRO.test(tokens[k]));
};
const MILHAR = /(?<![\p{L}\d.,])\d{1,3}(?:\.\d{3})+(?![\p{L}\d]|[.,]\d)/gu;
const PALAVRA_DE_VALOR_ANTES = /(?:^|[^\p{L}\d])(?:troca|volta|torna|diferen[çc]a|complemento|saldo|dinheiro|mais|at[ée]|dou|pago|pagamos|pagando|valor|pre[çc]o|r\$|hor[íi]metro|horas?|hrs?|km)\s?[:=]?\s?$/iu;
const UNIDADE_DEPOIS = /^\s?(?:h|hs|hrs?|horas?|km|kms|quil[ôo]metros?)(?![\p{L}\d])/iu;
const semMilhar = (obj) => obj.replace(MILHAR, (m, off) => (UNIDADE_DEPOIS.test(obj.slice(off + m.length, off + m.length + 14)) || PALAVRA_DE_VALOR_ANTES.test(obj.slice(Math.max(0, off - 24), off)) || !/[\p{L}\d]/u.test(obj.slice(0, off)) ? " " : m)); // "4.500 h", "90.000 km", "Horímetro 4.500", "troca, volta: 8.500", "Aceito troca 8.500": medida ou valor; "Mercedes 1.113", "Ford 6.600" (marca ou nome antes, sem unidade nem palavra de valor) continuam sendo modelo
const modeloNaTroca = (obj) => { // "Volvo L60", "Bell 20D", "416E", "950K", "140H": modelo de máquina; "S10", "HB20", "L200", "moto 150" e valores ("100 mil", "4.500") são de carro ou dinheiro
  const tokens = tokensDoObjeto(semMilhar(obj));
  return tokens.some((t, i) => /\d/.test(t) && !/^\d{1,2}$|^\d+x\d*$|^\d+[.,]\d{1,2}$|^(?:19|20)\d{2}$/i.test(t) && !/^\d{1,2}h$/.test(t) && !inofensiva(t) && !modeloDoCarro(tokens, i));
};
const nomeCapitalizadoNaTroca = (obj) => (obj.replace(CARRO_DE_MARCA_DUPLA, " ").match(/[\p{L}\d][\p{L}\d-]*/gu) ?? []).some((t) => t.length >= 3 && /^\p{Lu}/u.test(t) && !inofensiva(t)); // "Aceito Volvo na troca": etiqueta completa com nome próprio (letra maiúscula) antes; anúncio todo em maiúsculas e sigla de versão (SRV, XLT, BNDES de 3-4 letras) não dizem nada
const MAQUINA_GENERICA = /(?<![\p{L}\d])(?:(?:m[áa]quinas?|equipamentos?|maquin[áa]rio|implementos?)\s+(?:pesad\p{L}*|agr[íi]col\p{L}*|rodovi[áa]ri\p{L}*|de\s+constru[çc][ãa]o))(?![\p{L}\d])/iu; // "máquina pesada", "equipamento agrícola"
const nomePropioNaTroca = (obj) => {
  const tokens = tokensDoObjeto(obj);
  for (const [i, t] of tokens.entries()) {
    if (/^\d{1,2}$/.test(t) || /^\d+x\d*$/i.test(t) || /^\d+[.,]\d{1,2}$/.test(t) || (t.length < 3 && !/\d/.test(t))) continue;
    if (modeloDoCarro(tokens, i)) continue; // "Honda CG 160": o 160 é do modelo da moto
    if (!inofensiva(t)) return true;
  }
  return false;
};
const HORAS_NO_INICIO = /^[^\p{L}\d]*(?:(?:com|apenas|somente|s[óo]|aprox(?:imadamente)?\.?|cerca\s+de|mais\s+de)\s+)?\d[\d.,]*\s*(?:h|hs|hrs?|horas?)(?![\p{L}\d])/iu; // "9.100 h": horas são da máquina; veículo tem km
const ANO_SOZINHO = /^[^\p{L}\d]*(?:(?:ano(?:\s*\/\s*modelo)?|modelo|mod)(?![\p{L}])[^\p{L}\d]*)?(?:19|20)\d{2}(?:\s*\/\s*(?:19|20)?\d{2})?[^\p{L}\d]*$/iu; // "Ano 2015", "2013", "Modelo 2011"
const PALAVRA_DE_VEICULO = String.raw`(?!(?!nov[ao]s?\s+(?!(?:horas?|hrs?|km|h|hor[íi]metro|hod[ôo]metro|od[ôo]metro|${ESTADO_PALAVRAS})(?![\p{L}\d]|-\p{L}))\p{L})(?:horas?|hrs?|km|h|hor[íi]metro|hod[ôo]metro|od[ôo]metro|${ESTADO_PALAVRAS})(?![\p{L}\d]|-\p{L}))(?:\p{L}{2,}|\p{L}{1,2}-(?:\p{L}{2,}|\d{1,4}(?![\p{L}\d]))|\p{L}\d{1,3}(?![\p{L}\d]))`; // "2015 Hilux", "2015 S10", "2013 S-10", "2014 Novo HB20"; "2018 Horímetro", "2018 revisada" são da máquina
const NUMERACAO_DE_LISTA = String.raw`(?:(?<=#)\d{1,2}(?=\s)|\d{1,2}\s*(?:[).:\u{BA}\u{B0}\u{AA}\]]|\/(?=\s)|-(?=\s))|\d{1,2}[\s\u{FE0F}]*\u{20E3})\s*`; // "1)", "1.", "1-", "1 -", "01 -", "1º", "[1]", "#1", "1/", "1️⃣" (limparLinha troca o U+FE0F por espaço)
const ANO_DE_VEICULO = String.raw`(?:19|20)\d{2}(?:\s*\/\s*(?:19|20)?\d{2})?|\d{2}\/\d{2}`; // "2015", "2015/2016", "15/16"
const VEICULO_COM_ANO = new RegExp(String.raw`^[^\p{L}\d]*(?:${NUMERACAO_DE_LISTA})?(?:(?:ano(?:\s*\/\s*modelo)?|modelo|mod)(?![\p{L}])[^\p{L}\d]*)?(?:${ANO_DE_VEICULO})(?:\s+|\s*[-\u{2013}\u{2014},]\s+)${PALAVRA_DE_VEICULO}|^[^\p{L}\d]*${NUMERACAO_DE_LISTA}(?!(?:ano|modelo|mod|valor|pre[çc]o|garantia|revis[ãa]o|manuten[çc][ãa]o|esteiras?|pneus?|motor|lataria|pintura|documenta[çc][ãa]o)(?![\p{L}]))(?:(?:${OBJETO_PALAVRAS}|${CARRO_DE_LISTA})(?![\p{L}\d])|${PALAVRA_DE_VEICULO}(?=[^|•·\n]*(?:(?:19|20)\d{2}(?!\d)|\d\s*km(?![\p{L}])|(?<![\p{L}\d])km(?![\p{L}]))))`, "iu"); // "2015 Hilux 80.000 km", "Ano 2015 Hilux", "1- Hilux 2015 80.000 km", "15/16 Onix": veículo, não dado; "1) Esteira nova", "6 - Garantia de 12 meses" são da máquina
const OBJETO_NA_CONDICAO = new RegExp(String.raw`(?<![\p{L}\d])(?:troc\p{L}*|permut\p{L}*|diferen[çc]a)(?![\p{L}\d])|${KM_NA_LINHA.source}|${OBJETO_SEM_NUMERO.source}`, "iu");
const MARCA_COM_ANO = /(?<![\p{L}\d])(?<!(?:[Mm]otor|[Pp]neus?|[Pp]e[çc]as?|[Ii]nspe[çc][ãa]o|[Rr]evis[ãa]o|[Mm]anuten[çc][ãa]o|[Gg]arantia|[Ss]eguro|[Ll]audo|[Aa]t[ée])\s+)(?!(?:Ano|Modelo|Mod|Fab|Desde|Em|De|At[ée]|Revis[ãa]o|Revisada|Revisado|Garantia|IPVA|Licenciamento|Validade|Vencimento|Fabrica[çc][ãa]o|Atualizad[ao]|Pintura|Vers[ãa]o|Manuten[çc][ãa]o|Motor|Pneus?|Inspe[çc][ãa]o|Laudo|Seguro|Reforma|Lataria|Nota|Fatura|Documenta[çc][ãa]o|Pe[çc]as?|Janeiro|Fevereiro|Mar[çc]o|Abril|Maio|Junho|Julho|Agosto|Setembro|Outubro|Novembro|Dezembro|Jan|Fev|Mar|Abr|Mai|Jun|Jul|Ago|Set|Out|Nov|Dez)\s)\p{Lu}\p{Ll}{2,}\s+(?:19|20)\d{2}(?![\p{L}\d])/u; // "Hilux 2011": veículo com ano (sem flag i, de propósito); mês e ano ("Janeiro 2024") e "Motor Honda 2020" são da máquina
const E_N_MIL = /(?<![\p{L}\d])(?:e|mais)\s+(?:r\$\s*)?\d{1,3}\s*mil(?![\p{L}\d])/iu; // "Hilux 2011 88.888 km e 100 mil"
const DIFERENCA = /(?<![\p{L}\d])diferen[çc]a(?![\p{L}\d])/iu;
const SINAL_G = (re) => new RegExp(re.source, "giu");
const SINAL_DE_PAGAMENTO = /(?<![\p{L}\d])(?:pix|cart[ãa]o|financ\p{L}*|entrada|parcel\p{L}*|[àa]\s+vista|avista|cons[óo]rcio|cheque|boleto|dinheiro|carta|propostas?|troc\p{L}*|permut\p{L}*|diferen[çc]a|volta|torna|saldo|aceit\p{L}*|receb\p{L}*|peg\p{L}*|pagamento|dou|interesse|avali\p{L}*|negoci\p{L}*)(?![\p{L}\d])/iu;
const SINAL_DE_PAGAMENTO_G = SINAL_G(SINAL_DE_PAGAMENTO);
const MAQUINA_ANTES = /(?:hor[íi]metro|hod[ôo]metro|horas?|ano)\s*[:=]?\s*\d|(?<![\p{L}\d])\d[\d.,]*\s*(?:h|hs|hrs?|horas?)(?![\p{L}\d])/iu; // dado da máquina antes do pagamento: "4.500 h", "Horímetro 4.500", "Ano 2018" 
const CARRO_COM_KM = new RegExp(String.raw`(?<![\p{L}\d])(?:hilux|strada|saveiro|ranger|amarok|toro|montana|oroch|s10|carros?|motos?|ve[íi]culos?|caminhonetes?|camionetes?|picapes?|pick-?ups?|autom[óo]veis?)(?![\p{L}\d])[^,;|•·\n]{0,40}?(?:${KM_NA_LINHA.source})`, "iu"); // "Strada 60.000 km", "carro 2014 120.000 km": km de veículo (caminhão não entra: pode ser a máquina à venda)
// O objeto do pagamento vai até o primeiro segmento que já é dado rotulado da máquina ("aceito carro • Ano 2005" não leva o ano do segmento seguinte).
const textoDoObjeto = (x) => {
  const segs = x.split(/\s*(?:[|•·]|,(?=\s*(?:(?:com|apenas|somente)\s+)?\d[\d.,]*\s*(?:h|hs|hrs?|horas?)(?![\p{L}\d])))\s*/iu); // "aceito carro, 4.500 horas": as horas são da máquina
  const k = segs.findIndex((seg, i) => i > 0 && (DADO_ROTULADO.test(seg) || HORAS_NO_INICIO.test(seg)));
  return (k < 0 ? segs : segs.slice(0, k)).join(" | ");
};
const ACEITO_NA_CONDICAO = /(?<![\p{L}\d])(?:aceit\p{L}*|receb\p{L}*|peg\p{L}*)(?![\p{L}\d])/iu;
// { resto, estoque } ou null se a linha não tem cabeçalho. Resto vazio = não descreve a máquina à venda (nada depois, lista de modelos, troca como entrada).
function cabecalho(l) {
  const c = CABECALHO.exec(l);
  if (!c) return null;
  if (c[3]) return { resto: "", estoque: false }; // "Forma de pagamento: Valtra BM 125 2010": máquina ali é a da troca
  if (c[4]) { // "Condições: ótimas, Ano 2015, 4.500 h" é a máquina; "Condições: Hilux 2015 + diferença", "Condição: 100 mil + Valtra BM 125 2010" é pagamento
    const r4 = l.slice(c[0].length, c[0].length + 600); // só testes de regex: o teto segura o custo em linha patológica
    const objeto = OBJETO_NA_CONDICAO.test(r4) || MARCA_COM_ANO.test(r4) || analisarLinha(r4, { valores: [] }).comModelo; // outro veículo ou outra máquina na condição
    const composicao = COMPOSICAO.test(r4) || (objeto && E_N_MIL.test(r4));
    // Estado + forma de pagamento + objeto com número DEPOIS dela ("pouco uso, pago diferença em carro 2014 120.000 km", "seminova, aceito Hilux Ano 2015"): a linha é pagamento; o que vem ANTES
    // do sinal e é da máquina ("seminova, 4.500 horas, aceito troca em Hilux 2015") fica. Palavra de descrição com cara de objeto ("motor Honda", "Manutenção 2024", "gado") sem sinal de pagamento é a máquina.
    const iSinal = SINAL_DE_PAGAMENTO.exec(r4)?.index ?? -1;
    const depoisDoSinal = iSinal >= 0 ? r4.slice(iSinal) : "";
    const iObjeto = [OBJETO_SEM_NUMERO, MARCA_COM_ANO].map((re) => re.exec(depoisDoSinal)?.index ?? -1).filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? -1;
    const veiculoSemSinal = MARCA_COM_ANO.test(r4) && KM_NA_LINHA.test(r4); // "pouco uso, Hilux 2014 120.000 km"
    const iCarroComKm = iSinal >= 0 ? (CARRO_COM_KM.exec(r4)?.index ?? -1) : -1; // "seminova, Strada 60.000 km, aceito pix": km de carro antes do sinal
    const objetoComNumero = iObjeto >= 0 && /\d/.test(textoDoObjeto(depoisDoSinal.slice(iObjeto)));
    const trocaNaCondicao = objetoComNumero || veiculoSemSinal || iCarroComKm >= 0;
    const iVeiculo = [MARCA_COM_ANO.exec(r4)?.index ?? -1, iCarroComKm].filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? 0;
    let iSinalDoCorte = iSinal; // o corte é no ÚLTIMO sinal antes do objeto: "seminova, negociável, 4.500 horas, aceito Hilux 2015" guarda as horas
    if (iObjeto >= 0) for (const m of r4.matchAll(SINAL_DE_PAGAMENTO_G)) { if (m.index < iSinal + iObjeto) iSinalDoCorte = m.index; else break; }
    const iCorte = objetoComNumero ? iSinalDoCorte : iVeiculo;
    if (ESTADO_INICIO.test(r4) && !composicao && !trocaNaCondicao) return null; // "Condição: Seminova, Ano 2018, 4.321 h - aceito pix": estado da máquina, as formas de pagamento saem no corte por segmento
    if (ESTADO_INICIO.test(r4) && !composicao) return { resto: MAQUINA_ANTES.test(r4.slice(0, iCorte)) ? r4.slice(0, iCorte) : "", estoque: false };
    return composicao || (objeto && (PAGAMENTO_NO_RESTO.test(r4) || ACEITO_NA_CONDICAO.test(r4))) ? { resto: "", estoque: false } : null; // "Condição: Muito boa, 4.500 horas, à vista" é a máquina; "Condição: aceito Hilux • Ano 2011" é pagamento
  }
  const resto = l.slice(c[0].length).trim();
  const estoque = !!c[2];
  const lista = estoque && /[,;/|+&]|\s+(?:e|ou)\s+|\s-\s.*\s-\s/i.test(resto); // "Compramos e vendemos: Cat 320D, Cat 330B": estoque, não a máquina
  const composicao = !estoque && COMPOSICAO.test(resto); // "Aceito pix: 100 mil + Valtra BM 125 2010"
  return { resto: !resto || lista || composicao || TROCA_DA_MAQUINA.test(resto) ? "" : resto, estoque };
}
// Para ano/horas/km: igual a TROCA, mas "troca de óleo/filtro/esteira…" é manutenção da máquina, não troca comercial.
const PECA_DE_MAQUINA = String.raw`(?:\d+\s+)?(?:[óo]leo|filtros?|pneus?|correias?|esteiras?|mangueiras?|pe[çc]as?|lonas?|motor|motores|rolamentos?|bombas?|rolos?|roletes?|bicos?|dentes?|l[âa]minas?|ca[çc]ambas?|cilindros?|buchas?|pinos?|baterias?|l[âa]mpadas?|fluidos?|graxa|sapatas?|corrente|coroa|pinh[ãa]o|embreagem|c[âa]mbio|transmiss[ãa]o|radiador|vedadores?|retentores?|juntas?|kit|jogo|conjunto|vidros?|para-?brisas?|bancos?|cabines?|far[óo]is|far[óo]l|molas?|lataria|pintura|tapetes?|forros?|alternador(?:es)?|turbina|cabos?|cardan|eixos?|diferencial|redutor|estofad[oa]s?|volante|pedais|facas?|pontas?|capota|travas?|parafusos?|mancais|mancal|piv[ôo]s?|v[áa]lvulas?|chicotes?|mangotes?)(?![\p{L}])`;
const TROCA_COMERCIAL = new RegExp(TROCA.source.replace("|trocas?|", `|trocas?(?!\\s+d[eoa]s?\\s+${PECA_DE_MAQUINA})|`), "iu");
// Marcas que cortam a linha: troca/compra/pagamento e rodapé de estoque. A versão comercial deixa passar "troca de óleo/motor/rolamento…".
const CORTE = new RegExp(`${TROCA.source}|${RODAPE.source}`, "iu");
const CORTE_COMERCIAL = new RegExp(`${TROCA_COMERCIAL.source}|${RODAPE.source}`, "iu");
const linhaDeContato = (l) => CONTATO.test(l) || TELEFONE.test(l);
// Partes da linha que podem falar da máquina: o que vem antes do primeiro sinal de contato (telefone, @, "vendedor"…) e, se o
// contato for só um telefone, o que vem depois dele ("62 99999-8888 Escavadeira Cat 320D"). Sem contato, a linha inteira.
function partesSemContato(l) {
  const fones = [TELEFONE.exec(l), FONE_HIFEN.exec(l)].filter(Boolean);
  const troca = CORTE.exec(l);
  const marcas = [...fones, ROTULO_CONTATO.exec(l), DDD.exec(l), troca].filter(Boolean);
  if (!marcas.length) return [l];
  const corte = Math.min(...marcas.map((m) => m.index));
  if (troca && troca.index === corte && posTrocaDe(l, corte)) {
    // "Case 580 2012 5.000 horas na troca": o que vem antes é a máquina do cliente, nunca título. Com continuação ("na troca por trator")
    // ou com "Vendo" no começo, a máquina de antes é a que está à venda e a linha segue o caminho normal.
    const antes0 = l.slice(0, corte);
    const k = Math.max(antes0.lastIndexOf("|"), antes0.lastIndexOf("•"), antes0.lastIndexOf("·"));
    if (k > 0) return [antes0.slice(0, k).trim()].filter(Boolean); // "Cat 320D 2018 | Hilux 2015 na troca": a máquina do cliente é só o último segmento
    const so = [antes0.trim()].filter(Boolean);
    so.posTroca = true;
    return so;
  }
  let antes = l.slice(0, corte).trim();
  // Celular sem DDD (5 + 4) logo depois de um número solto de 3–4 algarismos ("Cat 3232 98123-4567"): o número pode ser
  // pedaço do telefone, então sai junto (a linha fica sem modelo e Júnior completa no ADM). Ano não conta.
  if (fones.some((m) => m.index === corte && /^\d{5}/.test(m[0]))) antes = antes.replace(/(?:^|\s)(?!(?:19|20)\d{2}$)\d{3,4}$/, "").trim();
  // O mesmo com o nono dígito solto antes do fixo-formato ("Cat 3232 9 9999-8888"): o "9" e o número antes dele saem junto.
  else if (/\s9$/.test(antes) && fones.some((m) => m.index === corte && /^\d{4}-\d{4}/.test(m[0]))) antes = antes.replace(/\s9$/, "").replace(/(?:^|\s)(?!(?:19|20)\d{2}$)\d{3,4}$/, "").trim();
  const partes = [antes];
  if (fones.length && !ROTULO_CONTATO.test(l) && !troca) partes.push(l.slice(Math.max(...fones.map((m) => m.index + m[0].length))).trim());
  return partes.filter(Boolean);
}
// Números em reais que o anúncio cita (preço, entrada, parcela, "250 mil"): um modelo nunca é igual a eles. Linha que COMEÇA
// com palavra de valor ("R$ …", "Valor", "Preço", "Por", "Aceito", "Pix", "Entrada"…) conta todos os números; nas demais só
// contam os números colados a uma palavra de valor ("por 250", "R$ 250", "12x de 5.000", "250 mil", "140k", "250 neg").
const INICIO_VALOR = /^(?:r\$|valor|pre[çc]o|entrada|parcelas?|aceito|por\s+(?:apenas\s+|somente\s+)?(?:r\$|\d)|pix|[àa] vista|avista|neg|negoci|fipe|apenas|somente|financi)/i;
const NUM_VALOR = String.raw`(\d[\d.,]*)`;
const DEPOIS_DE_VALOR = new RegExp(String.raw`(?:r\$|valor|pre[çc]o|\bpor|entrada|parcelas?|\d\s*x\s+de|a partir de)\s*:?\s*${NUM_VALOR}`, "gi");
// "140K" colado é série da marca (Cat 140K, 950K), não preço: o "k" só vale como preço separado ("250 k") — o colado o título decide.
const ANTES_DE_VALOR = new RegExp(String.raw`${NUM_VALOR}(?:\s*(?:mil\b|reais\b|real\b|neg|pix\b|[àa]\s+vista|avista)|\s+k\b)`, "gi");
function valoresCitados(linhas) {
  const v = [];
  const empurra = (bruto) => {
    const n = Number(bruto.replace(/[.,](?=\d{3}(?!\d))/g, "").replace(",", "."));
    if (Number.isFinite(n) && n >= 10) v.push(Math.round(n));
  };
  for (const bruto of linhas) {
    const depois = cabecalho(bruto)?.resto;
    const l = depois && /\p{L}{3}/u.test(depois) ? depois : bruto; // "Aceito pix: 250.000" (só número) continua sendo linha de valor
    for (const seg of l.split(/\s*[|•·]\s*/)) { // por segmento: "Aceito pix | Valtra BM 125 2010" só conta tudo no segmento que começa com palavra de valor
      if (INICIO_VALOR.test(seg)) { for (const m of seg.matchAll(/\d[\d.,]*/g)) empurra(m[0]); continue; }
      for (const m of seg.matchAll(DEPOIS_DE_VALOR)) empurra(m[1]);
      for (const m of seg.matchAll(ANTES_DE_VALOR)) empurra(m[1]);
    }
  }
  return v;
}
const ROTULO = /^(?:localiza[çc][ãa]o|localidade|local(?:\s+da\s+m[áa]quina)?|(?:munic[íi]pio|cidade)(?!\s+d[eoa]s?\s))(?:\s*\/\s*uf|\s+e\s+estado)?(?=[\s:–—-]|$)\s*[:–—-]?\s*/i;
const semAcento = (x) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").toLowerCase();
const ROTULO_DE = /^(?:munic[íi]pio|cidade)\s+d[eoa]s?\s/i; // "Cidade de Rio Verde - GO": rótulo que o PREFIXO_LUGAR de lib/municipios.js tira
// "Cidade Ocidental - GO" é o município inteiro; "Cidade - Rio Verde - GO" e "Local - X/UF" são rótulo + município.
const municipioInteiro = (x) => { const c = cidadeConhecida(x); return !!c && semAcento(x).startsWith(semAcento(c.split(" - ")[0])); };
// Linha que é só a cidade da máquina ("Rio Verde - GO", "Local: Rio Verde - GO"): fim de bloco de lista de troca ou de estoque.
const linhaDeCidade = (l) => { const limpa = !l.includes(":") && municipioInteiro(l) ? l : l.replace(ROTULO, ""); return !!localValido(limpa) && municipioInteiro(limpa); };
const HORA_DE_RELOGIO = String.raw`(?:(?:[01]\d|2[0-4])[0-5]\d\s*h(?:rs?|s)?|(?:[01]?\d|2[0-4])(?::[0-5]\d|h(?:rs?|s)?(?:[0-5]\d)?))(?![\p{L}\d])`;
const SEPARADOR_DE_HORARIO = String.raw`(?:[àa]s?|a|at[ée](?:\s+[àa]s)?|e|-|[\u{2013}\u{2014}]|~|\/)`;
const HORARIO_DE_ATENDIMENTO = new RegExp(String.raw`(?<![\p{L}\d.,])(?<!\d:)${HORA_DE_RELOGIO}\s*(?:${SEPARADOR_DE_HORARIO}\s*${HORA_DE_RELOGIO}|(?:[àa]s?|a|at[ée](?:\s+[àa]s)?)\s*(?:[01]\d|2[0-3])[0-5]\d(?![\p{L}\d.,]))`, "giu"); // "Atendimento:0800h - 1800h", "0800h às 1800", "Seg a Sex 0800h/1800h"; "4.500 h - 2018" e "1500 h - 2018" são horímetro
// Caracteres invisíveis (largura zero, hífen suave, controles de direção…): dentro de palavra ("tro\u200Bco") ou no lugar do espaço ("Troco\u200Bpor\u200BHilux"). Não dá para saber qual dos dois,
// então o anúncio é lido das duas formas (removendo e trocando por espaço) e o campo público em que elas discordam fica em branco.
const INVISIVEIS = /[\u200B-\u200F\u2060\uFEFF\u00AD\u202A-\u202E\u2061-\u2064\u2066-\u206F\u061C\u034F\u180B-\u180E\u3164\u115F\u1160\uFFA0\u17B4\u17B5\uFE00-\uFE0D\u{E0000}-\u{E007F}\u2800\u0000-\u0008\u000E-\u001F\u007F-\u009F]/gu; // sem FE0E/FE0F (seletores de emoji: o emoji de contato continua lido uma vez só)
export function lerAnuncio(textoBruto) {
  // O servidor já corta o texto em 5.000 caracteres (uma mensagem do WhatsApp tem no máximo 4.096); o teto aqui só protege chamadas diretas.
  const base = String(textoBruto || "").slice(0, 10_000).replace(/[\u2028\u2029\u0085]/g, "\n").replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\t\v\f]/g, " "); // espaço "duro" de texto copiado da web não pode esconder "na troca" nem "em estoque"
  const lido = lerAnuncioNormalizado(base.replace(INVISIVEIS, ""));
  const achados = base.match(INVISIVEIS);
  if (!achados) return lido;
  if (achados.every((c) => c.charCodeAt(0) === 0xAD)) return lido; // hífen suave só existe DENTRO de palavra ("Escava-deira", "Horí-metro"): a leitura sem ele é a certa, nunca troca um espaço
  const outro = lerAnuncioNormalizado(base.replace(/\u00AD/g, "").replace(INVISIVEIS, " ")); // o hífen suave só existe dentro de palavra: sai nas duas leituras, os demais invisíveis podem estar no lugar do espaço
  const mesmoTexto = (a, b) => a.replace(/\s+/g, "").toLowerCase() === b.replace(/\s+/g, "").toLowerCase(); // "320D" e "320 D": só o espaço muda, o dado é o mesmo
  for (const campo of ["ano", "horas"]) if (lido[campo] !== outro[campo]) lido[campo] = "";
  for (const campo of ["titulo", "cidadePublica"]) if (!mesmoTexto(lido[campo], outro[campo])) lido[campo] = ""; // o invisível pode estar no lugar do espaço ("ou\u200Btroco"): campo público em que as leituras discordam fica em branco
  return lido;
}
function lerAnuncioNormalizado(texto) {
  // Linhas limpas. Depois de uma linha terminada em ":" que abre lista de troca ou de estoque ("Aceito troca em:", "Confira nossas outras máquinas:"),
  // as linhas seguintes são de OUTRAS máquinas até a linha em branco, o preço (R$) ou a cidade.
  const linhas = [];
  let bloco = false;
  let condicional = false; // marcador de troca com seta depois da máquina: a próxima linha decide se abre a lista
  // Já li o anúncio da própria máquina? (linha com máquina e modelo, de preço ou de cidade): só depois dele "Em estoque …" é rodapé.
  let verificadas = 0;
  let viuMaquina = false; // linha com máquina e modelo, com tipo de máquina ("Trator …") ou de venda ("Vendo …")
  let viuAnuncio = false; // ... ou de preço, ou de cidade
  const examina = () => {
    while (!(viuMaquina && viuAnuncio) && verificadas < linhas.length) {
      const x = linhas[verificadas++];
      if (analisarLinha(x, { valores: [] }).comModelo || temTipo(x) || (COM_VENDA.test(x) && /[\p{L}\d]/u.test(x.replace(COM_VENDA, "")))) viuMaquina = viuAnuncio = true; // "Vendo Trator Zetor 7745" é anúncio mesmo sem modelo reconhecido
      else if (PRECO_NO_INICIO.test(x) || linhaDeCidade(x)) viuAnuncio = true;
    }
  };
  const DESCRICAO_NO_INICIO = new RegExp(String.raw`^[^\p{L}\d]*(?:m[áa]quina|equipamento|unidade|para|desde|com|sem|em|de|at[ée]|na|no|j[áa]|todo|toda|todos|todas|${ESTADO_PALAVRAS})(?![\p{L}])`, "iu"); // "Em estoque. Máquina com 4.500 horas", "Disponível para ver 7 dias": descrição
  for (const crua of String(texto || "").split(/\r\n|\r|\n/)) {
    const l = limparLinha(crua);
    if (!l) continue; // linha em branco ou só emoji (seta) não encerra o bloco
    if (condicional) { condicional = false; if (!DADO_NO_INICIO.test(l) || VEICULO_COM_ANO.test(l)) bloco = true; } // "Hilux 2015", "Case 580N 2012" depois de "aceito troca 👇": objeto da troca
    if (bloco) {
      const pc = PRECO_COM_CIDADE.exec(l);
      if (!PRECO_NO_INICIO.test(l) && !linhaDeCidade(l) && !(pc && linhaDeCidade(pc[1]))) continue;
      bloco = false;
    }
    // "Em estoque …" / "Disponíveis: …": abertura do anúncio da própria máquina ("EM ESTOQUE ESCAVADEIRA CAT 320D, ANO 2018") OU rodapé de outras.
    // É rodapé (abre bloco) se lista duas ou mais máquinas, ou se vem depois do anúncio e fala de outra máquina ou de número que não é dado ("Em estoque, Hilux 2015 80.000 km").
    const semNumero = l.replace(/^[^\p{L}\d]*(?:\d{1,2}[.)]\s*)?/u, "");
    const aberta = ABERTURA_SOFT.exec(semNumero);
    if (aberta) {
      const depois = semNumero.slice(aberta[0].length);
      examina();
      const trechoDepois = analisarLinha(depois, { valores: [] }).trecho;
      // Máquina depois do anúncio (que já teve máquina com modelo) ou texto com número que não é dado nem descrição ("Em estoque, Hilux 2015 80.000 km"): rodapé.
      // Máquina logo depois de linha só de preço ou de cidade é o anúncio escrito fora de ordem ("Rio Verde - GO\nEm estoque: Cat 320D 2018").
      if (maisDeUmaMaquina(depois) || (viuMaquina && trechoDepois) || (viuAnuncio && !trechoDepois && NUMERO_DE_ITEM.test(depois) && !DADO_NO_INICIO.test(depois) && !DESCRICAO_NO_INICIO.test(depois))) { bloco = true; continue; }
    }
    linhas.push(l);
    // "Entrada:" / "Dou de entrada:" e "Aceito troca em:" / "Confira nossas outras máquinas 👇": as linhas seguintes são de outras máquinas.
    if (apontaParaLista(crua)) {
      const abre = ENTRADA.test(l) ? (ENTRADA_FACILITADA.test(l) ? abreLista(l, crua) || "condicional" : true) : abreLista(l, crua); // "Entrada facilitada com seu carro 👇": a linha seguinte decide
      if (abre === "condicional") condicional = true; else if (abre) bloco = true;
    }
  }
  const tudo = linhas.join("\n");
  const ruido = /^(vendo|vende-se|vendo ou troco|oportunidade|repasse|promo[çc][ãa]o|aten[çc][ãa]o|bom dia|boa tarde|boa noite)\b[!.:]*$/i;
  // Linha que não descreve a máquina à venda: dado (ano, preço…), condição, troca/compra ou cidade.
  const informativaBruta = /^(?:(?:ano|hor[íi]metro|horas?|km|valor|pre[çc]o|r\$|nf|nota|financiamento|financio|entrada|dou entrada|parcelas?|aceito|aceitamos|fa[çc]o|pego|pegando|pago|troco|troca|trocas|permuto|permuta|compro|procuro|local|cidade|localiza[çc][ãa]o|publicad|postad|data\b|https?:)|(?:aceita|pega|pegamos|compramos|procura-se|busco|quero comprar|tenho tamb[ée]m|tamb[ée]m tenho|temos tamb[ée]m|tamb[ée]m temos|veja tamb[ée]m|outras ofertas|na troca|como parte do pagamento|estoque|nosso estoque|outras? m[áa]quinas|mais m[áa]quinas|demais m[áa]quinas|outros modelos|consulte|veja mais|mais an[úu]ncios|outros an[úu]ncios|cat[áa]logo|visite|siga|tamb[ée]m vendemos|vendemos tamb[ée]m|trabalhamos com)(?![\p{L}\d])|confira\s+tamb[ée]m|confira\s*:)/iu;
  const informativa = informativaBruta;
  const valores = valoresCitados(linhas);
  // Título = a linha que fala da máquina, reduzida ao trecho público pela gramática fechada de lib/titulo-publico.js
  // (tipo + marca + modelo + ano/tração/kVA). Sem saudação, dado, cidade, contato, nome de vendedor ou de revenda, telefone
  // (com ou sem DDD), link, perfil, preço sem "R$", placa ou código (regra 3). Linha de contato é descartada inteira.
  // Vale a primeira linha com MODELO; se nenhuma tiver, a primeira com tipo + marca. Sem nenhuma, o ADM pede o título.
  let tipoPendente = ""; // linha só com o tipo ("PÁ CARREGADEIRA") junta com a linha seguinte ("CAT 950K")
  let titulo = "";
  let semModelo = "";
  let daLoja = ""; // linha com slogan de revenda ("Compro e vendo: …"): só vale se nenhuma outra linha der título
  let linhaDaLoja = "";
  let daAbertura = ""; // "EM ESTOQUE ESCAVADEIRA CAT 320D 2018", "Disponíveis: …": só vale se nenhuma outra linha der título
  for (const bruto of linhas) {
    const cab = cabecalho(bruto);
    if (cab?.resto === "") continue; // cabeçalho sem máquina (vazio, lista de modelos, troca como entrada, composição de pagamento)
    const l = cab ? cab.resto : bruto;
    const semEnfeite = l.replace(/^[^\p{L}\d]*(?:\d{1,2}[.)]\s*)?/u, ""); // "• Estoque: …", "1) Confira também: …"
    if (ruido.test(semEnfeite) || informativa.test(semEnfeite) || /^[\d\s.,/-]+$/.test(l)) continue;
    if (CORTE.exec(semEnfeite)?.index === 0) continue; // troca ou rodapé logo no começo: nada ali é a máquina à venda
    const aberto = ABERTURA_SOFT.exec(semEnfeite);
    const analisada = aberto ? semEnfeite.slice(aberto[0].length) : l;
    // Só o que vem antes de telefone, "falar com", @… ("CAT 320D - (62) 99999-8888" -> "CAT 320D").
    const partes = partesSemContato(analisada);
    const achados = partes.map((parte) => ({ parte, ...analisarLinha(parte, { valores }) }))
      .filter((a) => a.trecho && !lojaLogoDepois(a.parte, a.trecho)); // "Volvo F7 Peças e Serviços", "New Holland T7 Tratores"
    const { trecho, comModelo } = achados.find((a) => a.comModelo) ?? achados[0] ?? { trecho: "", comModelo: false };
    if (trecho) {
      const junto = temTipo(trecho) || !tipoPendente ? trecho : `${tipoPendente} ${trecho}`;
      const completo = tituloEhLimpo(junto) ? junto : trecho; // "Trator" + "Scania P310" não forma título: fica só o trecho
      if (cab?.estoque) { if (!daLoja) { daLoja = completo; linhaDaLoja = bruto; } continue; }
      if (aberto) { daAbertura ||= completo; continue; }
      if (partes.posTroca) continue; // máquina do cliente ("Case 580 2012 5.000 h na troca"): nunca é o título
      if (comModelo) { titulo = completo; break; }
      if (!semModelo) semModelo = completo;
      continue;
    }
    tipoPendente = soTipo(l) || tipoPendente;
  }
  const tituloNormal = titulo || semModelo || daAbertura;
  const linhaUsadaDaLoja = tituloNormal ? "" : linhaDaLoja; // slogan de revenda só dá ano/horas/km se foi ELE que deu o título
  titulo = (tituloNormal || daLoja).replace(TELEFONE_G, "").replace(/\s{2,}/g, " ").trim().slice(0, 120);
  // Ano: o informado ("Ano 2018", "Modelo 2018"), o do título, ou uma linha que seja só o ano. Nunca de linha de contato,
  // data, preço, horímetro ou código ("Ref 2019", "Placa ABC-2012", fim de telefone).
  const anoMax = new Date().getFullYear() + 1;
  // Linhas que podem dar ano, horas e km: sem data, e cortadas no primeiro sinal de contato (telefone, "vendedor", emoji de pessoa…) ou de
  // troca/compra/pagamento — o que vem depois é OUTRA máquina ("Cat 320D, aceito troca em Case 580 2012 de 5.000 horas") ou o vendedor.
  // "Aceito pix: …" vale pelo resto; "Compro e vendo: …" não vale.
  // Corte em duas etapas: contato (telefone, @, "vendedor"…) corta a linha inteira; troca/rodapé corta só o segmento (separados por | • ·).
  // { texto: o que sobra do segmento, fim: o que vem depois na linha é o objeto da troca ou outro anúncio e também sai }.
  const TROCA_NO_INICIO = /^(?:aceit\p{L}*|receb\p{L}*|peg\p{L}*)\s+(?:trocas?|permutas?)/iu;
  const RODAPE_COM_DOIS_PONTOS = /(?:nosso|nossa|nossos|nossas)\s+(?:estoque|m[áa]quinas|modelos|ofertas|an[úu]ncios)\s*[:：]/iu;
  const ANO_PALAVRA = String.raw`(?:19|20)\d{2}\s+${PALAVRA_DE_VEICULO}`; // "2011 Hilux 88.888 km": ano + veículo
  const SEGUE_OBJETO = new RegExp(String.raw`^\s*(?:[,;:]|\s-|\.(?=\s+\p{Lu}))\s*(?=[\p{L}\d])(?!(?:pix|cart[ãa]o|financ\p{L}*|cons[óo]rcio|cheque|boleto|dinheiro|carta|propostas?|[àa]\s+vista|avista|\d{1,3}\s*x)(?![\p{L}\d]))(?!peg(?:o|a|amos|ando)\s+(?:de\s+primeira|bem|mal|tudo|qualquer|r[áa]pido|f[áa]cil|firme|pesad[oa]|forte|servi[çc]os?|trabalhos?|obras?|em\s+(?:qualquer|tudo|todo))(?![\p{L}\d]))(?!(?:ano|modelo|mod|hor[íi]metro|horas?|hrs?|km|valor|pre[çc]o|revisad[oa]|revis[ãa]o|garantia|manuten[çc][ãa]o|motor|pneus?|inspe[çc][ãa]o|laudo|seguro|reforma|pintura|lataria)(?![\p{L}])|r\$|(?!${ANO_PALAVRA})\d)(?=(?:(?!\s[\u{2013}\u{2014}-]\s)[^,;|•·\n])*\d|(?:(?!\s[\u{2013}\u{2014}-]\s)[^,;|•·\n])*?${OBJETO_SEM_NUMERO.source})`, "iu"); // objeto da troca tem número (ano, km) ou é veículo: "aceito pix, Hilux 2015", "aceito pix, 2011 Hilux 88.888 km"; "aceito pix - Revisada - Ano 2015 - 4.500 h" não corta
  const ENTRADA_FACILITADA_COM_OBJETO = /^\s*(?:facilitad|reduzid|m[íi]nim|parcelad|zero|baixa|a\s+combinar|combinar)\p{L}*\s*(?:com|de|em|no|na|c\/)\s+(?:(?:o|a|um|uma|seu|sua|teu|tua)\s+)*(?:carros?|motos?|ve[íi]culos?|caminhonetes?|camionetes?|picapes?|pick-?ups?|caminh[ãa]o|terrenos?|im[óo]ve(?:l|is)|gado|casas?|apartamentos?)(?![\p{L}\d])/iu;
  const VOCAB_DE_PAGAMENTO = /(?<![\p{L}\d])(?:pix|cart[ãa]o|cart[õo]es|d[ée]bito|cr[ée]dito|financ\p{L}*|cons[óo]rcio|cheque|boleto|dinheiro|[àa]\s+vista|avista|parcel\p{L}*|negoci\p{L}*|facilitad\p{L}*|reduzid\p{L}*|m[íi]nim\p{L}*|combinar|combinad\p{L}*|bndes|finame|cdc|leasing|carta|banco|bancos|banc[áa]ri\p{L}*|via|pel[ao]s?|por|a|o|e|ou|de|do|da|em|no|na|at[ée]|com|sem|mais|juros|taxa|taxas|saldo|restante|resto|mil|k|reais?|r\$|x|entrada|parte|zero|baixa|prazo|dias|meses|vezes|total|valor|ano|modelo|mod|hor[íi]metro|horas?|hrs?|km|pre[çc]o|aceit(?:o|a|amos)|troc(?:o|a|amos)|permut(?:o|a|amos)|ted|doc|sobre|ao|[àa]|mensa(?:l|is)|fix[ao]s?|iguais|anos|presta[çc](?:[ãa]o|[õo]es)|ato|compra|assinatura|contrato|retirada|entrega|plano|safra|moderfrota|pronampe|inovagro|prodecoop|pronaf|sicredi|sicoob|bradesco|ita[úu]|santander|caixa|cresol|bancoob|banrisul|brasil|bb|cento|percent\p{L}*|metade|ter[çc]o|garantia|frete|h|hs|m[êe]s|apenas|somente|s[óo]|m[áa]xim[oa]|partir|consult\p{L}*|super|muito|cada|vencimento|depois|ap[óo]s|quando|sinal|direto|car[êe]ncia|promiss[óo]rias?|notas?|duplicatas?|cheques|trimestrais|semestrais|anuais|safras|colheitas?|sacas?|soja|gr[ãa]os|milho|caf[ée]|contemplad\p{L}*|cnh|bnb|nordeste|rabobank|fco|econ[ôo]mica|federal|d[óo]lar(?:es)?|primeir[ao]|segund[ao]|terceir[ao]|cinquenta|cem|trinta|vinte|quarenta|sessenta|setenta|oitenta|noventa|duzentos|trezentos|dez|quinze|lance|liberad\p{L}*|aprovad\p{L}*|tabela|price|sac|vari[áa]vel|subsidiad\p{L}*|programa|corre[çc][ãa]o|ipca|selic|cdi|cliente|comprador|quitad\p{L}*|fechad\p{L}*|f[áa]cil|simples|flex[íi]vel|negoci[áa]vel|ajust[áa]vel|imediat\p{L}*|pronta|pronto|local)(?![\p{L}\d])/giu;
  const OBJETO_FRASE_SEGUINTE = new RegExp(String.raw`(?<![\p{L}\d])(?:(?:${ARTIGO_INDEFINIDO}\s+){1,3}${SUBSTANTIVO_DE_TROCA}|${SUBSTANTIVO_DE_TROCA}(?:\s+[\p{L}\d-]+){0,2}\s+(?:19|20)\d{2}(?![\p{L}\d])|(?:19|20)\d{2}\s+(?:[\p{L}\d-]+\s+){0,2}${SUBSTANTIVO_DE_TROCA}|${MODELO_SOLTO})`, "iu"); // frase depois da primeira: "Pix. Hilux 2016", "30%. Seu Corsa", "pix. S10"; "Máquina revisada" e "Cat 320D" descrevem a máquina à venda
  const BANCO_NO_PAGAMENTO = /(?<![\p{L}\d])(?:(?:banco|financeira|cr[ée]dito)\s+(?:d[aoe]s?\s+)?\p{L}+(?:\s+(?:deere|holland|ferguson|financial|industrial|brasil|nordeste|amaz[ôo]nia))?|(?:john\s+deere|cat|caterpillar|case|new\s+holland|volvo|massey(?:\s+ferguson)?|jcb|komatsu|valtra|agco|cnh)\s+(?:financ\p{L}*|capital|credit))(?![\p{L}\d])/giu; // "Banco John Deere", "Cat Financial": banco ou financeira da marca não é objeto
  const entradaPagaComObjeto = (d) => { const fr = d.split(/[.!?](?=\s|$)/u); const limpa = fr[0].replace(BANCO_NO_PAGAMENTO, " ").replace(/(?<![\p{L}\d])(?:d[oa]|sobre\s+[ao])\s+(?:valor|pre[çc]o|total)\s+(?:d[aoe]s?\s+)?(?:m[áa]quina|equipamento|bem|neg[óo]cio|compra)(?![\p{L}\d])/giu, " ").replace(/(?<=\d\s*%\s*)d[aoe]s?\s+(?:m[áa]quina|equipamento|neg[óo]cio|compra)(?![\p{L}\d])/giu, " ").replace(/r\$/giu, " ").replace(/(?<![\p{L}\d])[cps]\/(?!\d)/giu, " ").replace(/[ªº]/gu, " ").replace(/(?<![\p{L}\d])a\.\s?m\.?/giu, " ").replace(VOCAB_DE_PAGAMENTO, " ").replace(/(?<=\d)\s*(?:x|k|mil)(?![\p{L}\d])/giu, " "); return /\p{L}/u.test(limpa) || fr.slice(1).some((f) => OBJETO_FRASE_SEGUINTE.test(f)); }; // "Entrada: pix ou Hilux 2016", "Entrada: 30% ou trator Valtra": só valor se depois da forma de pagamento não sobra palavra de objeto
  // Etiqueta de troca no segmento ("Pego carro na troca", "Dou de entrada 30%", "Aceito troca"): com ano no objeto ("Aceito troca - Hilux 2015") ou frase incompleta
  // ("Aceito troca em", "Troco por:"), o objeto continua no próximo segmento e tudo dali sai; completa, o próximo segmento só sai se não for dado ("solto").
  const ANO_NO_TEXTO = /(?<!\d)(?:19|20)\d{2}(?!\d)/;
  const OBJETO_INCOMPLETO = /(?:[:：]|(?<![\p{L}\d])(?:em|de|por|como|na|no|pelo|pela|com|para|pra)(?![\p{L}\d]))[^\p{L}\d]*$/iu;
  const FECHA_ETIQUETA = /(?<![\p{L}\d])(?:troco|troca|permuta|entrada|pagamento)(?![\p{L}\d])/iu; // "Aceito carro" ainda tem objeto ("| 60.000 km" é do carro); "Pego carro na troca" e "Vendo ou troco" não
  const PAGTO_ETIQUETA = /^\s*(?:(?:o|a|os|as|seu|sua)\s+)?(?:pix|cart[ãa]o|financ\p{L}*|cons[óo]rcio|cheque|boleto|dinheiro|carta|propostas?|ofertas?|negoci\p{L}*|[àa]\s+vista|avista)(?![\p{L}\d])/iu; // "aceito pix ou cartão": forma de pagamento, sem objeto
  const PREPOSICAO_FORTE_DE_OBJETO = /^\s*(?:(?:por|pra|para|pel[ao]s?)(?![\p{L}\d])|p\/)[\s:\uFF1A\u2192\u27A1\u279C\u2794>\-\u2013\u2014]*[\p{L}\d]/iu;
  const PREPOSICAO_DE_OBJETO = /^\s*(?:(?:por|pra|para|pel[ao]s?|em|com|na|no|num|numa|nuns|numas)(?![\p{L}\d])|p\/)[\s:\uFF1A\u2192\u27A1\u279C\u2794>\-\u2013\u2014]*[\p{L}\d]/iu;
  const TROCA_COM_PREPOSICAO = /(?<![\p{L}\d])(?:troc\p{L}*|permut\p{L}*|diferen[çc]a)\s+(?:(?:por|pra|para|pel[ao]s?|em|com|na|no|num|numa|nuns|numas)(?![\p{L}\d])|p\/)[\s:\uFF1A\u2192\u27A1\u279C\u2794>\-\u2013\u2014]*(?!(?:volta|torna|saldo|dinheiro|diferen|pix|cart|financ|valor|menor|maior|melhor|igual|equivalente|proposta|oferta|negoci|avalia|r\$)|\d[\d.,]*\s*(?:mil|k|reais|real|%)(?![\p{L}\d])|\d{1,3}(?:[.,]\d{3})+(?!\d)|\d{5,})[\p{L}\d]/iu; // "Aceito troca por Hilux | 88.888 km": o objeto está escrito // "troco por Hilux", "troco por: Hilux", "aceito troca em carro": o objeto vem logo depois
  const TROCA_OU_VEICULO = new RegExp(String.raw`(?<![\p{L}\d])(?:troc\p{L}*|permut\p{L}*|diferen[çc]a|carros?|motos?|ve[íi]culos?|caminhonetes?|camionetes?|picapes?)(?![\p{L}\d])|${OBJETO_SEM_NUMERO.source}`, "iu"); // "aceito pix ou troca", "aceito pix e carro": a forma de pagamento não fecha a frase
  const fimDaEtiqueta = (marcador, resto) => (ANO_NO_TEXTO.test(resto) || OBJETO_INCOMPLETO.test(resto) ? true : PAGTO_ETIQUETA.test(resto) && !TROCA_OU_VEICULO.test(resto) ? false : !FECHA_ETIQUETA.test(marcador + resto) || PREPOSICAO_DE_OBJETO.test(resto) || PREPOSICAO_FORTE_DE_OBJETO.test(resto.replace(/^[\s!?\u2026\p{Extended_Pictographic}\u{FE0F}]+/u, "")) || sloganComObjeto(resto) || TROCA_COM_PREPOSICAO.test(marcador + resto) || OBJETO_GENERICO.test(resto) ? "objeto" : "solto");
  // "solto": etiqueta completa ("Aceito troca", "Vendo ou troco"), o segmento seguinte é dado se começar por dado. "objeto": o objeto está escrito, mas sem número ("Troca com Hilux",
  // "Aceito carro", "aceito troca em carro"): o segmento seguinte só é dado se for rotulado ("Ano 2018", "Horímetro 4.500"); "80.000 km" solto é do objeto.
  // Marcador que não é de troca ("Temos também Case 580N 2003", "Veja mais máquinas", "Confira nosso estoque"): leva o próximo segmento só se introduz outro item;
  // "veja mais fotos", "siga-nos no Instagram" não.
  const OUTRO_ITEM = /tamb[ée]m|trabalhamos|m[áa]quinas|modelos|an[úu]ncios|ofertas|estoque|cat[áa]logo|equipamentos/i;
  const LISTA_NO_INICIO = /^\s*(?:(?:as|nossas?|nossos|outras?|todas?\s+as)\s+)*(?:m[áa]quinas|modelos|an[úu]ncios|ofertas|equipamentos|op[çc][õo]es|estoque|cat[áa]logo)/i;
  const fimDoMarcador = (m, resto, padrao) => (TROCA_TIPO.test(m) ? fimDaEtiqueta(m, resto) : /diferen[çc]a/i.test(m) ? (ANO_NO_TEXTO.test(resto) || OBJETO_INCOMPLETO.test(resto) ? true : PREPOSICAO_DE_OBJETO.test(resto) || OBJETO_GENERICO.test(resto) || /[\p{L}\d]/u.test(resto.replace(/^[\s:\u{2013}\u{2014}-]*/u, "")) ? "objeto" : "solto") : /financ|entra\s+n/i.test(m) ? padrao : OUTRO_ITEM.test(m) || LISTA_NO_INICIO.test(resto) || ANO_NO_TEXTO.test(resto) || OBJETO_INCOMPLETO.test(resto) || !!analisarLinha(resto, { valores }).trecho);
  const PAGAMENTO_E_OBJETO = new RegExp(String.raw`(?<![\p{L}\d])(?:aceit|receb|peg)\p{L}*\s+(?:(?:pix|cart[ãa]o|cart[õo]es|financiamento|dinheiro|cheque|boleto|cons[óo]rcio|carta|[àa]\s+vista|avista|d[ée]bito|cr[ée]dito)\s*(?:,|;|\/|e|ou)\s*)+(?:o\s+|um\s+|uma\s+|seu\s+|sua\s+)?(?:${OBJETO_PALAVRAS}|${VEICULOS_COMUNS}|${CARROS_MODELOS}|${CARRO_DE_LISTA}|${MAQUINA_NA_TROCA.source}|${MARCA_DE_MAQUINA.source})(?![\p{L}\d])(?:\s+[\p{L}\d-]{1,6}){0,2}[^\p{L}\d]*$`, "iu");
  const soHorasDaMaquina = (resto) => { // "aceito pix, cartão, com 4.500 horas", "aceito pix. Equipamento com 4.500 h": o primeiro número do trecho é horas e antes dele não há veículo nem máquina de troca
    const seg = resto.replace(/^[^\p{L}\d]*/u, "").split(/[,;|•·\n]|\s[\u{2013}\u{2014}-]\s/u)[0], n = /\d/.exec(seg);
    return !!n && !MAQUINA_NA_TROCA.test(seg.slice(0, n.index)) && !MARCA_DE_MAQUINA.test(seg.slice(0, n.index)) && !OBJETO_SEM_NUMERO.test(seg.slice(0, n.index)) && !nomePropioNaTroca(seg.slice(0, n.index)) && HORAS_NO_INICIO.test(seg.slice(n.index));
  };
  const segmentoSemTroca = (s00) => {
    const s0 = s00.replace(/(?<![\p{L}\d])(troc\p{L}*|permut\p{L}*)-se(?![\p{L}\d])/giu, "$1"); // "Vende-se ou troca-se por trator": "-se" não muda o sentido
    const semEnfeite = s0.replace(/^[^\p{L}\d]*(?:\d{1,2}[.)]\s*)?/u, "");
    const ent = ENTRADA.exec(semEnfeite);
    if (ent) { // segmento "Entrada" sozinho ou com objeto ("Entrada | Hilux 2015 | 80.000 km", "Entrada Hilux 2015"): o que vem depois é a máquina do cliente; "Entrada R$ 50.000" e "Entrada 30%" são só valor
      const depoisEnt = semEnfeite.slice(ent[0].length);
      if (/^[\s:\u{2013}\u{2014}-]*$/u.test(depoisEnt)) return { texto: "", fim: "solto" }; // "| Entrada |": o próximo segmento é o objeto, a menos que seja dado ("R$ 50.000")
      if (ENTRADA_FACILITADA_COM_OBJETO.test(depoisEnt)) return { texto: "", fim: "objeto" };
      if (entradaPagaComObjeto(depoisEnt)) return { texto: "", fim: true }; // "Entrada facilitada com seu carro | 2009 Gol 80.000 km": o objeto vem no segmento seguinte
    }
    const cond = INICIO_CONDICAO.exec(semEnfeite);
    if (cond?.index === 0 && TROCA_NO_INICIO.test(cond[0])) return { texto: "", fim: fimDaEtiqueta(cond[0], semEnfeite.slice(cond[0].length)) }; // "Aceito troca - Hilux 2015 80.000 km": o objeto vem depois; "| Aceito troca |" sozinho é só etiqueta
    let s = s0;
    const rm = RODAPE_COM_DOIS_PONTOS.exec(s);
    if (rm && analisarLinha(s.slice(0, rm.index), { valores }).comModelo) s = s.slice(0, rm.index); // "Cat 320D 2018 - nosso estoque: Case 580 2012 3.000 horas"
    let cortou = false;
    for (const m of s.matchAll(CONDICAO_SIMPLES)) { const depoisC = s.slice(m.index + m[0].length); if (SEGUE_OBJETO.test(depoisC) && !soHorasDaMaquina(depoisC)) { s = s.slice(0, m.index); cortou = true; break; } } // "Aceito pix, Valtra BM 125 2010", "- aceito pix, Hilux 2015 80.000 km": depois vem a máquina do cliente
    const po = cortou ? null : PAGAMENTO_E_OBJETO.exec(s);
    if (po) return { texto: s.slice(0, po.index).trim(), fim: "objeto" }; // "Aceito pix e carro | Ano 2014, 80.000 km": o carro é o objeto, o dado seguinte é dele
    let fimDaTroca = -1;
    for (const m of s.matchAll(CONDICAO_SIMPLES)) if (/troca|permuta|entrada/i.test(m[0])) fimDaTroca = m.index + m[0].length;
    const condicaoFinal = fimDaTroca >= 0 && !/[\p{L}\d]/u.test(s.slice(fimDaTroca).replace(CONDICAO_SIMPLES, "")); // "Cat 320D 2018 - aceito troca, financio | Hilux 2015 80.000 km": depois da troca só há condições; o segmento seguinte pode ser o objeto
    const x = s.replace(CONDICAO_SIMPLES, " "); // "Aceito cartão, Ano 2015, 4.500 h": só a condição sai
    const troca = CORTE_COMERCIAL.exec(x);
    if (!troca) return { texto: x.trim(), fim: cortou ? true : condicaoFinal ? "solto" : false }; // com objeto da troca no resto do segmento, o próximo segmento pode continuar o objeto ("| 80.000 km")
    if (posTrocaDe(x, troca.index)) return { texto: "", fim: true }; // "Hilux 2015 80.000 km na troca"
    let antes = x.slice(0, troca.index);
    if (COM_VENDA.test(x) && POS_FRASE.test(x.slice(troca.index))) { const base = Math.max(0, antes.length - 300), o = OBJETO_DEPOIS_DE_SEPARADOR.exec(antes.slice(base)); if (o && (!/^\s[\u{2013}\u{2014}-]\s/u.test(o[0]) || ANO_NO_TEXTO.test(o[0]) || KM_NA_LINHA.test(o[0]) || OBJETO_SEM_NUMERO.test(o[0]) || analisarLinha(o[0].replace(/^[^\p{L}\d]+/u, ""), { valores }).comModelo)) antes = antes.slice(0, base + o.index); } // "Vendo Cat 320D 2018, Hilux 2015 80.000 km na troca"
    const fechada = /^\s*(?:de|como)\s+(?:entrada|parte\s+do\s+pagamento)(?![\p{L}\d])/iu.test(x.slice(troca.index + troca[0].length)); // "aceito de entrada": frase completa
    if (fechada) { // "Aceito de entrada": frase completa; com objeto escrito depois ("Aceito como entrada Hilux 2015", "Aceito como entrada trator Valtra"), o segmento seguinte é dele
      const depoisF = x.slice(troca.index + troca[0].length).replace(/^\s*(?:de|como)\s+(?:entrada|parte\s+do\s+pagamento)(?![\p{L}\d])/iu, "");
      return { texto: antes.trim(), fim: /[\p{L}\d]/u.test(depoisF) ? (ANO_NO_TEXTO.test(depoisF) || OBJETO_INCOMPLETO.test(depoisF) ? true : "objeto") : false };
    }
    if (!/^[^\p{L}\d]*$/u.test(antes)) { // marcador no MEIO do segmento ("Cat 320D 2018 - Temos também Case 580N 2003 | 7.777 h"): a frase termina no objeto, que pode seguir no próximo segmento
      const m = troca[0], resto = x.slice(troca.index + m.length);
      if (/(?:vendo|vende-se|vendemos)\s+ou\s*$/i.test(antes) && (!PREPOSICAO_DE_OBJETO.test(resto.replace(/^\s*[,;]/, "")) || sloganBenigno(resto)) && !OBJETO_INCOMPLETO.test(resto) && (!TROCA_ADIANTE.test(resto) || sloganBenigno(resto)) && !sloganComObjeto(resto) && !barraComObjeto(resto)) { // "Vendo ou troco Cat 320D 2018 • Horímetro 4.500": o slogan não traz objeto, a máquina é a do anúncio
        if (PEGO_NO_INICIO.test(resto)) { const dp = resto.replace(/^[^\p{L}\d]+/u, ""), rp = CORTE_COMERCIAL.test(dp) ? segmentoSemTroca(dp) : { texto: "", fim: true }; return { texto: [antes.trim(), rp.texto.trim()].filter(Boolean).join(" . "), fim: rp.fim }; } // "Vendo ou troco. Pego outro trator | 7.777 h": o que o slogan deixa não é a máquina do anúncio; vale a leitura do "Pego" como se estivesse no começo do segmento
        const fimS = PREPOSICAO_NO_SLOGAN.test(resto) ? sloganFim(resto) : -1, depois = fimS >= 0 ? resto.slice(fimS) : "";
        if (/[\p{L}\d]/u.test(depois)) { // "Vendo ou troco por motivo de saúde. Aceito Hilux 2016": o que sobra depois do motivo é outra frase e se lê como o resto do segmento
          const d = depois.replace(/^[^\p{L}\d]+/u, "");
          if (CORTE_COMERCIAL.test(d)) { const r = segmentoSemTroca(d); return { texto: [antes.trim(), r.texto.trim()].filter(Boolean).join(" . "), fim: r.fim }; } // outro marcador de troca depois do trecho ("em Rio Verde. Dou Hilux de entrada", "por saúde, pego outro trator 2016"): vale a leitura dele, como se estivesse no começo do segmento
          return { texto: analisarLinha(d, { valores }).comModelo ? antes.trim() : `${antes.trim()} . ${d}`, fim: false }; // "- Ano 2018 - Horímetro 4.500" fica; "- Escavadeira Cat 320D" (título depois do slogan) não entra
        }
        return { texto: antes.trim(), fim: false };
      }
      return { texto: antes.trim(), fim: barraComObjeto(resto) ? true : fimDoMarcador(m, resto, false) }; // "Vendo ou troco » pra Hilux | 90.000 km": o objeto está escrito, sem ano, e o dado seguinte é dele
    }
    // segmento que COMEÇA na troca ("Aceito | Hilux 2015"): o próximo é o objeto; etiqueta completa ("Pego carro na troca") não leva o próximo
    return { texto: "", fim: fimDoMarcador(troca[0], x.slice(troca.index + troca[0].length), true) };
  };
  const entradaSoValor = (x) => { // "Entrada: 30%", "Entrada: Pix", "Entrada facilitada": condição de pagamento, sem objeto
    const t = x.replace(/^[^\p{L}\d]*(?:\d{1,2}[.)]\s*)?/u, ""), e = ENTRADA.exec(t);
    if (!e) return false;
    const d = t.slice(e[0].length);
    return /[\p{L}\d]/u.test(d) && !ENTRADA_FACILITADA_COM_OBJETO.test(d) && !entradaPagaComObjeto(d);
  };
  const soAteOContato = (l) => {
    const c = cabecalho(l);
    let base = c ? (c.estoque ? (l === linhaUsadaDaLoja ? c.resto : "") : c.resto) : l;
    const semEnfeite = base.replace(/^[^\p{L}\d]*(?:\d{1,2}[.)]\s*)?/u, "");
    if (ENTRADA.test(base)) return ""; // "Entrada: Hilux 2015…" nunca dá ano, horas nem km
    const aberto = ABERTURA_SOFT.exec(semEnfeite);
    if (aberto) base = semEnfeite.slice(aberto[0].length); // "Em estoque, Horímetro 4500": só o que vem depois da abertura
    const contatos = [TELEFONE.exec(base), FONE_HIFEN.exec(base), ROTULO_CONTATO.exec(base), DDD.exec(base)].filter(Boolean);
    if (contatos.length) base = base.slice(0, Math.min(...contatos.map((m) => m.index)));
    const sobra = [];
    const segs = [];
    for (const x of base.split(/\s*[|•·]\s*|(?<=[.!?])\s+(?=(?:condi[çc](?:[õo]es|[ãa]o)|entrada)\s*:)/iu)) { // "Case 580N 2014. Condição: seminova, Strada 60.000 km, aceito pix": "Condição:" e "Entrada:" no meio da linha começam outro trecho
      if (segs.length && /(?:vendo|vende-se|vendemos)\s+ou\s+(?:troc|permut)(?:o|amos|a)(?:-se)?(?![\p{L}\d])/iu.test(segs[segs.length - 1]) && /^\s*(?:(?:por|pra|para|pel[ao]s?)(?![\p{L}\d])|p\/)/iu.test(x)) segs[segs.length - 1] += ` ${x.trim()}`; // "Vendo ou troco | por trator | 7.777 h": a preposição forte no segmento seguinte continua o slogan
      else segs.push(x);
    }
    for (const [i, seg] of segs.entries()) {
      let s = seg;
      if (i > 0) {
        if (/^[^\p{L}\d]*condi[çc](?:[õo]es|[ãa]o)\s*:/iu.test(s)) {
          let k = i + 1;
          while (k < segs.length && !(DADO_ROTULADO.test(segs[k]) || HORAS_NO_INICIO.test(segs[k]))) k++; // a "Condição:" vai até o próximo segmento rotulado
          const segsB = segs.slice(i, k), bloco = segsB.join(" | "), cs = cabecalho(bloco);
          if (cs && !cs.estoque) {
            if (cs.resto.trim()) sobra.push(cs.resto.trim());
            const blocoObj = segsB.filter((x, n) => n === 0 || !SEGMENTO_NEUTRO(x)).join(" | "); // segmento só de cidade ("Rio Verde - GO") ou de atendimento/frete/garantia sem objeto não é nome de objeto
            const objB = objetoDaTroca(blocoObj); // o objeto pode estar no segmento seguinte ("aceito troca • Weidemann 2016"); "Atendimento" e "Horário" são palavras de anúncio e não contam como nome
            if (!MAQUINA_NA_TROCA.test(semComponente(blocoObj)) && !MAQUINA_GENERICA.test(blocoObj) && !MARCA_DE_MAQUINA.test(semComponente(blocoObj).replace(CARRO_DE_MARCA_DUPLA, " ")) && !modeloNaTroca(objB) && !nomeCapitalizadoNaTroca(primeiraOracao(objB))) for (const [q, x] of segs.slice(k).entries()) if (/^[^\p{L}\d]*(?:hor[íi]metro|horas?)\s*[:=]?\s*\d/iu.test(x) || HORAS_NO_INICIO.test(x) || (ANO_SOZINHO.test(x) && !OBJETO_SEM_NUMERO.test(objB) && !VEICULO_NOMEADO.test(objB) && !ANO_NO_TEXTO.test(titulo) && !segs.slice(k + q + 1).some((y) => KM_NA_LINHA.test(y)))) sobra.push(x.trim()); // "• Condição: aceito carro • Ano 2018 • Horímetro 4.500": as horas da máquina continuam
            break;
          }
        } // "ZX200 • Condição: seminova, parte do pagamento: Ranger 2016 90.000 km": mesmo corte da linha que começa por "Condição:" // "ZX200 • Condição: seminova, parte do pagamento: Ranger 2016 90.000 km": mesmo corte da linha que começa por "Condição:"
        const sem = s.replace(/^[^\p{L}\d]*(?:\d{1,2}[.)]\s*)?/u, "");
        const ab = ABERTURA_SOFT.exec(sem);
        if (ab) { s = sem.slice(ab[0].length); if (analisarLinha(s, { valores }).trecho || (NUMERO_DE_ITEM.test(s) && !DADO_NO_INICIO.test(s) && !DESCRICAO_NO_INICIO.test(s))) break; } // "| Em estoque: Case 580 2012 3.000 horas", "| Em estoque: Hilux 2003 77.777 km": rodapé
      }
      const r = segmentoSemTroca(s);
      if (r.texto) sobra.push(r.texto);
      const marcaSo = i > 0 && r.fim && !r.texto ? POS_FRASE.exec(s.replace(/^[^\p{L}\d]*/u, "")) : null;
      if (marcaSo && !/[\p{L}\d]/u.test(s.replace(/^[^\p{L}\d]*/u, "").slice(marcaSo[0].length))) { // só o marcador ("| na troca"), sem cauda ("| Na troca avalio" é etiqueta da máquina)
        // "Cat 320D 2018 | Hilux 2015 | 80.000 km | na troca": os segmentos de antes, até o que traz a máquina do anúncio, são o objeto da troca
        while (sobra.length) {
          const t = analisarLinha(sobra[sobra.length - 1], { valores }).trecho;
          if (t && titulo && normaliza(titulo).includes(normaliza(t))) break;
          sobra.pop();
        }
      }
      if (r.fim === "solto" || r.fim === "objeto") { // etiqueta sozinha seguida de dado ("| Aceito troca | 4.500 horas", "| Pego carro na troca | Financio em 60x | Horímetro 7633"): o dado é da máquina
        let j = i + 1;
        const facilitada = r.fim === "solto" && FACILITADA_NO_FIM.test(s); // "| Entrada facilitada | Oportunidade! | 2013 | Horímetro 9.100": o enfeite não é o objeto
        const enfeite = (x) => facilitada && !DADO_NO_INICIO.test(x) && !OBJETO_SEM_NUMERO.test(x) && (ADORNO_COM_NUMERO.test(x) || !NUMERO_DE_ITEM.test(x));
        while (segs[j] !== undefined && (facilitada && !/[\p{L}\d]/u.test(segs[j]) || /[\p{L}\d]/u.test(segs[j]) && (!/[\p{L}\d]/u.test(segs[j].replace(CONDICAO_SIMPLES, "")) || SO_ESTADO.test(segs[j]) || enfeite(segs[j]) || entradaSoValor(segs[j])))) j++; // só condição de pagamento ("Financio em 60x"), estado ("Revisada"), enfeite ou segmento vazio (slogan "Vendo ou troco" já tirado da linha) no meio
        const alvo = segs[j];
        const obj = objetoDaTroca(s), porDiferenca = /diferen[çc]a/i.test(s);
        const trocaDeMaquina = MAQUINA_NA_TROCA.test(obj) || MAQUINA_GENERICA.test(obj) || MARCA_DE_MAQUINA.test(obj.replace(CARRO_DE_MARCA_DUPLA, " ")) || (r.fim === "objeto" ? nomePropioNaTroca(obj) : r.fim === "solto" && (modeloNaTroca(obj) || nomeCapitalizadoNaTroca(primeiraOracao(obj)))); // "Troco por trator | Horímetro 7.777", "Aceito troca em Case 580 | 8.100 h", "Troco por Volvo L60 | 7.777 h": o dado seguinte é da máquina da troca
        let dado = alvo !== undefined && !trocaDeMaquina && (r.fim === "solto" ? DADO_NO_INICIO.test(alvo) : DADO_ROTULADO.test(alvo) || HORAS_NO_INICIO.test(alvo)) && !VEICULO_COM_ANO.test(alvo); // "| 2011 Hilux 88.888 km" é objeto, não dado; "Aceito troca em carro | 9.100 h": horas são da máquina
        // "Aceito carro | Ano 2015 | 80.000 km", "Entrada facilitada | Corolla | 2014 | 60.000 km": ano de veículo vem junto com km; com ano já no título, "Ano" rotulado depois de objeto é do veículo
        if (dado && ANO_SOZINHO.test(alvo) && (r.fim === "objeto" || (facilitada && j > i + 1)) && (/(?:19|20)\d{2}/.test(titulo) || segs.slice(j + 1).some((x) => KM_NA_LINHA.test(x)))) dado = false;
        if (dado && facilitada && j > i + 1 && KM_NA_LINHA.test(alvo)) dado = false; // km depois de enfeite: pode ser de veículo
        if (dado && r.fim === "solto" && (porDiferenca || VEICULO_NOMEADO.test(obj)) && KM_NA_LINHA.test(alvo) && !HORAS_NA_LINHA.test(alvo)) dado = false; // "Pago diferença | Km 80.000", "Pego carro na troca | 80.000 km": km é do veículo
        if (dado && r.fim === "objeto" && VEICULO_NOMEADO.test(obj) && KM_NA_LINHA.test(alvo) && !HORAS_NA_LINHA.test(alvo)) dado = false; // "Aceito carro | Ano 2015, 80.000 km", "Aceito pix e carro | Km 80.000": km e ano do veículo
        if (dado && r.fim === "solto" && (porDiferenca || VEICULO_NOMEADO.test(obj)) && ANO_SOZINHO.test(alvo) && segs.slice(j + 1).some((x) => KM_NA_LINHA.test(x))) dado = false; // "Pago diferença | Ano 2015 | Km 80.000", "Pego carro na troca | Ano 2015 | 80.000 km": ano e km do veículo
        if (!dado && facilitada && alvo !== undefined && HORAS_NA_LINHA.test(alvo) && !KM_NA_LINHA.test(alvo) && !OBJETO_SEM_NUMERO.test(alvo) && !VEICULO_COM_ANO.test(alvo)) dado = true; // "Entrada mínima • Apenas 12.300 horas"
        if (dado) continue;
        break;
      }
      if (r.fim) break;
    }
    return sobra.join(" | ");
  };
  // Outra máquina: linha com marca + modelo que não é a do título (a da troca, a do estoque, a do vendedor) nunca dá ano, horas nem km.
  // O modelo é comparado pelos NÚMEROS dele ("320D" e "320 D L" são 320; "EC210" e "EC 210" são 210); título vazio = nenhuma máquina é a do anúncio.
  const nucleos = (s) => (s.match(/\p{L}*\d[\p{L}\d]*(?:\.\d{3})?/gu) ?? []).flatMap((t) => normaliza(t).match(/\d+/g) ?? []).filter((d) => d.length >= 2 && !/^(?:19|20)\d{2}$/.test(d)); // "24.280" é um número só
  const fichas = (s) => (s.match(/\p{L}*\d[\p{L}\d]*/gu) ?? []).map(normaliza).filter((t) => !/^(?:19|20)\d{2}$/.test(t)); // "D6T", "3C": modelo sem número de 2 algarismos
  const serie = (s) => { const m = s.match(/\d{2,4}([A-Za-z]{1,2})(?![A-Za-z])/) ?? s.match(/\d{2,4}\s+([A-Z]{1,2})(?![A-Za-z])/); return m ? m[1].toLowerCase() : ""; }; // 320D -> d, 320 GC -> gc, 140K -> k
  const serieDiferente = (a, b) => { const x = serie(a), y = serie(b); return !!x && !!y && !x.startsWith(y) && !y.startsWith(x); }; // "320D" e "320 D L" são a mesma; "320D" e "320 GC", "140K" e "140H" não
  const marcasDoTitulo = marcasDoTrecho(titulo);
  const mesmaMaquina = (b) => {
    const marcas = marcasDoTrecho(b);
    if (marcas.size && marcasDoTitulo.size && ![...marcas].some((m) => marcasDoTitulo.has(m))) return false; // "Cat 320D" e "Hyundai R320LC": mesmo 320, marcas diferentes
    const na = nucleos(titulo), nb = nucleos(b);
    if (na.length || nb.length) return nb.some((d) => na.includes(d)) && !serieDiferente(titulo, b);
    const fa = fichas(titulo);
    return fichas(b).some((t) => fa.includes(t));
  };
  const ehOutraMaquina = (seg) => {
    const a = analisarLinha(seg, { valores });
    if (!a.comModelo || !a.trecho || normaliza(titulo).includes(normaliza(a.trecho))) return false;
    return !mesmaMaquina(a.trecho);
  };
  // Do que a linha diz, fica o que vem ANTES da primeira outra máquina ("Cat 320D 2018 e Case 580 2012 3.000 horas": o que vem depois é da outra;
  // "Cat 320D 2018, 4.500 horas, caçamba da Cat 950H": as horas vêm antes). A linha inteira vale porque "E 320" (New Holland) parece o "e" da lista.
  const antesDeOutraMaquina = (l) => {
    if (ehOutraMaquina(l)) return "";
    const re = new RegExp(SEPARA_ITENS.source, "gi");
    let ini = 0;
    for (;;) {
      const m = re.exec(l);
      const seg = l.slice(ini, m ? m.index : l.length);
      if (seg && ehOutraMaquina(seg)) return l.slice(0, ini);
      if (!m) return l;
      ini = m.index + m[0].length;
    }
  };
  const seguras = linhas
    .filter((l) => !/\b\d{1,2}\/\d{1,2}\/(?:19|20)?\d{2}\b|publicad|postad|\bdata\b|\bem\s+\d{1,2}\//i.test(l))
    .map(soAteOContato)
    .map(antesDeOutraMaquina)
    .filter((l) => /[\p{L}\d]/u.test(l));
  const anoInformado = seguras.join("\n").match(/\b(?:ano(?:\s+de\s+fabrica[çc][ãa]o)?|modelo|fab(?:rica[çc][ãa]o)?)\b[^\d\n]{0,12}(?<![\d-])((?:19|20)\d{2})(?![\d-])/i)?.[1];
  const anoNoTitulo = titulo.match(/(?<![\d-])((?:19|20)\d{2})(?![\d-])/)?.[1];
  const anoSozinho = seguras.map((l) => l.match(/^((?:19|20)\d{2})(?:\s*\/\s*(?:19|20)?\d{2})?$/)?.[1]).find(Boolean);
  const ano = [anoInformado, anoNoTitulo, anoSozinho].find((a) => a && Number(a) >= 1980 && Number(a) <= anoMax) || "";
  // Horas e km: só de linhas sem contato, preço ou código, e em faixa que uma máquina tem.
  // Linha que fala de horário ("atendimento", "plantão", "visita"…) não é medida; o trecho "às 1800h" sai só ele.
  const linhaDeHorario = /atendimento|plant[ãa]o|funcionamento|hor[áa]rio|visita|agend/i;
  // O que parece medida mas não é: endereço ("BR-153 km 502", "GO-060"), distância e frete ("fica a 120 km de Goiânia", "entrego até 1.500 km",
  // "a 1.200 km da capital"), horário ("às 1800h"), intervalo de revisão, garantia e histórico de manutenção ("revisão a cada 250 horas",
  // "garantia de 6 meses ou 1000 horas", "trocado óleo às 4000 h"). Só o trecho sai; o resto da linha (o horímetro de verdade) continua valendo.
  const USO_DO_KM = /^(?:uso|rodagem|rodados?|painel|motor|m[áa]quina|equipamento|esteira|originais?|reais|real|od[ôo]metro|hod[ôo]metro|f[áa]brica|verdade|estradas?|origem|vida|trabalho|servi[çc]os?|lavoura|garantia)$/i;
  const NAO_E_MEDIDA = [
    (x) => x.replace(/\bbr\s?-?\s?\d{2,3}\b(?:[\s,.-]*km\s*\d[\d.,]*)?/gi, " "),
    (x) => x.replace(/\b(?:go|mg|sp|mt|ms|to|ba|pr|sc|rs|rj|es|df|ma|pa|pi|ce)-\d{2,3}\b(?:[\s,.-]*km\s*\d[\d.,]*)?/gi, " "),
    (x) => x.replace(/\b(?:rodovia|rod\.?|estrada)\b[^\n,;]{0,20}?\bkm\b\.?\s*\d[\d.,]*/gi, " "),
    (x) => x.replace(/(?<![\p{L}])(?:fica(?:mos)?|distante|dist[âa]ncia|entrego|entregamos|levo|levamos|frete|raio|atendo|atendemos|viajo|entrega\s+at[ée]|transporte\s+(?:incluso\s+)?at[ée])(?![\p{L}])[^\n,;]{0,25}?(?:\d[\d.]*(?:\s*mil)?\s*km\b|\bkm\b\s*\d[\d.]*)/giu, " "),
    (x) => x.replace(/\b\d[\d.]*\s*km\s+d[aeo]s?\s+(\p{L}+)/giu, (tudo, palavra) => (USO_DO_KM.test(palavra.normalize("NFD").replace(/[̀-ͯ]/g, "")) ? tudo : " ")),
    (x) => x.replace(/\b(?:a\s+cada|cada)\s+\d[\d.]*(?:\s*mil)?\s*(?:h|hs|hrs?|horas|km)\b/gi, " "),
    (x) => x.replace(/(?<![\p{L}])(?:revis[ãa]o|revis[õo]es|garantia|prazo|intervalo|troca\s+de\s+[óo]leo)(?![\p{L}])(?!\s+em\s+dia)(?:(?!hor[íi]metro|hod[ôo]metro|od[ôo]metro)[^\n,;.\-–—•|/]){0,40}?\d[\d.]*(?:\s*mil)?\s*(?:h|hs|hrs?|horas|km)\b/giu, " "),
    (x) => x.replace(/(?<![\p{L}])(?:troca(?:d[oa]s?)?|retifica(?:d[oa]s?)?|substitu[íi]d[oa]s?)(?![\p{L}])[^\n,;.]{0,30}?(?<![\p{L}])(?:[àa]s|aos|com|em)\s+\d[\d.]*\s*(?:h|hs|hrs?|horas)\b/giu, " "),
    (x) => x.replace(HORARIO_DE_ATENDIMENTO, " "), // faixa de horário: "0800h às 1800h", "8h às 18h", "08:00 - 18:00" (hora válida; "4.500 h - 2018" e "4500h - 24 meses" são horímetro)
    (x) => x.replace(/(?<![\p{L}])(?:at[ée]|[àa]s|das|desde)\s+\d{1,4}\s*(?::\d{2}|h(?![\p{L}])|hs(?![\p{L}])|horas(?![\p{L}]))/giu, " "),
  ];
  const PRECO_NA_LINHA = /r\$|valor|pre[çc]o|entrada|parcela/i;
  const semPegoPreco = (seg) => (PRECO_NA_LINHA.test(seg) ? seg.replace(/(?<![\p{L}\d])peg(?:o|amos|a)(?![\p{L}\d])(?:[^.!?;]|(?<=\d)\.(?=\d))*/giu, " ") : seg); // "8.506 horas - Pego entrada de R$ 50.000": o pagamento que o vendedor pega sai, as horas ficam
  const medida = seguras
    .map((l) => l.split(/ \| |\s\/\s/).map(semPegoPreco).filter((seg) => !PRECO_NA_LINHA.test(seg)).flatMap((seg) => (linhaDeHorario.test(seg) ? seg.replace(HORARIO_DE_ATENDIMENTO, ";").split(/;|,\s|\.\s|\s[-\u{2013}\u{2014}]\s|\s(?=(?:atendimento|plant[ãa]o|funcionamento|hor[áa]rio|visitas?|agend)\p{L}*)/iu).filter((p) => p.trim() && !linhaDeHorario.test(p)) : [seg])).join(" | ")) // "Cat 320D · 4.500 h · R$ 350.000", "CAT 416E / 5.712 h / R$ 718.000": só o segmento do preço sai; do horário, só o trecho ("…, 4.500 h, disponível para visita")
    .filter((l) => l)
    .map((l) => NAO_E_MEDIDA.reduce((x, tira) => tira(x), l));
  const numero = (x) => Number(String(x).replace(/[.,]/g, ""));
  const FORMATO_NUM = /^(?:\d{1,3}(?:[.,]\d{3})+|\d+)$/; // "4.500", "4,500", "4500"; "4.500,5" e "4500,0" são decimais: não valem
  const exibe = (x) => String(x).replace(/,/g, ".");
  const ANO_ESCRITO = /^(?:19[89]\d|20[0-4]\d)$/;
  const OUTRA_GRANDEZA = /^\s*(?:%|(?:cv|hp|kva|tons?|mil|k|neg|reais|real|km|kg|mm|cm)(?![\p{L}\d]))/iu; // "100%", "110 cv", "250 mil", "250 neg": não é horímetro nem km
  const ROTULO_ANO = /(?<![\p{L}])(?:ano|modelo|mod|fab(?:rica[çc][ãa]o)?|fab\s*\/\s*mod)(?:\s+de\s+fabrica[çc][ãa]o)?[\s:.\/-]*$/iu;
  // O número é o ano? Igual ao ano lido, logo depois de "Ano/Modelo/Fab" ou depois de outro ano ("Ano 2015/2016").
  const pareceAno = (bruto, antes) => ANO_ESCRITO.test(bruto) && (bruto === ano || ROTULO_ANO.test(antes) || /(?:19|20)\d{2}(?:\s*\/\s*|-)$/.test(antes));
  const primeiroValido = (padroes, valido) => {
    for (const re of padroes) for (const l of medida) for (const m of l.matchAll(re)) { const r = valido(m, l); if (r) return r; }
    return "";
  };
  // Horas, na ordem: a palavra "horímetro"; "Horas: N" (com dois-pontos ou =); "N h/hs/hrs/horas"; "Horas N" no começo da linha, depois de | ; / · •
  // ou depois do ano ("Ano 2015 Horas 4500"). "4.500 horas 2012" é 4.500 h, e o ano nunca vira horímetro. Número colado ao H do modelo
  // ("CAT 950H", "Modelo: 950H") é série da máquina. Menos de 100 h sem a palavra "horímetro" na linha é horário ou nome de loja ("24 Horas").
  const tituloMin = titulo.toLowerCase();
  const horasValidas = (m, l) => {
    const bruto = m.groups.n.replace(/[.,]+$/, "");
    if (!FORMATO_NUM.test(bruto)) return "";
    const n = numero(bruto);
    const gap = m.groups.gap ?? "";
    const antes = l.slice(0, m.index) + gap;
    if (OUTRA_GRANDEZA.test(l.slice(m.index + m[0].length))) return "";
    if (/\b(?:ano|modelo|km|valor|pre[çc]o)\b/i.test(gap)) return "";
    if (pareceAno(bruto, antes) || (ANO_ESCRITO.test(bruto) && /(?<![\p{L}])(?:em|desde|de|do|da)(?![\p{L}])/iu.test(gap))) return ""; // "Horímetro substituído em 2019"
    const colado = m[0].trim();
    // "CAT 950H", "Cat 140 H", "Modelo: 950H": o texto do achado já está no título, ou o H está colado ao número logo depois de uma palavra-marca.
    if (tituloMin.includes(colado.toLowerCase()) || (/^\d{2,4}\s*h$/i.test(colado) && normaliza(titulo).includes(normaliza(colado))) || (/^\d{2,3}H$/.test(colado) && /(?:^|\s)(?!(?:hor|hr|uso|com|de|e|ou|ano|marcando|rodando|total|atual))[a-zà-ú]{3,}[\s:=-]*$/i.test(antes))) return "";
    return n >= (/hor[íi]metro/i.test(l) ? 1 : 100) && n <= 60_000 ? `${exibe(bruto)} h` : "";
  };
  const NUM_H = String.raw`(?<n>\d{1,3}(?:[.,]\d{3})?|\d{3,5})(?![\d.,]*\d)`;
  const ANO_PAR = String.raw`(?:19|20)\d{2}(?:\s*[/-]\s*(?:19|20)?\d{2})?`;
  const horas = primeiroValido([
    /hor[íi]metro(?<gap>[^\d\n]{0,25}?)(?<n>\d[\d.,]{0,6})(?![\d.,]*\d)/gi,
    new RegExp(String.raw`\bhoras?\b(?:[ \t]+de[ \t]+uso)?[ \t]*[:=][ \t]*${NUM_H}`, "gi"),
    /(?<![\d.-])(?<n>\d{1,3}(?:[.,]\d{3})?|\d{3,5})[^\S\r\n]*(?:h\b|hs\b|hrs?\b|horas\b)/gi,
    new RegExp(String.raw`(?:^|[|;/·•]|(?<![\p{L}])(?:ano|modelo|mod|fab\p{L}*)[^\d\n]{0,14}${ANO_PAR}[\s,.|;/·•-]*|(?<![\d.])${ANO_PAR}[\s,.|;/·•-]+)\s*horas?\b(?:[ \t]+de[ \t]+uso)?[ \t]*-?[ \t]*${NUM_H}`, "giu"),
  ], horasValidas);
  // Km, na ordem: "N km" (se vier depois de "Ano" ou de outro ano, é o ano), "N mil km" -> "N.000 km" e "Km/Quilometragem/Hodômetro N".
  const CARRO_NA_LINHA = /(?<![\p{L}\d-])(?:hilux|strada|saveiro|ranger|amarok|toro|montana|oroch|s10|carros?|motos?|caminhonetes?|camionetes?|picapes?|pick-?ups?)(?![\p{L}\d-])/iu; // km na linha de um carro ou moto é do veículo, nunca "horas" da máquina (caminhão e "veículo" ficam: o km é do próprio caminhão)
  const kmValido = (m, l) => {
    const bruto = m.groups.n.replace(/[.,]+$/, "");
    if (!FORMATO_NUM.test(bruto) || CARRO_NA_LINHA.test(l.slice(0, m.index + m[0].length).replace(/\([^)]*\)/g, " "))) return ""; // só o que vem antes do km e fora de parênteses: "Caminhão 400.000 km (carro e moto na troca)", "carro-pipa" ficam
    const n = numero(bruto);
    if (OUTRA_GRANDEZA.test(l.slice(m.index + m[0].length)) || pareceAno(bruto, l.slice(0, m.index))) return "";
    return n >= 1000 && n <= 1_500_000 ? `${exibe(bruto)} km` : "";
  };
  const km = primeiroValido([/(?<![\d.-])(?<n>\d{1,3}(?:[.,]\d{3})?|\d{3,6})[^\S\r\n]*km\b/gi], kmValido)
    || primeiroValido([/(?<![\d.-])(?<n>\d{1,3})[^\S\r\n]*mil[^\S\r\n]*km\b/gi], (m) => `${m.groups.n}.000 km`)
    || primeiroValido([/(?:\bkm\b(?:[ \t]+(?:rodados?|rodagem|percorridos?|total|atual|real))?[ \t]*[:=]?|(?:quilometragem|hod[ôo]metro)(?:[ \t]+(?:rodados?|rodagem|percorridos?|total|atual|real|rodada))?[ \t]*[:=-]?)[ \t]*(?<n>\d[\d.,]{2,8})(?![\d.,]*\d)/gi], kmValido);
  // Preço: linha com R$ (ignora a riscada ~R$~, entrada e parcelas).
  // O trecho riscado (~R$ 400.000~) sai antes; o preço novo da mesma linha continua valendo.
  const linhaPreco = String(texto || "").split(/\r\n|\r|\n/).map((l) => l.replace(/~[^~]*~/g, " "))
    .filter((l) => /r\$/i.test(l) && !/entrada|parcela/i.test(l));
  const precoOrigem = linhaPreco.map((l) => precoEmReais(limparLinha(l).replace(/^.*?r\$/i, ""))).find(Boolean) || null;
  // Cidade. `local` (privado, só no ADM) é a primeira linha "texto - UF"; `cidadePublica` só nasce de linha que não é
  // contato e cujo trecho antes da UF é exatamente um município (lib/municipios.js). Linhas "Local:/Cidade:" mandam; se
  // sobrar mais de um município diferente, não há como escolher e a cidade pública fica vazia para Júnior informar.
  let local = "";
  let localDeContato = "";
  const rotuladas = new Set();
  const soltas = new Set();
  for (const l of linhas) {
    // "Cidade Ocidental - GO" e "Cidade Gaúcha - PR" são municípios inteiros: "Cidade" ali não é rótulo.
    const limpa = !l.includes(":") && municipioInteiro(l) ? l : l.replace(ROTULO, "");
    const c = localValido(limpa);
    if (!c) continue;
    if (linhaDeContato(l)) { localDeContato ||= c; continue; }
    local ||= c;
    const m = cidadeConhecida(limpa);
    if (m) (limpa !== l || ROTULO_DE.test(l) ? rotuladas : soltas).add(m);
  }
  local ||= localDeContato;
  const escolhidas = rotuladas.size ? rotuladas : soltas;
  const cidadePublica = escolhidas.size === 1 ? [...escolhidas][0] : "";
  // Link do anúncio: o primeiro que não é contato ou perfil do vendedor (wa.me, Instagram…). Esses
  // repetem em anúncios diferentes do mesmo vendedor e fariam o segundo parecer repetido.
  const contatoUrl = /^https?:\/\/(?:www\.)?(?:wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|whatsapp\.com|instagram\.com|instagr\.am|t\.me|linktr\.ee|facebook\.com\/(?:profile|people)|m\.me)\b/i;
  const link = ((tudo.match(/https?:\/\/\S+/g) || []).find((u) => !contatoUrl.test(u)) || "").slice(0, 500);
  return { titulo, ano, horas: horas || km, precoOrigem, local, cidadePublica, link, dataAnuncio: dataDoAnuncio(linhas) };
}

// Data do anúncio quando o texto traz ("21/10 às 12:44", "publicado em 03/11/2026"). Linhas de ano/modelo
// ("ANO 08/09") não contam. Sem data no texto, vale a data do encaminhamento (docs/radar.md).
export function dataDoAnuncio(linhas, hoje = new Date()) {
  for (const l of linhas) {
    if (/\b(ano|modelo|fab|fabrica[çc][ãa]o)\b/i.test(l)) continue;
    const m = l.match(/\b(\d{1,2})\/(\d{1,2})(?:\/((?:20)?\d{2}))?\b/);
    if (!m) continue;
    const dia = Number(m[1]), mes = Number(m[2]);
    if (dia < 1 || dia > 31 || mes < 1 || mes > 12) continue;
    const anoHoje = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric" }).format(hoje));
    let ano = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : anoHoje;
    let d = new Date(`${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}T12:00:00-03:00`);
    if (Number.isNaN(d.getTime()) || d.getUTCDate() !== dia) continue;
    if (!m[3] && d - hoje > 2 * 86_400_000) { ano -= 1; d = new Date(`${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}T12:00:00-03:00`); }
    if (d - hoje > 2 * 86_400_000) continue; // data no futuro: não é a data do anúncio
    return `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
  }
  return "";
}

// ---------- Estado em disco ----------
const hojeCodigo = (d = new Date()) => {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "2-digit", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const g = (t) => p.find((x) => x.type === t).value;
  return `${g("year")}${g("month")}${g("day")}`;
};
const hojeISO = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
// Código nunca se repete, mesmo se a oferta for apagada no ADM: o último número de cada dia fica em whatsapp-codigos.
async function proximoCodigo(radar) {
  const dia = hojeCodigo();
  let codigo;
  await atualizar("whatsapp-codigos", {}, (cont) => {
    let n = cont[dia] || 0;
    for (const r of radar) { const m = new RegExp(`^RADAR-${dia}-(\\d{2})$`).exec(r.codigo || ""); if (m) n = Math.max(n, Number(m[1])); }
    if (n >= 99) throw new Error("limite de 99 códigos no dia");
    cont[dia] = n + 1;
    for (const k of Object.keys(cont)) if (k < String(Number(dia) - 100)) delete cont[k]; // guarda só os dias recentes
    codigo = `RADAR-${dia}-${String(n + 1).padStart(2, "0")}`;
  });
  return codigo;
}
async function registrarEstado(campos) {
  await atualizar("whatsapp-estado", {}, (e) => Object.assign(e, campos)).catch(() => {});
}

// ---------- Webhook ----------
export function verificar(cfg, query) {
  const w = configWhatsapp(cfg);
  if (!w.verifyToken) return null;
  const a = Buffer.from(String(query.get("hub.verify_token") || "")), b = Buffer.from(w.verifyToken);
  if (query.get("hub.mode") !== "subscribe" || a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const desafio = String(query.get("hub.challenge") || "");
  return /^[\w-]{1,200}$/.test(desafio) ? desafio : null;
}
export function assinaturaValida(appSecret, corpo, cabecalho) {
  if (!appSecret || !/^sha256=[a-f0-9]{64}$/.test(String(cabecalho || ""))) return false;
  const esperado = Buffer.from(`sha256=${createHmac("sha256", appSecret).update(corpo).digest("hex")}`);
  const recebido = Buffer.from(String(cabecalho));
  return esperado.length === recebido.length && timingSafeEqual(esperado, recebido);
}
export async function lerCorpoBruto(req) {
  const partes = []; let total = 0;
  for await (const p of req) { total += p.length; if (total > LIMITE_CORPO) throw erro(413, "corpo grande demais"); partes.push(p); }
  return Buffer.concat(partes);
}

// deps: { registrarOferta(oferta) -> {item, novo}, publicar(id) -> item, descartar(id) -> item, catalogo() -> [...], margem() -> n, guardarFoto(buf) -> caminho, lerFoto(caminho) -> buf }
export function criarWhatsapp(deps) {
  // Anúncio em montagem por remetente: { textos, midias }. Fica também em disco (whatsapp-pendente) para
  // um reinício do servidor no meio da espera não perder o anúncio que a Meta já deu como entregue.
  const pendentes = new Map();
  const timers = new Map();
  let fila = Promise.resolve();
  let recebimento = Promise.resolve();
  const salvarPendentes = () => atualizar("whatsapp-pendente", {}, () => Object.fromEntries(pendentes)).catch(() => {});
  const emFila = (fn) => (fila = fila.then(fn, fn).catch((e) => { console.error("whatsapp:", e.message); registrarEstado({ ultimoErro: { em: new Date().toISOString(), msg: e.message } }); }));

  const jaVisto = async (id) => (await ler("whatsapp-vistos", [])).includes(id);
  // Marca como visto só depois de guardar a mensagem (pendente em disco ou decisão na fila).
  async function marcarVisto(id) {
    await atualizar("whatsapp-vistos", [], (lista) => {
      if (!lista.includes(id)) lista.push(id);
      if (lista.length > VISTOS_MAX) lista.splice(0, lista.length - VISTOS_MAX);
    });
  }

  async function responder(w, texto) {
    await enviarTexto(w, w.aprovador, texto);
    await registrarEstado({ ultimoEnvio: new Date().toISOString() });
  }

  async function decisao(w, acao, codigo) {
    const radar = await ler("radar", []);
    const item = radar.find((r) => r.codigo === codigo);
    if (!item) return responder(w, `Não achei ${codigo}. Confira o código.`);
    if (item.status === "publicado") return responder(w, `${codigo} já está no site.`);
    if (item.status === "descartado" && acao === "SIM") return responder(w, `${codigo} foi descartado. Para publicar, reabra no ADM (Radar) e responda SIM ${codigo} de novo.`);
    if (acao === "SIM" && item.aguardandoFotos) return responder(w, `${codigo}: as fotos ainda não chegaram completas ao seu WhatsApp, então o SIM por aqui está bloqueado. Confira a oferta no ADM (Radar) e publique por lá.`);
    if (acao === "SIM") {
      try {
        await deps.publicar(item.id);
        await responder(w, `✅ ${codigo} publicado. ${item.titulo} já aparece no site.`);
      } catch (e) {
        await responder(w, `⚠️ ${codigo} não publicado: ${e.message} Ajuste no ADM e responda SIM ${codigo} de novo.`);
      }
    } else {
      await deps.descartar(item.id);
      await responder(w, `${codigo} descartado. Fica guardado no ADM.`);
    }
  }

  async function processarAnuncio({ textos, midias }) {
    const w = configWhatsapp(await deps.config());
    const texto = textos.join("\n").slice(0, 5000);
    const dados = lerAnuncio(texto);
    if (!dados.titulo && !dados.precoOrigem) {
      // Só fotos, sem o texto do anúncio: avisa para mandar o texto (fotos antes do texto, ou como legenda).
      if (midias.length && !textos.length) await responder(w, `Recebi ${midias.length} foto(s) sem o texto do anúncio. Encaminhe as fotos e, logo depois, o texto (ou a foto com o texto na legenda).`);
      return;
    }
    const fotos = [];
    const avisos = [];
    for (const id of midias.slice(0, 3)) {
      try { fotos.push(await deps.guardarFoto(await baixarMidia(w, id))); } catch (e) { avisos.push(`Foto não recebida (${e.message}).`); }
    }
    const categoria = tipoDe(dados.titulo) || "Outros";
    const { item, novo } = await deps.registrarOferta({
      titulo: dados.titulo || TITULO_PROVISORIO, categoria, ano: dados.ano, horas: dados.horas, local: dados.local, cidadePublica: dados.cidadePublica,
      precoOrigem: dados.precoOrigem, link: dados.link, fonte: "Encaminhado pelo aprovador no WhatsApp", obs: texto,
      fotosProntas: fotos, avisos, origemEntrada: "whatsapp",
    });
    if (!novo) return responder(w, `Esse anúncio já estava no Radar (${item.codigo || item.titulo}).`);
    const filtro = anuncioAprovado({ dataAnuncio: dados.dataAnuncio || hojeISO(), local: item.local, temFotoOriginal: fotos.length > 0, preco: item.precoOrigem, ativo: true });
    // Foto que não é JPEG (ex.: mandada como documento): diz o motivo certo em vez de "sem foto".
    if (!fotos.length && avisos.some((a) => /JPEG/.test(a))) filtro.motivos.splice(filtro.motivos.indexOf("sem foto real da máquina"), 1, "foto não é JPEG (encaminhe como foto, não como documento)");
    const conta = avaliar(item, await deps.catalogo());
    const motivos = [...filtro.motivos, ...(conta.barata ? [] : [conta.motivo])];
    // O SIM só publica com título de máquina e município; sem eles o aprovador é avisado agora, não depois de responder.
    if (item.titulo === TITULO_PROVISORIO) motivos.push("título da máquina não identificado (informe no ADM)");
    if (!item.cidadePublica) motivos.push("cidade não identificada como município (informe no ADM, ex.: Goiânia - GO)");
    // Guarda a referência de mercado calculada: classifica a oferta e dá o selo de oferta no site depois do SIM.
    const mercado = Number.isFinite(conta.referencia) ? Math.round(conta.referencia) : null;
    const anotar = (r) => {
      if (!mercado || r.precoMercado) return;
      r.precoMercado = mercado;
      r.amostraMercado = { metodo: conta.metodo, comparadas: conta.comparadas, faixa: conta.faixa, avaliadaEm: new Date().toISOString() };
      r.descontoPct = descontoPct(r.precoOrigem, mercado);
      r.classificacao = classificar(r.descontoPct);
    };
    if (motivos.length) {
      await atualizar("radar", [], (radar) => { const r = radar.find((x) => x.id === item.id); if (r) anotar(r); });
      return responder(w, `Recebido: ${tituloComAno(item.titulo, item.ano)}. Não virou oferta: ${motivos.join(", ")}. Ficou no ADM (Radar) para você decidir.`);
    }
    let codigo;
    await atualizar("radar", [], async (radar) => {
      const r = radar.find((x) => x.id === item.id);
      if (!r) return;
      codigo = await proximoCodigo(radar);
      r.codigo = codigo;
      r.aguardandoFotos = true; // o SIM por WhatsApp só vale depois que TODAS as fotos chegarem ao aprovador
      anotar(r);
    });
    const site = item.precoOrigem + (await deps.margem());
    const legenda = [
      `${codigo} · ${tituloComAno(item.titulo, item.ano)} · ${item.cidadePublica}`,
      item.local && item.local !== item.cidadePublica ? `Local do anúncio (só no ADM): ${item.local}` : "",
      item.horas ? `Horas/km: ${item.horas}` : "",
      `Origem ${formatarReais(item.precoOrigem)} · Site ${formatarReais(site)} · ${Math.round(conta.desconto * 100)}% abaixo da mediana de ${conta.comparadas.length} preços pedidos`,
      `Responda SIM ${codigo} para publicar ou NÃO ${codigo}.`,
    ].filter(Boolean).join("\n");
    // O aprovador vê TODAS as fotos que irão ao site (até 3) ANTES de receber o código e a instrução de SIM: as extras vão
    // primeiro, sem o código, e a legenda com o SIM sai por último. Se qualquer envio falhar, a oferta continua bloqueada
    // para o SIM por WhatsApp (segue no ADM): nunca se publica com foto que o aprovador não viu.
    try {
      for (const [n, f] of fotos.slice(1).entries()) await enviarFoto(w, w.aprovador, await deps.lerFoto(f), `${item.titulo} · foto ${n + 2} de ${fotos.length}`);
      await enviarFoto(w, w.aprovador, await deps.lerFoto(fotos[0]), legenda);
    } catch (e) {
      await atualizar("radar", [], (radar) => {
        const r = radar.find((x) => x.id === item.id);
        if (r) r.avisos = [...(r.avisos || []), "Fotos não entregues ao aprovador pelo WhatsApp: o SIM por WhatsApp fica bloqueado; publique pelo ADM."];
      }).catch(() => {});
      await responder(w, `Recebi "${item.titulo}", mas não consegui enviar todas as fotos para você conferir. Não dá para publicar por aqui; confira e publique pelo ADM (Radar).`).catch(() => {});
      throw e; // fica registrado em "último erro" do painel
    }
    await atualizar("radar", [], (radar) => { const r = radar.find((x) => x.id === item.id); if (r) delete r.aguardandoFotos; });
    await registrarEstado({ ultimoEnvio: new Date().toISOString() });
  }

  // Fecha o anúncio do remetente e manda processar.
  function fechar(remetente) {
    clearTimeout(timers.get(remetente)); timers.delete(remetente);
    const p = pendentes.get(remetente);
    if (!p) return;
    pendentes.delete(remetente);
    salvarPendentes();
    emFila(() => processarAnuncio(p));
  }
  function agendar(remetente) {
    clearTimeout(timers.get(remetente));
    const t = setTimeout(() => fechar(remetente), JUNTAR_MS());
    t.unref?.();
    timers.set(remetente, t);
  }
  // Ao subir o servidor: retoma anúncios que estavam esperando.
  ler("whatsapp-pendente", {}).then((salvos) => {
    for (const [rem, p] of Object.entries(salvos || {})) {
      if (!Array.isArray(p?.textos) || !Array.isArray(p?.midias)) continue;
      pendentes.set(rem, { textos: p.textos, midias: p.midias, legenda: Boolean(p.legenda) });
      agendar(rem);
    }
  }).catch(() => {});

  // Recebe o JSON já com assinatura conferida.
  async function receber(cfg, payload) {
    const w = configWhatsapp(cfg);
    for (const entrada of Array.isArray(payload?.entry) ? payload.entry : []) {
      for (const mudanca of Array.isArray(entrada?.changes) ? entrada.changes : []) {
        const v = mudanca?.value;
        if (so(v?.metadata?.phone_number_id) !== w.phoneNumberId) continue;
        for (const msg of Array.isArray(v?.messages) ? v.messages : []) {
          // Cliente ou qualquer outro número: ignorado e não guardado (atendimento é humano, no aplicativo).
          if (!w.aprovador || so(msg?.from) !== w.aprovador) continue;
          // Uma mensagem por vez: duas entregas iguais ao mesmo tempo não passam juntas pela checagem.
          recebimento = recebimento.then(() => tratarMensagem(w, msg)).catch((e) => console.error("whatsapp:", e.message));
          await recebimento;
        }
      }
    }
  }

  async function tratarMensagem(w, msg) {
    if (typeof msg.id !== "string" || await jaVisto(msg.id)) return;
    await registrarEstado({ ultimoRecebido: new Date().toISOString() });
    const texto = msg.type === "text" ? String(msg.text?.body || "") : String(msg[msg.type]?.caption || "");
    const decisaoM = /^\s*(SIM|N[ÃA]O)\s+(RADAR-\d{6}-\d{2})\s*\.?\s*$/i.exec(texto);
    if (decisaoM) {
      const acao = decisaoM[1].toUpperCase().startsWith("S") ? "SIM" : "NAO";
      await marcarVisto(msg.id);
      emFila(() => decisao(w, acao, decisaoM[2].toUpperCase()));
      return;
    }
    const remetente = so(msg.from);
    const foto = msg.type === "image" && msg.image?.id ? String(msg.image.id) : null;
    // Limites entre anúncios: o texto fecha o anúncio. Fotos que chegam antes dele são dele; um texto novo,
    // ou uma foto depois de um texto, começa o anúncio seguinte.
    // Exceção: álbum com legenda (1ª foto com o texto, as outras sem): as fotos seguintes sem legenda ficam juntas.
    const atual = pendentes.get(remetente);
    const continuaAlbum = atual?.legenda && foto && !texto.trim();
    if (atual?.textos.length && (texto.trim() || foto) && !continuaAlbum) fechar(remetente);
    if (!pendentes.has(remetente)) pendentes.set(remetente, { textos: [], midias: [] });
    const p = pendentes.get(remetente);
    if (foto) p.midias.push(foto);
    if (texto.trim()) { p.textos.push(texto); p.legenda = Boolean(foto); }
    await salvarPendentes();
    await marcarVisto(msg.id);
    agendar(remetente);
  }

  return { receber, enviarTeste: (cfg) => { const w = configWhatsapp(cfg); return enviarTexto(w, w.aprovador, "Teste do Radar GOULLART: WhatsApp conectado ao site ✅"); } };
}
