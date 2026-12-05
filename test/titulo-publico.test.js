// Regra 3: fonte, link, contato, nome do vendedor e preço de origem nunca aparecem no site.
// O título e a cidade pública de uma oferta do WhatsApp saem do texto do anúncio; aqui se confere o que passa.
import test from 'node:test';
import assert from 'node:assert/strict';
import { trechoDaMaquina } from '../lib/titulo-publico.js';
import { lerAnuncio } from '../lib/whatsapp.js';
import { cidadeConhecida, municipio } from '../lib/municipios.js';

const MAQUINA = 'ESCAVADEIRA JOHN DEERE 210G';

test('título legítimo passa inteiro', () => {
  for (const titulo of [
    MAQUINA, 'CAT 320D', 'CASE 580N', 'CAMINHÃO VW 31.330 6X4 2018/2019', 'CAMINHÃO VOLKSWAGEN 15-180', 'ESCAVADEIRA DOOSAN DX220 LC',
    'Escavadeira Hyundai R220LC-9', 'Escavadeira Develon DX 220 LCB-BR 10', 'Tratores Valtra BM 125', 'Trator de esteira Komatsu D61 EX',
    'Cavalo mecânico Mercedes-Benz 2035 S', 'Caminhão Ford Cargo 2429', 'Caminhão Ford Cargo 2429 2014', 'Caminhão Mercedes-Benz 1620 eletrônico',
    'Retroescavadeira Case 580N 4x4 2019 cabinada', 'Pá carregadeira Volvo L60F', 'Mini escavadeira Bobcat E35', 'Rolo compactador Dynapac CA250',
    'Motoniveladora Caterpillar 140K', 'Escavadeira hidráulica sobre esteiras Komatsu PC200', 'Trator Massey Ferguson 4275', 'Escavadeira SANY SY135C',
    'Pá carregadeira Lonking CDM835', 'Retroescavadeira Cat 416 4x4', 'Caminhão VW Constellation 24.280', 'Caminhão VW Meteor 29.520',
    'Pá carregadeira Hidromek 640', 'Gerador 100 kVA - motor Caterpillar', 'Gerador 55 kVA - motor MWM', 'Pá carregadeira Forza FZBR 928K', 'Trator New Holland TL75', 'Escavadeira Komatsu PC 200-8',
  ]) assert.equal(trechoDaMaquina(titulo), titulo, titulo);
});

test('telefone sem DDD, link, perfil, revenda e valor sem R$ na linha da máquina não entram no título', () => {
  const sobras = ['Carlos 9 9999 8888', 'ligue 99999 8888', '99999.8888', '9 9 9 9 9 8 8 8 8', '3333-4444', 'fone 3333 4444', 'wa.me/5562999998888',
    'olx.com.br/d/anuncio/escavadeira-1234', 'www.tratorbras.com.br', 'Loja Tratorbras', 'insta tratorbras.maquinas', '@tratorbras', 'tratorbras62',
    '- Carlos Pereira', '| Tratorbras Equipamentos', 'do Carlos', 'pago 250.000', '250.000', '250000', '89.900', 'por 185', 'placa ABC1D23', 'ABC-1234',
    'CNPJ 12.345.678/0001-90', 'CEP 74823-460', 'Tratorbras Ltda', 'falar com João', 'direto com o dono', 'Goiânia'];
  for (const sobra of sobras) {
    const linha = `${MAQUINA} ${sobra}`;
    assert.equal(trechoDaMaquina(linha), MAQUINA, linha);
    // No anúncio inteiro, a linha com contato evidente já é descartada toda (título em branco: o ADM pede a Júnior).
    assert.ok([MAQUINA, ''].includes(lerAnuncio(`${linha}\nAno 2018\nR$ 250.000\nGoiânia - GO`).titulo), linha);
  }
});

test('revenda ou vendedor antes da máquina sai do título', () => {
  for (const comeco of ['Revenda Tratorbras:', 'Loja Tratorbras', 'Tratorbras Equipamentos |', 'Carlos Pereira -', 'Pereira Máquinas -', 'Vendo', 'Sr. João vende'])
    assert.equal(trechoDaMaquina(`${comeco} ${MAQUINA}`), MAQUINA, comeco);
});

test('nome de gente não fica no título, nem no meio, nem depois do ano', () => {
  for (const [linha, esperado] of [
    ['Escavadeira Cat 320 2018 do Carlos', 'Escavadeira Cat 320 2018'],
    ['Escavadeira do Carlos Cat 320', 'Escavadeira Cat 320'],
    ['Escavadeira Cat 320 John', 'Escavadeira Cat 320'],
    ['Escavadeira Cat 320 Ana 2018', 'Escavadeira Cat 320'], // o ano depois de um nome desconhecido fica de fora: pode ser pedaço de telefone
    ['Escavadeira Cat Carlos', 'Escavadeira Cat'],
    ['Escavadeira CAT Carlos 320', 'Escavadeira CAT'], // o modelo tem que vir colado na marca; palavra no meio interrompe
    ['Escavadeira Hidromek Carlos 320', 'Escavadeira Hidromek'],
    ['Escavadeira Cat 320 - Carlos Estrada', 'Escavadeira Cat 320'],
  ]) {
    assert.equal(trechoDaMaquina(linha), esperado, linha);
    assert.doesNotMatch(trechoDaMaquina(linha), /Carlos|John|Ana|Estrada/);
  }
});

test('linha que só tem o nome da revenda não vira título', () => {
  for (const linha of ['Carlos Pereira Máquinas', 'Pereira Tratores', 'Tratorbras Equipamentos', 'Casa do Trator', 'Rei das Escavadeiras', 'Volvo Center', 'Grupo Pereira'])
    assert.equal(trechoDaMaquina(linha), '', linha);
  const a = lerAnuncio('Pereira Tratores\nTrator Valtra BM 125\nAno 2015\nR$ 180.000\nRio Verde - GO');
  assert.equal(a.titulo, 'Trator Valtra BM 125');
});

test('cidade pública: só município da lista do IBGE, sem o que vier antes', () => {
  assert.equal(municipio('goiania', 'go'), 'Goiânia');
  assert.equal(cidadeConhecida('Goiânia/GO'), 'Goiânia - GO');
  assert.equal(cidadeConhecida('Anápolis - GO'), 'Anápolis - GO');
  assert.equal(cidadeConhecida('Pereira Máquinas - Goiânia/GO'), 'Goiânia - GO');
  assert.equal(cidadeConhecida('Zona rural de Rio Verde - GO'), 'Rio Verde - GO');
  assert.equal(cidadeConhecida('Ji-Paraná, RO'), 'Ji-Paraná - RO');
  for (const texto of ['Tratar com Carlos - GO', 'Carlos Pereira - GO', 'Tratorbras - SP', 'Goiânia - XX', 'Goiânia', '', null, 'Minas Gerais (MG)'])
    assert.equal(cidadeConhecida(texto), null, String(texto));
});

test('anúncio com a revenda na linha da cidade: a cidade pública não leva o nome', () => {
  const a = lerAnuncio(`${MAQUINA}\nAno 2018\nR$ 250.000\nPereira Máquinas - Goiânia/GO`);
  assert.equal(a.titulo, MAQUINA);
  assert.equal(cidadeConhecida(a.local), 'Goiânia - GO');
});
