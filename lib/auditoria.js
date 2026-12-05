// Registro de acessos e ações do ADM (auditoria). Só Júnior vê, no próprio painel.
// Guarda apenas o necessário para perceber uso indevido: hora, tipo do evento, IP e o alvo (id/código).
// Nunca grava senha, token, cookie, dados de clientes ou do vendedor.
import { atualizar, ler } from "./dados.js";
import { postarJsonExterno } from "./radar-entrada.js";

const MAX_EVENTOS = 500;
// Senha errada é o único evento que qualquer visitante consegue gerar sem login. Com um limite só para tudo,
// 500 senhas erradas (de vários IPs) empurravam para fora os logins e as ações de verdade — justamente o
// rastro de uma invasão. Agora esses eventos têm cota própria e nunca apagam os outros.
const MAX_RUIDO = 200;
const RUIDOSOS = new Set(["login_falhou", "senha_atual_errada"]);
function cortar(lista, pertence, max) {
  let sobra = lista.reduce((n, e) => n + (pertence(e) ? 1 : 0), 0) - max;
  for (let i = 0; sobra > 0 && i < lista.length;) {
    if (pertence(lista[i])) { lista.splice(i, 1); sobra -= 1; } else i += 1;
  }
}
const TIPOS_ACESSO = new Set(["login", "login_falhou", "sair", "senha_trocada", "token_gerado"]);

export async function registrarEvento(tipo, dados = {}) {
  const evento = { em: new Date().toISOString(), tipo, ...dados };
  try {
    await atualizar("auditoria", [], (lista) => {
      lista.push(evento);
      cortar(lista, (e) => RUIDOSOS.has(e?.tipo), MAX_RUIDO);
      cortar(lista, (e) => !RUIDOSOS.has(e?.tipo), MAX_EVENTOS);
    });
  } catch (err) {
    console.error("auditoria:", err.message); // o registro nunca derruba a ação em si
  }
  return evento;
}

export async function ultimosEventos(n = 30, soAcessos = false) {
  const lista = await ler("auditoria", []);
  return lista.filter((e) => !soAcessos || TIPOS_ACESSO.has(e.tipo)).slice(-n).reverse();
}

// IP que nunca entrou com sucesso antes: motivo para avisar Júnior.
// A auditoria guarda só os últimos 500 eventos; os endereços já usados ficam numa lista própria
// (até 100, os mais recentes), para um IP conhecido não voltar a gerar aviso falso de "endereço novo".
const MAX_IPS = 100;
export async function ipDesconhecido(ip) {
  const auditoria = await ler("auditoria", []);
  let novo = false;
  try {
    await atualizar("ips-conhecidos", [], (lista) => {
      novo = !lista.includes(ip) && !auditoria.some((e) => e.tipo === "login" && e.ip === ip);
      const sem = lista.filter((x) => x !== ip);
      sem.push(ip);
      return sem.slice(-MAX_IPS);
    });
  } catch (err) {
    console.error("ips conhecidos:", err.message);
    return !auditoria.some((e) => e.tipo === "login" && e.ip === ip);
  }
  return novo;
}

// Alguém errou a senha até ser travado: Júnior é avisado (no máximo um aviso por hora, para o próprio
// ataque não virar enxurrada de mensagens).
let ultimoAvisoTrava = 0;
export function avisarTrava(url, ip) {
  if (!url || Date.now() - ultimoAvisoTrava < 3600_000) return;
  ultimoAvisoTrava = Date.now();
  avisarAcesso(url, `ADM GOULLART: 5 senhas erradas seguidas do endereço ${ip}; ele ficou travado por 15 minutos. Se não foi você, ninguém entrou — mas confira "Últimos acessos" no painel.`);
}

// Aviso para a automação configurada em ADM > Config (mesmo endereço usado pelo Radar). Nunca bloqueia o login.
export async function avisarAcesso(url, texto) {
  if (!url) return;
  try {
    await postarJsonExterno(url, { tipo: "adm_acesso", mensagem: texto, em: new Date().toISOString() }, 8_000);
  } catch (err) {
    console.error("aviso de acesso falhou:", err.message);
  }
}
