// Regra 3 (fonte, contato, nome de vendedor/revenda e preço de origem nunca vão ao site), parte 2:
// o título público sai de uma gramática fechada (lib/titulo-publico.js) e a cidade pública só vale se for EXATAMENTE
// um município. Aqui entram os casos achados no ataque independente ao filtro anterior (nomes que coincidem com marca,
// siglas de revenda, números soltos que parecem modelo, preço sem "R$", telefone quebrado) e os títulos legítimos que ele estragava.
// Todos os telefones, perfis e nomes dos exemplos são inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { trechoDaMaquina, soTipo, temTipo, tituloLimpo } from '../lib/titulo-publico.js';
import { lerAnuncio } from '../lib/whatsapp.js';
import { cidadeConhecida } from '../lib/municipios.js';

// [função, entrada, título esperado]: "trecho" = trechoDaMaquina(linha); "anuncio" = lerAnuncio(texto).titulo
const TABELA = [
  ["trecho", "Escavadeira Cat 320D Carlos Kato", "Escavadeira Cat 320D"],
  ["trecho", "Escavadeira Cat 320D Sr. Takeuchi", "Escavadeira Cat 320D"],
  ["trecho", "Escavadeira Cat 320D Furukawa Máquinas", "Escavadeira Cat 320D"],
  ["trecho", "Escavadeira Cat 320D - Hino", "Escavadeira Cat 320D"],
  ["trecho", "Escavadeira Cat 320D com o Casé", "Escavadeira Cat 320D"],
  ["trecho", "Escavadeira Cat 320D Dona Mercedes", "Escavadeira Cat 320D"],
  ["trecho", "Escavadeira Cat 320D Seu Randon", "Escavadeira Cat 320D"],
  ["trecho", "Escavadeira Cat 320D Carlos Ford", "Escavadeira Cat 320D"],
  ["trecho", "Escavadeira Cat 320D Titan Máquinas", "Escavadeira Cat 320D"],
  ["anuncio", "ESCAVADEIRA CAT 320D\nTitan Tratores e Escavadeiras\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D"],
  ["anuncio", "Kato Tratores\nESCAVADEIRA CAT 320D\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D"],
  ["anuncio", "Randon Tratores\nESCAVADEIRA CAT 320D\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D"],
  ["anuncio", "Tratores 24 Horas\nESCAVADEIRA CAT 320D\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D"],
  ["anuncio", "Titan Truck Escavadeira Cat 320D\nAno 2018\nR$ 250.000\nGoiânia - GO", "Escavadeira Cat 320D"],
  ["anuncio", "Ford Tratores Escavadeira Cat 320D\nAno 2018\nR$ 250.000\nGoiânia - GO", "Escavadeira Cat 320D"],
  ["anuncio", "ESCAVADEIRA CAT 320D\nTratar com Casé Tratores\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D"],
  ["trecho", "ESCAVADEIRA CAT 320D JR MÁQUINAS", "ESCAVADEIRA CAT 320D"],
  ["trecho", "Escavadeira Cat 320D JC Terraplenagem", "Escavadeira Cat 320D"],
  ["trecho", "ESCAVADEIRA CAT 320D Max Máquinas", "ESCAVADEIRA CAT 320D"],
  ["trecho", "Escavadeira Cat 320D J. Silva", "Escavadeira Cat 320D"],
  ["trecho", "2R Pesados Escavadeira Cat 320D", "Escavadeira Cat 320D"],
  ["trecho", "A1 Tratores Escavadeira Cat 320D", "Escavadeira Cat 320D"],
  ["trecho", "Escavadeira Cat 320D 3M Terraplenagem", "Escavadeira Cat 320D"],
  ["trecho", "Escavadeira Cat 320D - 2R Locações", "Escavadeira Cat 320D"],
  ["anuncio", "Escavadeira Cat 320D pedro_62\nAno 2018\nR$ 250.000\nGoiânia - GO", "Escavadeira Cat 320D"],
  ["anuncio", "Escavadeira Cat 320D jr_maq_62\nAno 2018\nR$ 250.000\nGoiânia - GO", "Escavadeira Cat 320D"],
  ["trecho", "Escavadeira Cat 320D edu62", "Escavadeira Cat 320D"],
  ["anuncio", "Escavadeira Cat 320 👉 Edu 62\nAno 2018\nR$ 250.000\nGoiânia - GO", "Escavadeira Cat 320"],
  ["trecho", "Escavadeira Cat Edu 320D", "Escavadeira Cat"],
  ["anuncio", "ESCAVADEIRA CAT 320D 185 à vista\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D"],
  ["anuncio", "ESCAVADEIRA CAT 320D 250 000\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D"],
  ["anuncio", "ESCAVADEIRA CAT 320D 2012 250 neg\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D 2012"],
  ["anuncio", "ESCAVADEIRA CAT 320D 2012 250\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D 2012"],
  ["anuncio", "ESCAVADEIRA CAT 320D 2012 RS 250\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D 2012"],
  ["anuncio", "ESCAVADEIRA CAT 320D 2012 250,000\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D 2012"],
  ["anuncio", "ESCAVADEIRA CAT 320D 2012 de 300 por 250\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D 2012"],
  ["anuncio", "ESCAVADEIRA CAT 320D 2012 vlr 250\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D 2012"],
  ["anuncio", "ESCAVADEIRA CAT 320D 2012 por: 250\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D 2012"],
  ["anuncio", "ESCAVADEIRA CAT 320D 2012 avista 250\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D 2012"],
  ["anuncio", "ESCAVADEIRA CAT 320D 2012 aceito 180\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D 2012"],
  ["anuncio", "ESCAVADEIRA CAT 320D 2012 entrada de 50\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D 2012"],
  ["anuncio", "ESCAVADEIRA CAT 320D 2012 parcelas de 3.500\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D 2012"],
  ["anuncio", "ESCAVADEIRA CAT 320D 2012 36x de 3500\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D 2012"],
  ["anuncio", "ESCAVADEIRA CAT 320D 2012 fipe 300\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D 2012"],
  ["anuncio", "ESCAVADEIRA CAT 320 250\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320"],
  ["anuncio", "Trator de esteira CAT D6 185\nAno 2018\nR$ 250.000\nGoiânia - GO", "Trator de esteira CAT D6"],
  ["anuncio", "ESCAVADEIRA JOHN DEERE 210G 240\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA JOHN DEERE 210G"],
  ["anuncio", "CASE 580N 2018 180\nAno 2018\nR$ 250.000\nGoiânia - GO", "CASE 580N 2018"],
  ["anuncio", "Pá carregadeira Volvo L60F 185\nAno 2018\nR$ 250.000\nGoiânia - GO", "Pá carregadeira Volvo L60F"],
  ["anuncio", "Motoniveladora Caterpillar 140K 380\nAno 2018\nR$ 250.000\nGoiânia - GO", "Motoniveladora Caterpillar 140K"],
  ["anuncio", "ESCAVADEIRA CAT 320D 62 99999 - 8888\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D"],
  ["anuncio", "62 98123 – 4567 ESCAVADEIRA CAT 320D\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D"],
  ["anuncio", "ESCAVADEIRA CAT 320D 62 9 8123 - 4567\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D"],
  ["anuncio", "ESCAVADEIRA CAT 320D 3321 - 4567\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D"],
  ["anuncio", "ESCAVADEIRA CAT 320D 3333 2012\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D"],
  ["anuncio", "ESCAVADEIRA CAT 320D 62 99999–8888\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D"],
  ["anuncio", "ESCAVADEIRA CAT 320D 62/99999/8888\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D"],
  ["anuncio", "ESCAVADEIRA CAT 320D Carlos 62\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D"],
  ["anuncio", "ESCAVADEIRA CAT 320D 2012 ig zemaq2020\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D 2012"],
  ["anuncio", "ESCAVADEIRA CAT 320D 2012 joao62\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D 2012"],
  ["anuncio", "ESCAVADEIRA CAT 320D 2012 bit.ly/3xYz\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D 2012"],
  ["anuncio", "ESCAVADEIRA CAT 320D 2012 t.co/a1b2\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D 2012"],
  ["anuncio", "ESCAVADEIRA CAT 320D FB Marketplace\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D"],
  ["anuncio", "ESCAVADEIRA CAT 320D ML Mercado Livre\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D"],
  ["anuncio", "ESCAVADEIRA CAT 320D JM Equipamentos\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D"],
  ["anuncio", "ESCAVADEIRA CAT 320D MR Máquinas\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D"],
  ["anuncio", "ESCAVADEIRA CAT 320D 2012 ref 5566\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D 2012"],
  ["anuncio", "ESCAVADEIRA CAT 320D 2012 lote 12\nAno 2018\nR$ 250.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D 2012"],
  ["anuncio", "Caminhão VW 24.280 2012 ABC1234\nAno 2018\nR$ 250.000\nGoiânia - GO", "Caminhão VW 24.280 2012"],
  ["anuncio", "Caminhão VW 24.280 2012 ABC 1234\nAno 2018\nR$ 250.000\nGoiânia - GO", "Caminhão VW 24.280 2012"],
  ["anuncio", "Caminhão VW 24.280 2012 ABC-1D23\nAno 2018\nR$ 250.000\nGoiânia - GO", "Caminhão VW 24.280 2012"],
  ["trecho", "ESCAVADEIRA CAT 320D 185 mil", "ESCAVADEIRA CAT 320D"],
  ["trecho", "ESCAVADEIRA CAT 320D 250k", "ESCAVADEIRA CAT 320D"],
  ["trecho", "ESCAVADEIRA CAT 320D (62) 9 9999 - 8888", "ESCAVADEIRA CAT 320D"],
  ["trecho", "ESCAVADEIRA CAT 320D (62)3333-4444", "ESCAVADEIRA CAT 320D"],
  ["anuncio", "Retroescavadeira Case 580 Super M\nAno 2018\nR$ 250.000\nGoiânia - GO", "Retroescavadeira Case 580 Super M"],
  ["anuncio", "Retroescavadeira Cat 416 E IT\nAno 2018\nR$ 250.000\nGoiânia - GO", "Retroescavadeira Cat 416 E IT"],
  ["anuncio", "Pá carregadeira Cat 938 M XE\nAno 2018\nR$ 250.000\nGoiânia - GO", "Pá carregadeira Cat 938 M XE"],
  ["anuncio", "Escavadeira Cat 320 GC Next Gen\nAno 2018\nR$ 250.000\nGoiânia - GO", "Escavadeira Cat 320 GC Next Gen"],
  ["anuncio", "Caminhão Volvo FH 460 6x2 Globetrotter\nAno 2018\nR$ 250.000\nGoiânia - GO", "Caminhão Volvo FH 460 6x2 Globetrotter"],
  ["anuncio", "Escavadeira Volvo EC 220 D L\nAno 2018\nR$ 250.000\nGoiânia - GO", "Escavadeira Volvo EC 220 D L"],
  ["anuncio", "Escavadeira CAT 320D 2012-2013\nAno 2018\nR$ 250.000\nGoiânia - GO", "Escavadeira CAT 320D 2012-2013"],
  ["trecho", "Caminhão VW 24.280 2012-2013", "Caminhão VW 24.280 2012-2013"],
  ["anuncio", "Retroescavadeira Case 580K\nAno 2018\nR$ 250.000\nGoiânia - GO", "Retroescavadeira Case 580K"],
  ["anuncio", "Motoniveladora Caterpillar 140K\nAno 2018\nR$ 250.000\nGoiânia - GO", "Motoniveladora Caterpillar 140K"],
  ["anuncio", "Pá carregadeira Cat 950K\nAno 2018\nR$ 250.000\nGoiânia - GO", "Pá carregadeira Cat 950K"],
  ["anuncio", "Retroescavadeira John Deere 310K\nAno 2018\nR$ 250.000\nGoiânia - GO", "Retroescavadeira John Deere 310K"],
  ["anuncio", "Escavadeira CAT 320D 7 mil horas\nAno 2018\nR$ 250.000\nGoiânia - GO", "Escavadeira CAT 320D"],
  ["anuncio", "Escavadeira Cat 320 2014 12.500 horas\nAno 2018\nR$ 250.000\nGoiânia - GO", "Escavadeira Cat 320 2014"],
  ["anuncio", "Caminhão VW 17.280 2013 450000 km\nAno 2018\nR$ 250.000\nGoiânia - GO", "Caminhão VW 17.280 2013"],
  ["anuncio", "Escavadeira Hyundai R220LC-9 2012 9800 horas\nAno 2018\nR$ 250.000\nGoiânia - GO", "Escavadeira Hyundai R220LC-9 2012"],
  ["anuncio", "Caminhão Mercedes-Benz 2429/2012\nAno 2018\nR$ 250.000\nGoiânia - GO", "Caminhão Mercedes-Benz 2429/2012"],
  ["anuncio", "Caminhão pipa Mercedes-Benz 1718 8.000 litros\nAno 2018\nR$ 250.000\nGoiânia - GO", "Caminhão pipa Mercedes-Benz 1718"],
  ["anuncio", "Caminhão Ford F-12000\nAno 2018\nR$ 250.000\nGoiânia - GO", "Caminhão Ford F-12000"],
  ["anuncio", "Caminhão MAN TGX 29.440 6x4 2022\nAno 2022\nR$ 250.000\nGoiânia - GO", "Caminhão MAN TGX 29.440 6x4 2022"],
  ["anuncio", "Caminhão Freightliner Cascadia\nAno 2018\nR$ 250.000\nGoiânia - GO", "Caminhão Freightliner Cascadia"],
  ["anuncio", "Escavadeira para terraplenagem Cat 320D\nAno 2018\nR$ 250.000\nGoiânia - GO", "Escavadeira Cat 320D"],
  ["anuncio", "Retroescavadeira Cat 416 E\nAno 2018\nR$ 250.000\nGoiânia - GO", "Retroescavadeira Cat 416 E"],
  ["anuncio", "Escavadeira Doosan DX 300 LCA\nAno 2018\nR$ 250.000\nGoiânia - GO", "Escavadeira Doosan DX 300 LCA"],
  ["anuncio", "Trator Case Puma 210\nAno 2018\nR$ 250.000\nGoiânia - GO", "Trator Case Puma 210"],
  ["anuncio", "Escavadeira Cat 320D ex-locadora 2018\nAno 2018\nR$ 250.000\nGoiânia - GO", "Escavadeira Cat 320D"],
  ["anuncio", "Escavadeira Cat 320 ano 2014 12500 hrs\nAno 2018\nR$ 250.000\nGoiânia - GO", "Escavadeira Cat 320 2014"],
  ["anuncio", "ESCAVADEIRA CAT 320D\nEscavadeira hidráulica com 2 pontas, garantia de 6 meses\nAno 2018\nR$ 380.000\nGoiânia - GO", "ESCAVADEIRA CAT 320D"],
  ["anuncio", "Placa vibratória Dynapac LF 100\nAno 2018\nR$ 250.000\nGoiânia - GO", "Placa vibratória Dynapac LF 100"],
];

test('tabela do ataque: nada de nome, revenda, telefone, link, preço ou código no título; modelos legítimos ficam', () => {
  for (const [funcao, entrada, esperado] of TABELA) {
    const obtido = funcao === 'anuncio' ? lerAnuncio(entrada).titulo : trechoDaMaquina(entrada);
    assert.equal(obtido, esperado, JSON.stringify(entrada));
  }
});

// Máquinas de verdade × tudo o que pode vir colado na linha: o resultado é a máquina (com o ano, se vier logo depois do modelo).
const MAQUINAS = [
  'Escavadeira Cat 320D', 'ESCAVADEIRA JOHN DEERE 210G', 'Retroescavadeira Case 580N', 'Pá carregadeira Volvo L60F', 'Trator Valtra BM 125',
  'Motoniveladora Caterpillar 140K', 'Caminhão VW Constellation 24.280', 'Escavadeira Hyundai R220LC-9', 'Mini escavadeira Bobcat E35',
  'Rolo compactador Dynapac CA250', 'Gerador 55 kVA - motor MWM', 'Caminhão Mercedes-Benz 1620',
];
const SOBRAS = [
  'Carlos Kato', 'Sr. Takeuchi', 'Furukawa Máquinas', '- Hino', 'com o Casé', 'Dona Mercedes', 'Seu Randon', 'Carlos Ford', 'Titan Máquinas',
  'JR Máquinas', 'JC Terraplenagem', 'Max Máquinas', 'J. Silva', '3M Terraplenagem', '- 2R Locações', 'pedro_62', 'jr_maq_62', 'edu62', '👉 Edu 62',
  '185 à vista', '250 000', '250 neg', 'RS 250', '250,000', 'de 300 por 250', 'vlr 250', 'por: 250', 'aceito 180', 'entrada de 50', 'parcelas de 3.500',
  '36x de 3500', 'fipe 300', '185 mil', '250k', 'R$ 250.000', '62 99999 - 8888', '62 9 8123 - 4567', '3321 - 4567', '(62) 9 9999 - 8888',
  '(62)3333-4444', '62/99999/8888', 'ligue 99999 8888', 'wa.me/5562999998888', 'bit.ly/3xYz', 't.co/a1b2', '@tratorbras', 'insta tratorbras.maquinas',
  'ig zemaq2020', 'joao62', 'FB Marketplace', 'ML Mercado Livre', 'JM Equipamentos', 'ref 5566', 'lote 12', 'ABC1234', 'ABC 1234', 'ABC-1D23',
  'CNPJ 12.345.678/0001-90', 'CEP 74823-460', 'Tratorbras Ltda', 'falar com João', 'direto com o dono', 'Goiânia', 'Casa do Trator',
];
test('máquina + qualquer sobra de revenda, vendedor, contato ou preço = só a máquina', () => {
  for (const maquina of MAQUINAS) for (const sobra of SOBRAS) {
    const linha = `${maquina} ${sobra}`;
    const obtido = trechoDaMaquina(linha);
    // Modelo de até 3 algarismos + grupo de 3 algarismos sem "mil"/"000" ("BM 125 250 neg") pode ser o mesmo valor (R$ 125.250):
    // a dúvida se resolve contra o modelo, nunca com parte de um preço no título (achado do Codex, P1).
    const ambiguo = maquina === 'Trator Valtra BM 125' && ['250 neg', '185 à vista'].includes(sobra);
    assert.equal(obtido, ambiguo ? 'Trator Valtra' : maquina, linha);
    // Antes da máquina também.
    assert.equal(trechoDaMaquina(`${sobra} ${maquina}`).endsWith(maquina), true, `${sobra} ${maquina}`);
    assert.doesNotMatch(trechoDaMaquina(`${sobra} ${maquina}`), /Kato|Takeuchi|Furukawa|Hino|Casé|Randon|Titan|Silva|pedro|edu|Edu|Carlos|tratorbras|zemaq|joao|\d{5}|@|\/|\.com/i, `${sobra} ${maquina}`.slice(0, 80));
  }
});

test('o título só tem palavras e números que já estavam na linha, na mesma ordem (a gramática nunca inventa)', () => {
  for (const maquina of MAQUINAS) for (const sobra of SOBRAS.slice(0, 20)) {
    const linha = `${sobra} ${maquina} ${sobra}`;
    const palavras = linha.split(/\s+/);
    let pos = 0;
    for (const p of trechoDaMaquina(linha).split(/\s+/)) {
      const i = palavras.indexOf(p, pos);
      assert.ok(i >= 0, `"${p}" não vem na ordem de: ${linha}`);
      pos = i + 1;
    }
  }
});

test('linha só de tipo junta com a linha da marca; o resto do anúncio nunca entra', () => {
  assert.equal(soTipo('PÁ CARREGADEIRA'), 'PÁ CARREGADEIRA');
  assert.equal(soTipo('Escavadeira hidráulica'), 'Escavadeira hidráulica');
  assert.equal(soTipo('Pá carregadeira do Carlos'), '');
  assert.equal(temTipo('Escavadeira Cat 320D'), true);
  assert.equal(temTipo('Cat 320D'), false);
  const a = lerAnuncio('PÁ CARREGADEIRA\nCAT 950K\nAno 2018\nR$ 400.000\nTratar com Carlos 62 99999-8888\nGoiânia - GO');
  assert.equal(a.titulo, 'PÁ CARREGADEIRA CAT 950K');
  assert.equal(lerAnuncio('Vendo\nEscavadeira Cat 320 2012-2013\nAno 2012\nR$ 250.000\nGoiânia - GO').titulo, 'Escavadeira Cat 320 2012-2013');
});

test('cidade pública: só vira cidade o que é EXATAMENTE um município da UF; fazenda, contato e nome de gente não', () => {
  const ok = {
    'Goiânia/GO': 'Goiânia - GO', 'goiania - go': 'Goiânia - GO', 'Pereira Máquinas - Goiânia/GO': 'Goiânia - GO', 'Revenda | Anápolis - GO': 'Anápolis - GO',
    'Zona rural de Rio Verde - GO': 'Rio Verde - GO', 'Em Uberlândia - MG': 'Uberlândia - MG', 'Ji-Paraná, RO': 'Ji-Paraná - RO', 'Carlos Chagas - MG': 'Carlos Chagas - MG',
  };
  for (const [entrada, esperado] of Object.entries(ok)) assert.equal(cidadeConhecida(entrada), esperado, entrada);
  for (const entrada of ['Fazenda Santa Luzia - MG', 'Fazenda Esperança - PB', 'Contato: Carlos Machado - MG', 'Tratar com Carlos Chagas - MG', 'Sítio do Seu Carlos - GO',
    'Pereira - GO', 'Goiânia Máquinas - GO', 'Goiânia e região - GO', 'Goiânia - XX', 'Goiânia - MG', '', '- GO', 'GO'])
    assert.equal(cidadeConhecida(entrada), null, entrada);
  for (const naoTexto of [undefined, null, 42, {}, ['Goiânia - GO'], { toString: () => 'Goiânia - GO' }]) assert.equal(cidadeConhecida(naoTexto), null);
});

test('anúncio com fazenda numa linha e município na outra: a cidade pública vem da linha que é município', () => {
  const a = lerAnuncio('ESCAVADEIRA CAT 320D\nAno 2018\nR$ 250.000\nFazenda Santa Luzia - MG\nUberlândia - MG');
  assert.equal(a.local, 'Fazenda Santa Luzia - MG'); // privado: nunca vai ao site
  assert.equal(a.cidadePublica, 'Uberlândia - MG');
  const b = lerAnuncio('ESCAVADEIRA CAT 320D\nAno 2018\nR$ 250.000\nFazenda Esperança - PB');
  assert.equal(b.cidadePublica, '');
});

test('NNNk depois de uma linha de modelo é preço, não modelo (só as séries K conhecidas ficam)', () => {
  for (const preco of ['250k', '185k', '300k', '99k'])
    for (const base of ['Caminhão VW Constellation', 'Pá carregadeira Forza FZBR', 'Trator Case Puma', 'Caminhão Ford Cargo'])
      assert.equal(trechoDaMaquina(`${base} ${preco}`), base, `${base} ${preco}`);
  assert.equal(trechoDaMaquina('Pá carregadeira Forza FZBR 928K'), 'Pá carregadeira Forza FZBR 928K');
  assert.equal(lerAnuncio('Caminhão Ford Cargo 250k\nAno 2018\nR$ 250.000\nGoiânia - GO').titulo, 'Caminhão Ford Cargo');
});

test('valor escrito com espaço ("250 000", "250 500 reais") nunca deixa o começo do valor como modelo (achado do Codex, P1)', () => {
  for (const linha of ['Caminhão Ford Cargo 250 000 reais', 'Caminhão Ford Cargo 250 500 reais', 'Caminhão Ford Cargo 250 500', 'Caminhão Ford Cargo 250 000', 'Trator Valtra BM 125 250 neg']) {
    assert.doesNotMatch(trechoDaMaquina(linha), /250|\b125\b/, linha);
    assert.doesNotMatch(tituloLimpo(linha), /250/, linha);
  }
  // Com "mil" ou "000" depois do grupo, o número da frente continua sendo o modelo; com 4 algarismos o grupo é o preço em milhares.
  assert.equal(trechoDaMaquina('Trator Valtra BM 125 185 mil'), 'Trator Valtra BM 125');
  assert.equal(trechoDaMaquina('Trator Valtra BM 125 250 000'), 'Trator Valtra BM 125');
  assert.equal(trechoDaMaquina('Caminhão Mercedes-Benz 1620 250 neg'), 'Caminhão Mercedes-Benz 1620');
});
