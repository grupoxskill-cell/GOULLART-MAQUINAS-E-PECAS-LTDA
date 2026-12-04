// Pontas soltas do que vai ao público (regra 3): ano e horas livres, cidade pelo campo "local", fotos do GitHub, marcadores JPEG extras.
// Telefones e nomes dos testes são fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashSenha } from '../lib/auth.js';
import { receberOferta, semMetadados } from '../lib/radar-entrada.js';
import { entradaPublica } from '../lib/radar.js';
import { anoPublico, horasPublicas } from '../lib/titulo-publico.js';

const dataDir = await mkdtemp(join(tmpdir(), 'goullart-pontas-'));
await writeFile(join(dataDir, 'config.json'), JSON.stringify({ margem: 20000, segredo: 'c'.repeat(64), ...hashSenha('senha-de-teste') }));
const child = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: '4337', DATA_DIR: dataDir }, stdio: ['ignore', 'pipe', 'pipe'] });
await once(child.stdout, 'data');
test.after(() => child.kill());
const base = 'http://127.0.0.1:4337';
const FOTO = 'fotos/aaaaaaaaaaaaaaaaaaaaaaaa.jpg';
const entrar = async () => {
  const r = await fetch(base + '/adm/api/entrar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ senha: 'senha-de-teste' }) });
  return r.headers.get('set-cookie').split(';')[0];
};
const enviar = (cookie, path, method, body) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json', Cookie: cookie, Origin: base }, body: body && JSON.stringify(body) });
const criar = async (cookie, extra) => (await enviar(cookie, '/adm/api/radar', 'POST', { titulo: 'Escavadeira Cat 320D', ano: '2018', precoOrigem: 250000, cidadePublica: 'Goiânia/GO', fotos: [FOTO], ...extra })).json();

test('anoPublico e horasPublicas: só o formato de ano e o de medição passam', () => {
  for (const ok of ['2018', 2018, '2012/2013', '2012/13', '2012-2013']) assert.ok(anoPublico(ok), String(ok));
  for (const ruim of ['62 98888-7777', 'ano 2018', '2018 Pereira', '1850', '2999', '', null, {}, '2018\n62']) assert.equal(anoPublico(ruim), '', String(ruim));
  for (const ok of ['3.500 h', '3500', 3500, '120.000 km', '800 horas', '1.234.567 h']) assert.ok(horasPublicas(ok), String(ok));
  for (const ruim of ['62 98888-7777', '98888 7777', '9888877', '3.800 h e 2.600 h informadas', '5000 h Pereira', 'ligue 3500', '', null, '2.000.000 h']) assert.equal(horasPublicas(ruim), '', String(ruim));
});

test('API do Radar: ano e horas livres são descartados com aviso; "Município - UF" sozinho vira cidade pública', async () => {
  const base0 = { titulo: 'Escavadeira Cat 320D', precoOrigem: 250000, fotosProntas: [] };
  const a = await receberOferta({ ...base0, ano: '2018 - ligue 62 98888-7777', horas: 'Pereira Máquinas 3.500 h', local: 'Goiânia - GO' }, []);
  assert.equal(a.item.ano, ''); assert.equal(a.item.horas, '');
  assert.ok(a.item.avisos.some((x) => /Ano descartado/.test(x)) && a.item.avisos.some((x) => /Horas descartadas/.test(x)));
  assert.equal(a.item.cidadePublica, 'Goiânia - GO');
  const b = await receberOferta({ ...base0, ano: '2018', horas: '3.500 h', local: 'Goiânia/GO' }, []);
  assert.equal(b.item.ano, '2018'); assert.equal(b.item.horas, '3.500 h'); assert.deepEqual(b.item.avisos, []);
  // Com mais um trecho antes do município (revenda, vendedor) a cidade pública não nasce do "local".
  for (const local of ['Pereira Máquinas - Goiânia - GO', 'Carlos Machado - MG', 'Fazenda Santa Luzia - MG']) {
    assert.equal((await receberOferta({ ...base0, local }, [])).item.cidadePublica, '', local);
  }
  // Pelo WhatsApp o "local" nunca vira cidade pública por conta própria: só a que lerAnuncio validou.
  assert.equal((await receberOferta({ ...base0, local: 'Goiânia - GO', origemEntrada: 'whatsapp' }, [])).item.cidadePublica, '');
  assert.equal((await receberOferta({ ...base0, local: 'Goiânia - GO', cidadePublica: 'Jataí/GO', origemEntrada: 'whatsapp' }, [])).item.cidadePublica, 'Jataí - GO');
});

test('GitHub (entradaPublica): ano ou horas com texto livre derrubam a publicação', () => {
  const ok = { codigo: 'RADAR-261104-08', titulo: 'Escavadeira Cat 320D', categoria: 'Escavadeiras', local: 'Goiânia - GO', precoSite: 270000 };
  assert.equal(entradaPublica({ ...ok, ano: 2018, horas: '3.500 h' }).ano, '2018');
  assert.throws(() => entradaPublica({ ...ok, ano: '2018 (62) 98888-7777' }), /ano precisa ser só o ano/);
  assert.throws(() => entradaPublica({ ...ok, horas: 'Pereira Máquinas 3500 h' }), /horas precisam ser só a medição/);
});

test('ADM: ano ou horas com texto livre não publicam e, numa ficha já gravada, não aparecem no site', async () => {
  const cookie = await entrar();
  const a = await criar(cookie, { titulo: 'Escavadeira Hyundai R220LC-9', ano: 'ligue 62 98888-7777' });
  const r = await enviar(cookie, `/adm/api/radar/${a.id}/publicar`, 'POST');
  assert.equal(r.status, 400); assert.match((await r.json()).erro, /ano precisa ser só o ano/);
  const b = await criar(cookie, { titulo: 'Escavadeira Hyundai R210LC-9', horas: 'Pereira Máquinas 3500 h' });
  const rb = await enviar(cookie, `/adm/api/radar/${b.id}/publicar`, 'POST');
  assert.equal(rb.status, 400); assert.match((await rb.json()).erro, /horas precisam ser só a medição/);
  assert.equal((await enviar(cookie, `/adm/api/radar/${b.id}`, 'PUT', { horas: '3.500 h' })).status, 200);
  assert.equal((await enviar(cookie, `/adm/api/radar/${b.id}/publicar`, 'POST')).status, 200);
  assert.equal((await enviar(cookie, `/adm/api/radar/${b.id}`, 'PUT', { horas: 'ligue 62 98888-7777' })).status, 400, 'no ar: não aceita texto livre');
  // Ficha gravada antes da regra, já "publicado": o site mostra sem o texto livre.
  const arquivo = join(dataDir, 'radar.json');
  const atual = JSON.parse(await readFile(arquivo, 'utf-8'));
  atual.push({ id: '4a2b3c4d5e6f7a8b', titulo: 'Escavadeira Komatsu PC200', categoria: 'Escavadeiras', ano: 'ligue 62 98888-7777', horas: 'Pereira Máquinas 3500 h', cidadePublica: 'Goiânia - GO', fotos: [FOTO], precoOrigem: 200000, status: 'publicado', publicadoEm: '2026-12-01T12:00:00.000Z', criadoEm: '2026-12-01T12:00:00.000Z' });
  await writeFile(arquivo, JSON.stringify(atual));
  const fichas = await (await fetch(base + '/fichas-maquinas.json')).json();
  const f = fichas.find((m) => m.titulo === 'Escavadeira Komatsu PC200');
  assert.ok(f, 'a ficha continua no ar');
  assert.equal(f.ano, ''); assert.equal(f.horas, '');
  const catalogo = await (await fetch(base + '/adm/catalogo.json', { headers: { Cookie: cookie } })).text();
  for (const lixo of ['98888', 'Pereira']) assert.ok(!catalogo.includes(lixo) && !JSON.stringify(fichas).includes(lixo), lixo);
});

test('JPEG: marcadores JPG0–JPG13 (0xF0–0xFD) também saem; a imagem fica', () => {
  const seg = (marcador, texto) => Buffer.concat([Buffer.from([0xff, marcador, 0, texto.length + 2]), Buffer.from(texto, 'latin1')]);
  const varredura = Buffer.from([0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0, 0x12, 0x34, 0x56, 0xff, 0xd9]);
  const entrada = Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xf3, 'SEGREDO-JPG3'), seg(0xfd, 'SEGREDO-JPG13'), seg(0xfe, 'SEGREDO-COM'), varredura]);
  const saida = semMetadados(entrada);
  assert.doesNotMatch(saida.toString('latin1'), /SEGREDO/);
  assert.deepEqual(saida, Buffer.concat([Buffer.from([0xff, 0xd8]), varredura]));
});

async function rodar(args, cwd) {
  const p = spawn(process.execPath, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
  let saida = ''; p.stdout.on('data', (d) => (saida += d)); p.stderr.on('data', (d) => (saida += d));
  const [codigo] = await once(p, 'exit');
  return { codigo, saida };
}

test('publicar.mjs: foto sai sem metadados, nome do arquivo sem o ano e ano/horas livres recusados; arte.mjs também recusa', async () => {
  const raiz = await mkdtemp(join(tmpdir(), 'goullart-pontas-pub-'));
  await cp('scripts', join(raiz, 'scripts'), { recursive: true });
  await cp('lib', join(raiz, 'lib'), { recursive: true });
  await mkdir(join(raiz, 'espelho'), { recursive: true });
  await cp('espelho/catalog-data.js', join(raiz, 'espelho', 'catalog-data.js'));
  await mkdir(join(raiz, 'public', 'maquinas'), { recursive: true });
  await writeFile(join(raiz, 'public', 'maquinas.json'), '[]');
  // Foto de teste com EXIF/GPS e comentário (texto fictício) logo depois do SOI.
  const original = await readFile('public/maquinas/radar-komatsu-pc200-2018-1.jpg');
  const seg = (marcador, texto) => Buffer.concat([Buffer.from([0xff, marcador, 0, texto.length + 2]), Buffer.from(texto, 'latin1')]);
  const comLixo = join(raiz, 'foto-com-gps.jpg');
  await writeFile(comLixo, Buffer.concat([original.subarray(0, 2), seg(0xe1, 'Exif\0\0GPS-SEGREDO-PRIVADO'), seg(0xfe, 'COMENTARIO-SEGREDO'), original.subarray(2)]));
  const dados = join(raiz, 'dados.json');
  const base0 = { codigo: 'RADAR-261104-08', titulo: 'Escavadeira Sany SY215C', categoria: 'Escavadeiras', local: 'Belo Horizonte/MG', precoSite: 339000, fotos: [comLixo] };
  // Ano com texto livre: nada é gravado nem copiado.
  await writeFile(dados, JSON.stringify({ ...base0, ano: '2021 ligue 62 98888-7777', horas: '5.000 h' }));
  const ruim = await rodar(['scripts/radar/publicar.mjs', dados], raiz);
  assert.notEqual(ruim.codigo, 0); assert.match(ruim.saida, /ano precisa ser só o ano/);
  assert.equal(JSON.parse(await readFile(join(raiz, 'public', 'maquinas.json'), 'utf8')).length, 0);
  // Dados certos: publica sem metadados e sem o ano no nome do arquivo.
  await writeFile(dados, JSON.stringify({ ...base0, ano: '2021', horas: '5.000 h' }));
  const ok = await rodar(['scripts/radar/publicar.mjs', dados], raiz);
  assert.equal(ok.codigo, 0, ok.saida);
  const [m] = JSON.parse(await readFile(join(raiz, 'public', 'maquinas.json'), 'utf8'));
  assert.equal(m.fotos.length, 1);
  assert.doesNotMatch(m.fotos[0], /2021/);
  const publicada = await readFile(join(raiz, 'public', m.fotos[0]));
  assert.doesNotMatch(publicada.toString('latin1'), /SEGREDO|GPS|Exif/);
  assert.deepEqual(publicada.subarray(0, 2), Buffer.from([0xff, 0xd8]));
  // Foto que não é JPEG não é copiada.
  const png = join(raiz, 'x.png'); await writeFile(png, Buffer.alloc(300, 1));
  await writeFile(dados, JSON.stringify({ ...base0, codigo: 'RADAR-261104-09', ano: '2021', fotos: [png] }));
  const naoJpeg = await rodar(['scripts/radar/publicar.mjs', dados], raiz);
  assert.notEqual(naoJpeg.codigo, 0); assert.match(naoJpeg.saida, /JPEG/);
  // arte.mjs: ano com texto livre não gera a arte (sai antes de abrir o navegador).
  await writeFile(dados, JSON.stringify({ codigo: 'RADAR-261104-10', titulo: 'Escavadeira Cat 320D', ano: '2018 (62) 98888-7777', horas: '', precoSite: 270000, local: 'Goiânia - GO', foto: comLixo }));
  const arte = await rodar(['scripts/radar/arte.mjs', dados, join(raiz, 'arte.png')], raiz);
  assert.equal(arte.codigo, 3, arte.saida); assert.match(arte.saida, /ano deve ser só o ano/);
});

test('ADM: a lista do Radar traz título, ano e horas oficiais; o painel faz a arte e a via do cliente só com eles', async () => {
  const cookie = await entrar();
  const item = await criar(cookie, { titulo: 'Escavadeira Cat 320D - Pereira Máquinas (62) 98888-7777', ano: '2018', horas: 'ligue 62 98888-7777' });
  const lista = await (await fetch(base + '/adm/api/radar', { headers: { Cookie: cookie } })).json();
  const f = lista.find((x) => x.id === item.id);
  assert.equal(f.tituloPublico, 'Escavadeira Cat 320D');
  assert.equal(f.anoOficial, '2018'); assert.equal(f.horasOficiais, '');
  // O painel (adm/app.js) não pode voltar a usar o título/ano/horas brutos na arte nem na via do cliente.
  const app = await readFile(new URL('../adm/app.js', import.meta.url), 'utf8');
  assert.match(app, /const dadosDaArte = /);
  const arte = app.slice(app.indexOf('function separarTitulo'), app.indexOf('return c;')) + app.slice(app.indexOf('async function telaArte'), app.indexOf('// ---------- Encontros'));
  assert.doesNotMatch(arte, /\bm\.(?:titulo|ano|horas)\b/, 'a arte usa dadosDaArte(m)');
  const via = app.slice(app.indexOf('function abrirProposta0006'), app.indexOf('async function telaMaquinas'));
  assert.match(via, /!interna && !m\.tituloPublico/);
  assert.doesNotMatch(via.replace(/interna \? m\.titulo/, '').replace(/interna \? m\.ano/, '').replace(/interna \? m\.horas/, ''), /\bm\.(?:ano|horas)\b/, 'a via do cliente usa anoOficial/horasOficiais');
});

test('API do Radar: "24.280 reais" e preço igual ao número não deixam a quantia virar modelo (achado do Codex, P2)', async () => {
  const base0 = { fotosProntas: [], cidadePublica: 'Goiânia - GO' };
  for (const [titulo, precoOrigem] of [['Caminhão Ford Cargo 24.280 reais', 24280], ['Caminhão Ford Cargo 24.280 reais', 250000], ['Caminhão VW 24.280 mil', 250000], ['Caminhão VW 24.280', 24280]]) {
    const a = await receberOferta({ ...base0, titulo, precoOrigem }, []);
    assert.doesNotMatch(a.item.titulo, /24\.280/, `${titulo} / ${precoOrigem}`);
    assert.ok(a.item.avisos.some((x) => /reduzido/.test(x)), titulo);
  }
  // Sem preço igual e sem palavra de valor, o modelo do caminhão continua.
  assert.equal((await receberOferta({ ...base0, titulo: 'Caminhão VW 24.280', precoOrigem: 250000 }, [])).item.titulo, 'Caminhão VW 24.280');
});

test('API do Radar: título sem a palavra "caminhão" mas com marca de caminhão (Ford Cargo, Hino, Volvo FH…) vai para a categoria Caminhões (achado do Codex, P2)', async () => {
  const base0 = { fotosProntas: [], cidadePublica: 'Goiânia - GO' };
  for (const [titulo, categoria] of [['Ford Cargo 2429', 'Caminhões'], ['Hino 1618', 'Caminhões'], ['Volvo FH 460', 'Caminhões'], ['Basculante Mercedes-Benz 2726', 'Caminhões'],
    ['Trator Ford 6610', 'Tratores'], ['Volvo EC210', 'Outros'],
    ['Gerador Mercedes 150 kVA', 'Outros'], ['Grupo Gerador Scania 400 kVA', 'Outros'], ['Gerador Volvo FH 150 kVA', 'Outros'], ['Caminhão Mercedes-Benz 2726', 'Caminhões']]) { // equipamento com marca de caminhão não é caminhão (achado do Codex, P2)
    assert.equal((await receberOferta({ ...base0, titulo }, [])).item.categoria, categoria, titulo);
  }
});

test('ano com intervalo ("2018/2019") já no título não é repetido no catálogo do ADM (achado do Codex, P2)', async () => {
  const cookie = await entrar();
  const item = await criar(cookie, { titulo: 'Escavadeira Hyundai R235LC-9 2018/2019', ano: '2018/2019' });
  assert.equal((await enviar(cookie, `/adm/api/radar/${item.id}/publicar`, 'POST')).status, 200);
  const catalogo = await (await fetch(base + '/adm/catalogo.json', { headers: { Cookie: cookie } })).text();
  assert.match(catalogo, /Escavadeira Hyundai R235LC-9 2018\/2019/);
  assert.doesNotMatch(catalogo, /2018\/2019 2018\/2019/);
});
