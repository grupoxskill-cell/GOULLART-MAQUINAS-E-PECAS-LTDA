// Entrada automática do Radar: recebe uma oferta (JSON), monta a ficha interna e baixa até 3 fotos.
// Regras em docs/RADAR-REGRAS.md. Nada aqui publica no site: a máquina entra como "novo" até Júnior aprovar.
import { randomBytes } from "node:crypto";
import { lookup as lookupCallback } from "node:dns";
import https from "node:https";
import { isIP } from "node:net";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { FOTOS_DIR, prepararPastas } from "./dados.js";
import { tipoDe, valorEmReais } from "./encontros.js";
import { cidadeConhecida } from "./municipios.js";
import { TITULO_PROVISORIO, anoPublico, horasPublicas, marcaDeCaminhao, tituloEhLimpo, tituloLimpo } from "./titulo-publico.js";

const LIMITE_FOTO = 4 * 1024 * 1024;
const texto = (v, max = 200) => String(v ?? "").trim().slice(0, max);

export function descontoPct(origem, mercado) {
  if (!Number.isFinite(origem) || !Number.isFinite(mercado) || mercado <= 0) return null;
  return Math.round(((mercado - origem) / mercado) * 1000) / 10;
}

export function classificar(pct) {
  if (pct == null) return "a confirmar";
  if (pct >= 25) return "Quente";
  if (pct >= 10) return "Boa";
  return "Fraca";
}

// Bloqueia endereços internos (localhost, rede privada, metadados da nuvem) para a entrada não virar porta de acesso ao servidor.
function ipPrivado(ip) {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v.startsWith("::ffff:")) {
      const resto = v.slice(7);
      if (isIP(resto) === 4) return ipPrivado(resto);
      const [hi, lo] = resto.split(":").map((x) => parseInt(x, 16)); // ::ffff:7f00:1 = 127.0.0.1
      if (!Number.isFinite(hi) || !Number.isFinite(lo)) return true;
      return ipPrivado([hi >> 8, hi & 255, lo >> 8, lo & 255].join("."));
    }
    if (v.startsWith("64:ff9b:") || v.startsWith("fec0")) return true;
    // 6to4 (2002::/16), Teredo (2001:0::/32) e IPv4-compatível (::a.b.c.d / ::7f00:1) embutem um IPv4: bloqueia.
    if (v.startsWith("2002:") || /^2001:0{0,4}:/.test(v)) return true;
    if (v.startsWith("::") && v !== "::1" && v !== "::") return true;
    return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80");
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19)) || a >= 224 ||
    ip === "168.63.129.16"; // serviço interno da Azure (WireServer)
}

// O IP é conferido no momento da conexão (lookup do próprio pedido), não antes: assim um domínio
// que troca de endereço entre a checagem e o download não consegue apontar para a rede interna.
function lookupSeguro(host, opcoes, cb) {
  lookupCallback(host, { ...opcoes, all: true }, (err, enderecos) => {
    if (err) return cb(err);
    if (!enderecos.length || enderecos.some((e) => ipPrivado(e.address))) {
      return cb(Object.assign(new Error("endereço de foto não permitido"), { code: "EPRIVADO" }));
    }
    if (opcoes?.all) return cb(null, enderecos);
    cb(null, enderecos[0].address, enderecos[0].family);
  });
}

function baixarFoto(url) {
  let u;
  try { u = new URL(url); } catch { return Promise.reject(new Error("link de foto inválido")); }
  if (u.protocol !== "https:") return Promise.reject(new Error("foto precisa ser https"));
  if (isIP(u.hostname.replace(/^\[|\]$/g, "")) && ipPrivado(u.hostname.replace(/^\[|\]$/g, ""))) {
    return Promise.reject(new Error("endereço de foto não permitido"));
  }
  return new Promise((ok, falha) => {
    const req = https.get(u, { lookup: lookupSeguro, timeout: 15_000, headers: { "User-Agent": "Mozilla/5.0" } }, (r) => {
      if (r.statusCode !== 200) { r.resume(); return falha(new Error(`foto respondeu ${r.statusCode}`)); }
      const partes = [];
      let total = 0;
      r.on("data", (p) => {
        total += p.length;
        if (total > LIMITE_FOTO) { req.destroy(); falha(new Error("foto grande demais")); } else partes.push(p);
      });
      r.on("end", () => ok(Buffer.concat(partes)));
      r.on("error", falha);
    });
    req.on("timeout", () => req.destroy(new Error("foto demorou demais")));
    // Servidor que manda bytes devagar não segura o pedido: prazo total de 30 s.
    const prazo = setTimeout(() => req.destroy(new Error("foto demorou demais")), 30_000);
    req.on("close", () => clearTimeout(prazo));
    req.on("error", (e) => falha(e.code === "EPRIVADO" ? new Error("endereço de foto não permitido") : e));
  });
}

// Endereço de aviso (webhook) que claramente aponta para dentro do servidor ou da rede: recusado já ao salvar.
export function destinoInterno(url) {
  let u;
  try { u = new URL(url); } catch { return true; }
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (u.protocol !== "https:" || u.username || u.password) return true;
  if (isIP(host)) return ipPrivado(host);
  return host === "localhost" || !host.includes(".") || /\.(localhost|local|internal|lan|home|intranet)$/.test(host);
}

// POST de JSON para automação de fora (Zapier, Make, iZap). Mesmo cuidado das fotos: o IP é conferido na hora
// da conexão e redirecionamento não é seguido — com a sessão do ADM roubada, ninguém usa o aviso para
// alcançar o próprio servidor, a rede interna ou os metadados da nuvem.
export function postarJsonExterno(url, corpo, prazoMs = 10_000) {
  if (destinoInterno(url)) return Promise.reject(new Error("endereço de aviso não permitido"));
  const dados = Buffer.from(JSON.stringify(corpo));
  return new Promise((ok, falha) => {
    const req = https.request(new URL(url), { method: "POST", lookup: lookupSeguro, timeout: prazoMs,
      headers: { "Content-Type": "application/json", "Content-Length": dados.length } }, (r) => {
      r.resume(); // a resposta não interessa; só o código
      r.on("end", () => ok(r.statusCode));
      r.on("error", falha);
    });
    const prazo = setTimeout(() => req.destroy(new Error("aviso demorou demais")), prazoMs);
    req.on("timeout", () => req.destroy(new Error("aviso demorou demais")));
    req.on("close", () => clearTimeout(prazo));
    req.on("error", (e) => falha(e.code === "EPRIVADO" ? new Error("endereço de aviso não permitido") : e));
    req.end(dados);
  });
}

// Lê só a orientação (tag 0x0112) de um segmento APP1 EXIF; 1 (normal) quando não há ou está malformado.
function orientacaoExif(seg) {
  try {
    if (seg.toString("latin1", 4, 10) !== "Exif\0\0") return 1;
    const tiff = 10, le = seg.toString("latin1", tiff, tiff + 2) === "II";
    const u16 = (o) => (le ? seg.readUInt16LE(o) : seg.readUInt16BE(o));
    const u32 = (o) => (le ? seg.readUInt32LE(o) : seg.readUInt32BE(o));
    const ifd = tiff + u32(tiff + 4);
    for (let k = 0, n = u16(ifd); k < n; k++) {
      const e = ifd + 2 + k * 12;
      if (u16(e) === 0x0112) { const v = u16(e + 8); return v >= 1 && v <= 8 ? v : 1; }
    }
  } catch { /* fora dos limites: trata como sem orientação */ }
  return 1;
}

// APP1 EXIF mínimo com apenas a orientação, para foto de celular em pé não aparecer deitada.
function exifSoOrientacao(v) {
  const seg = Buffer.alloc(36);
  seg.writeUInt16BE(0xffe1, 0); seg.writeUInt16BE(34, 2);
  seg.write("Exif\0\0MM", 4, "latin1"); seg.writeUInt16BE(42, 12); seg.writeUInt32BE(8, 14);
  seg.writeUInt16BE(1, 18); // uma entrada
  seg.writeUInt16BE(0x0112, 20); seg.writeUInt16BE(3, 22); seg.writeUInt32BE(1, 24); seg.writeUInt16BE(v, 28);
  return seg; // bytes 30-35 em zero: preenchimento e "sem próximo IFD"
}

// Tira todos os metadados: EXIF/XMP, IPTC, comentários e qualquer outro APPn (podem levar GPS, dono da câmera
// ou a revenda de origem — regra 3). Fica só o que desenha a imagem (APP0 JFIF, tabelas e varreduras; o perfil ICC sai, a foto sem perfil vale como sRGB)
// e a orientação, regravada. Tudo depois do fim da imagem (FFD9) é cortado: celulares anexam ali uma 2ª foto
// (MPF, profundidade, HDR) com o próprio EXIF/GPS. Exportada para os testes.
function manterSegmento(marcador, seg) {
  if (marcador === 0xe0) return seg.length === 18 && seg.toString("latin1", 4, 9) === "JFIF\0"; // só o cabeçalho JFIF (sem miniatura); JFXX e outros APP0 saem
  if (marcador >= 0xe1 && marcador <= 0xef) return false; // todo APPn: inclusive o perfil de cor ICC (APP2), cujo conteúdo é texto livre que não dá para conferir
  if (marcador >= 0xf0 && marcador <= 0xfd) return false; // JPG0–JPG13: extensões que também carregam dados livres
  return marcador !== 0xfe; // comentário sai; tabelas, quadro e reinício ficam
}
export function semMetadados(buf) {
  const partes = [buf.subarray(0, 2)];
  let i = 2, orientada = false, naImagem = false;
  while (i + 1 < buf.length) {
    if (naImagem) {
      // Dados comprimidos: FF00 é byte escapado e FFD0–FFD7 são reinícios; qualquer outro FF é um marcador.
      const inicio = i;
      while (i + 1 < buf.length && !(buf[i] === 0xff && buf[i + 1] !== 0x00 && !(buf[i + 1] >= 0xd0 && buf[i + 1] <= 0xd7))) i += 1;
      // Foto sem marca de fim (truncada, comum em reenvios): fica com os dados da imagem até o fim, como chegou.
      if (i + 1 >= buf.length) { partes.push(buf.subarray(inicio)); return Buffer.concat(partes); }
      partes.push(buf.subarray(inicio, i));
      naImagem = false;
    }
    if (buf[i] !== 0xff) throw new Error("foto JPEG inválida");
    const marcador = buf[i + 1];
    if (marcador === 0xff) { i += 1; continue; } // preenchimento entre marcadores
    if (marcador === 0xd9) { partes.push(buf.subarray(i, i + 2)); return Buffer.concat(partes); } // fim: o resto é descartado
    if (i + 4 > buf.length) throw new Error("foto JPEG inválida");
    const tamanho = buf.readUInt16BE(i + 2);
    if (tamanho < 2 || i + 2 + tamanho > buf.length) throw new Error("foto JPEG inválida");
    const seg = buf.subarray(i, i + 2 + tamanho);
    if (marcador === 0xe1) {
      const v = orientacaoExif(seg);
      if (v !== 1 && !orientada) { partes.push(exifSoOrientacao(v)); orientada = true; }
    } else if (manterSegmento(marcador, seg)) partes.push(seg);
    i += 2 + tamanho;
    if (marcador === 0xda) naImagem = true; // depois do cabeçalho da varredura vêm os dados da imagem
  }
  // Acabou logo depois do cabeçalho da varredura (foto truncada): devolve o que veio, já sem metadados.
  if (naImagem) { partes.push(buf.subarray(i)); return Buffer.concat(partes); }
  throw new Error("foto JPEG inválida");
}

export async function guardarFoto(buf) {
  if (!buf || buf.length < 100 || buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error("foto precisa ser JPEG");
  if (buf.length > LIMITE_FOTO) throw new Error("foto grande demais");
  buf = semMetadados(buf);
  await prepararPastas();
  const nome = `${randomBytes(12).toString("hex")}.jpg`;
  await writeFile(join(FOTOS_DIR, nome), buf, { mode: 0o600 });
  return `fotos/${nome}`;
}

// Fotos: [{ url | dados (data:image/jpeg;base64,...), marcaDagua }]. Até 3; falhas viram aviso na ficha.
async function receberFotos(lista) {
  const fotos = [], fotosMarca = [], avisos = [];
  for (const f of (Array.isArray(lista) ? lista : []).slice(0, 3)) {
    try {
      const b64 = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(f?.dados || ""));
      const buf = b64 ? Buffer.from(b64[1], "base64") : await baixarFoto(String(f?.url || ""));
      const caminho = await guardarFoto(buf);
      fotos.push(caminho);
      if (f?.marcaDagua) fotosMarca.push(caminho);
    } catch (err) {
      avisos.push(`Foto não recebida (${err.message}).`);
    }
  }
  return { fotos, fotosMarca, avisos };
}

// "Goiânia - GO" (ou "Goiânia/GO") sozinho é município; com mais um trecho antes ("Pereira Máquinas - Goiânia - GO") não é,
// porque o trecho extra pode ser nome de revenda ou de vendedor: nesse caso a cidade pública fica para Júnior informar.
function cidadeDoLocal(local) {
  const t = texto(local, 80);
  const cidade = cidadeConhecida(t);
  return cidade && t.split(/\s+-\s+|\s*[,|•·/]\s*/).filter(Boolean).length === 2 ? cidade : "";
}

// "Basculante Mercedes-Benz 2726", "Hino 1618", "Ford Cargo 2429": sem a palavra "caminhão" no título, a marca de caminhão (marcaDeCaminhao) decide a categoria.

// Cria a máquina do Radar a partir da oferta. Devolve { item, novo } — novo=false quando o mesmo link já entrou nos últimos 7 dias.
export async function receberOferta(e, radar) {
  const link = /^https?:\/\//i.test(texto(e.link, 500)) ? texto(e.link, 500) : "";
  const seteDias = Date.now() - 7 * 86_400_000;
  const repetida = link && radar.find((r) => r.link === link && Date.parse(r.criadoEm) > seteDias);
  if (repetida) return { item: repetida, novo: false };

  const tituloRecebido = texto(e.titulo, 120);
  if (!tituloRecebido) throw Object.assign(new Error("Informe o titulo da máquina."), { status: 400 });
  // O título que vai ao site é só a máquina (lib/titulo-publico.js): sem nome de revenda, telefone, preço ou código (regra 3).
  // Se o que veio tinha mais que isso, fica o trecho da máquina (ou o provisório, que o ADM não deixa publicar) e o aviso.
  // Os preços que vieram junto são "valores citados": número do título igual a eles é quantia, não modelo.
  const precoOrigem = valorEmReais(e.precoOrigem);
  const precoMercado = valorEmReais(e.precoMercado);
  const valores = [precoOrigem, precoMercado].filter((v) => Number.isFinite(v) && v >= 10).map(Math.round);
  const titulo = tituloLimpo(tituloRecebido, { valores }) || TITULO_PROVISORIO;
  const tituloAjustado = tituloRecebido !== TITULO_PROVISORIO && !tituloEhLimpo(tituloRecebido, { valores });
  const pct = descontoPct(precoOrigem, precoMercado);
  // Entrada pelo WhatsApp: as fotos já foram baixadas e guardadas pelo próprio servidor.
  const { fotos, fotosMarca, avisos } = Array.isArray(e.fotosProntas)
    ? { fotos: e.fotosProntas.filter((f) => /^fotos\/[a-f0-9]{24}\.jpg$/.test(f)).slice(0, 3), fotosMarca: [], avisos: (e.avisos || []).map((a) => texto(a, 200)) }
    : await receberFotos(e.fotos);
  if (tituloAjustado) avisos.push("Título reduzido a só a máquina (sem nome de revenda, contato, preço ou código). Confira no ADM.");
  // Ano e horas vão ao site: só o formato de ano e o de medição passam (texto livre seria um canal para contato ou preço).
  const ano = anoPublico(e.ano), horas = horasPublicas(e.horas);
  if (texto(e.ano, 30) && !ano) avisos.push("Ano descartado: o campo aceita só o ano (ex.: 2018 ou 2018/2019). Informe no ADM.");
  if (texto(e.horas, 40) && !horas) avisos.push("Horas descartadas: o campo aceita só a medição (ex.: 3.500 h ou 120.000 km). Informe no ADM.");
  // Cidade pública: a informada (se for município) ou, só na entrada automática (API), o campo "local" quando ele É apenas
  // "Município - UF". No WhatsApp o "local" é um trecho do texto colado e nunca vira cidade pública por conta própria.
  const cidadePublica = cidadeConhecida(e.cidadePublica) || (e.origemEntrada === "whatsapp" ? "" : cidadeDoLocal(e.local));
  const categorias = ["Escavadeiras", "Pás-carregadeiras", "Retroescavadeiras", "Tratores", "Motoniveladoras", "Caminhões", "Outros"];
  const item = {
    id: randomBytes(8).toString("hex"), titulo,
    categoria: categorias.includes(e.categoria) ? e.categoria : tipoDe(titulo) || (marcaDeCaminhao(titulo) ? "Caminhões" : "Outros"),
    ano, horas, local: texto(e.local, 80), cidadePublica, obs: texto(e.obs, 1000),
    fotos, fotosMarca, precoOrigem, precoMercado, descontoPct: pct, classificacao: classificar(pct),
    fonte: texto(e.fonte, 300), link, contato: texto(e.contato, 200), avisos,
    origemEntrada: e.origemEntrada === "whatsapp" ? "whatsapp" : "radar-automatico", status: "novo", criadoEm: new Date().toISOString(),
  };
  return { item, novo: true };
}

// Aviso para WhatsApp/automação (ex.: Zapier, Make, iZap). Só dados para Júnior decidir; nunca bloqueia a entrada.
export async function avisar(url, item, precoSite, linkAdm) {
  if (!url) return;
  try {
    await postarJsonExterno(url, {
      tipo: "radar_nova_oferta", titulo: item.titulo, ano: item.ano, horas: item.horas,
      // Preço de origem é privado: fica só no ADM, não vai para automações de terceiros.
      precoSite, descontoPct: item.descontoPct, classificacao: item.classificacao,
      fotosComMarcaDagua: item.fotosMarca.length, aprovar: linkAdm,
      mensagem: `RADAR GOULLART: ${item.titulo}${item.ano ? ` ${item.ano}` : ""} • ${item.classificacao}` +
        `${item.descontoPct != null ? ` (${item.descontoPct}% abaixo)` : ""} • site R$ ${Math.round(precoSite || 0).toLocaleString("pt-BR")}` +
        ` • Aprovar: ${linkAdm}`,
    });
  } catch (err) {
    console.error("aviso do Radar falhou:", err.message);
  }
}
