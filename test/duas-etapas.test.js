// Login em duas etapas do ADM (código do aplicativo autenticador + códigos reserva).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashSenha } from '../lib/auth.js';
import { base32, codigoDoPasso, conferirTotp, passoAtual, gerarCodigosReserva, hashReserva, acharReserva } from '../lib/totp.js';

const dataDir = await mkdtemp(join(tmpdir(), 'goullart-2fa-'));
await writeFile(join(dataDir, 'config.json'), JSON.stringify({ margem: 20000, segredo: 'd'.repeat(64), ...hashSenha('senha-de-teste') }));
const PORT = 4397;
const child = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir }, stdio: ['ignore', 'pipe', 'pipe'] });
await once(child.stdout, 'data');
test.after(() => child.kill());
const base = `http://127.0.0.1:${PORT}`;
const cfg = async () => JSON.parse(await readFile(join(dataDir, 'config.json'), 'utf8'));
// Cada parte do teste usa um endereço próprio, para o limite de tentativas de uma não atrapalhar a outra.
const entrar = (corpo, ip = '203.0.113.1') => fetch(base + '/adm/api/entrar', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip }, body: JSON.stringify(corpo) });
const cookieDe = (r) => r.headers.get('set-cookie').split(';')[0];
const comSessao = (cookie, caminho, corpo, ip = '203.0.113.1') => fetch(base + '/adm/api' + caminho, { method: corpo ? 'POST' : 'GET', headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-Forwarded-For': ip }, body: corpo ? JSON.stringify(corpo) : undefined });

test('código do aplicativo segue o padrão (vetores do RFC 6238) e não aceita valor que não seja código', () => {
  const s = base32(Buffer.from('12345678901234567890'));
  assert.equal(codigoDoPasso(s, Math.floor(59 / 30)), '287082');
  assert.equal(codigoDoPasso(s, Math.floor(1111111109 / 30)), '081804');
  assert.equal(codigoDoPasso(s, Math.floor(20000000000 / 30)), '353130');
  const agora = 1111111109 * 1000, passo = Math.floor(1111111109 / 30);
  assert.equal(conferirTotp(s, '081804', 0, agora), passo);
  assert.equal(conferirTotp(s, '081 804', 0, agora), passo, 'espaço no meio é tolerado');
  assert.equal(conferirTotp(s, '081804', passo, agora), null, 'código já usado não vale de novo');
  assert.equal(conferirTotp(s, '081804', 0, agora + 90_000), null, 'código velho (3 passos atrás) não vale');
  for (const ruim of [['081804'], { a: 1 }, null, undefined, '', '08180', '0818044', 'abcdef']) assert.equal(conferirTotp(s, ruim, 0, agora), null);
  const reserva = gerarCodigosReserva();
  assert.equal(new Set(reserva).size, 8);
  const hashes = reserva.map(hashReserva);
  assert.equal(acharReserva(hashes, reserva[3].toLowerCase().replace('-', ' ')), 3, 'minúsculas e espaço são tolerados');
  assert.equal(acharReserva(hashes, 'AAAAA-AAAAA'), -1);
  assert.equal(acharReserva(hashes, ['x']), -1);
});

let cookie, chave, reserva;

test('ligar exige a senha atual e um código certo; até confirmar, o login não muda', async () => {
  cookie = cookieDe(await entrar({ senha: 'senha-de-teste' }));
  assert.deepEqual(await (await comSessao(cookie, '/2fa')).json(), { ativo: false, desde: null, reservaRestante: 0 });
  assert.equal((await comSessao(cookie, '/2fa/iniciar', { atual: 'errada' })).status, 401);
  assert.equal((await fetch(base + '/adm/api/2fa/iniciar', { method: 'POST', body: '{}' })).status, 401, 'sem sessão não inicia');
  const inicio = await (await comSessao(cookie, '/2fa/iniciar', { atual: 'senha-de-teste' })).json();
  chave = inicio.chave;
  assert.match(chave, /^[A-Z2-7]{32}$/);
  assert.match(inicio.link, /^otpauth:\/\/totp\/GOULLART%3AADM\?secret=[A-Z2-7]{32}&issuer=GOULLART/);
  assert.equal((await entrar({ senha: 'senha-de-teste' })).status, 200, 'chave pendente não muda o login');
  assert.equal((await comSessao(cookie, '/2fa/confirmar', { codigo: '000000' === codigoDoPasso(chave, passoAtual()) ? '111111' : '000000' })).status, 400);
  assert.equal((await cfg()).totp, undefined);
  const fim = await comSessao(cookie, '/2fa/confirmar', { codigo: codigoDoPasso(chave, passoAtual()) });
  assert.equal(fim.status, 200);
  reserva = (await fim.json()).reserva;
  assert.equal(reserva.length, 8);
  const antigo = cookie;
  cookie = cookieDe(fim);
  assert.equal((await comSessao(antigo, '/2fa')).status, 401, 'as outras sessões abertas caem ao ligar');
  const st = await (await comSessao(cookie, '/2fa')).json();
  assert.equal(st.ativo, true);
  assert.equal(st.reservaRestante, 8);
});

test('no servidor ficam só a chave e o hash dos códigos reserva; nada disso sai pela API', async () => {
  const c = await cfg();
  assert.equal(c.totp.segredo, chave);
  assert.equal(c.totpPendente, undefined);
  assert.ok(c.totp.reserva.every((h) => /^[a-f0-9]{64}$/.test(h)));
  const gravado = JSON.stringify(c);
  for (const codigo of reserva) assert.ok(!gravado.includes(codigo));
  for (const rota of ['/2fa', '/resumo', '/backup', '/entrada', '/whatsapp']) {
    const texto = await (await comSessao(cookie, rota)).text();
    assert.ok(!texto.includes(chave) && !texto.includes(c.totp.reserva[0]), rota);
  }
});

test('com duas etapas ligado, a senha certa sozinha não entra e não gasta tentativa', async () => {
  for (let i = 0; i < 8; i++) {
    const r = await entrar({ senha: 'senha-de-teste' }, '203.0.113.2');
    assert.equal(r.status, 401);
    assert.equal(r.headers.get('set-cookie'), null);
    assert.equal((await r.json()).precisaCodigo, true);
  }
  const errada = await entrar({ senha: 'errada', codigo: codigoDoPasso(chave, passoAtual() + 1) }, '203.0.113.2');
  assert.equal(errada.status, 401);
  assert.equal((await errada.json()).precisaCodigo, undefined, 'senha errada não revela que falta código');
});

test('cada código do aplicativo vale uma vez só', async () => {
  const usadoNaAtivacao = (await cfg()).totp.ultimoPasso;
  assert.equal((await entrar({ senha: 'senha-de-teste', codigo: codigoDoPasso(chave, usadoNaAtivacao) }, '203.0.113.3')).status, 401, 'o código da ativação não entra de novo');
  const proximo = codigoDoPasso(chave, usadoNaAtivacao + 1);
  const ok = await entrar({ senha: 'senha-de-teste', codigo: proximo }, '203.0.113.3');
  assert.equal(ok.status, 200);
  assert.equal((await comSessao(cookieDe(ok), '/resumo')).status, 200);
  assert.equal((await entrar({ senha: 'senha-de-teste', codigo: proximo }, '203.0.113.3')).status, 401, 'repetido é recusado');
});

test('código errado conta como tentativa: 5 palpites e o endereço fica travado', async () => {
  const errado = codigoDoPasso(chave, passoAtual() + 500);
  for (let i = 0; i < 5; i++) assert.equal((await entrar({ senha: 'senha-de-teste', codigo: errado }, '203.0.113.4')).status, 401);
  assert.equal((await entrar({ senha: 'senha-de-teste', codigo: errado }, '203.0.113.4')).status, 429);
  const auditoria = JSON.parse(await readFile(join(dataDir, 'auditoria.json'), 'utf8'));
  assert.ok(auditoria.some((e) => e.tipo === 'login_falhou' && e.ip === '203.0.113.4' && e.alvo === 'código'));
});

test('código reserva entra uma única vez e fica registrado', async () => {
  const r = await entrar({ senha: 'senha-de-teste', codigo: reserva[0].toLowerCase() }, '203.0.113.5');
  assert.equal(r.status, 200);
  cookie = cookieDe(r);
  assert.equal((await entrar({ senha: 'senha-de-teste', codigo: reserva[0] }, '203.0.113.5')).status, 401);
  assert.equal((await (await comSessao(cookie, '/2fa')).json()).reservaRestante, 7);
  const auditoria = JSON.parse(await readFile(join(dataDir, 'auditoria.json'), 'utf8'));
  assert.ok(auditoria.some((e) => e.tipo === 'codigo_reserva_usado'));
});

test('trocar a senha mantém as duas etapas; desligar exige senha e código', async () => {
  const troca = await comSessao(cookie, '/senha', { atual: 'senha-de-teste', nova: 'outra-senha-bem-comprida' }, '203.0.113.6');
  assert.equal(troca.status, 200);
  cookie = cookieDe(troca);
  assert.equal((await entrar({ senha: 'outra-senha-bem-comprida' }, '203.0.113.6')).status, 401);
  assert.equal((await comSessao(cookie, '/2fa/desligar', { atual: 'outra-senha-bem-comprida' }, '203.0.113.6')).status, 401, 'sem código não desliga');
  assert.equal((await comSessao(cookie, '/2fa/desligar', { atual: 'errada', codigo: reserva[1] }, '203.0.113.6')).status, 401, 'sem a senha não desliga');
  assert.equal((await cfg()).totp.reserva.length, 7, 'senha errada não gasta o código reserva');
  const fim = await comSessao(cookie, '/2fa/desligar', { atual: 'outra-senha-bem-comprida', codigo: reserva[1] }, '203.0.113.6');
  assert.equal(fim.status, 200);
  assert.equal((await cfg()).totp, undefined);
  assert.equal((await comSessao(cookie, '/2fa')).status, 401, 'sessões antigas caem ao desligar');
  assert.equal((await entrar({ senha: 'outra-senha-bem-comprida' }, '203.0.113.6')).status, 200, 'volta a entrar só com a senha');
});

test('socorro no servidor: scripts/desligar-2fa.mjs desliga e derruba as sessões', async () => {
  const c = await cfg();
  await writeFile(join(dataDir, 'config.json'), JSON.stringify({ ...c, totp: { segredo: chave, ultimoPasso: 0, reserva: [] } }));
  assert.equal((await entrar({ senha: 'outra-senha-bem-comprida' }, '203.0.113.7')).status, 401);
  const script = spawn(process.execPath, ['scripts/desligar-2fa.mjs'], { env: { ...process.env, DATA_DIR: dataDir }, stdio: ['ignore', 'pipe', 'inherit'] });
  const [saida] = await once(script.stdout, 'data');
  await once(script, 'close');
  assert.match(String(saida), /DESLIGADO/);
  const depois = await cfg();
  assert.equal(depois.totp, undefined);
  assert.notEqual(depois.segredo, c.segredo);
  assert.equal(depois.hash, c.hash, 'a senha continua a mesma');
  assert.equal((await entrar({ senha: 'outra-senha-bem-comprida' }, '203.0.113.7')).status, 200);
});
