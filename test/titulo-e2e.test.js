// Ponta a ponta da regra 3 para título e cidade: o que o ADM aceita publicar, o que o site mostra de ficha gravada antes
// das regras, o que a API do Radar e o script do GitHub gravam. Telefones e nomes dos testes são fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashSenha } from '../lib/auth.js';
import { receberOferta } from '../lib/radar-entrada.js';
import { entradaPublica } from '../lib/radar.js';
import { tituloEhLimpo, tituloLimpo } from '../lib/titulo-publico.js';

const dataDir = await mkdtemp(join(tmpdir(), 'goullart-titulo-'));
await writeFile(join(dataDir, 'config.json'), JSON.stringify({ margem: 20000, segredo: 'b'.repeat(64), ...hashSenha('senha-de-teste') }));
const child = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: '4335', DATA_DIR: dataDir }, stdio: ['ignore', 'pipe', 'pipe'] });
await once(child.stdout, 'data');
test.after(() => child.kill());
const base = 'http://127.0.0.1:4335';
const FOTO = 'fotos/aaaaaaaaaaaaaaaaaaaaaaaa.jpg';

async function entrar() {
  const r = await fetch(base + '/adm/api/entrar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ senha: 'senha-de-teste' }) });
  assert.equal(r.status, 200);
  return r.headers.get('set-cookie').split(';')[0];
}
const enviar = (cookie, path, method, body) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json', Cookie: cookie, Origin: base }, body: body && JSON.stringify(body) });
const criar = async (cookie, extra) => (await enviar(cookie, '/adm/api/radar', 'POST', { titulo: 'Escavadeira Cat 320D', ano: '2018', precoOrigem: 250000, cidadePublica: 'Goiânia/GO', fotos: [FOTO], ...extra })).json();

test('publicar: título com revenda, telefone ou preço não vai ao ar, e o ADM sugere o título certo', async () => {
  const cookie = await entrar();
  for (const [titulo, sugestao] of [
    ['Escavadeira Cat 320D - Pereira Máquinas (62) 98888-7777', 'Escavadeira Cat 320D'],
    ['Pá carregadeira CAT 950K Rei das Máquinas', 'Pá carregadeira CAT 950K'],
    ['Retroescavadeira Case 580N 250 mil', 'Retroescavadeira Case 580N'],
    ['Máquina (título a confirmar)', ''],
    ['Rei do Trator', ''],
  ]) {
    const item = await criar(cookie, { titulo });
    const r = await enviar(cookie, `/adm/api/radar/${item.id}/publicar`, 'POST');
    assert.equal(r.status, 400, titulo);
    const { erro } = await r.json();
    assert.match(erro, /só a máquina/);
    if (sugestao) assert.ok(erro.includes(`Sugestão: ${sugestao}`), erro);
    else assert.doesNotMatch(erro, /Sugestão/);
    // O título pode ser corrigido no ADM e então publica.
    if (sugestao) {
      assert.equal((await enviar(cookie, `/adm/api/radar/${item.id}`, 'PUT', { titulo: sugestao })).status, 200);
      assert.equal((await enviar(cookie, `/adm/api/radar/${item.id}/publicar`, 'POST')).status, 200, sugestao);
    }
  }
});

test('publicar: a cidade que vai ao site é só o município, mesmo se vier com nome de revenda ou telefone', async () => {
  const cookie = await entrar();
  const a = await criar(cookie, { titulo: 'Escavadeira Hyundai R220LC-9', cidadePublica: 'Pereira Máquinas - Goiânia/GO' });
  assert.equal(a.cidadePublica, 'Goiânia - GO', 'a forma oficial é gravada já ao salvar');
  assert.equal((await enviar(cookie, `/adm/api/radar/${a.id}/publicar`, 'POST')).status, 200);
  const b = await criar(cookie, { titulo: 'Escavadeira Hyundai R210LC-9', cidadePublica: 'Carlos Machado (62) 99999-8888 | Goiânia/GO' });
  assert.equal((await enviar(cookie, `/adm/api/radar/${b.id}/publicar`, 'POST')).status, 400, 'telefone no campo da cidade: não publica');
  const c = await criar(cookie, { titulo: 'Escavadeira Hyundai R190LC-9', cidadePublica: 'Fazenda Santa Luzia - MG' });
  assert.equal((await enviar(cookie, `/adm/api/radar/${c.id}/publicar`, 'POST')).status, 400, 'fazenda não é município');
  const publicas = await (await fetch(base + '/fichas-maquinas.json')).json();
  const achada = publicas.find((m) => m.titulo === 'Escavadeira Hyundai R220LC-9');
  assert.equal(achada.local, 'Goiânia - GO');
  assert.ok(!JSON.stringify(publicas).includes('Pereira') && !JSON.stringify(publicas).includes('Santa Luzia'));
});

test('máquina no ar: editar o título ou a cidade para texto que não é só máquina/município é recusado', async () => {
  const cookie = await entrar();
  const item = await criar(cookie, { titulo: 'Trator Valtra BM 125 4x4 2015' });
  assert.equal((await enviar(cookie, `/adm/api/radar/${item.id}/publicar`, 'POST')).status, 200);
  const r = await enviar(cookie, `/adm/api/radar/${item.id}`, 'PUT', { titulo: 'Trator Valtra BM 125 - Pereira Tratores (62) 98888-7777' });
  assert.equal(r.status, 400);
  assert.match((await r.json()).erro, /só a máquina/);
  assert.equal((await enviar(cookie, `/adm/api/radar/${item.id}`, 'PUT', { cidadePublica: 'Rei das Máquinas - Goiânia - GO' })).status, 200, 'texto com município vira só o município');
  assert.equal((await enviar(cookie, `/adm/api/radar/${item.id}`, 'PUT', { cidadePublica: 'Fazenda Esperança - PB' })).status, 400);
});

test('ficha gravada antes das regras: o site mostra só o título da máquina e o município', async () => {
  const cookie = await entrar();
  const arquivo = join(dataDir, 'radar.json');
  const atual = JSON.parse(await readFile(arquivo, 'utf-8').catch(() => '[]'));
  const base0 = { categoria: 'Escavadeiras', ano: '2018', fotos: [FOTO], precoOrigem: 200000, status: 'publicado', publicadoEm: '2026-12-01T12:00:00.000Z', criadoEm: '2026-12-01T12:00:00.000Z' };
  atual.push(
    { ...base0, id: '1a2b3c4d5e6f7a8b', titulo: 'Pá carregadeira CAT 950K - Pereira Máquinas (62) 98888-7777', cidadePublica: 'Pereira Máquinas - Goiânia - GO' },
    { ...base0, id: '2a2b3c4d5e6f7a8b', titulo: 'Rei do Trator Ltda', cidadePublica: 'Goiânia - GO' },
    { ...base0, id: '3a2b3c4d5e6f7a8b', titulo: 'Escavadeira Komatsu PC200', cidadePublica: 'Fazenda Santa Luzia - MG' },
  );
  await writeFile(arquivo, JSON.stringify(atual));
  const fichas = await (await fetch(base + '/fichas-maquinas.json')).json();
  assert.ok(fichas.some((m) => m.titulo === 'Pá carregadeira CAT 950K' && m.local === 'Goiânia - GO'), 'título e cidade reduzidos');
  assert.ok(!fichas.some((m) => /Rei do Trator/.test(m.titulo)), 'sem máquina identificável: não vai ao ar');
  assert.ok(fichas.some((m) => m.titulo === 'Escavadeira Komatsu PC200' && m.local === ''), 'fazenda não vira cidade');
  const catalogo = await (await fetch(base + '/adm/catalogo.json', { headers: { Cookie: cookie } })).text();
  for (const lixo of ['Pereira', '98888', 'Santa Luzia', 'Rei do Trator']) assert.ok(!catalogo.includes(lixo) && !JSON.stringify(fichas).includes(lixo), lixo);
});

test('API do Radar: título que veio com revenda ou telefone é reduzido à máquina; sem máquina, fica provisório', async () => {
  const base0 = { precoOrigem: 250000, cidadePublica: 'Goiânia/GO', fotosProntas: [] };
  const a = await receberOferta({ ...base0, titulo: 'Escavadeira Cat 320D 2018 - Rei das Máquinas (62) 98888-7777' }, []);
  assert.equal(a.item.titulo, 'Escavadeira Cat 320D 2018');
  assert.ok(a.item.avisos.some((x) => /reduzido/.test(x)));
  const b = await receberOferta({ ...base0, titulo: 'Rei das Máquinas' }, []);
  assert.equal(b.item.titulo, 'Máquina (título a confirmar)');
  const c = await receberOferta({ ...base0, titulo: 'Pá carregadeira Volvo L60F' }, []);
  assert.equal(c.item.titulo, 'Pá carregadeira Volvo L60F');
  assert.deepEqual(c.item.avisos, []);
});

test('GitHub (public/maquinas.json): título e cidade com revenda, fazenda ou telefone não são aceitos', () => {
  const ok = { codigo: 'RADAR-261204-01', categoria: 'Escavadeiras', ano: '2018', horas: '7.000 h', precoSite: 270000, fotos: [] };
  assert.equal(entradaPublica({ ...ok, titulo: 'Escavadeira Cat 320D', local: 'Pereira Máquinas - Goiânia/GO' }).local, 'Goiânia - GO');
  assert.throws(() => entradaPublica({ ...ok, titulo: 'Escavadeira Cat 320D - Rei das Máquinas (62) 98888-7777', local: 'Goiânia - GO' }), /só a máquina.*use: Escavadeira Cat 320D/);
  assert.throws(() => entradaPublica({ ...ok, titulo: 'Escavadeira Cat 320D', local: 'Fazenda Santa Luzia - MG' }), /município/);
  assert.throws(() => entradaPublica({ ...ok, titulo: 'Escavadeira Cat 320D', local: 'Rei das Máquinas - Goiânia - XX' }), /município/);
});

test('tituloLimpo é idempotente e tituloEhLimpo reconhece título só de máquina', () => {
  for (const t of ['Escavadeira Cat 320D 2018', 'Pá-carregadeira John Deere 524K-II', 'Gerador 100 kVA - motor Caterpillar', 'Caminhão VW Constellation 24.280', 'Escavadeira Hyundai 220 LC-9S', 'Retroescavadeira Case 580N Série 2']) {
    assert.equal(tituloLimpo(t), t, t);
    assert.equal(tituloEhLimpo(t), true, t);
    assert.equal(tituloLimpo(tituloLimpo(t)), tituloLimpo(t));
  }
  for (const t of ['Escavadeira Cat 320D Max', 'Rei do Trator', '', 'Escavadeira Cat 320D 62 98888-7777', 'Máquina (título a confirmar)']) assert.equal(tituloEhLimpo(t), false, t);
});
