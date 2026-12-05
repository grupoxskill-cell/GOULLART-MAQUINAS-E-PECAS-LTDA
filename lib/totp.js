// Login em duas etapas do ADM: código de 6 dígitos do aplicativo autenticador (TOTP, RFC 6238: HMAC-SHA1, 30 s),
// o mesmo padrão de Google Authenticator, Microsoft Authenticator, 1Password e do app Senhas do iPhone.
// Sem biblioteca de fora: só node:crypto.
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

const ALFABETO = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const PASSO_S = 30;

export function base32(buf) {
  let bits = "", saida = "";
  for (const b of buf) bits += b.toString(2).padStart(8, "0");
  for (let i = 0; i < bits.length; i += 5) saida += ALFABETO[parseInt(bits.slice(i, i + 5).padEnd(5, "0"), 2)];
  return saida;
}

function deBase32(texto) {
  const limpo = String(texto).toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = "";
  for (const c of limpo) bits += ALFABETO.indexOf(c).toString(2).padStart(5, "0");
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

export const gerarSegredo = () => base32(randomBytes(20));
export const passoAtual = (agora = Date.now()) => Math.floor(agora / 1000 / PASSO_S);

export function codigoDoPasso(segredo, passo) {
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(passo));
  const mac = createHmac("sha1", deBase32(segredo)).update(contador).digest();
  const inicio = mac[mac.length - 1] & 0x0f;
  return String((mac.readUInt32BE(inicio) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

const iguais = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// Devolve o passo usado quando o código confere, ou null. Aceita o código anterior e o seguinte (relógio do
// celular um pouco fora) e recusa qualquer passo já usado: um código visto por cima do ombro não vale de novo.
export function conferirTotp(segredo, codigo, ultimoPasso = 0, agora = Date.now()) {
  const digitos = String(typeof codigo === "string" || typeof codigo === "number" ? codigo : "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(digitos) || !segredo) return null;
  const atual = passoAtual(agora);
  let achado = null;
  for (const passo of [atual - 1, atual, atual + 1]) {
    if (iguais(codigoDoPasso(segredo, passo), digitos) && passo > ultimoPasso) achado = achado ?? passo;
  }
  return achado;
}

// Endereço que o aplicativo autenticador entende (no iPhone, tocar nele abre o app).
export function uriTotp(segredo, conta = "ADM", emissor = "GOULLART") {
  return `otpauth://totp/${encodeURIComponent(`${emissor}:${conta}`)}?secret=${segredo}&issuer=${encodeURIComponent(emissor)}&algorithm=SHA1&digits=6&period=30`;
}

// Códigos reserva (celular perdido): 8 códigos de uso único. O servidor guarda só o hash de cada um.
const LETRAS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // sem 0/O e 1/I/L, para não errar ao copiar
const normalizar = (c) => String(typeof c === "string" ? c : "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export const hashReserva = (codigo) => createHash("sha256").update(normalizar(codigo)).digest("hex");
export function gerarCodigosReserva(qtd = 8) {
  return Array.from({ length: qtd }, () => {
    const c = Array.from({ length: 10 }, () => LETRAS[randomInt(LETRAS.length)]).join("");
    return `${c.slice(0, 5)}-${c.slice(5)}`;
  });
}
export const pareceReserva = (codigo) => normalizar(codigo).length === 10 && !/^\d+$/.test(normalizar(codigo));
// Índice do código reserva na lista de hashes, ou -1.
export function acharReserva(hashes, codigo) {
  if (!pareceReserva(codigo) || !Array.isArray(hashes)) return -1;
  const h = hashReserva(codigo);
  return hashes.findIndex((x) => typeof x === "string" && iguais(x, h));
}
