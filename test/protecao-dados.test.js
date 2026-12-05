// Revisão de proteção de dados de 05/12/2026: falhas conferidas num servidor de teste antes da correção.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashSenha } from '../lib/auth.js';
import { destinoInterno, postarJsonExterno } from '../lib/radar-entrada.js';
import { crmSeguro } from '../lib/dados.js';

const dataDir = await mkdtemp(join(tmpdir(), 'goullart-protecao-'));
await writeFile(join(dataDir, 'config.json'), JSON.stringify({ margem: 20000, segredo: 'c'.repeat(64), ...hashSenha('senha-de-teste') }));
// NODE_ENV=production, como no servidor de verdade (serviço systemd).
const PORT = 4396;
const child = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, NODE_ENV: 'production' }, stdio: ['ignore', 'pipe', 'pipe'] });
await once(child.stdout, 'data');
test.after(() => child.kill());
const base = `http://127.0.0.1:${PORT}`;
const json = (corpo, extra = {}) => ({ method: 'POST', headers: { 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(corpo) });

const entrada = await fetch(base + '/adm/api/entrar', json({ senha: 'senha-de-teste' }));
const cookieCompleto = entrada.headers.get('set-cookie');
const H = { Cookie: cookieCompleto.split(';')[0], 'Content-Type': 'application/json' };
const lerDados = async (nome) => JSON.parse(await readFile(join(dataDir, `${nome}.json`), 'utf8'));

test('em produção o cookie da sessão é sempre Secure e o HSTS vai em toda resposta', async () => {
  assert.equal(entrada.status, 200);
  assert.match(cookieCompleto, /; Secure/);
  assert.match(cookieCompleto, /HttpOnly; SameSite=Strict/);
  assert.match((await fetch(base + '/health')).headers.get('strict-transport-security') || '', /max-age=31536000/);
});

test('CRM com registro nulo ou estragado é recusado e não substitui o CRM guardado', async () => {
  const bom = { contacts: [{ id: 1, name: 'Cliente Teste', phone: '62900000001' }], deals: [{ id: 7, contactId: 1, title: 'Escavadeira', kind: 'compra' }] };
  assert.equal((await fetch(base + '/adm/api/crm', { method: 'POST', headers: H, body: JSON.stringify(bom) })).status, 200);
  for (const ruim of [{ contacts: [null], deals: [] }, { contacts: [], deals: ['x'] }, { contacts: [], deals: [], returns: 'x' }, { contacts: [], deals: [], returns: [5] }, { contacts: [[]], deals: [] }]) {
    assert.equal((await fetch(base + '/adm/api/crm', { method: 'POST', headers: H, body: JSON.stringify(ruim) })).status, 400, JSON.stringify(ruim));
  }
  const guardado = await lerDados('crm');
  assert.equal(guardado.contacts[0].name, 'Cliente Teste', 'o CRM bom continua guardado');
  for (const rota of ['/adm/api/crm', '/adm/api/resumo', '/adm/api/encontros']) assert.equal((await fetch(base + rota, { headers: H })).status, 200, rota);
});

test('CRM antigo já gravado com lixo no meio não derruba o painel', async () => {
  await writeFile(join(dataDir, 'crm.json'), JSON.stringify({ contacts: [null, 5, { id: 1, name: 'Cliente Teste' }], deals: [null, { id: 7, contactId: 1, title: 'Escavadeira', kind: 'compra' }], returns: 'x' }));
  for (const rota of ['/adm/api/crm', '/adm/api/resumo', '/adm/api/encontros', '/adm/api/backup']) assert.equal((await fetch(base + rota, { headers: H })).status, 200, rota);
  const crm = await (await fetch(base + '/adm/api/crm', { headers: H })).json();
  assert.equal(crm.contatos.length, 1);
  const compra = await fetch(base + '/adm/api/crm/compra', { method: 'PUT', headers: H, body: JSON.stringify({ negocioId: '999' }) });
  assert.equal(compra.status, 404);
  assert.equal(crmSeguro(null), null);
  assert.deepEqual(crmSeguro({ contacts: 'x' }).contacts, []);
});

test('senhas erradas não apagam o rastro de logins e ações da auditoria', async () => {
  const eventos = [{ em: '2026-12-01T10:00:00.000Z', tipo: 'login', ip: '203.0.113.9' }];
  for (let i = 0; i < 520; i++) eventos.push({ em: '2026-12-02T10:00:00.000Z', tipo: 'login_falhou', ip: `198.51.100.${i % 250}` });
  await writeFile(join(dataDir, 'auditoria.json'), JSON.stringify(eventos));
  await fetch(base + '/adm/api/entrar', json({ senha: 'errada' }, { 'X-Forwarded-For': '192.0.2.77' }));
  const depois = await lerDados('auditoria');
  assert.ok(depois.some((e) => e.tipo === 'login' && e.ip === '203.0.113.9'), 'o login antigo continua registrado');
  assert.equal(depois.filter((e) => e.tipo === 'login_falhou').length, 200);
  assert.equal(depois.at(-1).ip, '192.0.2.77', 'a tentativa mais recente fica');
});

test('links mostrados no painel usam o domínio oficial quando o Host é forjado', async () => {
  const forjado = await (await fetch(base + '/adm/api/entrada', { headers: { ...H, 'X-Forwarded-Host': 'site-falso.example' } })).json();
  assert.equal(forjado.url, 'https://www.goullartmaquinaspesadas.com.br/adm/entrada/radar');
  const oficial = await (await fetch(base + '/adm/api/whatsapp', { headers: { ...H, 'X-Forwarded-Host': 'www.goullartmaquinaspesadas.com.br' } })).json();
  assert.equal(oficial.webhook, 'https://www.goullartmaquinaspesadas.com.br/adm/entrada/whatsapp');
});

test('aviso (webhook) não aceita endereço interno, nem na configuração nem no envio', async () => {
  for (const url of ['https://169.254.169.254/latest', 'https://127.0.0.1/x', 'https://localhost/x', 'https://[::1]/x', 'https://10.0.0.8/x', 'https://servidor/x', 'https://painel.internal/x', 'https://u:s@hooks.zapier.com/x']) {
    const r = await fetch(base + '/adm/api/config', { method: 'PUT', headers: H, body: JSON.stringify({ avisoWebhook: url }) });
    assert.equal(r.status, 400, url);
    assert.equal(destinoInterno(url), true, url);
  }
  const ok = await fetch(base + '/adm/api/config', { method: 'PUT', headers: H, body: JSON.stringify({ avisoWebhook: 'https://hooks.zapier.com/hooks/catch/1/abc' }) });
  assert.equal(ok.status, 200);
  assert.equal((await lerDados('config')).avisoWebhook, 'https://hooks.zapier.com/hooks/catch/1/abc');
  await assert.rejects(postarJsonExterno('https://127.0.0.1:1/x', {}), /não permitido/);
  await assert.rejects(postarJsonExterno('http://hooks.zapier.com/x', {}), /não permitido/);
});

test('pedido vindo de outro site é recusado mesmo sem o cabeçalho Origin', async () => {
  const r = await fetch(base + '/adm/api/sair', { method: 'POST', headers: { ...H, 'Sec-Fetch-Site': 'cross-site' } });
  assert.equal(r.status, 403);
  assert.equal((await fetch(base + '/adm/api/resumo', { headers: H })).status, 200, 'a sessão continua valendo');
});

test('link do vídeo da ficha só aceita texto com endereço https', async () => {
  const unidades = await (await fetch(base + '/adm/api/disponibilidade', { headers: H })).json();
  const u = unidades[0];
  const salvar = (extra) => fetch(base + '/adm/api/disponibilidade', { method: 'PUT', headers: H, body: JSON.stringify({ referencia: u.referencia, situacao: 'A confirmar', versaoAnterior: u.conferidaEm, ...extra }) });
  for (const video of [['https://x.example/a', 'javascript:alert(1)'], { a: 1 }, 5, 'http://x.example/a', 'https://' + 'a'.repeat(600)]) {
    assert.equal((await salvar({ video })).status, 400, JSON.stringify(video).slice(0, 60));
  }
  assert.equal((await salvar({ referencia: [u.referencia] })).status, 404);
  const ok = await salvar({ video: 'https://youtu.be/abc123' });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).video, 'https://youtu.be/abc123');
});

test('cabeçalhos: painel isolado, imagens só do próprio site e recursos do aparelho desligados', async () => {
  const painel = await fetch(base + '/adm/');
  const csp = painel.headers.get('content-security-policy') || '';
  assert.match(csp, /img-src 'self' data: blob:;/);
  assert.ok(!/img-src[^;]*https:/.test(csp), 'painel não busca imagem em servidor de fora');
  assert.equal(painel.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert.equal(painel.headers.get('cross-origin-resource-policy'), 'same-origin');
  for (const rota of ['/', '/adm/', '/maquinas.json']) assert.match((await fetch(base + rota)).headers.get('permissions-policy') || '', /geolocation=\(\)/, rota);
  assert.equal((await fetch(base + '/maquinas.json')).headers.get('cross-origin-resource-policy'), null, 'o catálogo público continua aberto');
});
