// Leitura do anúncio colado do WhatsApp: casos de borda (troca no meio da frase, rótulos, cidade ambígua, horas implausíveis).
// Só telefones e nomes fictícios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lerAnuncio } from '../lib/whatsapp.js';
import { tituloEhLimpo, tituloLimpo, trechoDaMaquina } from '../lib/titulo-publico.js';
import { receberOferta } from '../lib/radar-entrada.js';

const E = 'Escavadeira Cat 320D';
const base = (...linhas) => lerAnuncio(linhas.join('\n'));
const resumo8 = (a) => [a.titulo, a.ano, a.horas, a.cidadePublica];

test('linha de troca/compra no meio da frase não vira título nem ano', () => {
  for (const topo of ['Vendo ou troco por Cat 320D', 'Pago a diferença em Cat 320D', 'Aceito troca por Cat 320D', 'Compro Cat 320D']) {
    const a = base(topo, 'Trator Valtra BM 125 4x4 2015', 'R$ 150.000', 'Rio Verde - GO');
    assert.equal(a.titulo, 'Trator Valtra BM 125 4x4 2015', topo);
    assert.equal(a.ano, '2015', topo);
    assert.equal(a.cidadePublica, 'Rio Verde - GO', topo);
  }
});

test('troca no fim da linha da máquina corta só a parte da troca', () => {
  const a = base('Escavadeira Cat 320D aceito troca por caminhão', 'Ano 2018', 'R$ 250.000', 'Goiânia - GO');
  assert.equal(a.titulo, E);
  assert.equal(a.ano, '2018');
});

test('telefone antes do modelo: o título fica só com a máquina', () => {
  for (const topo of ['62 98888-7777 ESCAVADEIRA CAT 320D', '(62) 98888-7777 ESCAVADEIRA CAT 320D']) {
    const a = base(topo, 'Ano 2018', 'R$ 250.000', 'Goiânia - GO');
    assert.equal(a.titulo, 'ESCAVADEIRA CAT 320D', topo);
    assert.doesNotMatch(JSON.stringify(a), /98888|7777/, topo);
  }
});

test('contato rotulado na linha da máquina: nada do contato entra no título', () => {
  const a = base('Contato Carlos 62 98888-7777 Escavadeira Cat 320D', 'Ano 2018', 'R$ 250.000', 'Goiânia - GO');
  assert.ok(['', E].includes(a.titulo), a.titulo);
  assert.doesNotMatch(a.titulo, /carlos|98888|7777/i);
});

test('"Localização:" e travessão (en dash) valem como rótulo/separador da cidade', () => {
  assert.equal(base(E, 'Ano 2018', 'R$ 250.000', 'Localização: Goiânia - GO').cidadePublica, 'Goiânia - GO');
  assert.equal(base(E, 'Ano 2018', 'R$ 250.000', 'Rio Verde – GO').cidadePublica, 'Rio Verde - GO');
});

test('região ("Interior de SP") não é município: cidade pública fica vazia', () => {
  assert.equal(base(E, 'Ano 2018', 'R$ 250.000', 'Interior de SP').cidadePublica, '');
});

test('cidade ambígua (dois municípios em linhas soltas) fica vazia; com rótulo "Local:" o rótulo vence', () => {
  assert.equal(base(E, 'Ano 2018', 'R$ 250.000', 'Goiânia - GO', 'Rio Verde - GO').cidadePublica, '');
  assert.equal(base(E, 'Ano 2018', 'R$ 250.000', 'Goiânia - GO', 'Local: Rio Verde - GO').cidadePublica, 'Rio Verde - GO');
});

test('título com tipo e marca de motor: "Gerador Cummins 150 kVA" e título de caminhão com linha de vitrine', () => {
  assert.equal(base('Gerador Cummins 150 kVA', 'Ano 2018', 'R$ 90.000', 'Goiânia - GO').titulo, 'Gerador Cummins 150 kVA');
  const a = base('Caminhões Volvo Seminovos', 'Caminhão Volvo FH 540 6x4 2018', 'R$ 420.000', 'Goiânia - GO');
  assert.equal(a.titulo, 'Caminhão Volvo FH 540 6x4 2018');
});

test('horímetro implausível ou parecido com telefone não vira horas', () => {
  assert.equal(base(E, 'Horímetro 250.000 h', 'R$ 250.000', 'Goiânia - GO').horas, '');
  assert.equal(base(E, 'Horímetro 98123-4567 h', 'R$ 250.000', 'Goiânia - GO').horas, '');
});

test('nome da cidade no fim da linha da máquina não vaza para o título', () => {
  const a = base('ESCAVADEIRA CAT 320D - Goiânia/GO', 'Ano 2018', 'R$ 250.000');
  assert.equal(a.titulo, 'ESCAVADEIRA CAT 320D');
});

test('título com texto de outro alfabeto ou algarismos largos NÃO é "limpo" (achado do Codex, P2)', () => {
  for (const sujo of ['Escavadeira Cat 320D Ж', 'Escavadeira Cat 320D ９８８８７７７７', 'Escavadeira Cat 320D 九九', 'Escavadeira Cat 320D ٩٨٨٨٧٧٧٧', 'Escavadeira Cat 320D Éder', '🚜 Escavadeira Cat 320D']) {
    assert.equal(tituloEhLimpo(sujo), false, sujo);
    assert.equal(tituloLimpo(sujo), E, sujo);
  }
  for (const bom of [E, 'ESCAVADEIRA CAT 320D', 'Escavadeira Cat 320D 2018', 'Pá carregadeira Cat 950K 2018', 'Caminhão VW 31.330 6X4 2018/2019', 'Escavadeira Cat 320D • 2018']) {
    assert.equal(tituloEhLimpo(bom), true, bom);
  }
});

test('horímetro/km: o número inteiro ou nada (não corta "1.234.567 horas" em "1.234.5") — achado do Codex, P2', () => {
  assert.equal(base(E, 'Horímetro 1.234.567 horas', 'R$ 250.000', 'Goiânia - GO').horas, '');
  assert.equal(base(E, 'Km 1.234.567.890', 'R$ 250.000', 'Goiânia - GO').horas, '');
  assert.equal(base(E, 'Horímetro 12.345 h', 'R$ 250.000', 'Goiânia - GO').horas, '12.345 h');
  assert.equal(base(E, 'Horímetro: 3500. Ano 2018', 'R$ 250.000', 'Goiânia - GO').horas, '3500 h');
  assert.equal(base(E, 'Km 120.000', 'R$ 250.000', 'Goiânia - GO').horas, '120.000 km');
});

test('número solto antes de celular sem DDD não vira modelo (achado do Codex, P2)', () => {
  for (const l of ['Escavadeira Cat 3232 98123 - 4567', 'Escavadeira Cat 3232 98123 4567', 'Escavadeira Cat 3232 98123-4567', 'Escavadeira Cat 320 98123-4567']) {
    assert.doesNotMatch(trechoDaMaquina(l), /3232|320|98123|4567/, l);
    assert.doesNotMatch(lerAnuncio(`${l}\nAno 2018\nR$ 250.000\nGoiânia - GO`).titulo, /3232|98123|4567/, l);
  }
  // Com DDD ou com fixo completo depois, o modelo continua valendo.
  assert.equal(trechoDaMaquina('Escavadeira Cat 320 (62) 98123-4567'), 'Escavadeira Cat 320');
  assert.equal(trechoDaMaquina('Caminhão VW 1620 3321 - 4567'), 'Caminhão VW 1620');
  assert.equal(trechoDaMaquina('Trator Valtra BM 125 62 98123 4567'), 'Trator Valtra BM 125');
});

test('celular sem DDD com o nono dígito solto (9 9999 8888) não deixa o número antes virar modelo (achado do Codex, P2)', () => {
  for (const l of ['Escavadeira Cat 3232 9 9999 8888', 'Escavadeira Cat 3232 9 9999-8888', 'Escavadeira Cat 3232 9 99998888', 'Escavadeira Cat 3232 9 9999 8888 2018']) {
    assert.doesNotMatch(trechoDaMaquina(l), /3232|9999|8888/, l);
    assert.doesNotMatch(lerAnuncio(`${l}\nAno 2018\nR$ 250.000\nGoiânia - GO`).titulo, /3232|9999|8888/, l);
  }
  // Ano ou unidade de medida depois do "9 + 4 + 4" mostram que não é telefone: o modelo continua valendo.
  assert.equal(trechoDaMaquina('Escavadeira Cat 320 9 5000 3500 horas'), 'Escavadeira Cat 320');
  assert.equal(trechoDaMaquina('Trator Valtra BM 125 9 2018'), 'Trator Valtra BM 125');
  assert.equal(trechoDaMaquina('Trator Massey Ferguson 4283 9 5400 3500 horas'), 'Trator Massey Ferguson 4283');
});

test('valores citados: só o número colado a palavra de valor conta; o modelo da mesma linha fica', () => {
  const k = (t) => lerAnuncio(`${t}\nAno 2012\nGoiânia - GO`).titulo;
  assert.equal(k('Caminhão VW 1620 por 185 mil'), 'Caminhão VW 1620');
  assert.equal(k('Caminhão VW 1620 por R$ 185.000'), 'Caminhão VW 1620');
  assert.equal(k('Caminhão Mercedes-Benz 1620 12x de 5.000'), 'Caminhão Mercedes-Benz 1620');
  assert.equal(k('Motoniveladora Caterpillar 140K 380'), 'Motoniveladora Caterpillar 140K');
  assert.equal(k('Pá carregadeira Cat 950K'), 'Pá carregadeira Cat 950K');
  // O que é preço continua fora: sem "R$", com "mil", "neg" ou "à vista".
  assert.equal(k('Escavadeira Hyundai 250 neg'), 'Escavadeira Hyundai');
  assert.equal(k('Caminhão VW 185 mil'), 'Caminhão VW');
  assert.equal(k('Caminhão VW 185 à vista'), 'Caminhão VW');
});

test('emoji de pessoa/telefone/mensagem marca contato: a linha é cortada dali ou descartada', () => {
  const a = base('Escavadeira Cat 320D 📞 Carlos 62 98888-7777', 'Ano 2018', 'R$ 250.000', 'Goiânia - GO');
  assert.equal(a.titulo, E);
  assert.doesNotMatch(JSON.stringify(a), /carlos|98888|7777/i);
  const b = base('👤 Carlos Machado - MG', E, 'Ano 2018', 'R$ 250.000', 'Goiânia - GO');
  assert.equal(b.titulo, E);
  assert.equal(b.cidadePublica, 'Goiânia - GO');
  assert.equal(base(E, 'Ano 2018', 'R$ 250.000', '💬 Zé Doca - MA').cidadePublica, '');
});

test('horário de atendimento ou de visita não vira horímetro', () => {
  assert.equal(base(E, 'Ano 2018', 'R$ 250.000', 'Goiânia - GO', 'Atendimento das 8 às 18 h').horas, '');
  assert.equal(base(E, 'Ano 2018', 'R$ 250.000', 'Goiânia - GO', 'Visita até 17h').horas, '');
  assert.equal(base(E, 'Ano 2018', 'Horímetro 3500', 'R$ 250.000', 'Goiânia - GO', 'Visita até 17h').horas, '3500 h');
});

test('troca/compra em outras palavras ("pega troca", "tenho também", "aceita", "na troca") não vira título', () => {
  for (const linha of ['Escavadeira Cat 320D pega troca em caminhão', 'Escavadeira Cat 320D aceita troca em caminhão', 'Escavadeira Cat 320D na troca pego trator']) {
    assert.equal(base(linha, 'Ano 2018', 'R$ 250.000', 'Goiânia - GO').titulo, E, linha);
  }
  for (const topo of ['Tenho também Cat 330', 'Veja também Cat 330', 'Compramos Cat 330', 'Procura-se Cat 330', 'Busco Cat 330', 'Quero comprar Cat 330', 'Outras ofertas Cat 330']) {
    const a = base(topo, E, 'Ano 2018', 'R$ 250.000', 'Goiânia - GO');
    assert.equal(a.titulo, E, topo);
  }
});

test('despedida ("Att", "Abraço", "Obrigado") antes do nome não vira cidade pública', () => {
  assert.equal(base(E, 'Ano 2018', 'R$ 250.000', 'Att Carlos Machado - MG').cidadePublica, '');
  assert.equal(base(E, 'Ano 2018', 'R$ 250.000', 'Abraço, Carlos Machado - MG').cidadePublica, '');
  assert.equal(base(E, 'Ano 2018', 'R$ 250.000', 'Obrigado Carlos Machado - MG').cidadePublica, '');
  assert.equal(base(E, 'Ano 2018', 'R$ 250.000', 'Machado - MG').cidadePublica, 'Machado - MG');
});

// ---------- rodada 4 do ataque ----------
test('telefone fixo sem DDD seguido do ano não deixa pedaço no título (o ano não completa telefone)', () => {
  for (const l of ['Escavadeira Cat - 3232 4567 - 2018', 'Escavadeira Cat - 9999 8888 2018', 'Escavadeira Cat - 322 4567 2018', 'Escavadeira Cat - 3232 4567']) {
    assert.equal(trechoDaMaquina(l), 'Escavadeira Cat', l);
  }
  assert.equal(base('ESCAVADEIRA CAT 3232 4567 2018', 'R$ 250.000', 'Goiânia - GO').titulo, 'ESCAVADEIRA CAT');
  // Com o fixo completo depois do modelo (sem ano colado), o modelo continua valendo.
  assert.equal(trechoDaMaquina('Caminhão VW 1620 3321 - 4567'), 'Caminhão VW 1620');
});

test('sufixo M igual ao preço citado (250M com R$ 250.000) não vira modelo; M com outro preço continua', () => {
  assert.equal(base('Escavadeira Cat 250M', 'Ano 2018', 'R$ 250.000', 'Goiânia - GO').titulo, 'Escavadeira Cat');
  assert.equal(base('Pá carregadeira Cat 950M', 'Ano 2018', 'R$ 400.000', 'Goiânia - GO').titulo, 'Pá carregadeira Cat 950M');
});

test('sigla de revenda (letra + 1 algarismo: A1, M3, R3, G2) não é modelo; Cat D6 e D8T continuam', () => {
  assert.equal(base('Tratores Valtra A1', 'Trator Valtra BM 125', 'Ano 2015', 'R$ 150.000', 'Rio Verde - GO').titulo, 'Trator Valtra BM 125');
  assert.equal(base('Máquinas Cat R3', E, 'Ano 2018', 'R$ 250.000', 'Goiânia - GO').titulo, E);
  assert.equal(base('Locação M3 Volvo', 'Escavadeira Volvo EC210B', 'Ano 2018', 'R$ 250.000', 'Goiânia - GO').titulo, 'Escavadeira Volvo EC210B');
  assert.equal(base('JD A1 Tratores', 'Trator John Deere 6110J', 'Ano 2013', 'R$ 180.000', 'Morrinhos - GO').titulo, 'Trator John Deere 6110J');
  for (const l of ['ESCAVADEIRA CAT - M3 MÁQUINAS', 'ESCAVADEIRA CAT (A1 MÁQUINAS)', 'Escavadeira Cat - A1 Tratores', 'Escavadeiras Cat G2']) {
    assert.doesNotMatch(trechoDaMaquina(l), /\b(?:A1|M3|G2)\b/, l);
  }
  assert.equal(trechoDaMaquina('Trator de esteira Cat D6'), 'Trator de esteira Cat D6');
  assert.equal(trechoDaMaquina('Trator de esteira Caterpillar D8T'), 'Trator de esteira Caterpillar D8T');
});

test('emoji enfeitando o início da linha da máquina (inclusive composto) não apaga o título; nome depois do emoji segue sendo contato', () => {
  for (const l of ['👨‍🌾 TRATOR VALTRA BM 125 4x4', '🧑‍🌾 TRATOR VALTRA BM 125 4x4', '☎️ TRATOR VALTRA BM 125 4x4', '💬 TRATOR VALTRA BM 125 4x4', '🧑‍🔧 TRATOR VALTRA BM 125 4x4']) {
    assert.equal(base(l, 'Ano 2015', 'R$ 150.000', 'Rio Verde - GO').titulo, 'TRATOR VALTRA BM 125 4x4', l);
  }
  const nome = base('👤 Carlos Escavadeira Cat 320D', 'Ano 2018', 'R$ 250.000', 'Goiânia - GO');
  assert.equal(nome.titulo, '');
  assert.equal(base('👤 Carlos Machado - MG', E, 'Ano 2018', 'R$ 250.000', 'Goiânia - GO').cidadePublica, 'Goiânia - GO');
  assert.equal(base(E, 'Ano 2018', 'R$ 250.000', '👨‍🌾 Zé Doca - MA').cidadePublica, '');
});

test('horas, km e litros logo depois do modelo não derrubam o modelo', () => {
  assert.equal(trechoDaMaquina('Escavadeira Cat 320 500 horas'), 'Escavadeira Cat 320');
  assert.equal(trechoDaMaquina('Trator Valtra BM 125 4500 horas'), 'Trator Valtra BM 125');
  assert.equal(trechoDaMaquina('Retroescavadeira Cat 416 300 H'), 'Retroescavadeira Cat 416');
  assert.equal(trechoDaMaquina('Caminhão pipa Mercedes-Benz 1718 8000 litros'), 'Caminhão pipa Mercedes-Benz 1718');
  // Sem medida, o grupo de 3 algarismos continua suspeito de ser preço ou telefone.
  assert.equal(trechoDaMaquina('Escavadeira Cat 320 500 neg'), 'Escavadeira Cat');
});

test('"Aceita financiamento:" e "Compramos e vendemos:" no começo da linha não descartam a máquina; troca continua cortando', () => {
  assert.equal(base('Aceita financiamento: ESCAVADEIRA CAT 320D 2018', 'Ano 2018', 'R$ 250.000', 'Goiânia - GO').titulo, 'ESCAVADEIRA CAT 320D 2018');
  assert.equal(base('Compramos e vendemos: ESCAVADEIRA CAT 320D 2018', 'Ano 2018', 'R$ 250.000', 'Goiânia - GO').titulo, 'ESCAVADEIRA CAT 320D 2018');
  assert.equal(base('Aceito troca: Cat 330', E, 'Ano 2018', 'R$ 250.000', 'Goiânia - GO').titulo, E);
  assert.equal(base('Aceito financiamento e troca por Cat 330', E, 'Ano 2018', 'R$ 250.000', 'Goiânia - GO').titulo, E);
  // Só o cabeçalho com dois pontos é isento: forma de pagamento no meio da frase continua cortando a linha (a máquina da troca não é a à venda).
  assert.equal(base('Aceito dinheiro ou Escavadeira Cat 330 na troca', E, 'Ano 2018', 'R$ 250.000', 'Goiânia - GO').titulo, E);
  assert.equal(base('Compro e vendo Escavadeira Cat 330', E, 'Ano 2018', 'R$ 250.000', 'Goiânia - GO').titulo, E);
});

test('km de endereço/distância e nome de loja "24 Horas" não viram horímetro; o ano da linha de cima não vira horas', () => {
  const lerHoras = (...l) => base(E, 'Ano 2018', 'R$ 250.000', 'Goiânia - GO', ...l).horas;
  assert.equal(lerHoras('BR-153 km 502'), '');
  assert.equal(lerHoras('Fica a 120 km de Goiânia'), '');
  assert.equal(lerHoras('Rodovia GO-060 km 1.200'), '');
  assert.equal(base('Tratores 24 Horas', E, 'Ano 2018', 'R$ 250.000', 'Goiânia - GO').horas, '');
  assert.equal(base('Escavadeira Hyundai 320D', 'Ano 2018', 'Horas: 7.500', 'R$ 250.000', 'Goiânia - GO').horas, '7.500 h'); // nunca "2018 h"
  assert.equal(lerHoras('Horímetro 80'), '80 h');
  assert.equal(lerHoras('3.500 horas'), '3.500 h');
  assert.equal(lerHoras('Km 120.000'), '120.000 km');
});

test('município que começa com "Cidade" não perde a palavra; "Cidade:" continua sendo rótulo', () => {
  const a = base(E, 'Ano 2018', 'R$ 250.000', 'Cidade Ocidental - GO');
  assert.equal(a.cidadePublica, 'Cidade Ocidental - GO');
  assert.equal(a.local, 'Cidade Ocidental - GO');
  assert.equal(base(E, 'Ano 2018', 'R$ 250.000', 'Cidade: Goiânia - GO').cidadePublica, 'Goiânia - GO');
  assert.equal(base(E, 'Ano 2018', 'R$ 250.000', 'Goiânia - GO', 'Cidade: Rio Verde - GO').cidadePublica, 'Rio Verde - GO');
});

test('formatos comuns que a gramática tem de manter: Massey Ferguson MF, Fiat Allis, Allis Chalmers, A/E separados, D6K2, D61PX, R35Z-9, códigos Iveco', () => {
  const casos = [
    'Trator Massey Ferguson MF 275', 'Trator Massey Ferguson MF 4292 4x4', 'Retroescavadeira Massey Ferguson MF 86', 'Trator Massey Fergusson 4275',
    'Pá carregadeira Fiat Allis FR 15', 'Pá carregadeira Fiat Allis FR12', 'Pá carregadeira Allis Chalmers 985',
    'Trator Valtra A 750', 'Escavadeira New Holland E 215 B', 'Mini escavadeira Bobcat E 50',
    'Trator Cat D6K2', 'Trator Komatsu D61PX', 'Escavadeira Hyundai R35Z-9', 'Caminhão Iveco 440S46', 'Caminhão Iveco 55C17',
    'Trator Case IH MXM 190', 'Retroescavadeira Case 580 SR', 'Caminhão Kenworth T800', 'Trator Landini 7550', 'Caminhão Sinotruk Howo 371',
  ];
  for (const l of casos) assert.equal(trechoDaMaquina(l), l, l);
  // "a"/"e" minúsculos continuam sendo palavras; "E" maiúsculo seguido de ano não é prefixo; "250 neg" continua preço.
  assert.equal(trechoDaMaquina('Escavadeira Cat a 250'), 'Escavadeira Cat');
  assert.equal(trechoDaMaquina('Escavadeira Cat E 2012'), 'Escavadeira Cat');
  assert.equal(trechoDaMaquina('Escavadeira Cat E 250 mil'), 'Escavadeira Cat');
});

test('caminhão com potência e ano ("Scania 124 360 2005"): o modelo fica só se o anúncio cita um preço que não é a soma dos grupos', () => {
  const t = (l, preco = 'R$ 187.350') => base(l, 'Ano 2015', preco, 'Goiânia - GO').titulo;
  assert.equal(t('Caminhão Scania 124 360 2005'), 'Caminhão Scania 124');
  assert.equal(t('Caminhão Volvo FH 12 380 2008'), 'Caminhão Volvo FH 12');
  assert.equal(t('Caminhão DAF XF 105 460 2014'), 'Caminhão DAF XF 105');
  // O par é o próprio preço citado: o modelo sai. Sem preço citado, a dúvida continua contra o modelo.
  assert.equal(t('Escavadeira Cat 125 250 2018', 'R$ 125.250'), 'Escavadeira Cat');
  assert.equal(trechoDaMaquina('Caminhão Scania 124 360 2005'), 'Caminhão Scania');
  assert.equal(trechoDaMaquina('Escavadeira Cat 125 250 neg'), 'Escavadeira Cat');
});

test('"também tenho", "temos também" e "também temos" cortam a linha da outra máquina', () => {
  for (const topo of ['Também tenho Cat 320D', 'Temos também Escavadeira Cat 320D', 'Também temos Escavadeira Cat 320D']) {
    assert.equal(base('Casa do Trator', topo, 'Trator Valtra BM 125', 'Ano 2015', 'R$ 150.000', 'Rio Verde - GO').titulo, 'Trator Valtra BM 125', topo);
  }
});

test('tipo da linha de cima só cola na marca seguinte se o título continuar limpo; categoria de caminhão sai da marca', async () => {
  assert.equal(base('Trator', 'Scania P310', 'R$ 150.000', 'Goiânia - GO').titulo, 'Scania P310');
  assert.equal(base('Pá carregadeira', 'Cat 950K', 'R$ 150.000', 'Goiânia - GO').titulo, 'Pá carregadeira Cat 950K');
  const { item } = await receberOferta({ titulo: 'Mercedes-Benz 2726 6x4', precoOrigem: 187350, precoMercado: 230000, cidadePublica: 'Goiânia - GO', fotosProntas: [] }, []);
  assert.equal(item.categoria, 'Caminhões');
});

test('muitos emojis de contato seguidos não deixam a leitura lenta', () => {
  const t0 = performance.now();
  lerAnuncio('📞'.repeat(2500));
  assert.ok(performance.now() - t0 < 100);
});

// ---------- Rodada 5: máquina de troca/estoque, emoji de contato, medida e séries ----------
const RESTO = ['Ano 2015', 'R$ 150.000', 'Rio Verde - GO'];

test('cabeçalho de loja só vale no começo da linha, sem troca, contato ou lista, e nunca vence a linha da máquina à venda', () => {
  for (const linha of [
    'Aceito dinheiro: Escavadeira Cat 330B na troca', 'Aceito pix: Escavadeira Cat 330B na troca', 'Aceitamos financiamento: Trator Valtra BM 125 na troca',
    'Compro e vendo: Escavadeira Cat 330B', 'Compramos e vendemos: Cat 320D, Cat 330B, Cat 336D',
  ]) {
    assert.equal(base('Retroescavadeira JCB', ...RESTO, linha).titulo, 'Retroescavadeira JCB', linha);
  }
  for (const linha of ['Aceito dinheiro: Escavadeira Cat 330B na troca', 'Aceita financiamento: Escavadeira Cat 330B na troca', 'Compramos e vendemos: Cat 320D, Cat 330B, Cat 336D']) {
    assert.equal(base(linha, ...RESTO).titulo, '', linha);
  }
  assert.equal(base('Aceita financiamento: Escavadeira Cat 330B na troca', 'Trator Valtra BM 125', ...RESTO).titulo, 'Trator Valtra BM 125');
  // No meio da frase o cabeçalho corta como qualquer troca: a máquina depois dele não é a à venda, nem o ano dela.
  assert.equal(base('Cat 320D 2015 - Aceito pix: Escavadeira Cat 330B na troca', 'Rio Verde - GO', 'R$ 150.000').titulo, 'Cat 320D 2015');
  assert.notEqual(base('Retroescavadeira JCB 2015', 'R$ 150.000', 'Rio Verde - GO', 'Aceito cartão: Escavadeira Cat 330B 2010 na troca').ano, '2010');
  // Com a máquina à venda no cabeçalho, o modelo só de algarismos e a série K sobrevivem ao "Aceito".
  assert.equal(base('Aceito pix: Trator Massey Ferguson 4290', ...RESTO).titulo, 'Trator Massey Ferguson 4290');
  assert.equal(base('Aceito cartão: Pá Carregadeira Cat 950K 2012', 'R$ 150.000', 'Rio Verde - GO').titulo, 'Pá Carregadeira Cat 950K 2012');
});

test('emoji de contato no início: enfeite só com máquina com modelo; troca, nome de loja e emoji no meio da linha seguem sendo contato', () => {
  for (const topo of [
    '📞 Escavadeira Cat 330B na troca', '📞 Escavadeira Cat 330B pago a diferença',
    '👤 Trator Valtra Peças', '👤 Case 4000 Máquinas', '👤 Retro Cat Goiás (62) 99999-8888', '📞 Escavadeira Cat 3232 Locações',
  ]) assert.equal(base(topo, ...RESTO).titulo, '', topo);
  const ltr = String.fromCodePoint(0x200e);
  for (const topo of ['🔥📞 Escavadeira Cat 320D 2015', '📞 - Escavadeira Cat 320D 2015', '📞 Vendo Escavadeira Cat 320D 2015', '*📞* Escavadeira Cat 320D 2015', '📞 ⭐ Escavadeira Cat 320D 2015', `${ltr}👤 Escavadeira Cat 320D 2015`]) {
    assert.equal(base(topo, 'R$ 150.000', 'Rio Verde - GO').titulo, 'Escavadeira Cat 320D 2015', topo);
  }
  // Emoji de contato no MEIO da linha: nome de gente que também é município nunca vira cidade pública.
  assert.equal(base('📞 Escavadeira Cat 320D | 👤 Pedro Afonso - TO', 'Ano 2015', 'R$ 150.000').cidadePublica, '');
  const v = base('📞 Trator Valtra BM 125 - 📞 Seu Edu - Rio Verde - GO', 'R$ 150.000');
  assert.equal(v.titulo, 'Trator Valtra BM 125');
  assert.equal(v.cidadePublica, '');
  assert.equal(base('👤 Carlos Machado - MG', E, ...RESTO).cidadePublica, 'Rio Verde - GO');
});

test('medida depois do modelo só vale com cara de medida: fixo 4+4, preço NNN NNN km e inicial de nome ficam sem modelo', () => {
  assert.equal(trechoDaMaquina('Escavadeira Cat 3232 4567 horas'), 'Escavadeira Cat');
  assert.equal(trechoDaMaquina('Escavadeira Cat 3232 4567 L. Silva'), 'Escavadeira Cat');
  assert.equal(trechoDaMaquina('Escavadeira Cat 250 500 km'), 'Escavadeira Cat');
  assert.equal(trechoDaMaquina('Escavadeira Volvo EC 55 5000 horas'), 'Escavadeira Volvo EC 55');
  assert.equal(trechoDaMaquina('Escavadeira Hyundai R 80 4500 h'), 'Escavadeira Hyundai R 80');
  assert.equal(trechoDaMaquina('Caminhão pipa Mercedes-Benz 1718 8000 litros'), 'Caminhão pipa Mercedes-Benz 1718');
});

test('letra + um algarismo: séries reais por marca passam; sigla de revenda continua fora; rodapé não assume o título', () => {
  for (const [entrada, esperado] of [
    ['Caminhão Volvo FM9 300', 'Caminhão Volvo FM9'], ['Caminhão Volvo FL6 4x2', 'Caminhão Volvo FL6 4x2'], ['Trator agrícola New Holland T7 175', 'Trator agrícola New Holland T7'],
    ['Caminhão Howo A7 6x4', 'Caminhão Howo A7 6x4'], ['Rolo compactador Hamm H7', 'Rolo compactador Hamm H7'], ['Trator Kubota M7', 'Trator Kubota M7'],
    ['Escavadeira Bobcat E8', 'Escavadeira Bobcat E8'], ['Trator de esteira Cat D2', 'Trator de esteira Cat D2'], ['Trator de esteira Cat D6K2', 'Trator de esteira Cat D6K2'],
    ['Trator Valtra A1 Tratores', 'Trator Valtra'], ['Escavadeira Cat M3', 'Escavadeira Cat'], ['Escavadeira Hyundai R3', 'Escavadeira Hyundai'], ['Escavadeira Cat T7', 'Escavadeira Cat'],
  ]) assert.equal(trechoDaMaquina(entrada), esperado, entrada);
  const fim = ['Ano 2018', 'R$ 480.000', 'Goiânia - GO'];
  assert.equal(base('TRATOR NEW HOLLAND T7 205', ...fim, 'Temos também escavadeira Cat 320D').titulo, 'TRATOR NEW HOLLAND T7');
  assert.equal(base('Caminhão Volvo FM9 300', ...fim, 'Confira também: Caminhão Mercedes 1620').titulo, 'Caminhão Volvo FM9');
  assert.equal(base('Rolo compactador Hamm H7', ...fim, 'Estoque: Escavadeira Cat 320D').titulo, 'Rolo compactador Hamm H7');
});

test('horímetro: série do modelo (950H), distância, frete, revisão e ano não viram horas; o horímetro real continua valendo', () => {
  const horas = (titulo, ...linhas) => base(titulo, 'Ano 2012', ...linhas, 'R$ 250.000', 'Rio Verde - GO').horas;
  const HY = 'ESCAVADEIRA HYUNDAI R220LC-9';
  assert.equal(horas('Pá carregadeira CAT 950H', 'Horímetro 6.800 - trabalhou em obra de estrada'), '6.800 h');
  assert.equal(horas('PÁ CARREGADEIRA CAT 950H', '6.800 horas'), '6.800 h');
  assert.equal(horas('Escavadeira CAT 320H'), '');
  assert.equal(horas('MOTONIVELADORA CAT 120K', '5.200 horas, ideal para estradas rurais'), '5.200 h');
  assert.equal(horas('MOTONIVELADORA CAT 120K', 'Horímetro: 5.200 - fica a 30 km de Rio Verde', 'Entrego até 1.500 km', 'Troca de óleo a cada 250 horas'), '5.200 h');
  for (const lixo of ['Entrego até 1.500 km', 'Frete grátis até 1.000 km', '1.200 km de Goiânia', 'Revisão a cada 250 horas', 'Garantia de 1.000 horas', 'Distância: 12 km', 'Fica na BR-153 km 502']) {
    assert.equal(horas(HY, lixo), '', lixo);
  }
  assert.equal(horas(HY, 'Suporte 24h', '4.500 horas'), '4.500 h');
  assert.equal(base(HY, 'Ano 2015 Horas 4500', 'R$ 250.000', 'Rio Verde - GO').horas, '4500 h'); // nunca "2015 h"
  assert.equal(horas(HY, 'Horímetro marcando apenas 60 horas'), '60 h');
  assert.equal(horas(HY, 'Tem 35 horas no horímetro'), '35 h');
  assert.equal(horas(HY, '3.500 hs'), '3.500 h');
  const nb = String.fromCodePoint(0xa0);
  assert.equal(horas('Caminhão Volvo FH 460', `4.500${nb}horas`), '4.500 h');
  assert.equal(horas('Caminhão Volvo FH 460', `120.000${nb}km`), '120.000 km');
  assert.equal(horas('Carreta Randon rodoviaria 3 eixos', '120.000 km'), '120.000 km');
  assert.equal(horas('Caminhão Volvo FH 460', '120 mil km'), '120.000 km');
  // UF + número só é rodovia com hífen; "MT 765", "RS 800", "ES 150" são modelos.
  assert.equal(base('Trator Challenger MT 765 2012 6.000 horas', 'R$ 250.000', 'Rio Verde - GO').horas, '6.000 h');
  assert.equal(base('Mini carregadeira Gehl RS 800 2012 3.000 horas', 'R$ 250.000', 'Rio Verde - GO').horas, '3.000 h');
});

test('rótulo de cidade com separador ("Local - X/UF", "Cidade - X - UF") e variações ("Localidade:", "Município:") mantém a prioridade de rótulo', () => {
  const cidade = (...linhas) => base(E, 'Ano 2015', 'R$ 250.000', ...linhas).cidadePublica;
  assert.equal(cidade('Localização - Rio Verde/GO', 'Pereira Máquinas - Goiânia/GO'), 'Rio Verde - GO');
  assert.equal(cidade('📍 Local - Rio Verde - GO', 'Goullart Máquinas - Anápolis - GO'), 'Rio Verde - GO');
  assert.equal(cidade('Cidade - Rio Verde - GO', 'Anápolis - GO'), 'Rio Verde - GO');
  assert.equal(cidade('Localidade: Rio Verde - GO'), 'Rio Verde - GO');
  assert.equal(cidade('Município: Rio Verde - GO'), 'Rio Verde - GO');
  assert.equal(cidade('Cidade Ocidental - GO'), 'Cidade Ocidental - GO');
  assert.equal(cidade('Cidade: Cidade Ocidental - GO'), 'Cidade Ocidental - GO');
});

test('"a combinar" depois de número puro é preço, e duas cidades na mesma linha deixam a cidade em branco (achados do Codex)', () => {
  assert.equal(trechoDaMaquina('Caminhão VW Cargo 250 a combinar'), 'Caminhão VW');
  assert.equal(trechoDaMaquina('Caminhão VW Cargo 250 à vista'), 'Caminhão VW');
  assert.equal(trechoDaMaquina('Escavadeira Cat 320D a combinar'), E);
  assert.equal(base(E, 'Ano 2015', 'R$ 250.000', 'Goiânia | Rio Verde - GO').cidadePublica, '');
  assert.equal(base(E, 'Ano 2015', 'R$ 250.000', 'Pereira Máquinas - Goiânia/GO').cidadePublica, 'Goiânia - GO');
  assert.equal(base(E, 'Ano 2015', 'R$ 250.000', 'Rio Verde, Rio Verde - GO').cidadePublica, 'Rio Verde - GO');
});

// ---------- Rodada 6: regressões da rodada 5 e vazamentos de troca/estoque que ela deixou ----------
test('rodada 6: cabeçalho de pagamento é a linha normal da máquina; rodapé de estoque nunca toma o título nem o ano', () => {
  const rodapes = [
    'Outras máquinas disponíveis:\nPá carregadeira Cat 950H 2012', 'Mais anúncios: Escavadeira Cat 330B 2012', '• Estoque: Pá carregadeira Cat 950H 2012',
    '1) Confira também: Trator Valtra BM 125 2012', 'Catálogo completo: Pá carregadeira Cat 950H 2012', 'Visite nosso site: Escavadeira Cat 330B 2012',
    'Siga no Instagram: Trator Valtra BM 125 2012', 'Disponíveis: Pá carregadeira Cat 950H 2012', 'Também vendemos: Trator Valtra BM 125 2012',
  ];
  for (const cab of ['Aceita financiamento:', '• Aceito pix:', '- Aceitamos cartão:', '1) Aceito consórcio:']) {
    for (const r of rodapes) {
      const a = base(`${cab} Escavadeira Cat 320D 2018`, r, 'R$ 280.000', 'Rio Verde - GO');
      assert.equal(a.titulo, 'Escavadeira Cat 320D 2018', `${cab} | ${r}`);
      assert.equal(a.ano, '2018', `${cab} | ${r}`);
    }
  }
  // Troca, telefone ou emoji de contato DEPOIS da máquina cortam só o que vem depois; a máquina fica.
  const mark = String.fromCodePoint(0x1f4de);
  for (const fim of [' - aceito troca', ', aceita troca', '. Financio', ' - Carlos (62) 99999-8888', ` ${mark} Carlos`]) {
    assert.equal(base(`Aceita financiamento: Escavadeira Cat 320D 2018${fim}`, 'R$ 280.000', 'Rio Verde - GO').titulo, 'Escavadeira Cat 320D 2018', fim);
  }
  // Slogan de revenda com lista de modelos continua sem virar título, com ", ", " e ", " ou " ou "+".
  for (const lista of ['Escavadeira Cat 320D, Cat 330B', 'Cat 320D e Cat 330B', 'Escavadeira Cat 320D ou Cat 330B', 'Cat 320D + Cat 330B']) {
    assert.equal(base('Vendo Patrol 140H 2013', `Compramos e vendemos: ${lista}`, 'R$ 200.000', 'Rio Verde - GO').titulo, '', lista);
  }
});

test('rodada 6: emoji de contato no início com "aceito troca", "peças novas" ou "Vendo uma" é a linha da máquina; revenda depois do modelo, não', () => {
  const mark = String.fromCodePoint(0x1f4de);
  const pessoa = String.fromCodePoint(0x1f464);
  for (const topo of [
    `${mark} Escavadeira Cat 320D 2018 - aceito troca`, `${mark} Escavadeira Cat 320D 2018 troco`, `${mark} Escavadeira Cat 320D 2018 - peças novas`,
    `${mark} Vendo uma Escavadeira Cat 320D 2018`, `${mark} Escavadeira Cat 320D 2018 - ex-locadora`,
  ]) assert.equal(base(topo, 'R$ 280.000', 'Rio Verde - GO').titulo.replace(/ - ex-locadora$/, ''), 'Escavadeira Cat 320D 2018', topo);
  assert.equal(base(`${mark} Escavadeira Cat 320D 2018 - 7.800 horas ${pessoa} Carlos`, 'R$ 280.000', 'Rio Verde - GO').horas, '7.800 h');
  for (const topo of [`${pessoa} Volvo F7 Peças e Serviços`, `${pessoa} Case 4000 Máquinas`, 'Volvo F7 Peças e Serviços', 'Trator New Holland - T7 Tratores', 'Trator Massey - D2 Tratores']) {
    assert.equal(base(topo, 'R$ 150.000', 'Rio Verde - GO').titulo, '', topo);
  }
  assert.equal(base('Volvo F7 Peças e Serviços', 'Escavadeira Volvo EC210 2012', 'R$ 280.000', 'Rio Verde - GO').titulo, 'Escavadeira Volvo EC210 2012');
  // "ex-locadora" e "com peças" descrevem a máquina; só a palavra INTEIRA logo depois do modelo denuncia revenda.
  assert.equal(base('Escavadeira Cat 320D ex-locadora 2018', 'R$ 250.000', 'Goiânia - GO').titulo, 'Escavadeira Cat 320D');
});

test('rodada 6: ano, horas e km da máquina de TROCA (ou do vendedor) nunca viram dado público', () => {
  for (const troca of [
    'Aceito troca em Hilux ano 2012', 'Aceito trator até 3.000 horas na troca', 'Entra na negociação Trator Valtra BM 125 2010 com 3.000 horas',
    'Recebo Trator Valtra BM 125 2010 como entrada', 'Dou como entrada Trator Valtra BM 125 2010 com 3.000 horas', 'Aceito troca por caminhão 2011 120.000 km',
  ]) {
    const a = base(E, 'Ano 2018', troca, 'R$ 280.000', 'Rio Verde - GO');
    assert.equal(a.titulo, E, troca);
    assert.equal(a.ano, '2018', troca);
    assert.equal(a.horas, '', troca);
  }
  assert.equal(base('Vendo escavadeira', 'Entra na negociação Trator Valtra BM 125 2010', 'R$ 280.000', 'Rio Verde - GO').titulo, '');
  assert.equal(base(E, 'Ano 2018 - aceito troca por Hilux 2012', 'R$ 280.000', 'Rio Verde - GO').ano, '2018');
  // "Troca de óleo" é manutenção da máquina, não troca comercial: o horímetro da mesma linha continua valendo, mas histórico
  // ("feita com 4.500 horas") é a hora da manutenção, não o horímetro de hoje.
  assert.equal(base(E, 'Troca de óleo e filtros feita, 4.500 horas', 'R$ 280.000', 'Rio Verde - GO').horas, '4.500 h');
  assert.equal(base(E, 'Troca de óleo e filtros feita com 4.500 horas', 'R$ 280.000', 'Rio Verde - GO').horas, '');
});

test('rodada 6: rodapé de loja não coberto antes ("Mais anúncios", "Catálogo", "Visite", "Siga", "Estoque" com marcador) nunca vira a máquina', () => {
  for (const rodape of ['Mais anúncios: Escavadeira Cat 320D', 'Catálogo completo: Escavadeira Cat 320D', 'Visite nosso site: Escavadeira Cat 320D', 'Siga no Instagram: Escavadeira Cat 320D', '• Estoque: Escavadeira Cat 320D', '- Outros anúncios: Escavadeira Cat 320D']) {
    assert.equal(base('Vendo Trator Valtra 4x4', rodape, 'R$ 200.000', 'Rio Verde - GO').titulo, 'Trator Valtra', rodape);
  }
  // "Confira essa Escavadeira…" é a máquina; só "Confira também:" / "Confira:" é rodapé.
  assert.equal(base('Confira essa Escavadeira Cat 320D 2018', 'R$ 280.000', 'Rio Verde - GO').titulo, 'Escavadeira Cat 320D 2018');
});

test('rodada 6: horas e km — ano, preço, potência, porcentagem, horário e telefone não viram medida; o valor real continua', () => {
  const med = (...linhas) => base(...linhas, 'R$ 280.000', 'Rio Verde - GO').horas;
  for (const [linhas, esperado] of [
    [[E, '4.500 horas 2012'], '4.500 h'], [['ESCAVADEIRA CAT 320D 4500 HORAS 2012'], '4500 h'], [[E, '4.500 horas - 2012'], '4.500 h'],
    [['Trator Valtra BM 125 5000 horas 2015'], '5000 h'], [[E, '4.500 horas 150 cv'], '4.500 h'], [[E, '4.500 horas - 250 mil'], '4.500 h'],
    [[E, '7.000 horas - 38.500 negociável'], '7.000 h'], [[E, '8000 horas 55000'], '8000 h'], [[E, 'Horímetro funcionando 100%'], ''],
    [[E, '4.500 horas', 'Horímetro digital funcionando 100%'], '4.500 h'], [[E, 'Horímetro substituído em 2019, marcando 1.200 h'], '1.200 h'],
    [[E, 'Ano 2015 Horas 4500'], '4500 h'], [[E, 'Ano: 2015 | Horas 4500'], '4500 h'], [[E, 'Horas 4500'], '4500 h'], [[E, 'Horas: 4500'], '4500 h'],
    [[E, '4,500 horas'], '4.500 h'], [[E, 'Horímetro: 4,500'], '4.500 h'],
    [[E, 'Seg a sex 0800 às 1800h'], ''], [[E, 'Atendimento às 1800h'], ''], [[E, 'Trocado óleo hidráulico às 4000 h'], ''], [[E, 'Diária 8 horas 1.800'], ''],
    [['ESCAVADEIRA CAT 320D 2015 - 800H'], '800 h'], [['Motoniveladora Cat 140 H', '6.200 horas'], '6.200 h'], [['Pá carregadeira Cat 950H', '4.800 horas'], '4.800 h'],
    [[E, 'Manutenção em dia - 4.500 horas'], '4.500 h'], [[E, 'Rio Verde - GO - 800 horas'], '800 h'], [[E, 'Fica a 30 km de Goiânia - 4.500 h'], '4.500 h'],
    [[E, 'Entrego até 1.500 km | Horímetro 4.500'], '4.500 h'], [[E, 'Tratores 24 Horas 3232 4567'], ''],
    [['Caminhão Scania R440', '120.000 km - Ano 2016'], '120.000 km'], [['Caminhão Scania R440 2016', 'Km baixa, ano 2018'], ''],
    [['Caminhão Scania R440 2016', '120.000 km à vista 250.000'], '120.000 km'], [['Caminhão Scania R440 2016', 'Entrego até 3 mil km'], ''],
    [['Caminhão Scania R440 2016', 'Troca de óleo a cada 10 mil km'], ''], [['Caminhão Scania R440 2016', 'Troca de óleo a cada 10.000 km'], ''],
    [['Trator Valtra BM 125 4x4', 'Rodovia BR-163, Km. 1.050'], ''], [['Caminhão Volvo FH 460 2014', 'Pronta entrega - 450.000 km'], '450.000 km'],
    [['Caminhão Scania R440 2016', '120.000 km do painel'], '120.000 km'], [['Caminhão Scania R440 2016', 'Km: 120.000'], '120.000 km'],
    [[E + ' 4.500 horas (62) 99999-8888'], '4.500 h'],
  ]) assert.equal(med(...linhas), esperado, linhas.join(' / '));
});

test('rodada 6: modelo de 4 algarismos + horas ("Massey Ferguson 4283 5400 horas") e "h."/"L." no fim da frase; iniciais de nome continuam fora', () => {
  assert.equal(trechoDaMaquina('Trator Massey Ferguson 4283 5400 horas'), 'Trator Massey Ferguson 4283');
  assert.equal(trechoDaMaquina('Escavadeira Cat 320 4500 h.'), 'Escavadeira Cat 320');
  assert.equal(trechoDaMaquina('Caminhão pipa Mercedes-Benz 1718 8000 L.'), 'Caminhão pipa Mercedes-Benz 1718');
  assert.equal(trechoDaMaquina('Escavadeira Cat 3232 4567 L. Silva'), 'Escavadeira Cat');
  assert.equal(trechoDaMaquina('Escavadeira Cat 3232 4567 H. Almeida'), 'Escavadeira Cat');
  assert.equal(trechoDaMaquina('Escavadeira Cat 3232 4567 horas'), 'Escavadeira Cat');
});

test('rodada 6: "Cidade de X" e "Município de X" são rótulo; "Cidade Ocidental" com espaço duro continua município', () => {
  const nb = String.fromCodePoint(0xa0);
  const cidade = (...linhas) => base(E, 'Ano 2018', 'R$ 280.000', ...linhas).cidadePublica;
  assert.equal(cidade('Cidade de Rio Verde - GO'), 'Rio Verde - GO');
  assert.equal(cidade('Município de Rio Verde - GO', 'Jataí - GO'), 'Rio Verde - GO');
  assert.equal(cidade('Cidade de Rio Verde - GO', 'Pereira Máquinas - Goiânia/GO'), 'Rio Verde - GO');
  assert.equal(cidade(`Cidade${nb}Ocidental - GO`), 'Cidade Ocidental - GO');
  assert.equal(cidade('Cidade: Rio Verde - GO'), 'Rio Verde - GO');
});

// ---------- Rodada 7: máquina de troca, estoque e rodapé nunca viram título, ano, horas nem km ----------
const resumo = (a) => ({ titulo: a.titulo, ano: a.ano, horas: a.horas });
const PESSOA = String.fromCodePoint(0x1f464);
const FONE = String.fromCodePoint(0x1f4de);

test('rodada 7: troca, estoque e rodapé de loja não vazam título, ano, horas nem km', () => {
  for (const [linhas, esperado] of [
    [[`${FONE} Volvo F7 - Peças e Serviços`, 'Ar condicionado, esteira nova', 'Retroescavadeira Cat 416E'], { titulo: 'Retroescavadeira Cat 416E', ano: '', horas: '' }],
    [['Volvo F7 Peças/Serviços', 'Retroescavadeira Cat 416E'], { titulo: 'Retroescavadeira Cat 416E', ano: '', horas: '' }],
    [['Vendo Escavadeira Cat', 'Aceito dinheiro: metade + Valtra BM 125 2010', 'Goiânia - GO'], { titulo: 'Escavadeira Cat', ano: '', horas: '' }],
    [['Aceito pix: 100 mil + Valtra BM 125 2010 3.200 h', `${E} 2018`, 'Goiânia - GO'], { titulo: `${E} 2018`, ano: '2018', horas: '' }],
    [['🚜 ESCAVADEIRA HYUNDAI', 'Modelo: R220LC-9', 'Ano: 2014', 'Horas: 6.200', 'R$ 280.000', 'Goiânia - GO', '', 'Confira nossas outras máquinas: Cat 330B 2015 - Case 580N 2012'], { titulo: 'ESCAVADEIRA HYUNDAI', ano: '2014', horas: '6.200 h' }],
    [['Vendo Trator Valtra', 'Goiânia - GO', '', 'Confira nosso estoque: Cat 330B 2015 5.000 horas'], { titulo: 'Trator Valtra', ano: '', horas: '' }],
    [[`${E} 2018`, 'Goiânia - GO', 'Mais máquinas: Case 580 Ano 2012 5.000 horas'], { titulo: `${E} 2018`, ano: '2018', horas: '' }],
    [['Caminhão Scania R440 2015', 'Goiânia - GO', 'Em estoque: Scania R440 2012 - 400.000 km'], { titulo: 'Caminhão Scania R440 2015', ano: '2015', horas: '' }],
    [[`${E} 2018`, 'Aceito troca em:', '- Scania R440 2012 400.000 km', '- Hilux 2015 80.000 km', 'Goiânia - GO'], { titulo: `${E} 2018`, ano: '2018', horas: '' }],
    [['Vendo Escavadeira Cat', 'Dou minha Case 580 2012 5.000 horas na troca', 'Goiânia - GO'], { titulo: 'Escavadeira Cat', ano: '', horas: '' }],
    [[`${E} 2018`, 'Hilux Toyota 2015 80.000 km na troca', 'Goiânia - GO'], { titulo: `${E} 2018`, ano: '2018', horas: '' }],
    [[`Vendo ${E} 2018`, 'Recebemos Case 580 2012 5.000 horas', 'Goiânia - GO'], { titulo: `${E} 2018`, ano: '2018', horas: '' }],
    [[`Vendo ${E} 2018`, 'Dou de entrada Case 580 ano 2012', 'Goiânia - GO'], { titulo: `${E} 2018`, ano: '2018', horas: '' }],
    [[`Vendo ${E} 2018`, `${PESSOA} Case 580 2012 5.000 horas aceito como entrada`, 'Goiânia - GO'], { titulo: `${E} 2018`, ano: '2018', horas: '' }],
    [['Compro e vendo: Cat 320D - Cat 330B - Case 580N', 'Goiânia - GO'], { titulo: '', ano: '', horas: '' }],
    [[E, 'Permutamos por Case 580 Ano 2012 5000 horas', 'R$ 250.000', 'Rio Verde - GO'], { titulo: E, ano: '', horas: '' }],
    [[E, 'Aceito troca em máquina menor:', 'Case 580', 'Ano 2012', '5000 horas', 'R$ 250.000', 'Rio Verde - GO'], { titulo: E, ano: '', horas: '' }],
    [[E, 'Aceitando carro Fiat Toro ano 2018 40.000 km', 'R$ 250.000', 'Rio Verde - GO'], { titulo: E, ano: '', horas: '' }],
    [[E, 'Entrada: Valtra BM 125 Ano 2014 4000 h', 'R$ 250.000', 'Rio Verde - GO'], { titulo: E, ano: '', horas: '' }],
    [['Escavadeira Cat 320D Ano 2015 Horas 4500', 'R$ 250.000', 'Rio Verde - GO', 'Trabalhamos com: Case 580 2011 7777 horas'], { titulo: `${E} 2015`, ano: '2015', horas: '4500 h' }],
    [['Escavadeira Cat 320D Ano 2015', 'Horas 4500', 'R$ 250.000', 'Rio Verde - GO', 'Também vendemos: Case 580 2011 7777 h'], { titulo: `${E} 2015`, ano: '2015', horas: '4500 h' }],
    [['Escavadeira Hidráulica Sany SY215 Ano 2014 Horas 4500', 'Pagamos a diferença: Valtra BM 125 2014 4000 h', 'R$ 250.000', 'Rio Verde - GO'], { titulo: 'Escavadeira Hidráulica Sany SY215 2014', ano: '2014', horas: '4500 h' }],
    [['Compro e vendo: Trator Valtra BM 125 Ano 2015 Horímetro 4500', 'R$ 250.000', 'Rio Verde - GO', 'Confira também: Case 580 Ano 2011 7777 h'], { titulo: 'Trator Valtra BM 125 2015', ano: '2015', horas: '4500 h' }],
    [['Retroescavadeira JCB 3C 2015', 'Falar com Carlos (62) 99999-8888', 'Confira também: Case 580 Ano 2011', 'R$ 250.000', 'Rio Verde - GO'], { titulo: 'Retroescavadeira JCB 3C 2015', ano: '2015', horas: '' }],
    [['Vendo retroescavadeira', `${PESSOA} Case 580 Agro Peças e Serviços`, 'R$ 250.000', 'Rio Verde - GO'], { titulo: '', ano: '', horas: '' }],
    [['Vendo retroescavadeira', 'R$ 250.000', 'Rio Verde - GO', 'Veja nosso estoque: Trator Valtra BM 125 2015'], { titulo: '', ano: '', horas: '' }],
    [['Vendo retroescavadeira', 'R$ 250.000', 'Rio Verde - GO', 'Confira nossos outros modelos: Cat 320D 2018, Case 580N 2012'], { titulo: '', ano: '', horas: '' }],
  ]) assert.deepEqual(resumo(base(...linhas)), esperado, linhas.join(' / '));
});

test('rodada 7: anúncio comum com "peças novas", "serviços em dia", "transporte", "Máquinas Agrícolas" ou "em estoque" na linha continua com título', () => {
  for (const [linha, titulo, ano] of [
    ['Escavadeira Cat 320D 2018 peças novas na esteira', E + ' 2018', '2018'],
    ['Retroescavadeira Case 580N 2014 transporte não incluso', 'Retroescavadeira Case 580N 2014', '2014'],
    ['Escavadeira Cat-320D 2018 com peças novas', E + ' 2018', '2018'],
    ['Escavadeira Cat/320D com peças novas', E, ''],
    ['Escavadeira Cat 320D, peças novas', E, ''],
    ['Caminhão Volvo FH-540 2018 serviços em dia', 'Caminhão Volvo FH-540 2018', '2018'],
    ['Trator New Holland/TL75 2015 revisado, máquinas de linha', 'Trator New Holland TL75 2015', '2015'],
    ['Trator Valtra BM 125 Máquinas Agrícolas', 'Trator Valtra BM 125', ''],
    ['EM ESTOQUE ESCAVADEIRA CAT 320D 2018', 'ESCAVADEIRA CAT 320D 2018', '2018'],
    ['Disponíveis para pronta entrega: Escavadeira Cat 320D 2018', E + ' 2018', '2018'],
    ['Escavadeira Cat 320D 2018 - ex-locadora', E + ' 2018', '2018'],
    ['ESCAVADEIRA CAT 320D JM Equipamentos', 'ESCAVADEIRA CAT 320D', ''],
  ]) {
    const a = base(linha, 'R$ 250.000', 'Rio Verde - GO');
    assert.equal(a.titulo, titulo, linha);
    assert.equal(a.ano, ano, linha);
  }
});

test('rodada 7: horas e km — condição na mesma linha, manutenção, ano/modelo, "KM DE USO" e "negociável" não derrubam o valor real', () => {
  const med = (...linhas) => base(...linhas, 'R$ 280.000', 'Rio Verde - GO').horas;
  for (const [linhas, esperado] of [
    [[`${E} 2018 - aceito troca - 4.500 horas - Goiânia GO`], '4.500 h'],
    [['Cat 320D, financio em 60x, Ano 2018, 4.500 horas'], '4.500 h'],
    [[E, 'Escavadeira Cat 320D, recebo propostas. Horas: 4.500. Ano 2018'], '4.500 h'],
    [[E, 'Troca de rolamentos e bomba feita. Horímetro 4.500'], '4.500 h'],
    [[E, 'Troca de motor: Horímetro 4500'], '4500 h'],
    [[E, 'Óleo trocado às 4300 h, horímetro 4500'], '4500 h'],
    [[E, 'Pneus trocados. Motor com 4500 horas'], '4500 h'],
    [['Trator Valtra BM 125', 'Ano 2015/2016 Horas 4500'], '4500 h'],
    [['Trator Valtra BM 125', 'Ano: 2015 Horas 4500'], '4500 h'],
    [['Trator Valtra BM 125', 'Horímetro marcando 2000'], '2000 h'],
    [['Trator Valtra BM 125', '4500 horas negociável'], '4500 h'],
    [[E, 'Cat 320D 4500 horas negócio sério'], '4500 h'],
    [['Caminhão Volvo FH 460', 'Ano 2015/2016 Km 120.000'], '120.000 km'],
    [['Caminhão Volvo FH 460', '120.000 KM DE USO'], '120.000 km'],
    [['Caminhão Scania R440 2015 380.000 KM DE USO'], '380.000 km'],
    [['Caminhão Volvo FH 460', 'Quilometragem real: 350.000'], '350.000 km'],
    [['Caminhão Mercedes-Benz 1318 - Ano/Modelo 2004/2004 - Rodados 917 mil km - 💲 138.000 - 📍 Uberlândia - MG - Nota fiscal - 📞 (67) 3867-5749'], '917.000 km'],
    [['PÁ CARREGADEIRA', 'Marca: Cat', 'Modelo: 950H', 'Ano 2012'], ''],
    [[E, 'Garantia de 6 meses ou 1000 horas'], ''],
    [[E, 'Próxima revisão com 4500 h'], ''],
    [[E, 'Intervalo de manutenção 250 h'], ''],
    [[E, 'Entrega até 2.000 km'], ''],
    [[E, 'a 1.200 km da capital'], ''],
    [[E, '1200 km de distância'], ''],
    [[E, '1.200 km de sao paulo'], ''],
    [[E, 'Horímetro: 4.500,5'], ''],
    [[E, 'Horímetro: 4500,0'], ''],
  ]) assert.equal(med(...linhas), esperado, linhas.join(' / '));
});

test('rodada 7: "4500 H. Ano 2015" não é inicial de nome; \\r solto separa linhas; sequência de emoji com ZWJ não trava', () => {
  assert.equal(trechoDaMaquina('Trator Valtra BM 125 4500 H. Ano 2015'), 'Trator Valtra BM 125');
  const a = lerAnuncio('Escavadeira Cat 320D\r\rAno 2015\rHorímetro 4500\rR$ 250.000\rRio Verde - GO');
  assert.deepEqual([a.titulo, a.ano, a.horas, a.cidadePublica], [E, '2015', '4500 h', 'Rio Verde - GO']);
  const zwj = String.fromCodePoint(0x1f600, 0x200d).repeat(20000) + 'x';
  const t0 = performance.now();
  lerAnuncio(zwj);
  lerAnuncio(zwj.replace(/x$/, String.fromCodePoint(0x1f4de) + ' Cat 320D'));
  assert.ok(performance.now() - t0 < 1500, 'ZWJ em sequência demorou demais');
});

// Rodada 8 (ataque de três lentes): a máquina da TROCA, do ESTOQUE ou do PAGAMENTO nunca dá título, ano, horas nem km, e os formatos comuns
// (cabeçalho "Confira:", garantia, "km de estrada", estoque no meio da linha, "Vendo ou troco", emoji de família) continuam lendo tudo.
// Cada linha: [texto do anúncio, [título, ano, horas/km, cidade pública]]. Só nomes e cidades fictícios ou de lista pública.
test('rodada 8: máquina de troca, de estoque ou de pagamento (em linha própria, em bloco, depois de seta/emoji) não vaza para o anúncio', () => {
  for (const [texto, esperado] of [
    ["Escavadeira Cat 320D\nTenho um Case 580 2012 5.000 h que dou de entrada\nRio Verde - GO", ["Escavadeira Cat 320D","","","Rio Verde - GO"]],
    ["Vendo Trator Zetor 7745\nR$ 300.000\nRio Verde - GO\nDisponíveis para pronta entrega: Cat 330B 2015, Case 580 2012", ["","","","Rio Verde - GO"]],
    ["Máquina: Escavadeira\nMarca: Caterpillar\nModelo: 320D\nAno: 2018\nHoras: 4500\nR$ 300.000\nRio Verde - GO\nEm estoque: Cat 330B 2015, Case 580 2012", ["","2018","4500 h","Rio Verde - GO"]],
    ["Vendo Trator Zetor 7745\nR$ 300.000\nRio Verde - GO\n📦 EM ESTOQUE 📦 Cat 330B 2015", ["","","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nTroca de Case 580 2012 5.000 h\nRio Verde - GO", ["Escavadeira Cat 320D","","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nFaço troca do meu Case 580 2012 5.000 h\nRio Verde - GO", ["Escavadeira Cat 320D","","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nAceito troca, Case 580 2012 5.000 h\nRio Verde - GO", ["Escavadeira Cat 320D","","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nRio Verde - GO\nAceito pix, Valtra BM 125 2010 6.000 h", ["Escavadeira Cat 320D","","","Rio Verde - GO"]],
    ["Trator Zetor 7745\nRio Verde - GO\nAceito pix, cartão ou financiamento: 100 mil + Valtra BM 125 2010 6.000 h", ["","","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nCase 580 2012 5.000 h entra no negócio\nRio Verde - GO", ["Escavadeira Cat 320D","","","Rio Verde - GO"]],
    ["Trator Zetor 7745\nCase 580 2012 5.000 h entra no negócio\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Trator Zetor 7745\nCase 580 2012 5.000 h na troca\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nAceito troca em 👇\nCase 580 2012 5.000 h\nRio Verde - GO", ["Escavadeira Cat 320D","","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nAceito troca em：\nCase 580 2012 5.000 h\nRio Verde - GO", ["Escavadeira Cat 320D","","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nAceito troca em:\nHilux 2015 R$ 80.000\nCase 580 2012 5.000 h\nRio Verde - GO", ["Escavadeira Cat 320D","","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nAceito troca em:\nCase 580 2012 5.000 h - Goiânia - GO\nValtra BM 125 2010 6.000 h\nRio Verde - GO", ["Escavadeira Cat 320D","","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nRio Verde - GO\nForma de pagamento: Valtra BM 125 2010 6.000 h", ["Escavadeira Cat 320D","","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nRio Verde - GO\nAceito pix: 100 mil e Valtra BM 125 2010 6.000 h", ["Escavadeira Cat 320D","","","Rio Verde - GO"]],
    ["Vendo Zetor 7745 2012\nR$ 100.000\nRio Verde - GO\nDisponíveis: Cat 330B 2015\nCase 580 2012", ["","","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nT/ por Case 580 2012 5.000 h\nRio Verde - GO", ["Escavadeira Cat 320D","","","Rio Verde - GO"]],
    ["Retroescavadeira Case 580L\nAceito troca - Hilux 2014 90.000 km\nRio Verde - GO\nR$ 250.000", ["Retroescavadeira Case 580L","","","Rio Verde - GO"]],
    ["Retroescavadeira Case 580L\nAceito troca - Case 580N Ano 2012 Horímetro 5.000\nRio Verde - GO\nR$ 250.000", ["Retroescavadeira Case 580L","","","Rio Verde - GO"]],
    ["Trator Valtra BM 125 2015\nPossibilidade de troca de Hilux 2014 80.000 km\nRio Verde - GO\nR$ 250.000", ["Trator Valtra BM 125 2015","2015","","Rio Verde - GO"]],
    ["👤 Case 580 Peças Goiás\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Vendo escavadeira hidráulica 2018\nValtra BM 100 2008 5.500 horas na troca\nRio Verde - GO\nR$ 250.000", ["","","","Rio Verde - GO"]],
    ["Case 580N 2012 5.000 horas entra no negócio\nEscavadeira hidráulica 2018\nRio Verde - GO\nR$ 250.000", ["","","","Rio Verde - GO"]],
    ["Vendo escavadeira hidráulica 2018\nConfira nossas outras máquinas 👇\nCase 580N 2012 5.000 horas\nRio Verde - GO\nR$ 250.000", ["","","","Rio Verde - GO"]],
    ["Vendo escavadeira hidráulica 2018\nAceito troca em:\nCase 580N 2012 5.000 horas\n\nValtra BM 100 2008 4.000 horas\nRio Verde - GO\nR$ 250.000", ["","","","Rio Verde - GO"]],
    ["TRATOR VALTRA BM 125 2018\nAceito troca, carro ano 2015 em diante\nR$ 150.000\nRio Verde - GO", ["TRATOR VALTRA BM 125 2018","2018","","Rio Verde - GO"]],
    ["TRATOR VALTRA BM 125 2018\nAceito troca, carro até 80.000 km\nR$ 150.000\nRio Verde - GO", ["TRATOR VALTRA BM 125 2018","2018","","Rio Verde - GO"]],
    ["TRATOR VALTRA BM 125 2018\nAceito troca - Hilux 2015 80.000 km\nR$ 150.000\nRio Verde - GO", ["TRATOR VALTRA BM 125 2018","2018","","Rio Verde - GO"]],
    ["TRATOR VALTRA BM 125 2018\nAceito troca - Escavadeira Cat 320D 2018 4500 h\nR$ 150.000\nRio Verde - GO", ["TRATOR VALTRA BM 125 2018","2018","","Rio Verde - GO"]],
    ["Trator Valtra BM 125 2018\nTroca de Hilux 2015 80.000 km\nR$ 150.000\nRio Verde - GO", ["Trator Valtra BM 125 2018","2018","","Rio Verde - GO"]],
    ["Trator Valtra BM 125 2018\nTroca de Case 580K 2012 5.000 horas\nR$ 150.000\nRio Verde - GO", ["Trator Valtra BM 125 2018","2018","","Rio Verde - GO"]],
    ["Vendo maquina boa\nAceito:\nCase 580K Ano 2003 Horímetro 7777\nR$ 150.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Vendo maquina boa\nTroco por:\nCase 580K Ano 2003 Horímetro 7777\nR$ 150.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Vendo maquina boa\nCase 580K 2012 na troca\nR$ 150.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Vendo maquina boa\nCase 580K 2012 como parte do pagamento\nR$ 150.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nAceito troca em:\n\nCase 580K 2012 5.000 horas\nR$ 150.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nAceito troca em:\nHilux 2015 80.000 km - SP\nR$ 150.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Vendo maquina boa\n👤 Cat 320D Peças Goiânia\nR$ 150.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
  ]) assert.deepEqual(resumo8(lerAnuncio(texto)), esperado, texto);
});

test('rodada 8: formatos comuns de anúncio continuam lendo título, ano, horas e km', () => {
  for (const [texto, esperado] of [
    ["Confira:\nEscavadeira Cat 320D 2018 4.500 h\nR$ 300.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Veja a máquina:\nEscavadeira Cat 320D 2018 4.500 h\nR$ 300.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Máquinas:\nEscavadeira Cat 320D 2018\n4.500 h\nR$ 300.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Novidade no nosso estoque: Escavadeira Cat 320D 2018 4.500 h\nR$ 300.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Acompanhe nossas ofertas: Escavadeira Cat 320D 2018 4.500 h\nR$ 300.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Vendo Escavadeira Cat 320D 2018 4.500 h na troca por trator\nR$ 300.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 4.500 h - pago a diferença\nR$ 300.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Troque seu equipamento por esta Escavadeira Cat 320D 2018 4.500 h\nR$ 300.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 com garantia - 4.500 horas\nR$ 300.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Vendo ou troco Escavadeira Cat 320D 2018 4.500 h\nR$ 300.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Vendo Escavadeira Cat 320D\nConfira os detalhes abaixo:\nAno 2018\nHorímetro 4.500 h\nRio Verde - GO\nR$ 250.000", ["Escavadeira Cat 320D","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nAno 2018\nGarantia 90 dias • 4.500 horas\nR$ 250.000\nRio Verde - GO", ["Escavadeira Cat 320D","2018","4.500 h","Rio Verde - GO"]],
    ["PÁ CARREGADEIRA VOLVO L60F\nAno 2013\nHorímetro 10500 - Pago a diferença\nR$ 303.000\nRio Verde - GO", ["PÁ CARREGADEIRA VOLVO L60F","2013","10500 h","Rio Verde - GO"]],
    ["Ford Cargo 2429 Caminhão\nAno 2012\n39.000km de estrada\nR$ 225.000\nLONDRINA - PR", ["Ford Cargo 2429","2012","39.000 km","Londrina - PR"]],
    ["Trator Valtra BM 125 2015\nMotor pegando de primeira - 4.500 horas\nRio Verde - GO\nR$ 250.000", ["Trator Valtra BM 125 2015","2015","4.500 h","Rio Verde - GO"]],
    ["Trator Valtra BM 125\nAno 2015 - 2030 horas\nRio Verde - GO\nR$ 250.000", ["Trator Valtra BM 125","2015","2030 h","Rio Verde - GO"]],
    ["Aceita cartão: Escavadeira Cat 320D 2018 4.500 horas, pneus 80%\nRio Verde - GO\nR$ 250.000", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["👤 Valtra BM 125 Peças Goiás\nTrator Valtra BM 125 2015\nHorímetro 4.500 h\nRio Verde - GO\nR$ 250.000", ["Trator Valtra BM 125 2015","2015","4.500 h","Rio Verde - GO"]],
    ["👨\u200D👩\u200D👧\u200D👦 Escavadeira Cat 320D 2018 4.500 h\nRio Verde - GO\nR$ 250.000", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Caminhão Mercedes 1620 2015 | revisão ok | 280.000 km\nR$ 150.000\nRio Verde - GO", ["Caminhão Mercedes 1620 2015","2015","280.000 km","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - garantia de motor - 4500 horas\nR$ 150.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nConfira os detalhes:\nAno 2018\nHorímetro 4500\nR$ 150.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4500 h","Rio Verde - GO"]],
    ["Vendo escavadeira\nConfira:\nEscavadeira Cat 320D 2018\nHorímetro 4500\nR$ 150.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nVeja as condições:\nHorímetro 4500\nR$ 150.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4500 h","Rio Verde - GO"]],
    ["Caminhão Mercedes 1620 2015\n280.000 km de verdade\nR$ 150.000\nRio Verde - GO", ["Caminhão Mercedes 1620 2015","2015","280.000 km","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - em estoque - 4500 horas\nR$ 150.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nEm estoque, Horímetro 4500\nR$ 150.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 4500 horas, na troca aceito Hilux\nR$ 150.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 | aceito de entrada | Horímetro 4500\nR$ 150.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4500 h","Rio Verde - GO"]],
    ["Vendo escavadeira\n👨\u200D👩\u200D👧 Escavadeira Cat 320D 2018\nHorímetro 4500\nR$ 150.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4500 h","Rio Verde - GO"]],
  ]) assert.deepEqual(resumo8(lerAnuncio(texto)), esperado, texto);
});

test('rodada 8: emoji de família (ZWJ) no começo da linha é enfeite e não trava; texto gigante é cortado', () => {
  const familia = String.fromCodePoint(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467, 0x200d, 0x1f466);
  const a = lerAnuncio(familia + ' Escavadeira Cat 320D 2018 4.500 h\nRio Verde - GO');
  assert.deepEqual(resumo8(a), ['Escavadeira Cat 320D 2018', '2018', '4.500 h', 'Rio Verde - GO']);
  const t0 = performance.now();
  lerAnuncio(familia.repeat(5000) + ' Cat 320D');
  lerAnuncio('a-'.repeat(50000));
  lerAnuncio('250 mil '.repeat(30000));
  assert.ok(performance.now() - t0 < 2500, 'linha gigante demorou demais');
});

test('rodada 8: veículo do cliente em linha de entrada ("dou de entrada", "pego Hilux") não vaza km nem ano', () => {
  for (const texto of [
    'Escavadeira Cat 320D 2018\nTenho uma Hilux 2015 80.000 km que dou de entrada\nRio Verde - GO',
    'Escavadeira Cat 320D 2018\nHilux 2015 80.000 km dou de entrada\nRio Verde - GO',
    'Escavadeira Cat 320D 2018\nPego Hilux 2015 80.000 km\nRio Verde - GO',
  ]) assert.deepEqual(resumo8(lerAnuncio(texto)), ['Escavadeira Cat 320D 2018', '2018', '', 'Rio Verde - GO'], texto);
  assert.deepEqual(resumo8(lerAnuncio('Vendo Escavadeira Cat 320D 2018 4500 h, dou de entrada e financio\nRio Verde - GO')), ['Escavadeira Cat 320D 2018', '2018', '4500 h', 'Rio Verde - GO']);
});

// Rodada 9 (ataque de três lentes sobre a rodada 8): "Vendo ou troco … por X", frase de troca com continuação, segmento depois de "Aceito |",
// "Entrada:", "Pego …", "Em estoque …" no meio ou depois do anúncio — nada disso vaza; e os formatos comuns que a rodada 8 derrubou
// (estoque com vírgula, "Veja mais fotos", "Condições: ótimas", garantia, mesma máquina escrita de outro jeito) voltam a ler tudo.
// Cada linha: [texto do anúncio, [título, ano, horas/km, cidade pública]]. Só nomes e cidades fictícios ou de lista pública.
test('rodada 9: máquina de troca, de estoque ou de pagamento não vaza (slogan com objeto, frase com continuação, segmento seguinte, lista de entrada, "pego")', () => {
  for (const [texto, esperado] of [
    ["Vendo ou troco Valtra BM 125 por caminhão Mercedes 1620\nR$ 150.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Vendo ou troco Case 580 2012 por Escavadeira Cat 320D\nR$ 150.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Vendo ou troco Cat 320D 2018 num caminhão Scania P310 2012 300.000 km\nR$ 150.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Vendo ou troco Valtra BM 125 2010 por trator Massey Ferguson 275\nR$ 150.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Vendo ou troco Cat 320D por Retroescavadeira Case 580N\nR$ 150.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Vendo ou troco pra Case 580N 2012 5.000 h\nR$ 150.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Vendo ou troco numa Cat 320D 2018\nR$ 150.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Vendo ou troco Valtra BM 125 2010 6.000 h por trator Massey Ferguson 275 2012 4.000 h\nR$ 150.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Vendo ou troco, por trator Valtra BM 125\nR$ 150.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Vendo ou troco Case 580 2012 por um trator maior tipo Valtra BM 125 2010 6.000 h\nR$ 150.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Vendo ou troco Escavadeira Cat 320D 2018 por Case 580 2012 5.000 horas\nR$ 150.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Vendo ou troco Escavadeira Cat 320D por Hilux 2015 80.000 km\nR$ 150.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Vendo ou troco Cat 320D 2018 por um Scania P310 2012 300.000 km\nR$ 150.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Vendo ou troco Escavadeira Cat 320D 2018 por trator Valtra BM 125 2010 6.000 h\nR$ 150.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 vendo ou troco Case 580 2012 5.000 h\nR$ 150.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 vendo ou troco Hilux 2015 80.000 km\nR$ 150.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Vendemos ou trocamos Escavadeira Cat 320D 2018 por Case 580 2012 5.000 h\nR$ 150.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["ESCAVADEIRA CAT 320D 2018\nHilux 2015 80.000 km na troca e pago a diferença\nR$ 150.000\nRio Verde - GO", ["ESCAVADEIRA CAT 320D 2018","2018","","Rio Verde - GO"]],
    ["ESCAVADEIRA CAT 320D 2018\nHilux 2015 80.000 km na troca (aceito proposta)\nR$ 150.000\nRio Verde - GO", ["ESCAVADEIRA CAT 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat\nAno 2018\nValtra BM 125 2010 6.000 h na troca, só chamar\nR$ 150.000\nRio Verde - GO", ["Escavadeira Cat","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat\nAno 2018\nTrator Valtra BM 125 2010 6.000 h na troca - (62) 99999-8888\nR$ 150.000\nRio Verde - GO", ["Escavadeira Cat","2018","","Rio Verde - GO"]],
    ["ESCAVADEIRA CAT 320D 2018\nAceito | Hilux 2015 80.000 km\nR$ 150.000\nRio Verde - GO", ["ESCAVADEIRA CAT 320D 2018","2018","","Rio Verde - GO"]],
    ["ESCAVADEIRA CAT 320D 2018\nAceito carro | Hilux 2015 80.000 km\nR$ 150.000\nRio Verde - GO", ["ESCAVADEIRA CAT 320D 2018","2018","","Rio Verde - GO"]],
    ["ESCAVADEIRA CAT 320D 2018\nTroca | Hilux 2015 80.000 km\nR$ 150.000\nRio Verde - GO", ["ESCAVADEIRA CAT 320D 2018","2018","","Rio Verde - GO"]],
    ["ESCAVADEIRA CAT 320D 2018\nPago a diferença | Hilux 2015 80.000 km\nR$ 150.000\nRio Verde - GO", ["ESCAVADEIRA CAT 320D 2018","2018","","Rio Verde - GO"]],
    ["ESCAVADEIRA CAT 320D 2018\nAceito Hilux 2015 • 80.000 km rodados\nR$ 150.000\nRio Verde - GO", ["ESCAVADEIRA CAT 320D 2018","2018","","Rio Verde - GO"]],
    ["ESCAVADEIRA CAT 320D 2018\nAceito carro | Trator Massey Ferguson 275 2008 7.000 h\nR$ 150.000\nRio Verde - GO", ["ESCAVADEIRA CAT 320D 2018","2018","","Rio Verde - GO"]],
    ["ESCAVADEIRA CAT 320D 2018\nAceito troca | Valtra BM 125 2010 6.000 h\nR$ 150.000\nRio Verde - GO", ["ESCAVADEIRA CAT 320D 2018","2018","","Rio Verde - GO"]],
    ["ESCAVADEIRA CAT 320D 2018\nAceito pix | Valtra BM 125 2010 6.000 h\nR$ 150.000\nRio Verde - GO", ["ESCAVADEIRA CAT 320D 2018","2018","","Rio Verde - GO"]],
    ["ESCAVADEIRA CAT 320D 2018\nAceito troca | Trator Massey Ferguson 275 2008 7.000 h\nR$ 150.000\nRio Verde - GO", ["ESCAVADEIRA CAT 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018, aceito troca, Valtra BM 125 2010 6.000 h\nR$ 150.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - aceito pix, Hilux 2015 80.000 km\nR$ 150.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Vendemos Cat 320D 2018, Hilux 2015 80.000 km como entrada\nR$ 350.000\nRio Verde - GO", ["Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Vendo Cat 320D 2018, Hilux 2015 80.000 km na troca\nR$ 350.000\nRio Verde - GO", ["Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Vendo Cat 320D 2018 e Case 580N 2012 5.000 h na troca\nR$ 350.000\nRio Verde - GO", ["Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["ESCAVADEIRA CAT 320D 2018\nPego Onix 2018 60.000 km\nR$ 150.000\nRio Verde - GO", ["ESCAVADEIRA CAT 320D 2018","2018","","Rio Verde - GO"]],
    ["ESCAVADEIRA CAT 320D 2018\nPego | Hilux 2015 80.000 km\nR$ 150.000\nRio Verde - GO", ["ESCAVADEIRA CAT 320D 2018","2018","","Rio Verde - GO"]],
    ["ESCAVADEIRA CAT 320D 2018\nEm estoque, Hilux 2015 80.000 km\nR$ 150.000\nRio Verde - GO", ["ESCAVADEIRA CAT 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nEm estoque: Retroescavadeira Case 2012 5.000 h\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["ESCAVADEIRA CAT 320D 2018\nEntrada:\nHilux 2015 80.000 km\nStrada 2018 40.000 km\nR$ 350.000\nRio Verde - GO", ["ESCAVADEIRA CAT 320D 2018","2018","","Rio Verde - GO"]],
    ["ESCAVADEIRA CAT 320D 2018\nAceito troca em:\nHilux 2015 80.000 km\nValor 120 mil\nStrada 2018 40.000 km\nR$ 350.000\nRio Verde - GO", ["ESCAVADEIRA CAT 320D 2018","2018","","Rio Verde - GO"]],
    ["Trator Valtra BM 125 4x4 2010\nR$ 150.000\n\nTrator Massey Ferguson 275 4x4 2008 7.000 h\nR$ 120.000\nRio Verde - GO", ["Trator Valtra BM 125 4x4 2010","2010","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2015\nAceito troca em Hilux 2015 | 80.000 km\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2015","2015","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2015\nAceito troca em Case 580 2012 • 5.000 h\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2015","2015","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2015 | Aceita carro na troca | Hilux 2015 | 80.000 km\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2015","2015","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2015\nR$ 350.000\nRio Verde - GO\nEm estoque: Hilux 2015 80.000 km", ["Escavadeira Cat 320D 2015","2015","","Rio Verde - GO"]],
    ["Vendo ou troco Hilux 2015 por Escavadeira Cat 320D 2012\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Vendo ou troco Strada 2018 45.000 km por trator Valtra BM 125\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Case 580 2012 5.000 h na troca + 80 mil\nEscavadeira Cat 320D\nAno 2015\nHorímetro 4.500\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D","2015","4.500 h","Rio Verde - GO"]],
    ["🚜 À venda: HYSTER H 50\nAno 2012\nR$ 120.000\nRio Verde - GO\nDou Valtra BM 125 2010 6.300 h de entrada", ["","2012","","Rio Verde - GO"]],
    ["Vendo ou troco Escavadeira Cat 320D 2018 por trator Valtra BM 125 2010 5.000 h", ["","","",""]],
    ["Vendo ou troco Escavadeira Cat 320D por caminhão Mercedes 1620 2010 300.000 km", ["","","",""]],
    ["Vendo ou troco carro Hilux 2015 80.000 km por Escavadeira Cat 320D 2018 4.500 h", ["","","",""]],
    ["Vendo ou troco Escavadeira Cat 320D\npor Valtra BM 125 2010 5.000 h", ["Escavadeira Cat 320D","","",""]],
    ["Escavadeira Cat 320D 2018 • Aceito troca em Hilux 2015 • 80.000 km", ["Escavadeira Cat 320D 2018","2018","",""]],
    ["Escavadeira Cat 320D 2018 | Troco por Strada 2016 | 60.000 km", ["Escavadeira Cat 320D 2018","2018","",""]],
    ["Escavadeira Cat 320D 2018 | Aceito troca por trator Valtra BM 125 2010 | 5.000 h", ["Escavadeira Cat 320D 2018","2018","",""]],
    ["Escavadeira Cat 320D 2018 | Aceito carro | 60.000 km", ["Escavadeira Cat 320D 2018","2018","",""]],
    ["Escavadeira Cat 320D 2018 | Aceito Hilux 2015 | Ano 2015 | 80.000 km", ["Escavadeira Cat 320D 2018","2018","",""]],
    ["Escavadeira Cat 320D\nEntrada:\nHilux 2015\n80.000 km\nR$ 250.000\nRio Verde - GO", ["Escavadeira Cat 320D","","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nDou de entrada:\nHilux 2015\n80.000 km\nR$ 250.000\nRio Verde - GO", ["Escavadeira Cat 320D","","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - pego Case 580 2012 3.000 h", ["Escavadeira Cat 320D 2018","2018","",""]],
    ["Pá carregadeira Cat 950K - Pega Case 580 2003 7.777 horas", ["Pá carregadeira Cat 950K","","",""]],
    ["Pá carregadeira Cat 950K: Pego Case 580 horímetro 7.777 Ano 2003 👇", ["Pá carregadeira Cat 950K","","",""]],
    ["Escavadeira Cat 320D 2018 | Em estoque: Case 580 2012 3.000 horas", ["Escavadeira Cat 320D 2018","2018","",""]],
    ["Escavadeira Cat 320D 2018 - nosso estoque: Case 580 2012 3.000 horas\nR$ 250.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nHilux 2015 80.000 km na troca - R$ 250.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nVendo também Strada 2003 77.777 km como entrada\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Pá carregadeira Cat 950K • Dou de entrada\nCase 580 2003 7.777 horas\nHorímetro 4.500", ["Pá carregadeira Cat 950K","","4.500 h",""]],
    ["Rio Verde - GO\nVendo também Case 580N 2012 como entrada\nEscavadeira Cat 320D 2018", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nPego Strada 2016 60.000 km\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - aceito cartão, Strada 2016 60.000 km\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018, aceito troca, Strada 2016 60.000 km\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Vendemos Cat 320D 2018, Strada 2016 60.000 km na troca e pago a diferença\nRio Verde - GO", ["Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nStrada 2016 60.000 km na troca (aceito proposta)\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 4.500 h | Strada 2016 na troca | 60.000 km\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Vendo ou troco Escavadeira Cat 320D 2018 pela Strada 2016 60.000 km\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nEntrada:\nStrada 2016 60.000 km\nHilux 2015 80.000 km\nR$ 250.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nAceito troca em:\nStrada 2016 60.000 km\nValor 50 mil\nHilux 2015 80.000 km\nR$ 250.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
  ]) assert.deepEqual(resumo8(lerAnuncio(texto)), esperado, texto);
});

test('rodada 9: formatos comuns continuam lendo título, ano, horas e km (estoque, "Veja mais fotos", "Condições:", garantia, mesma máquina grafada de outro jeito)', () => {
  for (const [texto, esperado] of [
    ["Em estoque: Escavadeira Cat 320D 2018, 4.500 horas\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["EM ESTOQUE ESCAVADEIRA CAT 320D, ANO 2018\nAno 2018\nHorímetro 4.500\nR$ 350.000\nRio Verde - GO", ["ESCAVADEIRA CAT 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Em estoque Escavadeira Cat 320D 2018 | 4.500 h | Ar condicionado\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Bom dia\nTudo bem?\nEM ESTOQUE ESCAVADEIRA CAT 320D 2018\nR$ 350.000\nRio Verde - GO", ["ESCAVADEIRA CAT 320D 2018","2018","","Rio Verde - GO"]],
    ["Bom dia\nSegue a máquina\nDisponível: Escavadeira Cat 320D 2018 4.500 h", ["Escavadeira Cat 320D 2018","2018","4.500 h",""]],
    ["Escavadeira Caterpillar 320D\nCat 320 2018 4.500 h\nR$ 350.000\nRio Verde - GO", ["Escavadeira Caterpillar 320D","","4.500 h","Rio Verde - GO"]],
    ["ESCAVADEIRA CAT 320D 2018\nGarantia: 1000 horas\nR$ 350.000\nRio Verde - GO", ["ESCAVADEIRA CAT 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D aceita troca 👇\nAno: 2018\nHorímetro: 4.500\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nCaterpillar 320 D 2015 4.500 horas\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D","","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Caterpillar 320\nCat 320D ano 2015 horímetro 4500\nR$ 350.000\nRio Verde - GO", ["Escavadeira Caterpillar 320","2015","4500 h","Rio Verde - GO"]],
    ["Escavadeira Volvo EC210\nVolvo EC 210 2013 7.400 h\nR$ 300.000\nRio Verde - GO", ["Escavadeira Volvo EC210","","7.400 h","Rio Verde - GO"]],
    ["Retroescavadeira Case 580N\nCase 580 4x4 cabinada ano 2015 4.500 horas\nR$ 250.000\nRio Verde - GO", ["Retroescavadeira Case 580N","2015","4.500 h","Rio Verde - GO"]],
    ["Atenção\nDetalhes:\nDisponível para pronta entrega: 🔥 Vende-se Pá carregadeira Volvo L120F\n• Modelo 2015\n→ 6.200h\nPreço: R$ 180.000,00\n📍 Campo Grande - MS", ["Pá carregadeira Volvo L120F","2015","6.200 h","Campo Grande - MS"]],
    ["Bom dia\nVendo\nEm estoque: Escavadeira Cat 320D 2015 4.500 h\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2015","2015","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nDisponível para visita, agende!\nAno 2015\nHorímetro 4.500\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D","2015","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nVeja mais fotos 👇\n\nAno 2015\nHorímetro 4.500\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D","2015","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nVeja mais fotos:\nhttps://exemplo.com/fotos\nAno 2015\nHorímetro 4.500\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D","2015","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2015 4.500 horas carro na troca\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2015","2015","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nCondições: ótimas, Ano 2015, 4.500 h\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D","2015","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nAceito cartão, Ano 2015, 4.500 h\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D","2015","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nTroca de vidros feita - Horímetro 4.500\nAno 2015\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D","2015","4.500 h","Rio Verde - GO"]],
    ["👨\u200D🌾 Trator Valtra BM 125 Máquinas agrícolas\nAno 2015\n3.500 h\nR$ 150.000\nRio Verde - GO", ["Trator Valtra BM 125","2015","3.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nRevisão: feita às 4.000 h\nAno 2015\n4.500 h\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D","2015","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D · 2015 · 4.500 h · Aceita carro na troca · R$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D · 2015","2015","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nVeja mais fotos 👇\nAno 2018\nHorímetro 4.500\nR$ 250.000\nRio Verde - GO", ["Escavadeira Cat 320D","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 4.500 h\nVeja mais fotos 👇\nhttps://www.olx.com.br/d/anuncio/abc-123\nR$ 250.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D em estoque 👇\nAno 2018\nHorímetro 4.500\nR$ 250.000\nRio Verde - GO", ["Escavadeira Cat 320D","2018","4.500 h","Rio Verde - GO"]],
    ["Boa tarde\nVendo\nEm estoque Escavadeira Cat 320D 2018 4.500 h\nR$ 250.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["EM ESTOQUE: Escavadeira Cat 320D 2018/2019\nHorímetro 4.500\nR$ 250.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018/2019","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Hidráulica Cat 320D\nEscavadeira Caterpillar 320 D L, ano 2018, 4500 horas, esteira nova\nR$ 250.000\nRio Verde - GO", ["Escavadeira Hidráulica Cat 320D","2018","4500 h","Rio Verde - GO"]],
    ["Trator Valtra BM 125\nValtra BM125 ano 2015, 5000 horas\nR$ 150.000\nRio Verde - GO", ["Trator Valtra BM 125","2015","5000 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nGarantia: 6 meses ou 1.000 horas\nR$ 250.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Hyundai R220LC-9 2018\nIntervalo de revisão: 250 h\n4.500 horas", ["Escavadeira Hyundai R220LC-9 2018","2018","4.500 h",""]],
    ["Escavadeira Cat 320D 2018\nTroca de óleo: 250 h\nR$ 250.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 4.500 h | Hilux 2015 na troca", ["Escavadeira Cat 320D 2018","2018","4.500 h",""]],
    ["Escavadeira Cat 320D 2018\nAceito financiamento - Horímetro 4.500\nR$ 250.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["📞 Trator Valtra BM 125 Máquinas revisadas\nAno 2015\n5.000 h", ["Trator Valtra BM 125","2015","5.000 h",""]],
    ["Escavadeira Cat 320D 2018 | Em estoque | 4.500 h\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nPega de primeira - 4.500 horas\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Vendo Escavadeira Cat 320D 2018, 4.500 horas, na troca\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Vendemos ou trocamos Escavadeira Cat 320D 2018 4.500 h\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nCondições: pix, cartão ou financiamento\nHorímetro 4.500\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - aceito pix, cartão e financiamento. Horímetro 4.500\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nEm estoque 4.500 horas\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nTroca de vidros e pintura feitas - 4.500 horas\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
  ]) assert.deepEqual(resumo8(lerAnuncio(texto)), esperado, texto);
});

test('rodada 9: "Veja mais fotos" não esconde o link; seta e dois-pontos no fim da linha não varrem o texto todo', () => {
  const a = lerAnuncio('Escavadeira Cat 320D 2018 4.500 h\nVeja mais fotos ' + String.fromCodePoint(0x1f447) + '\nhttps://www.olx.com.br/d/anuncio/abc-123\nR$ 250.000\nRio Verde - GO');
  assert.equal(a.link, 'https://www.olx.com.br/d/anuncio/abc-123');
  const t0 = performance.now();
  lerAnuncio('estoque ' + String.fromCodePoint(0x1f447).repeat(4900) + 'x');
  lerAnuncio('estoque ' + ':'.repeat(9000) + 'x');
  lerAnuncio(('Em estoque Cat 330B 2015, Case 580 2012\n').repeat(200));
  assert.ok(performance.now() - t0 < 1500, 'linha com muitas setas demorou demais');
});

// Rodada 10 (ataque de três lentes sobre a rodada 9): lista de troca com seta ("aceito como entrada 👇"), "Entrada |" e "na troca" em segmento próprio,
// "Condições:", rodapé "Também tenho:", "Em estoque:" depois da vírgula, outra máquina do mesmo anúncio com a mesma numeração, série do modelo (140K x 140H,
// 320D x 320 GC), outra marca com o mesmo número (Komatsu PC330, Hyundai R210) — nada disso vira título, ano, horas ou km da máquina à venda. Na dúvida, em branco:
// Júnior completa no ADM. Cada linha: [texto do anúncio, [título, ano, horas/km, cidade pública]]. Só nomes e cidades fictícios ou de lista pública.
test('rodada 10: máquina de troca, de estoque ou de outra série não vaza (lista com seta, "Entrada |", "na troca" em segmento, rodapé, série e marca do modelo)', () => {
  for (const [texto, esperado] of [
    ["Escavadeira Cat 320D 2018 - aceito como entrada 👇\nCase 580N 2012\n9.000 horas\nR$ 350.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - na troca 👇\nCase 580N 2012\n9.000 horas\nR$ 350.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - aceito troca 👇\nCase 580N 2012\n9.000 horas\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - aceito troca em carro 👇\nHilux 2015\n80.000 km\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nEscavadeira Hyundai R320LC 2012 9.000 horas\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 | Entrada | Hilux 2015 | 80.000 km\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 | Hilux 2015 | 80.000 km | na troca\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nCondições: Hilux 2015 80.000 km + diferença\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D","","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - dou como entrada 👇\nCase 580N 2012\n9.000 horas\nR$ 350.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 | Aceito pix. Hilux 2015 | 80.000 km\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - aceita troca 👇\nHilux 2013 77.777 km\nStrada 2011 88.888 km\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - Aceito como entrada 👇\nCase 580L 2013 7.777 h\nR$ 350.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 | Veja mais máquinas 👇\nHilux 2013 77.777 km\nStrada 2011 88.888 km\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - pego na troca 👇\nHilux 2013 77.777 km\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018. Também tenho:\nHilux 2013 77.777 km\nStrada 2011 88.888 km\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018, Em estoque:\nHilux 2013 77.777 km\nStrada 2011 88.888 km\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - confira nossas outras máquinas 👇\nAno 2013 Km 77.777\nAno 2011 Km 88.888\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Motoniveladora Cat 140K Ano 2013\nMotoniveladora Cat 140H Ano 2009 8.800 h\nR$ 250.000\nRio Verde - GO", ["Motoniveladora Cat 140K 2013","2013","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D Ano 2013\nCat 320 GC Ano 2009 8.800 h\nR$ 250.000\nRio Verde - GO", ["Escavadeira Cat 320D 2013","2013","","Rio Verde - GO"]],
    ["Escavadeira Cat 330D Ano 2013\nKomatsu PC330 Ano 2009 8.800 h\nR$ 250.000\nRio Verde - GO", ["Escavadeira Cat 330D 2013","2013","","Rio Verde - GO"]],
    ["Escavadeira Volvo EC210\nHyundai R210 Ano 2012 8.000 h\nR$ 250.000\nRio Verde - GO", ["Escavadeira Volvo EC210","","","Rio Verde - GO"]],
    ["Caminhão VW Constellation 24.280\nAno 2014\nKm 480.000\nScania P280 2009 99.999 km\nR$ 250.000\nRio Verde - GO", ["Caminhão VW Constellation 24.280","2014","480.000 km","Rio Verde - GO"]],
  ]) assert.deepEqual(resumo8(lerAnuncio(texto)), esperado, texto);
});

test('rodada 10: formatos comuns seguem lendo título, ano e horas ("pega firme", "Dou de entrada 30%", "Pego carro na troca | Financio em 60x", "Na troca avalio", "Entrada facilitada", "Em estoque.", "Caterpillar D6T")', () => {
  for (const [texto, esperado] of [
    ["Escavadeira Cat 320D 2018 | Aceito troca - Hilux 2015 80.000 km | 4.500 horas\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018, pega firme, 4.500 horas\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - Dou de entrada 30%\n4.500 horas\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 4.500 horas | Loja Silva Máquinas Case 580N\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["OPORTUNIDADE! Vendo ou troco Escavadeira Cat 320D 2018 4.500 horas\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - vendo ou troco - 4.500 horas", ["Escavadeira Cat 320D 2018","2018","4.500 h",""]],
    ["Vendo ou troco Escavadeira Cat 320D 2018 4.500 horas, por ser única dona", ["Escavadeira Cat 320D 2018","2018","4.500 h",""]],
    ["Escavadeira Cat 320D | Ano 2018 | Aceito troca | 4.500 horas\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - aceito pix, motor revisado, 4.500 horas", ["Escavadeira Cat 320D 2018","2018","4.500 h",""]],
    ["Retroescavadeira Case 580N 2016 3.200 h, na troca avalio", ["Retroescavadeira Case 580N 2016","2016","3.200 h",""]],
    ["Escavadeira Cat 320D\nEm estoque. Máquina com 4.500 horas\nAno 2018\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D","2018","4.500 h","Rio Verde - GO"]],
    ["R$ 350.000\nEm estoque: Escavadeira Cat 320D\nAno 2018 4.500 horas\nRio Verde - GO", ["Escavadeira Cat 320D","2018","4.500 h","Rio Verde - GO"]],
    ["🚜 Retroescavadeira New Holland B95B\nAno: 2018 Horímetro 7633\nEm estoque: Cat 330B 2011 3.333 h\nValor 140 mil - Anápolis - GO\nGoiás Locações Ltda", ["Retroescavadeira New Holland B95B","2018","7633 h","Anápolis - GO"]],
    ["Trator de esteira Cat D6T 2012\nCaterpillar D6T 2012 - 9.000 horas\nR$ 350.000\nRio Verde - GO", ["Trator de esteira Cat D6T 2012","2012","9.000 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018, 4.500 horas, caçamba da Cat 950H", ["Escavadeira Cat 320D 2018","2018","4.500 h",""]],
    ["Escavadeira Cat 320D\nPega em qualquer terreno | Ano 2018 | Horas 4.500", ["Escavadeira Cat 320D","2018","4.500 h",""]],
    ["Garantia: 3 meses Horímetro 4.500 h", ["","","4.500 h",""]],
    ["Pá carregadeira CAT 950H\nCat 950 H 2012 5.000 horas\nR$ 350.000\nRio Verde - GO", ["Pá carregadeira CAT 950H","","5.000 h","Rio Verde - GO"]],
    ["Vendo Retroescavadeira CAT 416E / Ano 2020 / 5.712 h / R$ 718.000 / Sorriso - MT", ["Retroescavadeira CAT 416E 2020","2020","5.712 h",""]],
    ["Escavadeira Cat 320D\nAno de fabricação: 2014\nHoras 4.500", ["Escavadeira Cat 320D","2014","4.500 h",""]],
    ["Escavadeira Hyundai R220LC-9 2019 | Pego carro na troca | Financio em 60x | Horímetro 7633\nR$ 350.000\nRio Verde - GO", ["Escavadeira Hyundai R220LC-9 2019","2019","7633 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 | Pego carro na troca | Horímetro 6.200", ["Escavadeira Cat 320D 2018","2018","6.200 h",""]],
    ["Escavadeira Cat 320D 2018 | Dou de entrada 30% | Horas: 3.800", ["Escavadeira Cat 320D 2018","2018","3.800 h",""]],
    ["Escavadeira Cat 320D 2018 • Na troca avalio • Horímetro: 7633", ["Escavadeira Cat 320D 2018","2018","7633 h",""]],
    ["Escavadeira Hyundai R220LC-9 2019 • Esteira nova • Entrada facilitada • 3.800 horas", ["Escavadeira Hyundai R220LC-9 2019","2019","3.800 h",""]],
    ["Escavadeira Cat 320D 2018 - Na troca avalio - Horas: 4.500", ["Escavadeira Cat 320D 2018","2018","",""]],
    ["Escavadeira Cat 320D 2018 / Na troca avalio / Horas: 4.500\nR$ 250.000\nGoiânia - GO", ["Escavadeira Cat 320D 2018","2018","","Goiânia - GO"]],
  ]) assert.deepEqual(resumo8(lerAnuncio(texto)), esperado, texto);
});

// Rodada 11 (terceira lente da rodada 10, "defeitos de código"): "Condições:"/"Condição:" com composição ("100 mil + Valtra BM 125"), rodapé "Vendo também:",
// "Outras ofertas", "Em estoque: Hilux … km" em segmento, "Vendo ou troco … em caminhão", "Vendo A - B na troca", marcador de troca ou de rodapé no meio do
// segmento ("- aceito troca | Hilux 2015 80.000 km", "- Temos também Case 580N | 7.777 h") — nada disso vira título, ano, horas ou km. Na dúvida, em branco.
// Cada linha: [texto do anúncio, [título, ano, horas/km, cidade pública]]. Só nomes e cidades fictícios ou de lista pública.
test('rodada 11: condições com composição, rodapé "Vendo também:", "Em estoque:" em segmento, "em caminhão", hífen e marcador no meio do segmento não vazam', () => {
  for (const [texto, esperado] of [
    ["Escavadeira hidráulica 2018\nCondições: Valtra BM 125 2010 + 100 mil\nR$ 350.000", ["","","",""]],
    ["Escavadeira Cat\nAno 2018\nCondições: 100 mil + Valtra BM 125 2010 6.000 h\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat\nAno 2018\nCondições: caminhão Mercedes 1620 2010 300.000 km + 100 mil\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat","2018","","Rio Verde - GO"]],
    ["Caminhão pipa 8.000 litros\nAno 2012\nPreço: 120 mil\nDisponíveis: Retroescavadeira Case 580N 2003 7.777 h", ["","2012","",""]],
    ["Retroescavadeira\nAno 2012\nEm estoque: Retroescavadeira Case 580N 2003 7.777 horas\nR$ 120.000\nRio Verde - GO", ["","2012","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 | Em estoque:\nRetroescavadeira Case 580N\nAno 2003\nHorímetro 7.777\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 | Confira nosso estoque:\nRetroescavadeira Case 580 2012\nAno 2012\nHorímetro 5.000\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Trator Valtra BM 125 2015 - Trabalhamos com:\nTrator Massey Ferguson 275\nHorímetro 5.000\nR$ 350.000\nRio Verde - GO", ["Trator Valtra BM 125 2015","2015","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - meu estoque:\nTrator Valtra BM 125\nHorímetro 5.000\nR$ 350.000", ["Escavadeira Cat 320D 2018","2018","",""]],
    ["Escavadeira Cat 320D 2018 | Outras ofertas 👇\nPá carregadeira Cat 950K\nHorímetro 7.000\nR$ 350.000", ["Escavadeira Cat 320D 2018","2018","",""]],
    ["Escavadeira Cat 320D 2018 - Confira nossas outras máquinas 👇\nEscavadeira Case 580 2012\nHorímetro 5.000\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Trator Valtra BM 125 2015 - Veja mais máquinas no nosso estoque 👇\nTrator Massey Ferguson 275\nAno 2008\n5.000 horas\nR$ 350.000\nRio Verde - GO", ["Trator Valtra BM 125 2015","2015","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - aceito troca 👇\nTrator Valtra BM 125\nHorímetro 5.000\nR$ 350.000", ["Escavadeira Cat 320D 2018","2018","",""]],
    ["Cat 320D 2018 | Entrada: Valtra BM 125 2003 | 7.777 h\nRio Verde - GO", ["Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Cat 320D 2018 | Entrada: Hilux 2003 | 77.777 km\nRio Verde - GO", ["Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nEscavadeira Komatsu PC320 2012 9.999 horas\nR$ 350.000", ["Escavadeira Cat 320D 2018","2018","",""]],
    ["Pá carregadeira Cat 950K 2014\nPá carregadeira Case 950 2003 7.777 horas\nR$ 450.000", ["Pá carregadeira Cat 950K 2014","2014","",""]],
    ["Escavadeira Hyundai R220LC-9 2014\nEscavadeira Case CX220B 2016 4.000 horas\nR$ 350.000", ["Escavadeira Hyundai R220LC-9 2014","2014","",""]],
    ["Trator Valtra BM 125 2015\nTrator Massey Ferguson 125 2003 7.777 h\nR$ 150.000", ["Trator Valtra BM 125 2015","2015","",""]],
    ["Escavadeira Cat\nAno 2018\nCondição: Valtra BM 125 2010 + 100 mil\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat","2018","","Rio Verde - GO"]],
    ["Vendo ou troco Trator Valtra BM 125 2015 em caminhão Mercedes 1620 ano 2010 300.000 km\nR$ 150.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Vendo Escavadeira Cat 320D 2018 - Case 580N 2003 7.777 horas na troca\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - Temos também Case 580N 2003 | 7.777 h\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nVendo também:\nRetroescavadeira Case 580N\nAno 2003\nHorímetro 7.777\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Cat 320D 2018 | Em estoque: Hilux 2003 77.777 km\nR$ 350.000\nRio Verde - GO", ["Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Cat 320D 2018 - aceito troca | Hilux 2015 80.000 km", ["Cat 320D 2018","2018","",""]],
    ["Escavadeira Cat 320D 2018 - aceito troca | Hilux 2015 80.000 km", ["Escavadeira Cat 320D 2018","2018","",""]],
    ["Escavadeira Cat 320D 2018 - aceito troca em Case 580N 2003 | 7.777 h", ["Escavadeira Cat 320D 2018","2018","",""]],
    ["Escavadeira Cat 320D 2018\nVendo também:\nHilux 2013 77.777 km\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Vendo ou troco Trator Valtra BM 125 2015 em carro Hilux 2015 80.000 km\nR$ 150.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
  ]) assert.deepEqual(resumo8(lerAnuncio(texto)), esperado, texto);
});

test('rodada 11: formatos comuns seguem lendo ("*ATENÇÃO* Vendo ou troco", "Entrada facilitada:", "Em estoque - garantia de 6 meses", "Fotos disponíveis 👇", "| Disponível para visita |")', () => {
  for (const [texto, esperado] of [
    ["Bom dia, vendo ou troco Escavadeira Cat 320D 2018 4.500 h\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Oportunidade! Vendo ou troco Escavadeira Cat 320D 2018\nHorímetro 4.500\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["*ATENÇÃO* Vendo ou troco Trator Valtra BM 125 2015\n3.200 h\nR$ 150.000\nRio Verde - GO", ["Trator Valtra BM 125 2015","2015","3.200 h","Rio Verde - GO"]],
    ["Vendo ou troco Trator Valtra BM 125 2015 3.200 h pela melhor oferta\nR$ 150.000\nRio Verde - GO", ["Trator Valtra BM 125 2015","2015","3.200 h","Rio Verde - GO"]],
    ["Vendo ou troco Escavadeira Cat 320D 2018 4.500 h, vendo por motivo de viagem\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - aceito pix, ótimo estado, 4.500 horas", ["Escavadeira Cat 320D 2018","2018","4.500 h",""]],
    ["Escavadeira Cat 320D 2018, aceito financiamento, único dono, 4.500 h", ["Escavadeira Cat 320D 2018","2018","4.500 h",""]],
    ["Escavadeira Cat 320D 2018 financio em 60x, esteira nova, 4.500 h", ["Escavadeira Cat 320D 2018","2018","4.500 h",""]],
    ["Escavadeira Cat 320D · Aceita troca · 4.500 horas", ["Escavadeira Cat 320D","","4.500 h",""]],
    ["Trator Valtra BM 125 | Troca | 4.500 h", ["Trator Valtra BM 125","","4.500 h",""]],
    ["Escavadeira Cat 320D 2018 • Aceito troca • Horímetro 4.500 • Rio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Cat 320D | Troca com Hilux | Ano 2018\nR$ 350.000\nRio Verde - GO", ["Cat 320D","2018","","Rio Verde - GO"]],
    ["Cat 320D 2018\n1) Aceito troca | Horímetro 4.500\nR$ 350.000\nRio Verde - GO", ["Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nDisponível para visita das 8h às 18h\nHorímetro 4.500\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nEm estoque - garantia de 6 meses\nHorímetro 4.500\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nEntrada facilitada:\nHorímetro 4.500\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nGarantia: 3 meses Horímetro: 4.500 h\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nRevisão geral: Horímetro 4.500 h\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Trator de esteira CAT D6T\nCat D6T 2012 - 6.500 horas\nR$ 400.000\nRio Verde - GO", ["Trator de esteira CAT D6T","","6.500 h","Rio Verde - GO"]],
    ["Trator de esteira Cat D8\nD8 Cat 2010 9.000 h\nR$ 600.000\nRio Verde - GO", ["Trator de esteira Cat D8","","9.000 h","Rio Verde - GO"]],
    ["Trator New Holland T7\nNew Holland T7 4x4 - 3.200 h\nR$ 400.000", ["Trator New Holland T7","","3.200 h",""]],
    ["Cat 320D 2018 | Aceito troca | 4.500 h | R$ 350.000\nRio Verde - GO", ["Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nFotos disponíveis 👇\nHorímetro 4.500\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Cat 320D 2018 | Disponível para visita | 4.500 h\nR$ 350.000\nRio Verde - GO", ["Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Cat 320D 2018 | 4.500 h | Disponível para visita\nR$ 350.000\nRio Verde - GO", ["Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Cat 320D 2018 | Disponível para visita das 8h às 18h | Horímetro 4.500\nR$ 350.000\nRio Verde - GO", ["Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - aceito troca em máquina menor | 4.500 h\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nEm estoque, garantia de 6 meses\nHorímetro 4.500\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 | Entrada facilitada | 4.500 h", ["Escavadeira Cat 320D 2018","2018","4.500 h",""]],
  ]) assert.deepEqual(resumo8(lerAnuncio(texto)), esperado, texto);
});

// Rodada 12 (verificação independente da rodada 11): o que a rodada 11 quebrou em formatos comuns ("aceito pix ou cartão | 4.500 h", "Condição: ótimo estado, …, à vista",
// "Revisada 4.500 h na troca", "Bom dia a todos VENDO OU TROCO", "ideal para trabalho em terreno", "Em estoque, revisada, 4.500 horas") volta a ler; e o que ainda vazava
// ("Em estoque: Strada 45.000km", "em trator Massey", "Vendo também Hilux", "Condição de pagamento:", "Entrada facilitada com seu carro:", espaço duro NBSP) sai em branco.
// Cada linha: [texto do anúncio, [título, ano, horas/km, cidade pública]]. Só nomes e cidades fictícios ou de lista pública.
test('rodada 12: rodapé com unidade colada ou vírgula de milhar, "Entrada facilitada com seu carro:", "em trator", "Vendo também", "Condição de pagamento:", NBSP e objeto da troca em segmento não vazam', () => {
  for (const [texto, esperado] of [
    ["Escavadeira Cat 320D 2018\nR$ 350.000\nRio Verde - GO\nEm estoque, Hilux SRV 80.000km", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nR$ 350.000\nRio Verde - GO\nEm estoque: Strada 45.000km", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nR$ 350.000\nRio Verde - GO\nEm estoque, Hilux 80,000 km", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nR$ 350.000\nRio Verde - GO\nEm estoque: Plantadeira Jumil 600 h", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nR$ 350.000\nRio Verde - GO\nEm estoque: Hilux 60000km", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 | Em estoque: Hilux SRV 80.000km\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nR$ 350.000\nRio Verde - GO\nEntrada facilitada com seu veículo 👇\nHilux 2015 80.000 km", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nEntrada facilitada com seu carro:\nHilux 2011 88.888 km\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["URGENTE Vendo ou troco Trator Valtra BM 125 2010 em trator Massey 4275 2008 5.555 h\nR$ 150.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Vendo ou troco Escavadeira Cat 320D 2018 em camionete Hilux 2015 80.000 km\nR$ 350.000\nRio Verde - GO", ["","","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nR$ 350.000\nRio Verde - GO\nVendo também Hilux 2015 80.000 km", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 | Vendo também Hilux 2015 | 80.000 km\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nR$ 350.000\nRio Verde - GO\nCondição de pagamento: 100 mil + Hilux 2015 80.000 km", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - aceito troca em carro | 80.000 km\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - aceito troca, financio | Hilux 2011 88.888 km\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - aceito troca | 2011 Hilux 88.888 km\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Vendo Escavadeira Cat 320D 2018 - Case 580N 2003 7.777 horas na\u00A0troca\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nR$ 350.000\nRio Verde - GO\nTemos\u00A0também Case 580N 2003 7.777 horas", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 | Entrada facilitada | Hilux 2015 | 80.000 km\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - Entrada facilitada - Hilux 2015 80.000 km\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
  ]) assert.deepEqual(resumo8(lerAnuncio(texto)), esperado, texto);
});

test('rodada 12: formatos comuns seguem lendo ("aceito pix ou cartão", "veja mais fotos", "Condição: ótimo estado", "Revisada 4.500 h na troca", "Bom dia a todos", "trabalho em terreno", "350 mil")', () => {
  for (const [texto, esperado] of [
    ["Vendo ou troco Escavadeira Cat 320D 2018, aceito troca em carro\nHorímetro 4.500\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Vendo ou troco Escavadeira Cat 320D 2018 - Horímetro 4.500 - aceito troca em máquina menor\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Vendo ou troco Escavadeira Cat 320D 2018 • Horímetro 4.500 • Aceito troca por trator Valtra\nRio Verde - GO", ["","","4.500 h","Rio Verde - GO"]],
    ["Cat 320D 2018 - aceito pix ou cartão | 4.500 h\nRio Verde - GO", ["Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 | Aceito pix ou cartão | 4.500 h\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 Vendo ou troco | Horímetro 4.500\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Cat 320D 2018 - veja mais fotos | 4.500 h\nRio Verde - GO", ["Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - veja mais fotos no site | 4.500 horas\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nCondição: ótimo estado, 4.500 horas, à vista\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Aceito pix: Escavadeira Cat 320D 2018 - 350 mil\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","","Rio Verde - GO"]],
    ["Aceito pix: ESCAVADEIRA CAT 320D 2018 por 350 mil\nRio Verde - GO", ["ESCAVADEIRA CAT 320D 2018","2018","","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 | Em estoque, revisada, 4.500 horas\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Vendo Escavadeira Cat 320D 2018 - Revisada 4.500 h na troca\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Vendo Cat 320D 2018 - Goiânia 4.500 h na troca\nR$ 350.000\nRio Verde - GO", ["Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Bom dia a todos VENDO OU TROCO Trator New Holland TL75 | Modelo 2010 | 6.900 hrs\nPreço R$ 198.000\nSinop - MT", ["Trator New Holland TL75 2010","2010","6.900 h","Sinop - MT"]],
    ["Condições: Escavadeira Cat 320D 2018, 4.321 h, 350 mil\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.321 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D\nCondição: Seminova, Ano 2018, 4.321 h - aceito pix\nRio Verde - GO", ["Escavadeira Cat 320D","2018","4.321 h","Rio Verde - GO"]],
    ["Vendo ou troco Escavadeira Cat 320D 2018, ideal para trabalho em terreno\n4.321 h\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.321 h","Rio Verde - GO"]],
    ["Condições: ótimas | Ano 2018 | 4.500 h | Valor 350 mil\nEscavadeira Cat 320D\nRio Verde - GO", ["Escavadeira Cat 320D","2018","4.500 h","Rio Verde - GO"]],
    ["Vendo ou troco Escavadeira Cat 320D, entrego em casa\nAno 2018\n4.500 horas\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - aceito cartão e pix | 4.500 horas\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - aceito troca | Revisada | 4.500 horas\nR$ 350.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Boa tarde pessoal, vendo ou troco Escavadeira Cat 320D 2018 4.500 h\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Oportunidade única! Vendo ou troco Escavadeira Cat 320D 2018 4.500 h\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018\nCondição de pagamento: à vista ou financiado\nHorímetro 4.500\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Escavadeira Cat 320D 2018 - Horas: 4.500 - Pega em qualquer terreno - Entrada facilitada", ["Escavadeira Cat 320D 2018","2018","4.500 h",""]],
    ["Pá carregadeira Volvo L120F 2014 - 5000 horas - Pega serviço - Entrada facilitada\nR$ 350.000\nSorriso - MT", ["Pá carregadeira Volvo L120F 2014","2014","5000 h","Sorriso - MT"]],
    ["Escavadeira Cat 320D 2018, 4.500 horas, Disponível para visita\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    // "Entrada facilitada" no meio da linha, com enfeite antes do dado (rodada 12g): o enfeite não é o objeto da troca
    ["Motoniveladora Cat 140K | Entrada facilitada | Oportunidade! | 2013 | Horímetro: 9.100\nR$ 180.000", ["Motoniveladora Cat 140K","","9.100 h",""]],
    ["Trator Valtra BM 125 2010 · Entrada facilitada · Boa tarde · 7633 h", ["Trator Valtra BM 125 2010","2010","7633 h",""]],
    ["Escavadeira Hyundai R220LC-9 · Ano: 2019 · Entrada facilitada · Em estoque · 5000 horas\nR$ 250.000\nSorriso - MT", ["Escavadeira Hyundai R220LC-9 2019","2019","5000 h","Sorriso - MT"]],
    ["Motoniveladora Cat 140K | Ano: 2013 | Entrada facilitada | Revisão feita às 4.000 h | Horas: 5000\nR$ 250.000\nGoiânia - GO", ["Motoniveladora Cat 140K 2013","2013","5000 h","Goiânia - GO"]],
    ["Escavadeira Cat 320D 2018 | Entrada facilitada | Vendo ou troco | 4.500 h\nR$ 250.000\nRio Verde - GO", ["Escavadeira Cat 320D 2018","2018","4.500 h","Rio Verde - GO"]],
    ["Trator de esteira Cat D6T 2012 · Entrada facilitada · Único dono · Vendo ou troco · Horímetro 3.800\nR$ 180.000", ["Trator de esteira Cat D6T 2012","2012","3.800 h",""]],
  ]) assert.deepEqual(resumo8(lerAnuncio(texto)), esperado, texto);
});
test('rodada 12: "Entrada facilitada" seguida de veículo do cliente (com ou sem enfeite, com ou sem número) não vaza km, ano nem horas', () => {
  for (const texto of [
    "Escavadeira Cat 320D 2018 | Entrada facilitada | Hilux | 80.000 km\nRio Verde - GO",
    "Escavadeira Cat 320D 2018 | Entrada facilitada | Strada | 60.000 km\nRio Verde - GO",
    "Escavadeira Cat 320D 2018 | Entrada facilitada | Hilux 2015 | 80.000 km\nRio Verde - GO",
    "Escavadeira Cat 320D 2018 | Entrada facilitada | Oportunidade! | Hilux 2015 | 80.000 km\nRio Verde - GO",
    "Escavadeira Cat 320D 2018 | Entrada facilitada | Aceito carro | Hilux | 80.000 km\nRio Verde - GO",
    "Escavadeira Cat 320D 2018 | Entrada facilitada | Vendo ou troco | Hilux | 80.000 km\nRio Verde - GO",
    "Escavadeira Cat 320D 2018 | Entrada facilitada | Vendo ou troco | Hilux 2015 | 80.000 km\nRio Verde - GO",
  ]) assert.deepEqual(resumo8(lerAnuncio(texto)), ["Escavadeira Cat 320D 2018", "2018", "", "Rio Verde - GO"], texto);
});
test('rodada 13: veículo do cliente depois de hífen, ":", "pix ou troca/carro", "Entrada facilitada,", "Condição:" ou lista não vaza km, ano nem horas', () => {
  const E = "Escavadeira Cat 320D 2018", R = "Rio Verde - GO";
  for (const [texto, esperado] of [
    [`Vendo ${E} - Hilux 80.000 km na troca\n${R}`, [E, "2018", "", R]],
    [`${E} | Aceito pix ou troca | Hilux 2015 80.000 km\n${R}`, [E, "2018", "", R]],
    [`${E} | Aceito pix ou carro | 60.000 km\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    [`${E} | Aceito carro | Ano 2015 | 80.000 km\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    [`${E} | Aceito carro | Modelo 2011 | 88.888 km\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    [`${E}\nAceito carro Hilux | Ano 2011\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    [`${E} | Entrada facilitada, 2011 Hilux 88.888 km\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    [`${E}\nCondição: Hilux 2011 88.888 km e 100 mil\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    [`${E}\nCondição: Valtra BM 100 2011 8.888 h e 100 mil\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    [`ESCAVADEIRA CAT 320D ANO 2018\nTroco por: Hilux | 88.888 km\nR$ 350.000\n${R}`, ["ESCAVADEIRA CAT 320D 2018", "2018", "", R]],
    [`${E} - Pago a diferença · Strada 2011 88.888 km - Entrada facilitada\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    [`ESCAVADEIRA CAT 320D ANO 2018\nCondição: aceito Hilux • Ano 2011 | Km 88.888\nR$ 350.000\n${R}`, ["ESCAVADEIRA CAT 320D 2018", "2018", "", R]],
    [`${E} · Aceito veículo • Ano 2011 | Km 88.888\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    ["Escavadeira Cat 320D | Entrada facilitada | Corolla | 2014 | 60.000 km | Goiânia - GO", ["Escavadeira Cat 320D", "", "", "Goiânia - GO"]],
    ["Pá carregadeira Cat 950H\nR$ 320.000\nCuiabá - MT\nEntrada facilitada com seu carro 👇\nAno 2015 Hilux 80.000 km", ["Pá carregadeira Cat 950H", "", "", "Cuiabá - MT"]],
    ["Pá carregadeira Cat 950H\nR$ 320.000\nCuiabá - MT\nEntrada facilitada com seu carro 👇\n2015 Hilux 80.000 km", ["Pá carregadeira Cat 950H", "", "", "Cuiabá - MT"]],
    ["PÁ CARREGADEIRA CAT 950H\nValor: R$ 385.000\n📍 Londrina/PR\nEntrada facilitada 👇\n- Ano 2018 Strada 60000km\n- 2014 Ranger Km 60.000", ["PÁ CARREGADEIRA CAT 950H", "", "", "Londrina - PR"]],
    [`Vendo ou troco ${E} por caminhonete | Hilux 2015 80.000 km\nR$ 350.000\n${R}`, ["", "", "", R]],
  ]) assert.deepEqual(resumo8(lerAnuncio(texto)), esperado, texto);
});
test('rodada 13: formatos comuns seguem lendo ("0800h às 1800h" não é horímetro, "Aceito troca em carro", "Apenas 12.300 horas", "Condição: Muito boa, 4.500 horas, à vista")', () => {
  const E = "Escavadeira Cat 320D 2018", R = "Rio Verde - GO";
  for (const [texto, esperado] of [
    [`${E}\nVisitas: seg a sex - 0800h às 1800h\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    [`${E} | Aceito troca em carro | 9.100 h\nSorriso - MT`, [E, "2018", "9.100 h", "Sorriso - MT"]],
    [`Escavadeira Komatsu PC200 2011 • Entrada mínima • Apenas 12.300 horas\n${R}`, ["Escavadeira Komatsu PC200 2011", "2011", "12.300 h", R]],
    [`Escavadeira Cat 320D - Entrada facilitada - Revisada - Ano 2018 - 4.500 h\nR$ 350.000\n${R}`, ["Escavadeira Cat 320D", "2018", "4.500 h", R]],
    [`${E}\nCondição: Muito boa, 4.500 horas, à vista\n${R}`, [E, "2018", "4.500 h", R]],
    ["Escavadeira Cat 320D 2012\nCondição: único dono, 4.500 horas, financio\nR$ 285.000\nGoiânia - GO", ["Escavadeira Cat 320D 2012", "2012", "4.500 h", "Goiânia - GO"]],
    ["Escavadeira Cat 320D 2012\nCondição: pouco uso, 4.500 horas, aceito pix\nR$ 285.000\nGoiânia - GO", ["Escavadeira Cat 320D 2012", "2012", "4.500 h", "Goiânia - GO"]],
    ["Escavadeira Cat 320D 2012\nCondição: funcionando perfeitamente, 4.500 horas, à vista\nR$ 285.000\nGoiânia - GO", ["Escavadeira Cat 320D 2012", "2012", "4.500 h", "Goiânia - GO"]],
    ["Escavadeira Cat 320D 2012\nCondições: toda revisada, 4.500 horas, aceito cartão\nR$ 285.000\nGoiânia - GO", ["Escavadeira Cat 320D 2012", "2012", "4.500 h", "Goiânia - GO"]],
    [`${E} | Aceito troca | Único dono | 4.500 horas\n${R}`, [E, "2018", "4.500 h", R]],
    [`${E} | Aceito pix, 80.000 km`, [E, "2018", "80.000 km", ""]],
  ]) assert.deepEqual(resumo8(lerAnuncio(texto)), esperado, texto);
});
test('rodada 13: espaços e caracteres invisíveis (tab, separador de linha, largura zero, hífen suave) não quebram a leitura', () => {
  const a = lerAnuncio("Escavadeira\u00A0Cat\t320D 2018\u2028Horímetro:\u200B 4.500\nRio Verde - GO");
  assert.deepEqual(resumo8(a), ["Escavadeira Cat 320D 2018", "2018", "4.500 h", "Rio Verde - GO"]);
  const b = lerAnuncio("Vendo ou tro\u200Bco Escavadeira Cat 320D 2018 por Hil\u00ADux 80.000 km\nRio Verde - GO");
  assert.equal(b.horas, "");
});
test('rodada 14: veículo do cliente com "S10", "60 mil km", seta, "diferença" sem artigo, "Condição: pouco uso, pago diferença…" e invisíveis no lugar do espaço não vazam', () => {
  const E = "Escavadeira Cat 320D 2018", R = "Rio Verde - GO", Z = "\u200B";
  for (const [texto, esperado] of [
    [`Escavadeira Cat 320D\nCondição: pouco uso, pago diferença em carro 2014 120.000 km\nR$ 350.000\n${R}`, ["Escavadeira Cat 320D", "", "", R]],
    [`Trator Valtra BM 125 2010\nCondição: único dono e pago diferença em Onix Ano 2009 88.888 km\nR$ 180.000,00\nSorriso - MT`, ["Trator Valtra BM 125 2010", "2010", "", "Sorriso - MT"]],
    [`Escavadeira Cat 320D\nCondição: tudo ok | pago diferença em moto 45.000 km\nR$ 180.000,00\n${R}`, ["Escavadeira Cat 320D", "", "", R]],
    [`${E}\nTroco${Z}por${Z}Hilux 2015 80.000 km\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    [`${E}\nAceito${Z}troca${Z}em${Z}Hilux 2015 80.000 km\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    [`Vendo ${E} - Hilux 80.000 km na t\u2066roca\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    [`Escavadeira Cat 320D\nAceito Hilux | Ano 2012 | 60 mil km\nR$ 350.000\n${R}`, ["Escavadeira Cat 320D", "", "", R]],
    [`Vendo Escavadeira Cat 320D 2018 - Corolla 60 mil km na troca\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    [`${E}\nEntrada facilitada com seu carro 👇\n2015 S10 80.000 km\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    [`${E}\nEntrada facilitada com seu carro 👇\n1) 2012 Polo 45.000 km\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    [`${E}\nEntrada facilitada com seu carro 👇\n- Ano 2018 S10 60000km\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    [`${E}\n4.500 h\nR$ 350.000\n${R}\nEntrada facilitada com seu carro 👇\nAno 2013 S10 98.000 km`, [E, "2018", "4.500 h", R]],
    [`${E}\nTroco por → Hilux | 88.888 km\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    [`${E}\nTroco por - Hilux | 88.888 km\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    [`${E}\nAceito troca por Hilux | 88.888 km\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    [`${E}\nAceito troca em Hilux | 88.888 km\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    [`${E} | Aceito troca em Hilux | 80.000 km\nSorriso - MT`, [E, "2018", "", "Sorriso - MT"]],
    [`${E}\nPago diferença em carro 2014 120.000 km\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    [`${E}\nPago diferença em Hilux | 88.888 km\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    [`Vendo ${E} | Troco por trator | 7.777 h`, [E, "2018", "", ""]],
  ]) assert.deepEqual(resumo8(lerAnuncio(texto)), esperado, texto);
});
test('rodada 14: "Horímetro 4.500 h - 2018", "4500h - 24 meses" e "Com 9.100 horas" seguem lendo; horário de visita (0800h às 1800h, 08:00 - 18:00, 8h às 18h) continua fora', () => {
  const E = "Escavadeira Cat 320D 2018", R = "Rio Verde - GO";
  for (const [texto, esperado] of [
    [`${E}\nHorímetro 4.500 h - 2 anos de uso\nR$ 350.000\n${R}`, [E, "2018", "4.500 h", R]],
    [`Escavadeira Cat 320D\nHorímetro 4.500 h - 2018\nR$ 350.000\n${R}`, ["Escavadeira Cat 320D", "", "4.500 h", R]],
    [`Pá carregadeira Cat 950H - 4.500 horas\nR$ 350.000\n${R}`, ["Pá carregadeira Cat 950H", "", "4.500 h", R]],
    [`${E} - 4.500 h - 350 mil\n${R}`, [E, "2018", "4.500 h", R]],
    [`Escavadeira Cat 320D - 4.500h - 2018\n${R}`, ["Escavadeira Cat 320D", "", "4.500 h", R]],
    [`Case 580N 2014 - 6.200 h - 180 mil\nSorriso/MT`, ["Case 580N 2014", "2014", "6.200 h", "Sorriso - MT"]],
    [`Trator Valtra BM 125\nHorímetro 4.500 h - 3 pneus novos\n${R}`, ["Trator Valtra BM 125", "", "4.500 h", R]],
    [`Pá Carregadeira Cat 950H 2012\n8.900 h - 12 meses de garantia\nGoiânia - GO`, ["Pá Carregadeira Cat 950H 2012", "2012", "8.900 h", "Goiânia - GO"]],
    [`${E} - 4500h - 24 meses sem juros - Rio Verde/GO`, [E, "2018", "4500 h", R]],
    [`Motoniveladora Cat 120K 2013\nTrabalhou 7.400 h a 7.500 h\nSinop - MT`, ["Motoniveladora Cat 120K 2013", "2013", "7.400 h", "Sinop - MT"]],
    [`Escavadeira Cat 320D | Aceito troca | Ano 2018 Horímetro 4.500\nR$ 350.000\n${R}`, ["Escavadeira Cat 320D", "2018", "4.500 h", R]],
    [`Escavadeira Cat 320D | Entrada facilitada | Ano 2018 Horímetro 4.500`, ["Escavadeira Cat 320D", "2018", "4.500 h", ""]],
    [`Escavadeira Cat 320D, aceito pix - 2018 Revisada - 4.500 h\n${R}`, ["Escavadeira Cat 320D", "", "4.500 h", R]],
    [`Motoniveladora Cat 140K 2013 | Aceito pix ou troca | Com 9.100 horas\nR$ 180.000,00\nLondrina/PR`, ["Motoniveladora Cat 140K 2013", "2013", "9.100 h", "Londrina - PR"]],
    [`${E} | Aceito troca em carro | Apenas 4.500 horas\n${R}`, [E, "2018", "4.500 h", R]],
    [`${E}\nCondição: ótimo estado, 4.500 horas, aceito troca\n${R}`, [E, "2018", "4.500 h", R]],
    [`${E}\nVisitas: seg a sex - 0800h às 1800h\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    [`${E}\nHorário de atendimento: 8h às 18h\nHorímetro 4.500\n${R}`, [E, "2018", "4.500 h", R]],
    [`${E}\nVisitas 08:00 - 18:00 | 4.500 h\n${R}`, [E, "2018", "4.500 h", R]],
    [`${E}\nAtendimento das 07h às 17h30\n4.500 h\n${R}`, [E, "2018", "4.500 h", R]],
  ]) assert.deepEqual(resumo8(lerAnuncio(texto)), esperado, texto);
});
test('rodada 15: máquina de troca com marca ("Valtra BM 100", "Case 580"), "pago diferença em …", "Nova Saveiro", "HR-V", "T-Cross" não vazam horas, ano nem km', () => {
  const E = "ESCAVADEIRA CAT 320D", R = "Rio Verde - GO", B = [E, "", "", R], B18 = [E + " 2018", "2018", "", R];
  for (const [texto, esperado] of [
    [`${E}, Pago diferença em Valtra BM 100 | 7.777 h\nR$ 350.000\n${R}`, B],
    [`${E} | Condição: muito boa + pagamos diferença Valtra BM 100 | 7.777 h\nR$ 350.000\n${R}`, B],
    [`${E} | Aceito troca em Valtra BM 100 | Com 9.100 horas\nR$ 350.000\n${R}`, B],
    [`${E} | Troco por John Deere 6110J | cerca de 7.500 horas\nR$ 350.000\n${R}`, B],
    [`${E}\nR$ 350.000\n${R}\nAceito troca pela Case 580 | mais de 8.000 horas`, B],
    [`${E} | Troco por Case 580 | 8.100 h\nR$ 350.000\n${R}`, B],
    [`${E} | Troco por New Holland TL75 | 6.100 h\nR$ 350.000\n${R}`, B],
    [`${E}\nEntrada facilitada com seu carro 👇\n2015 Nova Saveiro 60.000 km\nR$ 350.000\n${R}`, B],
    [`${E}\nEntrada facilitada com seu carro:\n2016 Novo Gol\n100 mil km\nR$ 350.000\n${R}`, B],
    [`${E}\nAceito pix, 2015 Nova Saveiro 60.000 km\nR$ 350.000\n${R}`, B],
    [`${E}\nEntrada facilitada com seu carro 👇\n2013 HR-V 70.000 km\nR$ 350.000\n${R}`, B],
    [`${E}\nEntrada facilitada com seu carro 👇\n2015 T-Cross 40.000 km\nR$ 350.000\n${R}`, B],
    [`${E} - Pago diferença em Onix | 80.000 km\nR$ 350.000\n${R}`, B],
    [`ESCAVADEIRA CAT 320D 2018\nÓtimo estado, pago diferença em Mercedes 1620 2012 | 350.000 km\nR$ 350.000\n${R}`, B18],
    [`ESCAVADEIRA CAT 320D 2018\nPouco uso, pago diferença em Fiat 500 2021 | 56400 km\nR$ 350.000\n${R}`, B18],
    [`ESCAVADEIRA CAT 320D 2018\nÓtimo estado, pago diferença em Hilux 2015 | 80.000 km\nR$ 350.000\n${R}`, B18],
    [`ESCAVADEIRA CAT 320D 2018\nAceito troca | 2015 Nova Saveiro | 70.000 km\nR$ 350.000\n${R}`, B18],
    [`ESCAVADEIRA CAT 320D 2018\nAceito troca | 2015 HR-V | 70.000 km\nR$ 350.000\n${R}`, B18],
    [`ESCAVADEIRA CAT 320D 2018\n4.500 horas\nTroco por trator | Horímetro 7.777\nR$ 350.000\n${R}`, [E + " 2018", "2018", "4.500 h", R]],
    [`ESCAVADEIRA CAT 320D 2018\nAceito troca: trator | 9.277 h\nR$ 350.000\n${R}`, B18],
    [`Trator Valtra BM 125 | Ano 2018 | Aceito troca + Trator • Apenas 7.777 horas\nR$ 350.000\n${R}`, ["Trator Valtra BM 125 2018", "2018", "", R]],
  ]) assert.deepEqual(resumo8(lerAnuncio(texto)), esperado, texto);
});
test('rodada 15: "Atendimento: 0800h - 1800h", "0800hrs às 1800hrs", "Condição: usada, 4.500 h, aceito carro", "Revisão 2024", "Pago diferença | Ano 2018 | Horímetro", "troca com volta" e invisível no meio da palavra seguem lendo', () => {
  const E = "ESCAVADEIRA CAT 320D", R = "Rio Verde - GO", Z = String.fromCharCode(0x200B), H = String.fromCharCode(0xAD);
  for (const [texto, esperado] of [
    [`${E}\nAno 2018\nAtendimento: 0800h - 1800h\nR$ 350.000\n${R}`, [E, "2018", "", R]],
    [`${E}\nAtendimento: 0800h - 1800h\nAno 2018\n4.500 h\nR$ 350.000\n${R}`, [E, "2018", "4.500 h", R]],
    [`• Vendo Retroescavadeira Case 580N\n⭐ Atendimento de 0800h - 1800h\n👉 Ano 2018\n🔹 4.500 horas\nR$ 480.000\n✔️ Goiânia - GO`, ["Retroescavadeira Case 580N", "2018", "4.500 h", "Goiânia - GO"]],
    [`${E}\nVisitas: seg a sex - 0800hrs às 1800hrs\nR$ 350.000\n${R}`, [E, "", "", R]],
    [`${E}\nAtendimento: seg a sex - 0800hs às 1800hs\nR$ 350.000\n${R}`, [E, "", "", R]],
    [`Trator Valtra BM 125 2015 - recebo carro | 4.500 h\nR$ 150.000\n${R}`, ["Trator Valtra BM 125 2015", "2015", "4.500 h", R]],
    [`Escavadeira Cat 320D 2018 - aceito troca em caminhão | 4.500 h\nR$ 350.000\n${R}`, ["Escavadeira Cat 320D 2018", "2018", "4.500 h", R]],
    [`Escavadeira Cat 320D\nCondição: usada, Ano 2018, 4.500 h, aceito carro\nR$ 350.000\n${R}`, ["Escavadeira Cat 320D", "2018", "4.500 h", R]],
    [`Escavadeira Cat 320D\nCondição: ótimo estado, 4.500 horas, aceito troca em carro\nR$ 350.000\n${R}`, ["Escavadeira Cat 320D", "", "4.500 h", R]],
    [`Escavadeira Cat 320D\nCondição: Ótimo estado, Revisão 2024, 4.500 horas, aceito pix\nR$ 350.000\n${R}`, ["Escavadeira Cat 320D", "", "4.500 h", R]],
    [`Escavadeira Cat 320D | Pago diferença | Ano 2018 | Horímetro 4.500 h\nR$ 350.000\n${R}`, ["Escavadeira Cat 320D", "2018", "4.500 h", R]],
    [`ESCAVADEIRA CAT 320D 2018\nCondição: seminova, 4.500 horas, aceito troca em Hilux 2015\nR$ 350.000\n${R}`, [E + " 2018", "2018", "4.500 h", R]],
    [`ESCAVADEIRA CAT 320D 2018\nCondição: seminova, 4.500 horas, pago diferença em Hilux 2015\nR$ 350.000\n${R}`, [E + " 2018", "2018", "4.500 h", R]],
    [`ESCAVADEIRA CAT 320D 2018\nAceito troca | cerca de 4.500 h\nR$ 350.000\n${R}`, [E + " 2018", "2018", "4.500 h", R]],
    [`ESCAVADEIRA CAT 320D 2018\nAceito troca | mais de 4.500 horas\nR$ 350.000\n${R}`, [E + " 2018", "2018", "4.500 h", R]],
    [`Escavadeira Cat 320D | Aceito troca com volta | 2018 | 4.500 h\nR$ 350.000\n${R}`, ["Escavadeira Cat 320D", "", "4.500 h", R]],
    [`Escava${H}deira Cat 320D 2018\nHorímetro 4.500 h\nR$ 350.000\n${R}`, ["Escavadeira Cat 320D 2018", "2018", "4.500 h", R]],
    [`Escavadeira Cat 320${Z}D 2018\nHorímetro 4.500 h\nValor: 350 mil\n${R}`, ["Escavadeira Cat 320D 2018", "2018", "4.500 h", R]],
  ]) assert.deepEqual(resumo8(lerAnuncio(texto)), esperado, texto);
});

test('rodada 16: objeto de troca com nome próprio, "pago diferença", veículo do cliente e "Entrada facilitada com seu carro" não vazam ano, horas nem km', () => {
  const H = "ESCAVADEIRA HYUNDAI R220LC-9S", R = "Rio Verde - GO", P = "R$ 380.000";
  const m = (meio, titulo = H) => `${titulo}\n${meio}\n${P}\n${R}`;
  // fim da etiqueta de troca: o que vem depois (horas, ano, km) é da máquina/veículo oferecido, não da que está à venda
  for (const meio of [
    "Pagamos a diferença em Volvo L60 | 7.777 h", "Pago diferença em Bell 20D | Horímetro 6.200", "Pago a diferença em Ford 6600 • 9.000 h",
    "Pago diferença Hilux | Ano 2015 | 80.000 km", "Pagamos diferença Strada | 80.000 km", "Pago a diferença Saveiro • Km 80.000", "Pago diferença caminhão | 250.000 km", "Pago diferença - Hilux | 80.000 km", "Pago diferença: Hilux | 80.000 km",
    "Aceito troca em 2 Strada | 80.000 km", "Aceito troca em 1 caminhão | 250.000 km", "Aceito troca por 2 Hilux | Ano 2015 | 80.000 km", "Aceito troca por 4x4 | 80.000 km", "Pego troca em 2 Hilux | 80.000 km",
    "Troco por pulverizador | Horímetro 3.200", "Aceito troca em gerador | 7.777 h", "Aceito troca em compressor | 5.000 h", "Aceito troca em carregadeira | Horímetro 7.777", "Troco por mini carregadeira | 7.777 h", "Aceito troca em patrol | Horímetro 7.777",
    "Aceito como entrada Hilux 2015 | 80.000 km", "Aceito como parte do pagamento Hilux 2015 | 80.000 km", "Aceito de entrada Hilux 2015 | Km 80.000", "Recebo como entrada Hilux 2015 | 80.000 km", "Aceito como entrada trator Valtra BM 100 | 7.777 h",
    "Troco por Bell 20D | 5.000 h", "Troco por LiuGong | 4.000 h", "Troco por Terex | 3.900 h", "Troco por Ford 4600 | 6.000 h", "Troco por Volvo L60 | 7.777 h", "Aceito troca em MF 275 | Horímetro 6.500", "Aceito troca em Kobelco | 8.000 h", "Aceito troca em 416E | 5.000 h",
    "Troco: Volvo L60 | mais de 7.000 h", "Aceito troca Bell 20D | cerca de 7.777 h",
    "Pego carro na troca | 80.000 km", "Aceito Hilux na troca | 80.000 km", "Aceito carro como entrada | 80.000 km", "Pego carro na troca | Ano 2015 | 80.000 km",
    "Pago diferença | Ano 2015 | Km 80.000", "Pago diferença | 2012 S-10 | 80.000 km",
  ]) assert.deepEqual(resumo8(lerAnuncio(m(meio))), [H, "", "", R], meio);
  // linha de "Condição:" com estado: o pagamento com objeto sai, o dado da máquina antes dele fica
  for (const x of ["Condição: seminova, 4.500 h, entrada com Hilux Ano 2015", "Condição: ótimo estado, 4.500 h, pix ou carro Hilux ano 2015", "Condição: ótimo estado, 4.500 h, à vista ou carro Hilux ano 2015", "Condição: ótimo estado, 4.500 h, cartão ou Hilux Ano 2015", "Condição: ótimo estado, 4.500 h, carro na entrada: Hilux ano 2015", "Condição: ótimo estado, 4.500 h, diferença em Hilux Ano 2015"]) assert.deepEqual(resumo8(lerAnuncio(`Escavadeira Cat 320D\n${x}\nR$ 350.000\n${R}`)), ["Escavadeira Cat 320D", "", "4.500 h", R], x);
  // lista de veículos do cliente depois de "Entrada facilitada com seu carro 👇" (S-10, Nova S10, Novo HB20, HR-V, numeração "1-", ano/ano, 15/16)
  for (const v of ["2013 S-10 150.000 km", "2015 Nova S10 80.000 km", "HR-V 2013 60.000 km", "1- Hilux 2015 80.000 km", "1 - Hilux 2015 80.000 km", "01 - Hilux 2015 80.000 km", "2015/2016 - Hilux 80.000 km", "15/16 Onix 60.000 km", "2014 Novo Ka 60.000 km", "2016 Novo HB20 60.000 km", "2012 F-250 150.000 km", "2015 - Hilux - 80.000 km"]) assert.deepEqual(resumo8(lerAnuncio(`Escavadeira Cat 320D 2018\nEntrada facilitada com seu carro 👇\n${v}\nR$ 350.000\n${R}`)), ["Escavadeira Cat 320D 2018", "2018", "", R], v);
  assert.deepEqual(resumo8(lerAnuncio(`Escavadeira Cat 320D 2018 | Entrada facilitada com seu carro | 2009 Gol 80.000 km | R$ 350.000\n${R}`)), ["Escavadeira Cat 320D 2018", "2018", "", R]);
  assert.deepEqual(resumo8(lerAnuncio(`Escavadeira Cat 320D 2018 | Entrada facilitada com seu carro | 4.500 h | R$ 350.000\n${R}`)), ["Escavadeira Cat 320D 2018", "2018", "4.500 h", R]); // horas de verdade depois da etiqueta continuam valendo
});

test('rodada 16: "VENDA OU TROCA - Escavadeira…", "Aceito troca! Escavadeira…", "Condição: …motor Honda…", "Atendimento: 8h - 18h Horímetro" e hífen suave seguem lendo', () => {
  const R = "Rio Verde - GO", E = "ESCAVADEIRA CAT 320D", H = String.fromCharCode(0xAD);
  for (const [texto, esperado] of [
    [`VENDA OU TROCA - Escavadeira Cat 320D | Horímetro 4.500\nR$ 350.000\n${R}`, ["", "", "4.500 h", R]], // título em branco (linha que começa pelo slogan), mas as horas leem
    [`Vendo/troco Escavadeira Cat 320D | 4.500 h\nR$ 350.000\n${R}`, ["", "", "4.500 h", R]],
    [`Troco ou vendo Escavadeira Cat 320D | Ano 2018 | 4.500 h\nR$ 350.000\n${R}`, ["", "2018", "4.500 h", R]],
    [`Troca ou venda: Escavadeira Cat 320D | Ano 2018 | 4.500 h\nR$ 350.000\n${R}`, ["", "2018", "4.500 h", R]],
    [`Vendo Escavadeira Cat 320D 2018\nVendo ou troco por Valtra BM 100 2007 | 9.300 h\nR$ 350.000\n${R}`, ["Escavadeira Cat 320D 2018", "2018", "", R]], // slogan COM objeto continua bloqueando
    [`${E} 2018\nAceito troca em carreta | 4.500 h\nR$ 350.000\n${R}`, [E + " 2018", "2018", "4.500 h", R]],
    [`${E} 2018 | aceito carreta na troca | 4.500 h\nR$ 350.000\n${R}`, [E + " 2018", "2018", "4.500 h", R]],
    [`TRATOR VALTRA BM 125 4x4\nCondição: seminova, motor Honda, 4.500 h\nPreço R$ 150.000\nSorriso - MT`, ["TRATOR VALTRA BM 125 4x4", "", "4.500 h", "Sorriso - MT"]],
    [`Empilhadeira Hyster H80\nCondição: ótimo estado, motor Toyota, Ano 2018, 4.500 h\nR$ 90.000\nGoiânia - GO`, ["Empilhadeira Hyster H80", "2018", "4.500 h", "Goiânia - GO"]],
    [`Escavadeira Cat 320D\nCondição: Seminova, Revisão Geral 2024, 4.500 h\nR$ 350.000\n${R}`, ["Escavadeira Cat 320D", "", "4.500 h", R]],
    [`${E} 2018\nCondição: ótimo estado, Manutenção 2024 em dia, 4.500 h\nR$ 350.000\n${R}`, [E + " 2018", "2018", "4.500 h", R]],
    [`${E} 2018\nCondição: seminova, Motor 2022 novo, 4.500 horas\nR$ 350.000\n${R}`, [E + " 2018", "2018", "4.500 h", R]],
    [`${E} 2018\nCondição: ótima, sempre usada em fazenda de gado, 4.500 horas\nR$ 350.000\n${R}`, [E + " 2018", "2018", "4.500 h", R]],
    [`Escavadeira Cat 320D\nCondição: usada - Horímetro 4.500 - troco em Hilux 2015\nR$ 350.000\n${R}`, ["Escavadeira Cat 320D", "", "4.500 h", R]],
    [`Escavadeira Cat 320D\nCondição: seminova, Ano 2018, troco em Hilux 2015 80.000 km\nR$ 350.000\n${R}`, ["Escavadeira Cat 320D", "2018", "", R]],
    [`Escavadeira Cat 320D\nCondição: ótimo estado, Horímetro 4.500, aceito troca em Hilux 2015\nR$ 350.000\n${R}`, ["Escavadeira Cat 320D", "", "4.500 h", R]],
    [`Escavadeira Cat 320D\nAtendimento: 8h - 18h Horímetro 4.500\nR$ 350.000\n${R}`, ["Escavadeira Cat 320D", "", "4.500 h", R]],
    [`Escavadeira Cat 320D 2018. Atendimento 8h - 18h. Máquina com 4.500 horas, ótimo estado.\n${R}`, ["Escavadeira Cat 320D 2018", "2018", "4.500 h", R]],
    [`Escavadeira Cat 320D 2018. Horário de atendimento: 08:00 - 18:00. Horímetro: 4.500 h.\n${R}`, ["Escavadeira Cat 320D 2018", "2018", "4.500 h", R]],
    [`${E}\nAtendimento:0800h - 1800h\nR$ 350.000\n${R}`, [E, "", "", R]],
    [`${E} 2018\nSeg a Sex 0800h/1800h\n${R}`, [E + " 2018", "2018", "", R]],
    [`${E} 2018\n0800h até as 1800h\n${R}`, [E + " 2018", "2018", "", R]],
    [`${E} 2018\n0800h e 1400h\n${R}`, [E + " 2018", "2018", "", R]],
    [`${E} 2018\n0800h às 1800\n${R}`, [E + " 2018", "2018", "", R]],
    [`${E}\nHorímetro 1500 h - 2018\nR$ 350.000\n${R}`, [E, "", "1500 h", R]], // 1500 h - 2018 é horímetro, não faixa de relógio
    [`ESCAVADEIRA C${H}AT 320D 2018\nHorímetro 4.500 h\nR$ 350.000\n${R}`, [E + " 2018", "2018", "4.500 h", R]], // hífen suave só existe dentro de palavra
    [`${E}\nAno 2018\nHorí${H}metro: 4.500\nR$ 350.000\n${R}`, [E, "2018", "4.500 h", R]],
  ]) assert.deepEqual(resumo8(lerAnuncio(texto)), esperado, texto);
});

test('rodada 16: invisível no lugar do espaço ("ou\\u200Btroco", "Veja\\u200Bmais", "Falar\\u200Bcom") deixa título e cidade em branco em vez de vazar a máquina de troca ou a cidade do vendedor', () => {
  const Z = String.fromCharCode(0x200B), R = "Rio Verde - GO";
  assert.equal(lerAnuncio(`Vendo Escavadeira Cat\nAno 2018\nHorímetro 4.500 h\nVendo ou${Z}troco por Valtra BM 100 2007 | 9.300 h\nR$ 350.000\n${R}`).titulo, "");
  assert.equal(lerAnuncio(`Vendo Trator Valtra\nAno 2018\n4.500 h\nVeja${Z}mais: Case 580N 2012 | 3.000 h\n${R}\nR$ 350.000`).titulo, "");
  assert.equal(lerAnuncio(`Trator${Z}New Holland T7 205\nAno 2017\nHorímetro: 2.900\nVeja mais:\nCase 580N 2012 | 3.000 h\n${R}\nR$ 520.000`).titulo, "");
  assert.equal(lerAnuncio(`ESCAVADEIRA CAT 320D 2018\nHorímetro 4.500 h\nR$ 350.000\nFalar${Z}com Marcos - Goiânia - GO`).cidadePublica, "");
  // sem leitura divergente, o anúncio com invisível inofensivo continua lendo tudo
  assert.deepEqual(resumo8(lerAnuncio(`ESCAVADEIRA CAT 320D 2018${Z}\nHorímetro 4.500 h\nR$ 350.000\n${R}`)), ["ESCAVADEIRA CAT 320D 2018", "2018", "4.500 h", R]);
});

test('rodada 17: nova frase com outro marcador, slogan com preposição, "Dou X de entrada", "Aceito X na troca", "Pego trator" e "Condição:" com carro antes do pagamento não vazam', () => {
  const R = "Rio Verde - GO", H = "ESCAVADEIRA CAT 320D";
  const m = (meio) => `${H}\n${meio}\n${R}`;
  // horas, ano e km do que o cliente entrega ficam de fora
  for (const meio of [
    "Financio! Aceito troca em trator | 7.777 h", "Aceito troca! Troco por trator | 7.777 h", "Troco ou vendo por trator | 7.777 h", "Vendo ou troco p/ trator | 7.777 h", "Vendo ou troco, por trator | 7.777 h",
    "Vendo ou troco por trator | 7.777 h", "Troco/vendo por Valtra BM 100 | 9.300 h", "Vendo - troco pela Case 580 | 8.100 h",
    "Dou Hilux de entrada | 80.000 km", "Dou carro de entrada | 80.000 km", "Dou trator Valtra de entrada | 7.777 h", "Dou Volvo L60 de entrada | 7.777 h", "Dou Kobelco de entrada | Horímetro 7.777",
    "Cat 320D 2018, aceito como entrada Hilux 2015 | 80.000 km", "Cat 320D 2018, aceito como entrada Hilux | 80.000 km",
    "Aceito Corolla na troca | 80.000 km", "Aceito Volvo na troca | 7.777 h", "Aceito troca Volvo | 7.777 h", "Aceito Kobelco na troca | Horímetro 7.777",
    "Pego trator Valtra | 7.777 h", "Aceito troca, pago diferença Kobelco | 4.500 h", "Aceito troca, pago diferença Kobelco | Horímetro 4.500", "Pego trator | 7.777 h", "Pego escavadeira na troca | 7.777 h",
    "Condição: seminova, parte do pagamento: carro 2014 120.000 km", "Condição: seminova, parte do pagamento: Toro 60.000 km", "Condição: seminova, dou carro 2014 120.000 km", "Condição: seminova, Strada 60.000 km, aceito pix", "Condição: seminova, carro 2014 120.000 km, aceito pix",
  ]) assert.deepEqual(resumo8(lerAnuncio(m(meio))), [H, "", "", R], meio);
  assert.deepEqual(resumo8(lerAnuncio(m("Condição: único dono, Ano 2018, interesse em carro 2014 120.000 km"))), [H, "2018", "", R]);
  assert.deepEqual(resumo8(lerAnuncio(m("Condição: seminova, 4.500 h, parte do pagamento: Hilux, Ano 2015, 60.000 km"))), [H, "", "4.500 h", R]);
  // lista numerada do cliente com emoji, #1, [1], 1/
  for (const lista of ["1\u{FE0F}\u{20E3} Hilux 2015 80.000 km\n2\u{FE0F}\u{20E3} Gol 2012 90.000 km", "1\u{FE0F}\u{20E3} Hilux 2015 80.000 km", "#1 Hilux 2015 80.000 km", "[1] Hilux 2015 80.000 km", "1/ Hilux 2015 80.000 km"]) assert.deepEqual(resumo8(lerAnuncio(`${H}\nEntrada facilitada com seu carro 👇\n${lista}\n${R}`)), [H, "", "", R], lista);
  // descrição numerada da máquina não é veículo
  assert.deepEqual(resumo8(lerAnuncio(`${H} 2018 - em estoque 👇\n1) Esteira nova\n2) Horímetro 4.500\nR$ 350.000\n${R}`)), [H + " 2018", "2018", "4.500 h", R]);
  assert.deepEqual(resumo8(lerAnuncio(`Escavadeira Cat 320D | Entrada facilitada | 6 - Garantia de 12 meses | 4.500 h\n${R}`)), ["Escavadeira Cat 320D", "", "4.500 h", R]);
});

test('rodada 17: objeto de troca genérico (carro, moto, valor, "carro 4 portas", "Honda CG 160", imóvel…) não apaga as horas; máquina e nome desconhecido ainda apagam', () => {
  const OBJETOS = ["carro", "moto", "carro ou moto", "carro até 100 mil", "carro até R$ 100.000", "carro de até 50 mil", "carro de até 50k", "veículo de menor valor", "veículo até 80 mil", "caminhonete", "caminhonete diesel", "caminhonete S10", "caminhonete 4x4", "carro 4 portas", "carro 2 portas", "carro popular", "carro de passeio", "carro zero km", "carro 0km", "carro quitado", "carro financiado", "carro Gol", "Corolla", "Gol ou Palio", "Fiat Uno", "Honda CG 160", "moto Honda CG 160", "moto 300cc", "moto 150", "Hilux", "S10", "Strada", "caminhão toco", "caminhão baú", "caminhão truck", "caminhão 3/4", "carreta", "carreta 3 eixos", "reboque", "imóvel", "imóvel urbano", "imóvel rural", "terreno", "apartamento", "casa", "gado", "bois", "carro ou caminhonete", "carro, moto ou caminhão", "carro ou moto até 30 mil", "outra máquina de maior valor", "máquina menor", "equipamentos", "veículos", "pick-up", "caminhão ou carreta", "caminhonete até 150 mil", "carro de maior valor", "carro de menor valor", "carro ou imóvel", "carro mais novo", "veículo seminovo", "moto de 150 cilindradas", "carro automático", "carro flex", "carro com até 5 anos", "carro até 10 anos de uso", "carro e moto", "lote", "terreno urbano", "fazenda", "chácara", "sítio", "moto Yamaha", "carro Toyota", "Honda Civic", "VW Gol", "Chevrolet Onix", "carro Chevrolet", "caminhonete Ford Ranger", "imóvel no valor de 200 mil", "carro no valor de 100 mil"];
  const VALORES = ["100 mil", "R$ 200.000", "150 mil", "30%", "50 mil", "R$ 50.000", "dinheiro", "pix", "cartão", "se precisar", "o restante no pix", "a combinar", "conforme avaliação", "a diferença no pix"];
  const MAQUINAS = ["máquina pesada", "máquinas pesadas", "máquinas agrícolas", "equipamento pesado", "equipamento agrícola", "combine", "Ford 6.600", "Montana 2500", "950H", "580K", "uma 140K", "pá", "MF", "pago diferença Kobelco", "trator", "trator Valtra", "Valtra BM 100", "Volvo L60", "Bell 20D", "Liugong 835", "Kobelco", "Case 580", "Massey 275", "escavadeira", "retro", "pá carregadeira", "Cat 416", "Ford 6600", "Fiatallis FR10", "John Deere 5078", "New Holland TL75", "empilhadeira", "colheitadeira", "gerador", "rolo compactador", "Komatsu D65", "Hyundai R220", "Terex TR60", "Dynapac CA25", "Mahindra 6000", "Yanmar", "SDLG L956", "Sany SY215", "Doosan DX225", "Randon RK406", "Agrale 5075", "Stara Imperador", "Jacto Uniport", "JCB 3C", "motoniveladora", "Volvo", "Liugong", "Kobelco SK200", "Mercedes 1620", "Scania R440", "Terex", "Bell", "trator 4x4"];
  const MARCADORES = ["Aceito troca em {o}", "Aceito troca por {o}", "Troco por {o}", "Aceito como entrada {o}", "Pago diferença em {o}"];
  const horas = (linha, dado) => lerAnuncio(`ESCAVADEIRA CAT 320D\n${linha} | ${dado}\nRio Verde - GO`).horas;
  const perdas = [], vazamentos = [];
  for (const mk of MARCADORES) for (const dado of ["Horímetro 4.500", "4.500 h"]) {
    for (const o of OBJETOS) if (horas(mk.replace("{o}", o), dado) !== "4.500 h") perdas.push(mk.replace("{o}", o) + " | " + dado);
    if (!mk.startsWith("Aceito como") && !mk.startsWith("Pago")) for (const o of VALORES) if (horas(mk.replace("{o}", o), dado) !== "4.500 h") perdas.push(mk.replace("{o}", o) + " | " + dado);
    for (const o of MAQUINAS) if (horas(mk.replace("{o}", o), dado) !== "") vazamentos.push(mk.replace("{o}", o) + " | " + dado);
  }
  assert.deepEqual(perdas, []);
  assert.deepEqual(vazamentos, []);
  // etiqueta completa com texto livre ("sob avaliação", "(consulte)", "pagando a diferença") também não apaga
  for (const f of ["Aceito troca sob avaliação", "Aceito troca (consulte)", "Aceito troca - veja detalhes", "Aceito troca de acordo com a avaliação", "Aceito troca interessados chamar", "Aceito troca pagando a diferença", "Aceito troca facilitada", "Aceito troca e financio", "Pago diferença se precisar", "Aceito troca em carro, financio"]) assert.equal(horas(f, "4.500 h"), "4.500 h", f);
});

test('rodada 17: "Condição:" com forma de pagamento encadeada, mês e ano, "aceito carro • Ano", Atendimento no mesmo trecho e "pega serviço" seguem lendo', () => {
  const R = "Rio Verde - GO", E = "ESCAVADEIRA CAT 320D";
  for (const [texto, esperado] of [
    [`${E}\nCondição: seminova, aceito pix ou financiamento, 4.500 h\n${R}`, [E, "", "4.500 h", R]],
    [`${E}\nCondição: seminova, aceito pix ou cartão, Ano 2018, 4.500 h\n${R}`, [E, "2018", "4.500 h", R]],
    [`${E}\nCondição: seminova, aceito pix, revisada em Janeiro 2024, 4.500 h\n${R}`, [E, "", "4.500 h", R]],
    [`${E}\nCondição: seminova, aceito pix, Pneus Michelin 2024, 4.500 h\n${R}`, [E, "", "4.500 h", R]],
    [`ESCAVADEIRA HYUNDAI R220LC-9S\nCondição: nova • com 2.300 horas • aceito carro • Ano 2005\nR$ 380.000\n${R}`, ["ESCAVADEIRA HYUNDAI R220LC-9S", "2005", "2.300 h", R]],
    [`${E}\nAno 2015\nHorímetro 4.500 h. Atendimento: 8h às 18h\nR$ 350.000\n${R}`, [E, "2015", "4.500 h", R]],
    [`${E}\nAno 2015\nHorímetro 4.500 h Atendimento: 8h às 18h\nR$ 350.000\n${R}`, [E, "2015", "4.500 h", R]],
    [`${E}\nAno 2015\nHorímetro 4.500 h. Agende sua visita\nR$ 350.000\n${R}`, [E, "2015", "4.500 h", R]],
    [`Trator de esteira Cat D6T 2012 - Aceito pix, cartão - Pega em qualquer terreno - 3.800 horas\nR$ 350.000\n${R}`, ["Trator de esteira Cat D6T 2012", "2012", "3.800 h", R]],
    [`Escavadeira Hyundai R220LC-9, Aceito pix, cartão, Pega em qualquer terreno, Ano: 2019, 9.100 h\n${R}`, ["Escavadeira Hyundai R220LC-9", "2019", "9.100 h", R]],
    [`${E}\nPega serviço | 4.500 h\n${R}`, [E, "", "4.500 h", R]],
  ]) assert.deepEqual(resumo8(lerAnuncio(texto)), esperado, texto);
});

test('rodada 17: hífen suave dentro da palavra com outro invisível no texto não apaga o título; U+1160 no lugar do espaço deixa o título em branco', () => {
  const SH = String.fromCharCode(0xAD), LRM = String.fromCharCode(0x200E), FILL = String.fromCharCode(0x1160), R = "Rio Verde - GO";
  assert.deepEqual(resumo8(lerAnuncio(`Pá Ca${SH}rregadeira Michigan 75\nAno: 2015\n6.200 horas de uso\nR$ 350.000\n${R}\nTel: ${LRM}(64) 3622-1234`)), ["Pá Carregadeira Michigan", "2015", "6.200 h", R]);
  assert.equal(lerAnuncio(`Vendo Escavadeira Cat\nAno 2018\nHorímetro 4.500 h\nVendo ou${FILL}troco por Valtra BM 100 2007 | 9.300 h\nR$ 350.000\n${R}`).titulo, "");
});

test('rodada 17 (verificação): modelo de máquina com letra colada (950K, 140H, 580K, JD 310K), Montana 2500, máquina pesada, pá, MF e "+ 50.000 e Kobelco" na troca não vazam horas, ano nem km', () => {
  const R = "Rio Verde - GO", H = "ESCAVADEIRA CAT 320D", H18 = "ESCAVADEIRA CAT 320D 2018";
  const w = (t, ...ls) => [t, ...ls, "R$ 350.000", R].join("\n");
  const falhas = [];
  for (const o of ["950H", "966H", "140H", "140K", "580K", "310K", "120K", "938K", "12H", "JD 310K", "uma 140K", "100cv", "140hp"]) for (const l of [`Aceito troca em ${o}`, `Troco por ${o}`, `Aceito troca por ${o}`, `Dou ${o} de entrada`, `Recebo ${o}`]) for (const dado of ["Horímetro 4.500", "4.500 h"]) if (lerAnuncio(w(H, `${l} | ${dado}`)).horas !== "") falhas.push(l + " | " + dado);
  for (const o of ["Montana 2500", "Montana 4000", "Ford 6.600", "Fiat 1.180", "máquina pesada", "máquinas pesadas", "equipamento pesado", "equipamento agrícola", "máquina agrícola", "combine", "pá", "MF", "Kobelco", "pago diferença Kobelco"]) if (lerAnuncio(w(H, `Aceito troca em ${o} | Horímetro 7.777`)).horas !== "") falhas.push(o);
  for (const l of ["Aceito troca + 50.000 e Kobelco | 4.500 h", "Aceito troca R$ 30.000 + Kobelco | 4.500 h", "Vende-se ou troca-se por trator | 7.777 h", "Vende-se e troca-se por trator | 7.777 h"]) if (lerAnuncio(w(H18, l)).horas !== "") falhas.push(l);
  assert.deepEqual(falhas, []);
  assert.deepEqual(resumo8(lerAnuncio(w(H18, "Aceito troca em 580K | Ano 2008 | 7.777 h"))), [H18, "2018", "", R]); // o ano da retro 580K da troca não vence o do título
  assert.deepEqual(resumo8(lerAnuncio(w(H18, "Horímetro 4.500 h", "Aceito troca em 950K | Ano 2012"))), [H18, "2018", "4.500 h", R]);
  assert.deepEqual(resumo8(lerAnuncio(w(H18, "Horímetro 4.500 h | Dou Hilux de entrada. Financio o restante | Ano 2015 | 80.000 km"))), [H18, "2018", "4.500 h", R]);
  // valor com K minúsculo e dinheiro com ponto de milhar continuam sendo valor
  for (const l of ["Aceito troca em carro até 50k | 4.500 h", "Aceito troca + 5.000 | 4.500 h", "Aceito troca em carro até 100 mil | 4.500 h", "Aceito troca em moto 300cc | 4.500 h", "Aceito troca em Honda CG 160 | 4.500 h", "Aceito troca em carro, diferença de 5.000 | 4.500 h"]) assert.equal(lerAnuncio(w(H, l)).horas, "4.500 h", l);
});

test('rodada 17 (verificação): lista numerada com carro sem ano ("1) Corolla"), km colado e "Aceito carro | Ano 2014, 80.000 km" não deixam ano nem km do veículo virar dado da máquina', () => {
  const R = "Rio Verde - GO", E = "Escavadeira Cat 320D";
  for (const ls of [["Entrada facilitada com seu carro 👇", "1) Corolla 60.000km", "2) Hilux 2015"], ["Entrada facilitada com seu carro 👇", "1) Corolla", "Km: 60.000"], ["Entrada facilitada com seu carro 👇", "1) Corolla | Km 60.000"], ["Entrada facilitada com seu carro 👇", "1) Corolla", "2) Hilux 2015 80.000 km"],
    ["Condição: seminova, aceito Hilux | Ano 2014, 80.000 km"], ["Condição: usada, aceito carro | Ano 2014 e 80.000 km"], ["Condição: seminova, aceito pix, cartão e carro | Ano 2014 e 80.000 km"], ["Condição: usada, aceito pix, cartão e Hilux | Ano 2014 e 80.000 km"],
    ["Aceito financiamento e carro | Ano 2014, 80.000 km"], ["Aceito carro | Ano 2015, 80.000 km"], ["Seminova, aceito Hilux | Ano 2014, 80.000 km"], ["Aceito pix e carro | Ano 2014, 80.000 km"], ["Aceito pix, cartão ou carro | Km 80.000 | Ano 2014"], ["Condição: usada, aceito Polo | Ano 2014 e 80.000 km"],
  ]) assert.deepEqual(resumo8(lerAnuncio([E, R, ...ls].join("\n"))), [E, "", "", R], ls.join(" / "));
  // "Condição:" no meio da linha tem o mesmo corte; o km do carro nunca vira "horas"
  assert.deepEqual(resumo8(lerAnuncio(["ESCAVADEIRA HITACHI ZX200 • Condição: seminova, parte do pagamento: Ranger 2016 90.000 km", "Dou MF 275 de entrada • Ano 2015 • Com 7.100 horas", "Valor: R$ 360.000", "Local: Cuiabá - MT"].join("\n"))), ["ESCAVADEIRA HITACHI ZX200", "", "", "Cuiabá - MT"]);
  assert.deepEqual(resumo8(lerAnuncio(["ESCAVADEIRA HITACHI ZX200 • Condição: seminova, parte do pagamento: Ranger 2016 90.000 km", "R$ 360.000", "Local: Cuiabá - MT"].join("\n"))), ["ESCAVADEIRA HITACHI ZX200", "", "", "Cuiabá - MT"]);
  assert.deepEqual(resumo8(lerAnuncio("Retroescavadeira Case 580N 2014. Condição: seminova, Strada 60.000 km, aceito pix. Com 6.300 horas\nR$ 220.000\nCuiabá - MT")), ["Retroescavadeira Case 580N 2014", "2014", "", "Cuiabá - MT"]);
  // km de caminhão continua lendo; km na linha de carro ou moto não
  assert.equal(lerAnuncio("Caminhão Mercedes 1620 2011\n400.000 km\nR$ 150.000\nCuiabá - MT").horas, "400.000 km");
});

test('rodada 17 (verificação): resposta de ficha, frase comercial, banco, versão de carro, "Vendo ou troco p/ urgência", pagamento encadeado e "Financio 100%" não apagam as horas', () => {
  const R = "Rio Verde - GO", H = "ESCAVADEIRA CAT 320D";
  const w = (t, ...ls) => [t, ...ls, "R$ 350.000", R].join("\n");
  const falhas = [];
  for (const l of ["Troca: Sim | Horímetro 4.500", "Aceito troca - Sim | 4.500 h", "Aceito troca - Pronta Entrega | 4.500 h", "Aceito troca - Condições Especiais | Horímetro 4.500", "Aceito troca - Nota Fiscal | 4.500 h", "Aceito troca - Consulte-nos | 4.500 h", "Aceito troca - Direto com o Dono | 4.500 h", "Aceito troca - Sem Burocracia | 4.500 h",
    "Aceito Hilux SRV na troca | 4.500 h", "Dou Hyundai HB20 de entrada | 4.500 h", "Dou Hilux SRX de entrada | 4.500 h", "Aceito troca em Chery Tiggo | 4.500 h", "Aceito troca em Land Rover | 4.500 h",
    "Vendo ou troco p/ urgência | Horímetro 4.500", "Vendo ou troco por motivo de viagem | Horímetro 4.500", "Vendo ou troco com urgência | Horímetro 4.500", "Vendo ou troco na hora | Horímetro 4.500", "Vendo ou troco pelo melhor preço | Horímetro 4.500", "Vendo ou troco para investidor | Horímetro 4.500", "Vendo ou troco, em Rio Verde | Horímetro 4.500",
    "Aceito troca em carro, pode ser financiado | 4.500 h", "Aceito troca em gado nelore | 4.500 h", "Aceito troca em casa de 3 quartos | 4.500 h", "Aceito troca em casa na praia | 4.500 h", "Aceito troca em automóvel | 4.500 h", "Aceito troca em jet ski | 4.500 h",
    "Aceito troca e financio pelo BNDES | Horímetro 4.500", "Aceito troca! Financio pelo Finame | Horímetro 4.500", "ACEITO TROCA, FINANCIO PELO BNDES | HORÍMETRO 4.500 H", "Aceito vistoria | Horímetro 4.500", "Financio 100% | Horímetro 4.500", "Financio 80% | Horímetro 4.500",
    "Aceito pix, cartão, com 4.500 horas", "Aceito pix, cartão. Equipamento com 4.500 h", "Aceito cartão, pix. Máquina com 4.500 horas", "Aceito pix, cartão e consórcio, com 4.500 horas", "Condições: aceito pix, cartão; com 4.500 horas", "Aceito pix, cartão. Entrada facilitada. 4.500 hrs",
    "Condição: seminova, avaliamos seu carro, 4.500 horas", "Condição: seminova, negociável, 4.500 horas, aceito Hilux 2015"]) if (lerAnuncio(w(H, l)).horas !== "4.500 h") falhas.push(l);
  assert.deepEqual(falhas, []);
  assert.deepEqual(resumo8(lerAnuncio(w(H, "Aceito troca - Sim • Ano 2018 • 4.500 h"))), [H, "2018", "4.500 h", R]);
  assert.deepEqual(resumo8(lerAnuncio(w("Escavadeira Hidráulica Cat 320D", "Aceito vistoria | Ano 2018 | Horímetro 4.500 h"))), ["Escavadeira Hidráulica Cat 320D", "2018", "4.500 h", R]);
  // o que bloqueava continua bloqueando
  for (const l of ["Aceito troca em Volvo L60 | 7.777 h", "Aceito troca em Kobelco | 7.777 h", "Troco por trator | 7.777 h", "Aceito Volvo na troca | 7.777 h", "Aceito troca em Case 580 | 8.100 h", "Troco por Bell 20D | 7.777 h", "Dou trator Valtra de entrada | 7.777 h", "Pego trator Valtra | 7.777 h", "Financio! Aceito troca em trator | 7.777 h", "Vendo ou troco por trator | 7.777 h", "Vendo ou troco p/ trator | 7.777 h", "Vendo ou troco, por trator | 7.777 h", "Aceito troca, pago diferença Kobelco | 7.777 h", "Aceito troca em 416E | 7.777 h", "Aceito troca em MF 275 | 7.777 h", "Troco por Terex | 7.777 h", "Troco por LiuGong | 7.777 h"]) assert.equal(lerAnuncio(w(H, l)).horas, "", l);
});

test('rodada 18 (autoverificação): anúncio em CAIXA ALTA com marca de máquina na troca ("ACEITO VOLVO NA TROCA", "BELL") bloqueia; resposta de ficha e versão de carro em CAIXA ALTA leem', () => {
  const R = "Rio Verde - GO", H = "ESCAVADEIRA CAT 320D";
  const w = (l) => [H, l, "R$ 350.000", R].join("\n");
  const falhas = [];
  for (const l of ["ACEITO VOLVO NA TROCA | 7.777 H", "ACEITO BELL NA TROCA | 7.777 H", "ACEITO TROCA EM KOBELCO | HORÍMETRO 4.500", "ACEITO TROCA POR CASE | HORÍMETRO 4.500", "ACEITO NEW HOLLAND NA TROCA | 7.777 H", "Aceito Volvo na troca | 7.777 h", "Aceito Bell na troca | 7.777 h", "Aceito troca em Volvo L60 | 4.500 h", "Aceito troca em Volvo | 4.500 h"]) if (lerAnuncio(w(l)).horas !== "") falhas.push(l);
  for (const l of ["ACEITO TROCA, FINANCIO PELO BNDES | 4.500 H", "ACEITO TROCA - PRONTA ENTREGA | 4.500 H", "ACEITO TROCA, VENHA CONHECER | 4.500 H", "ACEITO TROCA - OPORTUNIDADE ÚNICA | 4.500 H", "ACEITO HILUX SRV NA TROCA | 4.500 H", "ACEITO TROCA - SEM BUROCRACIA | 4.500 H", "Aceito Volvo XC60 na troca | 4.500 h", "Dou Volvo XC60 de entrada | 4.500 h", "Dou Hyundai HB20 de entrada | 4.500 h", "Aceito troca - Oportunidade Única | 4.500 h"]) if (lerAnuncio(w(l)).horas !== "4.500 h") falhas.push(l);
  assert.deepEqual(falhas, []);
});

test('rodada 18 (pós-verificação): slogan com ";" ou "p/" colado, ". Por trator", "Dou/Pago com <veículo>", marca de máquina em CAIXA ALTA, "950k"/"140 K" e carro com nome de modelo seguem a regra: máquina na troca bloqueia, carro e motivo de venda leem', () => {
  const R = "Rio Verde - GO", T = "TRATOR VALTRA BM 125", E = "Escavadeira Cat 320D 2018";
  const w = (t, l) => [t, l, "R$ 150.000", R].join("\n");
  const bloqueia = [], le = [], bloqueiaHoras = [];
  for (const l of [
    "ACEITO VOLVO NA TROCA | 7.777 H", "ACEITO TROCA - VOLVO | 7.777 H", "ACEITO TROCA, VOLVO | 7.777 H", "ACEITO TROCA: VOLVO | 7.777 H",
    "Aceito BELL na troca | 7.777 h", "ACEITO FIAT ALLIS NA TROCA · 7.777 horas", "Aceito HIAB na troca | 7.777 h", "Aceito SAME na troca | 7.777 h",
    "Aceito KATO na troca | 7.777 h", "Aceito MACK na troca | 7.777 h", "Aceito XGMA na troca | 7.777 h", "Aceito LGMG na troca | 7.777 h",
    "Aceito Mustang na troca | 7.777 h", "Aceito Lamborghini na troca | 7.777 h", "ACEITO CLARK NA TROCA | 7.777 H", "ACEITO DEUTZ NA TROCA | 7.777 H",
    "ACEITO LANDINI NA TROCA | 7.777 H", "ACEITO FURUKAWA NA TROCA | 7.777 H", "Aceito troca em 140 K | 7.777 h", "Aceito troca em 950 K | 7.777 h",
    "Aceito troca em 950k | 7.777 h", "Aceito troca em 310 K | 7.777 h", "Vendo ou troco por dinheiro ou outro trator | Ano 2015 | 4.500 h", "Vendo ou troco por qualquer trator | Ano 2015 | 4.500 h",
    "Vendo ou troco em dinheiro ou trator | Ano 2015 | 4.500 h", "Vendo ou troco por qualquer Case | Ano 2015 | 4.500 h", "Vendo ou troco por valor equivalente em trator | Ano 2015 | 4.500 h", "Vendo ou troco por melhor trator | Ano 2015 | 4.500 h",
    "Vendo ou troco por maior Case | Ano 2015 | 4.500 h", "Vendo ou troco por quem tiver trator | Ano 2015 | 4.500 h", "Vendo ou troco com nota de trator | Ano 2015 | 4.500 h", "Vendo ou troco por cliente com Valtra | Ano 2015 | 4.500 h",
    "Vendo ou troco no pix ou trator | Ano 2015 | 4.500 h", "Vendo ou troco, em trator | Ano 2015 | 4.500 h", "Vendo ou troco, em Case 580 | Ano 2015 | 4.500 h", "Vendo ou troco, em outro trator | Ano 2015 | 4.500 h",
    "Vendo ou troco, com trator | Ano 2015 | 4.500 h", "Vendo ou troco, pelo Case 580 | Ano 2015 | 4.500 h", "Vendo ou troco, num trator maior | Ano 2015 | 4.500 h", "Vendo ou troco, numa Valtra BM 100 | Ano 2015 | 4.500 h",
    "Vendo ou troco, na Case 580 | Ano 2015 | 4.500 h", "Vendo ou troco, no trator | Ano 2015 | 4.500 h", "Vendo ou troco; em trator | Ano 2015 | 4.500 h", "Troca-se ou vende-se por trator | Ano 2015 | 4.500 h",
    "Troca-se e vende-se por trator | Ano 2015 | 4.500 h", "Troca-se ou vende-se por Case 580 | Ano 2015 | 4.500 h", "Troca-se ou vende-se por Valtra BM 100 | Ano 2015 | 4.500 h", "Troca-se ou vende-se por outro trator | Ano 2015 | 4.500 h",
    "Troca-se ou vende-se p/ trator | Ano 2015 | 4.500 h", "Troca-se / vende-se por trator | Ano 2015 | 4.500 h", "Vendo ou troco - por trator | Ano 2015 | 4.500 h", "Vendo ou troco – por trator | Ano 2015 | 4.500 h",
    "Vendo ou troco (por trator) | Ano 2015 | 4.500 h", "Vendo ou troco p/trator | Ano 2015 | 4.500 h", "Vendo ou troco. Por trator | Ano 2015 | 4.500 h", "Dou Hilux de entrada. Aceito troca em trator | Ano 2015 | 4.500 h",
    "Dou Hilux de entrada. Aceito trator | Ano 2015 | 4.500 h", "Dou Hilux de entrada. Troco por trator | Ano 2015 | 4.500 h", "Dou carro de entrada. Pego trator | Ano 2015 | 4.500 h", "Dou Hilux de entrada. Aceito Case 580 | Ano 2015 | 4.500 h",
    "Dou Hilux de entrada. Troco por Valtra | Ano 2015 | 4.500 h", "Dou Hilux de entrada! Aceito troca em Case 580 | Ano 2015 | 4.500 h", "Dou Hilux na entrada. Financio o restante | Ano 2015, 80.000 km", "Dou carro na entrada e financio o resto | Ano 2015, 80.000 km",
    "Dou meu carro na entrada | Ano 2015, 80.000 km", "aceito pix, Volvo com 4.500 horas", "aceito pix, Furukawa com 4.500 h", "aceito pix, Bell com 4.500 h",
    "aceito pix ou trator | Horímetro 7.777", "recebo pix ou trator | Horímetro 7.777", "aceito pix e Case 580 | 7.777 h", "aceito pix, cartão e trator | Horímetro 7.777",
    "Aceito Blazer | Ano 2016, 80.000 km", "Dou Silverado de entrada | Ano 2016 | 80.000 km", "Dou Sportage de entrada | 80.000 km", "Dou Vectra de entrada | Ano 2008 | 120.000 km",
    "Aceito Passat | Ano 2016, 80.000 km", "Aceito Ducato | Ano 2016, 80.000 km", "Aceito pix e Corolla | Ano 2016 | 80.000 km", "Aceito pix e Corolla | 80.000 km",
    "Aceito troca - máquina pesada | Com 7.100 horas", "Aceito troca em equipamento pesado | Horímetro 7.100", "Aceito troca em Hyundai | 4.500 h", "Aceito Volvo na troca | 7.777 h"]) { const a = lerAnuncio(w(T, l)); if (a.horas !== "" || a.ano !== "") bloqueia.push(l); } // máquina, marca ou objeto desconhecido na troca: ano e horas em branco
  for (const l of [
    "Financio 100% | Dou Kobelco 7.777 h", "Financio 100% | Dou Hilux Ano 2016 | 90.000 km", "Financio 100% | Pago com Hilux | Ano 2016 | 90.000 km", "Financio 100% | Dou Hilux Ano 2016, 90.000 km"]) { const a = lerAnuncio(w(E, l)); if (a.ano !== "2018" || a.horas !== "") bloqueiaHoras.push(l); } // "Financio 100% | Dou X…": o dado do objeto não vira dado da máquina
  for (const l of [
    "Aceito troca em Gol 1000 | 4.500 h", "Aceito troca em Uno 1000 | 4.500 h", "Aceito troca em Palio 1000 | 4.500 h", "Aceito troca em Hilux 2800 | Horímetro 4.500",
    "Aceito troca em Ranger 3200 | 4.500 h", "Aceito troca em Civic 1800 | 4.500 h", "Aceito troca em Moto 1000cc | 4.500 h", "Aceito troca em Hilux 2.8 177cv | 4.500 h",
    "Aceito troca em Amarok 2.0 180cv | 4.500 h", "Aceito troca em Gol 1.600 | 4.500 h", "Aceito Hilux 2.8 177cv na troca | 4.500 h", "Aceito moto Honda 150cc | com 4.500 horas",
    "Aceito troca em carro e 5.000 | 4.500 h", "Aceito troca em carro com 5.000 | 4.500 h", "Aceito troca em carro, 5.000 | 4.500 h", "Aceito troca em carro (5.000) | 4.500 h",
    "Aceito troca em carro 5.000 de volta | 4.500 h", "Aceito troca em moto e 3.000 | 4.500 h", "Aceito troca - entrada 5.000 | 4.500 h", "Aceito carro + 5.000,00 | 4.500 h",
    "Aceito carro e 5.000 de volta | 4.500 h", "Dou 5.000 de entrada | 4.500 h", "Dou 50K de entrada | 4.500 h", "Aceito troca em carro até 50K | 4.500 H",
    "Aceito troca em carro até 100K | 4.500 H", "Aceito troca em carro até 50k | 4.500 h", "Aceito troca em caminhão pesado | 4.500 h", "Aceito troca em carro, pago diferença combinada | 4.500 h",
    "Aceito troca em Volvo XC60 | 4.500 h", "Aceito Volvo V40 na troca | 4.500 h", "Dou Volvo S60 de entrada | 4.500 h", "Aceito troca em Peugeot 208 | 4.500 h",
    "Aceito troca em Citroën C3 | 4.500 h", "Aceito troca em BMW X1 | 4.500 h", "Aceito troca em Audi A3 | 4.500 h", "Aceito troca em Gol G4 | 4.500 h",
    "Aceito troca em Amarok V6 | 4.500 h", "Aceito troca em carro 7 lugares | 4.500 h", "Aceito troca em carro com multimídia e couro | 4.500 h", "Aceito troca em carro com direção hidráulica | 4.500 h",
    "Aceito troca em carro batido | 4.500 h", "Vendo ou troco por motivos de saúde | 4.500 h", "Vendo ou troco por motivos pessoais | 4.500 h", "Vendo ou troco por não ter mais uso | 4.500 h",
    "Vendo ou troco por estar parado | 4.500 h", "Vendo ou troco por fim de safra | 4.500 h", "Vendo ou troco por aposentadoria | 4.500 h", "Vendo ou troco por herança | 4.500 h",
    "Vendo ou troco p/ urgência | 4.500 h", "Vendo ou troco por motivo de viagem | 4.500 h", "Vendo ou troco, em Rio Verde | 4.500 h", "Vendo ou troco por dinheiro | 4.500 h",
    "Vendo ou troco por qualquer proposta | 4.500 h", "Vendo ou troco com urgência | 4.500 h", "Vendo ou troco na hora | 4.500 h", "Vendo ou troco pelo melhor preço | 4.500 h",
    "Vendo ou troco para investidor | 4.500 h", "ACEITO TROCA, FINANCIO PELO BNDES | 4.500 H", "ACEITO TROCA - PRONTA ENTREGA | 4.500 H", "ACEITO HILUX SRV NA TROCA | 4.500 H",
    "Aceito Hilux SRV na troca | 4.500 h", "Aceito Hyundai HB20 na troca | 4.500 h", "Dou Hyundai HB20 de entrada | 4.500 h", "Troca: Sim | 4.500 h",
    "Aceito troca - Pronta Entrega | 4.500 h", "Dou garantia de 12 meses | 4.500 h", "Dou nota fiscal | 4.500 h", "Dou frete grátis | 4.500 h",
    "Dou desconto à vista | 4.500 h", "Aceito pix, cartão, com 4.500 horas", "Aceito pix, cartão. Equipamento com 4.500 h", "aceito pix e financiamento | 4.500 h",
    "aceito pix e cartão | 4.500 h", "aceito pix, cartão e carta | 4.500 h", "aceito pix e moto | 4.500 h"]) { const a = lerAnuncio(w(E, l)); if (a.ano !== "2018" || a.horas !== "4.500 h") le.push(l); } // carro, moto, valor, motivo de venda, enfeite e pagamento seguem lendo
  assert.deepEqual(bloqueia, []);
  assert.deepEqual(bloqueiaHoras, []);
  assert.deepEqual(le, []);
  // "Condição:" no meio da linha: estado e horas da máquina seguem lendo, máquina de troca bloqueia
  const falhasCond = [];
  for (const [l, ano, horas] of [
    ["Escavadeira Cat 320D 2018 • Condição: em perfeito estado, 4.500 horas, aceito Hilux 2016 90.000 km", "2018", "4.500 h"],
    ["Escavadeira Cat 320D 2018 • Condição: bem conservada, 4.500 horas, aceito pix e carro", "2018", "4.500 h"],
    ["Escavadeira Cat 320D 2018 • Condição: novinha, com 4.500 horas, aceito como entrada HB20 2016 90.000 km", "2018", "4.500 h"],
    ["Escavadeira Cat 320D 2018 | Condição: aceito troca em carro | Horímetro 4.500", "2018", "4.500 h"],
    ["Escavadeira Cat 320D 2018 • Condição: aceito carro, moto ou caminhão • Ano 2018 • Horímetro 4.500", "2018", "4.500 h"],
    ["Escavadeira Cat 320D 2018 • Condição: aceito Hilux 2016 • Ano 2016 • 80.000 km", "2018", ""],
    ["Escavadeira Cat 320D 2018 • Condição: aceito Kobelco • Horímetro 7.777", "2018", ""]]) { const a = lerAnuncio([l, "R$ 150.000", R].join("\n")); if (a.ano !== ano || a.horas !== horas) falhasCond.push(l); }
  assert.deepEqual(falhasCond, []);
  // caminhão: o km é do caminhão mesmo com "carro e moto" por perto; km de carro sozinho não vira dado
  const falhasKm = [];
  for (const [linhas, horas] of [
    [["Caminhão Mercedes 1620 2011 400.000 km (carro e moto na troca)", "R$ 280.000", "Rio Verde - GO"], "400.000 km"],
    [["Caminhão carro-pipa Mercedes 1620 2010 | 450.000 km", "R$ 280.000", "Rio Verde - GO"], "450.000 km"],
    [["Caminhão Mercedes-Benz Atego 2429 2015 | 450.000 km | carro de apoio incluso", "R$ 280.000", "Rio Verde - GO"], "450.000 km"],
    [["CAMINHÃO SCANIA R450 2014", "450.000 km rodados (carro e moto aceito na troca)", "R$ 280.000", "Rio Verde - GO"], "450.000 km"],
    [["Caminhão Mercedes 1620 baú 2010 - 450.000 km - moto-bomba incluída", "R$ 280.000", "Rio Verde - GO"], "450.000 km"],
    [["Hilux 2015 80.000 km", "R$ 280.000", "Rio Verde - GO"], ""]]) { const a = lerAnuncio(linhas.join("\n")); if (a.horas !== horas) falhasKm.push(linhas[0]); }
  assert.deepEqual(falhasKm, []);
});

test('rodada 19 (pós-verificação): slogan "vendo ou troco por/p/ <qualquer coisa que não seja motivo, preço ou cidade>" nega por padrão; "Condição:" com máquina na troca, caminhão/carro de marca de carro e "100k" de carro seguem a regra', () => {
  const R = "Rio Verde - GO", H = "ESCAVADEIRA CAT 320D", E = "Escavadeira Cat 320D 2018";
  const w = (t, ...ls) => [t, ...ls, "R$ 150.000", R].join("\n");
  const bloqueia = [], le = [];
  const bloqueiaLinha = (txt, tag) => { const a = lerAnuncio(txt); if (a.horas !== "" || a.ano !== "") bloqueia.push(tag ?? txt); };
  const leLinha = (txt) => { const a = lerAnuncio(txt); if (a.horas !== "4.500 h" || a.ano !== "2018") le.push(txt); };
  // "Condição: aceito troca em <máquina>" entre "|" ou "•": as horas depois são da máquina de troca
  for (const o of ["Ferguson", "Develon DX225", "320D", "Maxion 5130", "Kioti DK4510", "L60", "Hidromek 220", "TYM T433", "Scania R440", "416E"])
    for (const f of [(x) => `Condição: aceito troca em ${x}`, (x) => `Condição: aceito ${x} na troca`, (x) => `Condição: pago diferença em ${x}`])
      for (const sep of [" • ", " | "]) bloqueiaLinha(w(H + sep + f(o) + sep + "Horímetro 7.777"), f(o) + sep);
  // slogan com preposição forte (por, p/, ", por"): só vira slogan quando o que vem depois é motivo, preço, forma de pagamento ou cidade
  for (const o of ["Ferguson", "Scania", "patrola", "esteira", "Dresser", "Develon", "Kamaz", "Gehl", "Facchini", "Perkins", "Iveco Daily", "uma hidráulica", "rodado"])
    for (const f of [(x) => `Vendo ou troco por ${x}`, (x) => `Vendo ou troco p/ ${x}`, (x) => `Vendo ou troco, por ${x}`, (x) => `Vende-se ou troca-se por ${x}`]) {
      bloqueiaLinha(w(H, f(o) + " | Horímetro 7.777"), f(o));
      bloqueiaLinha(w(H, f(o) + " | Ano 2013 | Horímetro 7.777"), f(o) + " +ano");
      bloqueiaLinha(w(H, f(o) + " | Com 7.777 horas"), f(o) + " com horas");
    }
  for (const l of [
    "Vendo ou troco p/ 950K | 7.777 h", "Vende-se ou troca-se p/ trator | Horímetro 7.777", "Aceito troca, em Ferguson | Horímetro 7.777", "Aceito troca, em Develon | Horímetro 7.777",
    "Dou meu caminhão | Ano 2016 | 400.000 km", "Dou caminhão | Ano 2016 | 400.000 km", "Pago com caminhão | Ano 2016 | 400.000 km", "Dou retroescavadeira | 4.500 h",
    "Dou retroescavadeira de entrada | 4.500 h", "Aceito troca em Champion | Horímetro 7.777", "aceito kioti na troca | horímetro 7.777", "Aceito Ferguson na troca | Horímetro 7.777",
    "ACEITO MAXION NA TROCA | 7.777 H", "Aceito Troller na troca | 80.000 km", "Aceito Porsche na troca | Km 80.000", "Aceito Jaguar na troca | 80.000 km",
    "Dou Volvo XC60 de entrada | 80.000 km", "Aceito Volvo XC60 na troca | Ano 2014 | 80.000 km", "Aceito Chery na troca | 80.000 km", "Aceito troca em carro, EC210 | 7.777 h",
    "Troco por uma hidráulica | 7.777 h", "Aceito troca em rodado | 7.777 h"]) bloqueiaLinha(w(H, l), l);
  // o que continua lendo: motivo de venda, preço, forma de pagamento, cidade, valor de carro ("100k") e palavras de anúncio
  for (const l of [
    "Aceito carro 100k | 4.500 h", "Aceito caminhonete 150k | 4.500 h", "Aceito troca em carro 100k | 4.500 h", "Aceito carro de 80 a 100k | 4.500 h", "Aceito troca em carro avaliado em 100k | 4.500 h",
    "Aceito troca em carro 100k de volta | 4.500 h", "Aceito troca em carro 100K | 4.500 h", "Aceito Brasília na troca | 4.500 h", "Aceito Prêmio na troca | 4.500 h",
    "Aceito Sprinter na troca | Horímetro 4.500", "Aceito pix, trabalhou apenas 4.500 horas", "Aceito pix e cartão. Rodou 4.500 horas", "Aceito pix, cartão, possui 4.500 horas",
    "Aceito pix e cartão. Máquina bem cuidada com 4.500 horas", "Aceito troca, com escritura | Horímetro 4.500", "Aceito troca, com documentos | Horímetro 4.500", "Aceito troca, sem juros | Horímetro 4.500",
    "ACEITO TROCA, SEM JUROS | HORÍMETRO 4.500", "ACEITO CONSÓRCIO CONTEMPLADO | HORÍMETRO 4.500", "ACEITO TROCA - LAUDO CAUTELAR | HORÍMETRO 4.500", "Aceito troca, por favor | Horímetro 4.500",
    "Aceito troca em carro com direção hidráulica | 4.500 h", "Vendo ou troco p/urgência | Horímetro 4.500", "Vendo ou troco p/ urgência | Horímetro 4.500", "Vendo ou troco; com urgência | Horímetro 4.500",
    "Vendo ou troco por motivo de saúde, escavadeira revisada | Horímetro 4.500", "Vendo ou troco por motivo de viagem | Horímetro 4.500", "Vendo ou troco por motivos pessoais | Horímetro 4.500",
    "Vendo ou troco, em Rio Verde | Horímetro 4.500", "Vendo ou troco em Rio Verde | Horímetro 4.500", "Vendo ou troco em Goiânia | Horímetro 4.500", "Vendo ou troco por dinheiro | Horímetro 4.500",
    "Vendo ou troco por qualquer proposta | Horímetro 4.500", "Vendo ou troco pelo melhor preço | Horímetro 4.500", "Vendo ou troco na hora | Horímetro 4.500", "Vendo ou troco com urgência | Horímetro 4.500",
    "Vendo ou troco para investidor | Horímetro 4.500", "Vendo ou troco em ótimo estado | Horímetro 4.500", "Vendo ou troco com garantia | Horímetro 4.500", "Vendo ou troco por 150 mil | Horímetro 4.500",
    "Vendo ou troco p/ fechar negócio | Horímetro 4.500", "Vendo ou troco por não ter mais uso | Horímetro 4.500", "Vendo ou troco por estar parado | Horímetro 4.500", "Vendo ou troco por herança | Horímetro 4.500",
    "Vendo ou troco. Por motivo de saúde | Horímetro 4.500", "Vendo ou troco por favor | Horímetro 4.500"]) leLinha(w(E, l));
  leLinha(w(E, "Vendo ou troco p/urgência", "2018", "4.500 h"));
  leLinha(w("Vendo ou troco por motivo de viagem - Escavadeira Cat 320D | Ano 2018 | Horímetro 4.500"));
  assert.deepEqual(bloqueia, []);
  assert.deepEqual(le, []);
});

test('rodada 20 (pós-verificação): o que vem depois do trecho benigno do slogan ("por motivo de saúde. Aceito Hilux", "em Rio Verde por trator") ainda é lido; nome de carro que também é município, "Dou carreta/patrola", "580k de entrada" com artigo e "Vende-se ou troca-se" sozinho', () => {
  const R = "Rio Verde - GO", H = "ESCAVADEIRA CAT 320D", E = "Escavadeira Cat 320D 2018";
  const w = (t, ...ls) => [t, ...ls, "R$ 400.000", R].join("\n");
  const bloqueia = [], le = [];
  const bloqueiaLinha = (txt) => { const a = lerAnuncio(txt); if (a.horas !== "" || a.ano !== "") bloqueia.push(txt.split("\n").slice(0, 3).join(" / ")); };
  const leLinha = (txt) => { const a = lerAnuncio(txt); if (a.horas !== "4.500 h" || a.ano !== "2018") le.push(txt.split("\n").slice(0, 3).join(" / ")); };
  for (const l of [
    "Vendo ou troco por motivo de saúde. Aceito Hilux 2016 | 90.000 km", "Vendo ou troco por motivo de saúde. Aceito Hilux 2016 • 90.000 km", "Vendo ou troco por 150 mil. Aceito Hilux | Ano 2016 | 90.000 km",
    "Vendo ou troco p/ urgência - aceito Hilux | Ano 2016 | 90.000 km", "Vendo ou troco por motivo de viagem, em Case 580 | Horímetro 7.777", "Vendo ou troco por saúde; troco em trator | Horímetro 7.777",
    "Vendo ou troco em Rio Verde com Hilux | Ano 2016 | 90.000 km", "Vendo ou troco em Rio Verde por trator | Horímetro 7.777", "Vendo ou troco em Rio Verde, aceito trator | Horímetro 7.777",
    "Vendo ou troco por motivo de saúde. Tenho também Case 580 | 7.777 h", "Vendo ou troco por motivo de saúde. Compro trator | Horímetro 7.777", "Vendo ou troco por motivo de saúde. Pago diferença em Hilux | Ano 2016 | 90.000 km",
    "Vendo ou troco em Mercedes 1113 | Ano 1985 | 600.000 km", "Vendo ou troco em Santana | Ano 1998 | 150.000 km", "Vendo ou troco em Bandeirante | Ano 1990 | 250.000 km", "Vendo ou troco em Santa Fé | Ano 2012 | 90.000 km",
    "Vendo ou troco em Rio Verde por Scania | Ano 1985 | 600.000 km", "Vendo ou troco em Goiânia por trator Ferguson | Ano 2005 | Horímetro 9.900", "Vendo ou troco em Brasília | Ano 1978 | 150.000 km",
    "Dou patrola | Horímetro 7.777", "Dou esteira | Horímetro 7.777", "Dou carreta | Ano 2016 | 400.000 km", "Dou cavalo mecânico | Ano 2016 | 400.000 km", "Dou ônibus | Ano 2016 | 400.000 km",
    "Pago com uma patrola | Horímetro 7.777", "Pago com carreta | Ano 2016 | 400.000 km", "Dou uma 950K | Ano 2013 | Horímetro 7.777", "Dou minha 950K | Horímetro 7.777",
    "Aceito sua 580k de entrada | Horímetro 7.777", "Aceito uma 580k de entrada | Ano 2016", "Dou minha 580k de entrada | Horímetro 7.777", "Aceito troca em máquina tipo 950K | Horímetro 7.777", "Aceito troca tipo 580K | Horímetro 7.777"]) bloqueiaLinha(w(H, l));
  bloqueiaLinha(w(H + " • Condição: seminova, vendo ou troco por motivo de saúde. Aceito Hilux • Ano 2016 • 90.000 km"));
  for (const l of [
    "Vendo ou troco por conta de obra", "Vendo ou troco por problema de saúde", "Vendo ou troco por dificuldade", "Vendo ou troco em Rio Verde/GO", "Vendo ou troco em Goiânia/GO", "Vendo ou troco em Cuiabá-MT",
    "Vendo ou troco no interior de Goiás", "Vendo ou troco na região de Rio Verde", "Vendo ou troco na cidade de Rio Verde", "Vendo ou troco por 150 mil – Rio Verde", "Vendo ou troco por 150 mil Neg",
    "Vendo ou troco por no mínimo 150 mil", "Vendo ou troco por em torno de 150 mil", "Vendo ou troco por inventário", "Vendo ou troco por separação", "Vendo ou troco por redução de frota",
    "Vendo ou troco para sair rápido", "Vendo ou troco p/ liberar espaço", "Vendo ou troco no ato da compra", "Vendo ou troco em Santa Rosa", "Vendo ou troco em Campo Grande", "Vendo ou troco em Santa Maria",
    "Vendo ou troco por motivo de saúde, escavadeira revisada", "Vendo ou troco por motivo de viagem, em Rio Verde", "Vendo ou troco, em ótimo estado, esteira nova", "Vendo ou troco com motor Perkins",
    "Aceito troca, esteira nova", "Aceito moto CG160", "Aceito carro 80k/100k", "Aceito carro até 100k/120k", "Aceito carro rodado", "Aceito carro com hidráulica e ar", "Vendo ou troco p/urgência",
    "Vendo ou troco por motivo de saúde. Aceito pix"]) leLinha(w(E, l + " | Horímetro 4.500"));
  leLinha(w(E + " | Condição: financio, motor Perkins, aceito carro | Horímetro 4.500"));
  leLinha(w(E + " - Vende-se ou troca-se por motivo de saúde - Ano 2018 - Horímetro 4.500"));
  leLinha(w(E + " - Vendo ou troco por motivo de saúde - Ano 2018 - Horímetro 4.500"));
  leLinha(w(E + " • Condições: laudo cautelar • Aceito troca • Atendimento 08:00 às 18:00 • Horímetro: 4.500"));
  assert.deepEqual(bloqueia, []);
  assert.deepEqual(le, []);
  // "Vende-se ou troca-se" sozinho na linha não vira "Vende-se" (cidade "Vende", UF SE) no campo privado
  assert.equal(lerAnuncio("TRATOR VALTRA BM 125 2015\nVende-se ou troca-se\nHorímetro 3.200\nR$ 150.000").local, "");
  // custo: 2.000 repetições de "950K" não pesam (antes 2,7 s)
  const t0 = Date.now();
  lerAnuncio(["Escavadeira Cat 320D 2018", "Aceito troca em " + "950K ".repeat(2000) + "| Horímetro 4.500", "R$ 150.000", R].join("\n"));
  assert.ok(Date.now() - t0 < 1500);
});

test('rodada 21 (pós-verificação): depois do trecho benigno do slogan o resto é relido como segmento próprio; cidade com UF, palavra colada à cidade, "Condição:" com objeto no segmento seguinte, custo limitado', () => {
  const R = "Rio Verde - GO";
  const C = (l) => ["ESCAVADEIRA CAT 320D", `${l} | 90.000 km`, "Ano 2018", "R$ 350.000", R].join("\n");
  const bloqueia = [], le = [];
  for (const l of [
    "Vendo ou troco em Rio Verde/GO. Dou Hilux de entrada", "Vendo ou troco em Rio Verde/GO, dou Hilux de entrada", "Vendo ou troco em Rio Verde/GO. Aceito carro na troca", "Vendo ou troco em Rio Verde/GO. Pego carro na troca",
    "Vendo ou troco em Rio Verde/GO ou por trator", "Vendo ou troco em Rio Verde ou por trator", "Vendo ou troco em Rio Verde e por trator", "Vendo ou troco em Rio Verde, pego outro trator 2016",
    "Vendo ou troco em Rio Verde GO por trator", "Vendo ou troco em Rio Verde e região por trator", "Vendo ou troco em Cuiabá-MT tipo trator", "Vendo ou troco na região de Rio Verde e por trator",
    "Vendo ou troco no interior de Goiás, dou outro trator", "Vendo ou troco por motivo de saúde. Dou Hilux de entrada", "Vendo ou troco por motivo de saúde, dou Hilux de entrada", "Vendo ou troco por dinheiro, pego outro trator 2016",
    "Vendo ou troco em Rio Verde, Hilux 2016", "Vendo ou troco em Rio Verde (GO) por trator", "Vendo ou troco em Rio Verde, GO por trator", "Vendo ou troco em Rio Verde - GO - por trator",
    "Vendo ou troco em Sorriso - pego gerador 2007 3.333 h", "Vendo ou troco em Sorriso, pego dumper 7.777 horas", "Vendo ou troco em Rio Verde, dou gerador 2007 3.333 h na troca",
    "Dou um bitrem", "Dou um gerador", "Dou o meu trator", "Dou uma PC200 2012", "Dou a D6", "Dou um 416E", "Dou Scania", "Dou lancha", "Dou Mercedes 1113", "Dou barco", "Dou duas carretas",
    "Vendo ou troco em Santana", "Vendo ou troco em Mercedes", "Vendo ou troco em Santa Fé", "Vendo ou troco em Brasília",
  ]) { const a = lerAnuncio(C(l)); if (a.horas !== "") bloqueia.push(`${l} => ${a.ano}|${a.horas}`); }
  for (const x of [
    "ESCAVADEIRA CAT 320D • Condição: seminova, aceito troca • Weidemann 2016 • Horímetro 7.777\nR$ 350.000\n" + R,
    "ESCAVADEIRA CAT 320D • Condição: seminova, aceito troca por | Atego 2016 | Ano 2018 | Horímetro 4.500\nR$ 350.000\n" + R,
    "ESCAVADEIRA CAT 320D • Condição: aceito troca • PC200 • Horímetro 7.777\nR$ 350.000\n" + R,
  ]) { const a = lerAnuncio(x); if (a.horas !== "") bloqueia.push(`${x.split("\n")[0]} => ${a.horas}`); }
  const E = (l) => ["Escavadeira Cat 320D 2018", `${l} | Horímetro 4.500`, "R$ 350.000", R].join("\n");
  for (const l of [
    "Vendo ou troco em Feira de Santana", "Vendo ou troco em Santana de Parnaíba", "Vendo ou troco em Lagoa Santa", "Vendo ou troco em Casa Branca", "Vendo ou troco em Santa Fé do Sul",
    "Vendo ou troco em Rio Verde/GO", "Vendo ou troco em Rio Verde GO", "Vendo ou troco em Rio Verde, GO", "Vendo ou troco em Rio Verde (GO)", "Vendo ou troco em Rio Verde - GO", "Vendo ou troco em Cuiabá-MT",
    "Vendo ou troco na região de Rio Verde", "Vendo ou troco no interior de Goiás", "Vendo ou troco por motivo de saúde. Atendimento 08:00 às 18:00", "Vendo ou troco por motivo de saúde, escavadeira revisada",
    "Dou garantia de 6 meses", "Dou lote de peças", "Dou esteira nova", "Dou desconto à vista", "Aceito Ônix", "Aceito Pálio", "Aceito carro, motor Cummins", "Vendo ou troco com motor Perkins",
  ]) { const a = lerAnuncio(E(l)); if (a.horas !== "4.500 h" || a.ano !== "2018") le.push(`${l} => ${a.ano}|${a.horas}`); }
  assert.deepEqual(bloqueia, []);
  assert.deepEqual(le, []);
  assert.equal(lerAnuncio("ESCAVADEIRA CAT 320D • Condições: laudo cautelar • Aceito troca • Atendimento 08:00 às 18:00 • Horímetro: 4.500\nR$ 350.000\n" + R).horas, "4.500 h");
  // a máquina da linha seguinte conserva as próprias horas; só as 6.800 h do trator da troca ficam de fora
  assert.equal(lerAnuncio("Vendo ou troco em Rio Verde GO por trator até 6.800 h\nEscavadeira Cat 320D\nAno 2018\n4.500 h\nR$ 300.000\n" + R).horas, "4.500 h");
  // "Vende-se ou troca-se" na mesma linha da cidade não apaga a cidade; sozinho na linha não vira a cidade "Vende"
  for (const x of ["Vende-se ou troca-se - Rio Verde - GO", "Vende-se ou troca-se, Rio Verde - GO\nESCAVADEIRA CAT 320D\nAno 2018", "Vende-se ou troca-se\nRio Verde - GO"]) assert.equal(lerAnuncio(x).cidadePublica, "Rio Verde - GO", x);
  assert.equal(lerAnuncio("TRATOR VALTRA BM 125\nVende-se ou troca-se\nHorímetro 3.200\nR$ 150.000").local, "");
  // custo: 700 trechos "por dinheiro - " seguidos (10.000 caracteres) eram 1,4 s
  const t0 = Date.now();
  lerAnuncio(["Escavadeira Cat 320D 2018 - Vendo ou troco " + "por dinheiro - ".repeat(700), "Ano 2018", "4.500 h", "R$ 300.000", R].join("\n"));
  assert.ok(Date.now() - t0 < 1200);
});

test('rodada 22 (pós-verificação): campo rotulado com milhar depois da cidade, palavra depois da cidade, UF em minúsculas/por extenso, cidade longa, segmento neutro na "Condição:", "Dou" + carro ou máquina sem artigo', () => {
  const R = "Rio Verde - GO";
  // 4.500 (milhar) é valor, nunca modelo: horas e ano depois do slogan com cidade continuam
  const le = [];
  const L = (linha) => lerAnuncio(["ESCAVADEIRA CAT 320D", linha, "R$ 350.000", R].join("\n"));
  for (const l of [
    "Vendo ou troco em Rio Verde GO. Horímetro 4.500", "Vendo ou troco em Rio Verde/GO. 4.500 horas", "Vendo ou troco em Rio Verde. Ano 2018 - Horímetro 4.500", "Vendo ou troco em Rio Verde. Financio - Ano 2018 - Horímetro 4.500",
    "Vendo ou troco em Rio Verde GO. Ano 2018, Horímetro 4.500", "Vendo ou troco em Rio Verde. 4.500 horas, ano 2018", "Vendo ou troco em Rio Verde. Aceito troca - Ano 2018 - Horímetro 4.500", "Vende-se ou troca-se em Rio Verde - GO: Ano 2018 - Horímetro 4.500",
  ]) { const a = L(l); if (a.horas !== "4.500 h" || (/2018/.test(l) && a.ano !== "2018")) le.push(`${l} => ${a.ano}|${a.horas}`); }
  const E = (l) => ["Escavadeira Cat 320D 2018", `${l} | Horímetro 4.500`, "R$ 350.000", R].join("\n");
  for (const l of [
    "Vendo ou troco em Rio Verde por motivo de saúde", "Vendo ou troco em Rio Verde e região", "Vendo ou troco em Rio Verde com garantia", "Vendo ou troco em Rio Verde e Goiânia", "Vendo ou troco em rio verde go", "Vendo ou troco em Rio Verde Goiás",
    "Vendo ou troco em São José do Rio Preto", "Vendo ou troco em Rio Verde/GO ou Goiânia/GO", "Vendo ou troco em Rio Verde GO urgente", "Vendo ou troco em Rio Verde por 150 mil", "Vendo ou troco em Rio Verde, Pará",
  ]) { const a = lerAnuncio(E(l)); if (a.horas !== "4.500 h" || a.ano !== "2018") le.push(`${l} => ${a.ano}|${a.horas}`); }
  for (const x of ["Frete Grátis", "Atendimento Seg a Sex", "Atendimento Personalizado", "Rio Verde - GO", "Goiânia - GO"]) {
    const a = lerAnuncio(`ESCAVADEIRA CAT 320D • Condição: aceito troca • ${x} • Horímetro: 4.500\nR$ 350.000\n${R}`);
    if (a.horas !== "4.500 h") le.push(`Condição | ${x} => ${a.horas}`);
  }
  assert.deepEqual(le, []);
  // o que segue bloqueando: palavra solta depois da cidade que não é preposição nem complemento do local; objeto do segmento seguinte na "Condição:"
  const bloqueia = [];
  const C = (l) => ["ESCAVADEIRA CAT 320D", `${l} | 90.000 km`, "R$ 350.000", R].join("\n");
  for (const l of [
    "Vendo ou troco em Rio Verde ou Hilux SRV 2016", "Vendo ou troco em Rio Verde GO Hilux 2016", "Vendo ou troco em rio verde go hilux 2016", "Vendo ou troco em Rio Verde para trator", "Vendo ou troco em Rio Verde ou por trator",
    "Vendo ou troco em Rio Verde e região por trator", "Vendo ou troco em Cuiabá-MT tipo trator", "Vendo ou troco em Rio Verde, Hilux 2016", "Vendo ou troco por motivo de saúde. Dou Corsa", "Vendo ou troco por motivo de saúde. Dou Celta",
    "Vendo ou troco por motivo de saúde. Dou Biz", "Vendo ou troco por motivo de saúde. Dou D6", "Vendo ou troco por motivo de saúde. Dou MF 275 2016", "Dou Corsa", "Dou Fusca", "Dou Ônix", "Dou MF 275", "Dou BM 125",
  ]) { const a = lerAnuncio(C(l)); if (a.horas !== "") bloqueia.push(`${l} => ${a.horas}`); }
  for (const x of ["Weidemann 2016", "Case 580", "Frete Hilux", "Carlos 99999-9999"]) {
    const a = lerAnuncio(`ESCAVADEIRA CAT 320D • Condição: aceito troca • ${x} • Horímetro: 7.777\nR$ 350.000\n${R}`);
    if (a.horas !== "") bloqueia.push(`Condição | ${x} => ${a.horas}`);
  }
  for (const l of [
    "Dou três carretas", "Dou 2 carretas", "Dou duas Scanias", "Dou dois Valtras", "Dou outro trator", "Dou o outro trator", "Dou um velho trator", "Dou mais um trator", "Dou um Ferguson 265", "Dou um Yanmar", "Dou uma PC 200", "Dou uma PC-200",
    "Dou um 3CX", "Dou um BM 100", "Dou um pulverizador", "Dou uma colheitadeira", "Dou uma Fiorino 2014", "Dou um Pálio 2012", "Dou um Ônix 2016", "Dou uma esteira revisada", "Dou uma esteira em ótimo estado",
  ]) { const a = lerAnuncio(C(l)); if (a.horas !== "") bloqueia.push(`${l} => ${a.horas}`); }
  // "Entrada:" no meio da linha, depois de ponto, abre outro trecho (como "Condição:")
  for (const x of ["Vendo ou troco. Entrada: Hilux | 90.000 km\nESCAVADEIRA CAT 320D", "Vendo. Entrada: Hilux | 90.000 km\nESCAVADEIRA CAT 320D", "Vendo ou troco por motivo de saúde. Entrada: Hilux | 90.000 km\nESCAVADEIRA CAT 320D", "ESCAVADEIRA CAT 320D. Entrada: Hilux | 90.000 km"]) {
    const a = lerAnuncio(`${x}\nR$ 350.000\n${R}`);
    if (a.horas !== "") bloqueia.push(`${x.split("\n")[0]} => ${a.horas}`);
  }
  assert.deepEqual(bloqueia, []);
  // brindes e peças depois de "Dou" não bloqueiam as horas da própria máquina
  for (const l of ["Dou a NR12", "Dou uma NR 12", "Dou lote de pneus novos", "Dou lote de ferramentas", "Dou uma esteira reserva", "Dou duas esteiras reserva", "Dou esteira nova", "Dou 2 anos de garantia", "Dou 5% de desconto", "Dou 10 dias de teste", "Dou frete grátis até 300 km", "Dou um motor reserva", "Dou uma revisão completa"]) {
    const a = lerAnuncio(E(l));
    assert.equal(a.horas, "4.500 h", l);
  }
  // título, ano e horas de quem vem depois de "Dou" sem artigo não viram os da máquina à venda
  for (const l of ["Dou MF 275 2016 7.777 h", "Dou D6 | Ano 2016", "Dou Corsa | 2012"]) {
    const a = lerAnuncio(`Vendo ou troco!\n${l}\nESCAVADEIRA CAT 320D\nR$ 400.000\n${R}`);
    assert.equal(a.titulo, "ESCAVADEIRA CAT 320D", l);
    assert.equal(a.ano, "", l);
    assert.equal(a.horas, "", l);
  }
  // campos rotulados separados por "|" ou por ponto depois do slogan com cidade; "Pego outro/um trator" é objeto de troca
  const A = (x) => lerAnuncio(x);
  assert.deepEqual([A("Escavadeira Cat 320D\nVendo ou troco em Rio Verde e região | Ano 2018 | Horímetro 4.500 h | R$ 300.000").ano, A("Escavadeira Cat 320D\nVendo ou troco em Rio Verde e região | Ano 2018 | Horímetro 4.500 h | R$ 300.000").horas], ["2018", "4.500 h"]);
  assert.deepEqual([A("Escavadeira Cat 320D\nVendo ou troco em Rio Verde GO. Ano 2013. Horímetro 8.900 h").ano, A("Escavadeira Cat 320D\nVendo ou troco em Rio Verde GO. Ano 2013. Horímetro 8.900 h").horas], ["2013", "8.900 h"]);
  assert.equal(A("Escavadeira Cat 320D\nVendo ou troco em Rio Verde, Horímetro 3.200").horas, "3.200 h");
  assert.equal(A("Escavadeira Cat 320D | Condição: aceito carro | Rio Verde - GO | Ano 2018 | Horímetro 4.500 h").horas, "4.500 h");
  for (const o of ["Pego outro trator 2016 7.777 h", "Pego um trator 2016 7.777 h", "Pego mais um trator 7.777 h", "Pego uma retro 2016 7.777 h"]) {
    const a = A(`Trator New Holland TL75. ${o}\nAno: 2012\n4.500 horas\nCasa Branca - SP`);
    assert.deepEqual([a.ano, a.horas], ["2012", "4.500 h"], o);
  }
  for (const o of ["Pego a máquina no local", "Pego o contato", "Pego uma foto"]) assert.equal(A(`Trator New Holland TL75\nAno: 2012\n4.500 horas\n${o}\nCasa Branca - SP`).horas, "4.500 h", o);
  // "Vende-se ou troca-se, Rio Verde - GO": o separador original é preservado no campo privado
  assert.equal(lerAnuncio("ESCAVADEIRA CAT 320D\nVende-se ou troca-se, Rio Verde - GO").local, "Vende-se, Rio Verde - GO");
  // custo: "Rio Verde GO" encadeado mil vezes
  const t0 = Date.now();
  lerAnuncio(["Escavadeira Cat 320D 2018", "Vendo ou troco em " + "Rio Verde GO ".repeat(1000) + "Hilux | 90.000 km", "R$ 300.000", R].join("\n"));
  assert.ok(Date.now() - t0 < 1200);
});

test('rodada 23 (pós-verificação): "Dou" bloqueia por padrão, milhar só é valor com unidade ou rótulo, estado e segunda cidade depois do local, "Entrada:"/"Condição:" depois do slogan, "| por …" no segmento seguinte', () => {
  const R = "Rio Verde - GO";
  const M = (l) => ["ESCAVADEIRA CAT 320D", l, "R$ 350.000", R].join("\n"); // máquina à venda sem horas nem ano próprios: nada do que vier na linha de troca pode virar dado dela
  const vaza = [];
  for (const l of [
    "Vendo ou troco em Rio Verde e região, Goiás, trator 2016 7.777 h", "Vendo ou troco em Rio Verde GO, Jataí, trator 2016 7.777 h", "Vendo ou troco em Rio Verde urgente, Goiás, trator 2016 7.777 h",
    "Vendo ou troco em Rio Verde. Dou um compactador 2016 7.777 h", "Vendo ou troco em Rio Verde. Dou um telehandler 7.777 h", "Vendo ou troco em Rio Verde. Dou uma niveladora 2012 7.777 h",
    "Vendo ou troco em Rio Verde. Dou 580K 2012 7.777 h", "Vendo ou troco em Rio Verde. Pago com um compactador 2016 7.777 h", "Vendo ou troco em Rio Verde GO. Dou um microtrator 2016 7.777 h",
    "Vendo ou troco por motivo de saúde, dou um Argo 2016 90.000 km", "Vendo ou troco | por trator | 7.777 h", "Vendo ou troco | por Pálio 2011 7.777 h", "Vendo ou troco em Rio Verde GO | por Pálio 2011 7.777 h",
    "Vendo ou troco. Pego outro trator | 7.777 h", "Vendo ou troco. Pego um trator | 7.777 h", "Vendo ou troco. Pego dois tratores | 7.777 h", "Vendo ou troco. Pego Case 580L | 7.777 h", "Vende-se ou troca-se. Pego outro trator 2016 | 7.777 h",
    "Dou um compactador | 7.777 h", "Dou um compressor | 7.777 h", "Dou um telehandler | 7.777 h", "Dou uma mini carregadeira | 7.777 h", "Dou uma 320 | 7.777 h", "Dou o meu antigo Valtra | 7.777 h", "Dou nosso Valtra | 7.777 h",
    "Dou um Sany | 7.777 h", "Dou um Doosan | 7.777 h", "Dou uma Caterpillar D6 2010 | 7.777 h", "Dou uma Sany SY215 2016 | 7.777 h",
    "Dou um Argo | 90.000 km", "Dou um Kwid | 90.000 km", "Dou uma Fazer | 90.000 km", "Dou uma Sprinter | 90.000 km",
    "Pego um Valtra | 7.777 h", "Pego um outro trator | 7.777 h", "Pego dois tratores | 7.777 h", "Pego mais um trator | 7.777 h", "Pego uma carreta | 90.000 km", "Pego um Corolla | 90.000 km",
  ]) { const a = lerAnuncio(M(l)); if (a.horas !== "" || a.ano !== "" || a.titulo !== "ESCAVADEIRA CAT 320D") vaza.push(`${l} => ${a.titulo}|${a.ano}|${a.horas}`); }
  assert.deepEqual(vaza, []);
  // o "| por …" no segmento seguinte continua o slogan: as horas que sobram são as da máquina da linha de baixo
  for (const l of ["Vendo ou troco | por trator | 7.777 h", "Vendo ou troco em Rio Verde GO | por Hilux 2011 7.777 h"]) {
    const a = lerAnuncio(["Caminhão Volvo FH 540", l, "Ano 2018", "4500 horas", "R$ 350.000", R].join("\n"));
    assert.deepEqual([a.titulo, a.ano, a.horas], ["Caminhão Volvo FH 540", "2018", "4500 h"], l);
  }
  // modelo com ponto de milhar sem unidade nem rótulo ("Mercedes 1.113", "Ford 6.600") continua sendo modelo: o "Ano" do segmento seguinte é dele
  for (const l of ["Aceito troca: Mercedes 1.113 | Ano 2016", "Aceito troca - Ford 6.600 | Ano 2016", "Aceito troca: LP 1.113 | Ano 2016", "Dou MB 1.113 | Ano 2016"]) assert.equal(lerAnuncio(M(l)).ano, "", l);
  // "Pego Case 580L 2008 9.500 h" depois do slogan é troca: o título e as horas vêm das linhas de baixo
  for (const l of ["Vendo ou troco. Pego Case 580L 2008 9.500 h", "Vende-se ou troca-se. Pego Case 580L 2008 9.500 h"]) {
    const a = lerAnuncio([l, "Escavadeira Hyundai R160 2014", "Ano 2014", "4.500 horas", "R$ 280.000"].join("\n"));
    assert.deepEqual([a.titulo, a.ano, a.horas], ["Escavadeira Hyundai R160 2014", "2014", "4.500 h"], l);
  }
  // formatos comuns que seguem lendo ano e horas
  const le = [];
  for (const [l, ano] of [
    ["Vendo ou troco em Rio Verde, Goiás Ano 2018 Horímetro 4.500 h", "2018"], ["Vendo ou troco em Cuiabá - Mato Grosso Horímetro 4.500", ""], ["Vendo ou troco em Rio Verde - Goiás Ano 2018 Horímetro 4.500", "2018"],
    ["Vendo ou troco em Rio Verde à vista Horímetro 4.500 h", ""], ["Vendo ou troco em Rio Verde GO Ano 2018 Horímetro 4.500 h", "2018"], ["Vendo ou troco em Rio Verde ou em Jataí Horímetro 4.500 h", ""],
    ["Vendo ou troco em Rio Verde e região, Goiás Ano 2018 Horímetro 4.500 h", "2018"], ["Vendo ou troco em Rio Verde GO, Jataí Ano 2018 Horímetro 4.500 h", "2018"],
    ["Vendo ou troco. Entrada: Pix | Ano 2018 | Horímetro 4.500", "2018"], ["Aceito troca. Entrada: 30% | Ano 2018 | Horímetro 4.500", "2018"],
    ["Vendo ou troco. Condição: aceito troca | Ano 2018 | Horímetro 4.500", "2018"], ["Vendo ou troco. Condição: aceito troca | Ótimo estado | Ano 2018 | Horímetro 4.500", "2018"],
  ]) { const a = lerAnuncio(M(l)); if (a.horas !== "4.500 h" || a.ano !== ano) le.push(`${l} => ${a.ano}|${a.horas}`); }
  assert.deepEqual(le, []);
  // brindes e garantia depois de "Dou" não bloqueiam; "Pega um trator de esteira pesado" é descrição da máquina
  for (const l of ["Dou um guincho de brinde", "Dou garantia", "Dou 6 meses de garantia", "Dou nota fiscal e documentação", "Dou um ano de garantia", "Pega um trator de esteira pesado"]) {
    assert.equal(lerAnuncio(["Escavadeira Cat 320D 2018", `${l} | 4.500 h`, "R$ 350.000", R].join("\n")).horas, "4.500 h", l);
  }
  // "Vende-se ou troca-se" + cidade com qualquer separador: a cidade pública continua lida
  for (const l of ["Vende-se ou troca-se: Rio Verde - GO", "Vende-se ou troca-se. Rio Verde - GO", "Vende-se ou troca-se, Rio Verde - GO", "Vende-se ou troca-se - Rio Verde - GO"]) {
    assert.equal(lerAnuncio([l, "Escavadeira Hyundai R160 2014", "Ano 2014", "4.500 horas", "R$ 280.000"].join("\n")).cidadePublica, "Rio Verde - GO", l);
  }
  // custo: "| por x" encadeado dois mil vezes e vírgula + cidade encadeada
  const t0 = Date.now();
  lerAnuncio(["Escavadeira Cat 320D 2018", "Vendo ou troco " + "| por x ".repeat(2000) + "| 4.500 h", R].join("\n"));
  lerAnuncio(["Escavadeira Cat 320D 2018", "Vendo ou troco em Rio Verde" + ", Jataí".repeat(2000) + ", trator 7.777 h", R].join("\n"));
  assert.ok(Date.now() - t0 < 1500);
});

test('rodada 24 (pós-verificação): "Entrada:" com pagamento e objeto, ano da "Condição:", "Pego" nega por padrão, milhar de valor, "p/" depois de pipe, "à vista … ou por"', () => {
  const R = "Rio Verde - GO";
  const M = (l) => ["ESCAVADEIRA CAT 320D", l, "R$ 350.000", R].join("\n"); // máquina à venda sem horas nem ano próprios: nada da linha de troca pode virar dado dela
  const vaza = [];
  for (const l of [
    "Entrada: pix ou Hilux 2016 | 90.000 km", "Entrada: dinheiro ou carro | 90.000 km", "Entrada: pix ou trator Valtra | 7.777 h", "Entrada: 30% ou trator Valtra | 7.777 h", "Entrada: pix ou Hilux | Ano 2016",
    "Vendo ou troco | Entrada: pix ou Hilux | 90.000 km | Ano 2018", "Aceito troca | Entrada: pix ou trator Valtra | 7.777 h",
    "Condição: aceito carro | Ano 2016", "Condição: aceito troca | Hilux 2016 | Ano 2012",
    "Vendo ou troco. Pego Caterpillar D6 2012 7.777 h", "Vendo ou troco. Pego seu trator Valtra BM 125 2012 7.777 h", "Vendo ou troco. Pego um 580L 7.777 h", "Vendo ou troco. Pego tbm um trator 7.777 h",
    "Vendo ou troco. Pego também outro trator | 7.777 h", "Vendo ou troco. Pego mini escavadeira 7.777 h", "Vendo ou troco. Pega-se outro trator 7.777 h", "Pego qualquer trator | 7.777 h", "Pego dois tratores | 7.777 h",
    "Vendo ou troco | p/ trator | 7.777 h", "Vendo ou permuto | por trator | 7.777 h", "Vendo ou permuto | por Hilux 2016 | 90.000 km",
    "Vendo ou troco em Rio Verde GO à vista 150 mil ou por Case 580N 2012 | 7.777 h", "Dou meu Gol 2010 80.000 km como garantia", "Dou meu Corsa 2008 90.000 km e dou 6 meses de garantia",
  ]) { const a = lerAnuncio(l.startsWith("Entrada") || l.startsWith("Condição") ? [`ESCAVADEIRA CAT 320D | ${l}`, "R$ 350.000", R].join("\n") : M(l)); if (a.horas !== "" || a.ano !== "" || a.titulo !== "ESCAVADEIRA CAT 320D") vaza.push(`${l} => ${a.titulo}|${a.ano}|${a.horas}`); }
  assert.deepEqual(vaza, []);
  // formatos comuns que seguem lendo ano e horas (e não podem voltar a bloquear)
  const le = [];
  for (const [l, ano] of [
    ["Dou testes | Ano 2016", "2016"], ["Dou todos os documentos | Ano 2016", "2016"], ["Dou ótimo desconto | Ano 2016", "2016"], ["Dou de brinde um martelo hidráulico | Ano 2016", "2016"], ["Dou um bom desconto | Ano 2016", "2016"],
    ["Dou o laudo | Ano 2016", "2016"], ["Pego e entrego | Ano 2016", "2016"], ["Pego pix e cartão | Ano 2016", "2016"], ["Pegamos propostas | Ano 2016", "2016"], ["Pego a máquina no local | Ano 2016", "2016"],
    ["Pego na sua cidade | Ano 2016", "2016"], ["Pegamos obras de terraplenagem | Ano 2016", "2016"], ["Vendo ou troco. Pego e entrego | Ano 2016", "2016"], ["Vendo ou troco. Pego financiamento | Ano 2016", "2016"],
    ["Aceito troca 8.500 | Ano 2016", "2016"], ["Aceito troca, volta: 8.500 | Ano 2016", "2016"], ["Aceito troca. Pago a diferença: 8.500 | Ano 2016", "2016"],
    ["Entrada: pix | Ano 2016", "2016"], ["Entrada: 30% | Ano 2016", "2016"], ["Entrada 20% e o restante via FINAME/BNDES | Ano 2016", "2016"], ["Entrada: 20 mil, restante em 36x | Ano 2016", "2016"],
    ["Entrada facilitada. Financio. Dou garantia | Ano 2016", "2016"], ["Condição: aceito troca | Ano 2016", "2016"], ["Condição: aceito troca | Ótimo estado | Ano 2016", "2016"],
    ["Vendo ou troco | por motivo de saúde | Ano 2016", "2016"], ["Vendo ou troco - Rio Verde - GO | Ano 2016", "2016"],
  ]) { const a = lerAnuncio(/^(?:Entrada|Condição)/.test(l) ? [`ESCAVADEIRA CAT 320D | ${l} | Horímetro 4.500`, "R$ 350.000", R].join("\n") : ["ESCAVADEIRA CAT 320D", l, "Horímetro 4.500", "R$ 350.000", R].join("\n")); if (a.ano !== ano || a.horas !== "4.500 h") le.push(`${l} => ${a.ano}|${a.horas}`); }
  assert.deepEqual(le, []);
  // "Vendo Escavadeira Cat 320D, dou todos os documentos. Ano 2018, 4.500 horas": "Dou" com documentos no meio da frase não apaga os dados
  const d = lerAnuncio("Vendo Escavadeira Cat 320D, dou todos os documentos. Ano 2018, 4.500 horas. Rio Verde - GO");
  assert.deepEqual([d.titulo, d.ano, d.horas], ["Escavadeira Cat 320D", "2018", "4.500 h"]);
  // modelo com ponto de milhar depois de marca continua modelo (o "Ano" é do carro), e "Aceito troca 8.500" lê as horas da máquina
  for (const l of ["Aceito troca: Mercedes 1.113 | Ano 2016", "Aceito troca - Ford 6.600 | Ano 2016", "Aceito troca em Case 1.150 | 7.777 h"]) { const a = lerAnuncio(M(l)); assert.equal(a.ano + a.horas, "", l); }
  assert.equal(lerAnuncio(["ESCAVADEIRA CAT 320D", "Aceito troca 8.500 | 4.500 h", R].join("\n")).horas, "4.500 h");
  // "Vendo ou troco - Rio Verde - GO" volta a dar a cidade pública; "Vende-se ou troca-se | Rio Verde - GO" não deixa " - |" no campo privado
  for (const l of ["Vendo ou troco - Rio Verde - GO", "Vendo ou troco, Rio Verde - GO", "Vende-se ou troca-se - Rio Verde - GO"]) assert.equal(lerAnuncio(["ESCAVADEIRA CAT 320D", l, "Ano 2018"].join("\n")).cidadePublica, "Rio Verde - GO", l);
  assert.ok(!/-\s*\|/.test(lerAnuncio("ESCAVADEIRA CAT 320D\nVende-se ou troca-se | Rio Verde - GO").local));
  // custo: "Pego um" e "Entrada: pix ou" encadeados, milhar repetido e "p/" repetido
  const t0 = Date.now();
  lerAnuncio("Vendo ou troco. " + "Pego um ".repeat(1250) + "trator | 7.777 h");
  lerAnuncio("ESCAVADEIRA CAT 320D\n" + "Entrada: pix ou ".repeat(600) + "Hilux | 7.777 h");
  lerAnuncio("ESCAVADEIRA CAT 320D\nAceito troca " + "1.111 ".repeat(1500) + "| 7.777 h");
  lerAnuncio("Vendo ou troco | p/ trator ".repeat(500) + "| 7.777 h");
  assert.ok(Date.now() - t0 < 2500);
});

test('rodada 25 (pós-verificação): "Pego"/"Dou" benignos com forma de pagamento e objeto adiante, "Entrada" com vocabulário de pagamento, preposição depois do separador do slogan', () => {
  const R = "Rio Verde - GO";
  const M = (l) => ["ESCAVADEIRA CAT 320D", l, "R$ 350.000", R].join("\n"); // máquina sem horas nem ano próprios: nada da linha de troca pode virar dado dela
  const P = (l) => [l, "ESCAVADEIRA CAT 320D", "R$ 350.000", R].join("\n"); // a linha de troca vem antes: não pode virar título
  const vaza = [];
  for (const l of [
    "Vendo ou troco. Pego pix e Case 580N 2012 | 7.777 h", "Vendo ou troco. Pego dinheiro e trator Valtra BM 125 2012 7.777 h", "Vendo ou troco. Pego até 100 mil em Case 580N 2012 | 7.777 h",
    "Vendo ou troco. Pego entrada de trator Valtra BM 125 2012 com 7.777 horas", "Vendo ou troco. Pego entrada de Hilux 2016 | 90.000 km", "Vendo ou troco. Pego sinal de 10 mil e Case 580N 2012 | 7.777 h",
    "Vendo ou troco. Pego uma máquina no local | 7.777 h", "Dou o máximo desconto e meu Gol 2010 80.000 km", "Dou preço e uma Hilux 2016 | 90.000 km",
  ]) for (const t of [M(l), P(l)]) { const a = lerAnuncio(t); if (a.horas !== "" || a.ano !== "" || a.titulo !== "ESCAVADEIRA CAT 320D") vaza.push(`${l} => ${a.titulo}|${a.ano}|${a.horas}`); }
  for (const l of [
    "Vendo ou troco | pra trator | 7.777 h", "Vendo ou troco | para trator | 7.777 h", "Vendo ou troco | p/trator | 7.777 h", "Vende-se ou troca-se | pra trator | 7.777 h", "Vendo ou troco • pra trator • 7.777 h",
    "Vendo ou troco! | p/ trator | 7.777 h", "Vendo ou troco! pelo trator | 7.777 h", "Vendo ou troco ✅ | pra trator | 7.777 h",
    "Dou de brinde um martelo hidráulico 2019 com 800 h", "Dou de brinde um Corsa 2008 90.000 km", "Dou um Gol de brinde 2010 80.000 km",
    "Entrada: pix. Hilux 2016 | 90.000 km", "Entrada: pix ou Hilux 2016 | 90.000 km", "Entrada: 30% + Hilux 2016 | 90.000 km",
  ]) { const a = lerAnuncio(/^Entrada/.test(l) ? [`ESCAVADEIRA CAT 320D | ${l}`, "R$ 350.000", R].join("\n") : M(l)); if (a.horas !== "" || a.ano !== "" || a.titulo !== "ESCAVADEIRA CAT 320D") vaza.push(`${l} => ${a.titulo}|${a.ano}|${a.horas}`); }
  assert.deepEqual(vaza, []);
  // formatos comuns que a rodada 24 passou a bloquear (e não podem voltar a bloquear): ano e horas da máquina continuam
  const le = [];
  for (const l of [
    "Vendo ou troco, pego e entrego | Ano 2016", "Pego e entrego | Ano 2016", "Pego carta de crédito | Ano 2016", "Pego no pix | Ano 2016", "Pego em 12x | Ano 2016", "Pego a máquina onde estiver | Ano 2016",
    "Pego na obra | Ano 2016", "Pego e envio | Ano 2016", "Pego sem problema | Ano 2016", "Motor pegando forte | Ano 2016", "Máquina pegando pesado | Ano 2016", "Motor pegando de primeira | Ano 2016",
    "Dou 10 mil de desconto | Ano 2016", "Dou R$ 5.000 de desconto | Ano 2016", "Dou 2 mil de brinde | Ano 2016", "Dou mais 5 mil de desconto | Ano 2016", "Dou 5% de desconto à vista | Ano 2016",
    "Dou pleno suporte | Ano 2016", "Dou duas chaves | Ano 2016", "Dou os laudos | Ano 2016", "Dou um baita desconto | Ano 2016", "Dou condição especial | Ano 2016", "Dou como brinde um martelo | Ano 2016",
    "Entrada facilitada, aceito troca | Ano 2016", "Entrada facilitada, pronta entrega | Ano 2016", "Entrada facilitada, garantia de 6 meses | Ano 2016", "Entrada 30% c/ saldo em 36x | Ano 2016",
    "Entrada: 20% + saldo p/ 36x | Ano 2016", "Entrada 30% s/ juros | Ano 2016", "Entrada 30% (c/ Finame) | Ano 2016", "Entrada: 30% via TED | Ano 2016", "Entrada 30% na entrega | Ano 2016",
    "Entrada 30% sobre o valor | Ano 2016", "Entrada 30% do valor da máquina | Ano 2016", "Entrada + parcelas mensais | Ano 2016", "Entrada 60.000 + prestações mensais | Ano 2016",
    "Entrada 30% Plano Safra | Ano 2016", "Entrada 30 por cento | Ano 2016", "Entrada 30% + financiamento Sicredi | Ano 2016", "Entrada de 30% e parcelas mensais | Ano 2016",
    "Vendo ou troco | p/ levar hoje | Ano 2016", "Vendo ou troco | p/ mais informações | Ano 2016", "Vendo ou troco p/urgência | Ano 2016", "Vendo ou troco em Rio Verde GO à vista por pix | Ano 2016",
    "Vendo ou troco em Rio Verde GO Valor 150.000 por favor | Ano 2016",
  ]) { const a = lerAnuncio(/^Entrada/.test(l) ? [`ESCAVADEIRA CAT 320D | ${l} | Horímetro 4.500`, "R$ 350.000", R].join("\n") : ["ESCAVADEIRA CAT 320D", l, "Horímetro 4.500", "R$ 350.000", R].join("\n")); if (a.ano !== "2016" || a.horas !== "4.500 h") le.push(`${l} => ${a.ano}|${a.horas}`); }
  assert.deepEqual(le, []);
  // "Dou 10 mil de desconto" no começo ou no meio da linha não apaga título, ano e horas da máquina
  for (const t of ["Dou 10 mil de desconto. Escavadeira Cat 320D 2018 - 4.500 horas", "Dou R$ 5.000 de desconto | Escavadeira Cat 320D 2018 | 4.500 h", "Escavadeira Cat 320D 2018, dou 5 mil de desconto, 4.500 horas"]) {
    const a = lerAnuncio([t, "R$ 250.000", R].join("\n"));
    assert.deepEqual([a.titulo, a.ano, a.horas], ["Escavadeira Cat 320D 2018", "2018", "4.500 h"], t);
  }
  // o presente que o vendedor dá junto não é a máquina: as horas do anúncio continuam sendo as da linha própria
  assert.equal(lerAnuncio(["ESCAVADEIRA CAT 320D 2018 - Dou de presente um trator Valtra BH180 2014 com 5.800 h", "4.500 h", "R$ 300.000", R].join("\n")).horas, "4.500 h");
  // cidade pública depois do slogan "-se" com separador que não é pipe
  for (const l of ["Vende-se ou troca-se / Rio Verde - GO", "Vende-se ou troca-se ⭐ Rio Verde - GO", "Vende-se ou troca-se! Rio Verde - GO"]) assert.equal(lerAnuncio(["ESCAVADEIRA CAT 320D", l, "Ano 2018"].join("\n")).cidadePublica, "Rio Verde - GO", l);
  // custo: "Pego pix e", "Dou garantia e", "Entrada: 30%. Saldo…" e "p/ levar hoje" encadeados
  const t0 = Date.now();
  lerAnuncio("Vendo ou troco. " + "Pego pix e ".repeat(1500) + "trator | 7.777 h");
  lerAnuncio("ESCAVADEIRA CAT 320D\n" + "Dou garantia e ".repeat(1500) + "| 7.777 h");
  lerAnuncio("ESCAVADEIRA CAT 320D | Entrada: 30%. " + "Saldo em 36x. ".repeat(900) + "| Horímetro 4.500");
  lerAnuncio("Vendo ou troco ! p/ levar hoje ".repeat(400) + "| 4.500 h");
  assert.ok(Date.now() - t0 < 2500);
});
test('rodada 26 (pós-verificação): "Pego"/"Dou" benignos só valem sem objeto adiante, "pegando" no começo do segmento, "Entrada" nega por padrão com vocabulário de pagamento maior, "| por pix ou <objeto>", "| p/ mais um"', () => {
  // vazamentos: nada do objeto de troca (ano, horas, km, título) pode sobrar; a máquina à venda é a Escavadeira Cat 320D 2018 com 4.500 h
  const OBJETO = /case|580|hilux|kia|sportage|pajero|dynapac|ca250|bh ?180|valtra|corsa|gol\b|carreta|s[-/]?10|trator|carro|moto\b|caminh|equipamento|\bbem\b|2008|2010|2012|2014|2015|2016/i;
  const vaza = [];
  for (const t of [
    "Escavadeira Cat 320D\nR$ 480.000\nPego entrada e Kia Sportage 2014 | 80.000 km\nRio Verde - GO",
    "Escavadeira Cat 320D\nR$ 480.000\nPego sinal e Pajero 2012 | 150.000 km\nRio Verde - GO",
    "Pego pix e Dynapac CA250 2010 | 6.000 h\nEscavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO",
    "Pego entrada e BH 180 2014 | 5.800 h\nEscavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO",
    "Pego pix, cartão e Case 580N 2012 | 9.000 h\nEscavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO",
    "Pego cheque, Case 580N 2012 | 9.000 h\nEscavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO",
    "Pego pix / Case 580N 2012 | 9.000 h\nEscavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO",
    "Pego consórcio; Case 580N 2012 | 9.000 h\nEscavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO",
    "Pego via financiamento - trator Valtra BM 125 2014 | 7.777 h\nEscavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO",
    "Vendo ou troco | pegando trator | 7.777 h\nEscavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO",
    "Escavadeira Cat 320D\nR$ 480.000\nPegando trator | ano 2014 | 7.777 h\nRio Verde - GO",
    "Vendo ou troco • pegando trator • 7.777 h\nEscavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO",
    "Pegando outro trator | 7.777 h\nEscavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO",
    "Pegando trator | Valtra BM 125\nEscavadeira Cat 320D\nR$ 480.000\nRio Verde - GO",
    "Dou 10 mil de desconto se levar a carreta 2012 | 7.777 h\nEscavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO",
    "Dou 10 mil de desconto no Corsa 2008 90.000 km\nEscavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO",
    "Dou 5 mil de desconto em trator Valtra BM 125 2014 7.777 h\nEscavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO",
    "Dou 2 mil de brinde, um Gol 2010 80.000 km\nEscavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO",
    "Dou 10 mil de desconto se levar também o trator Valtra BM 125 2014 | 7.777 h\nEscavadeira Cat 320D\nR$ 480.000\nRio Verde - GO",
    "Escavadeira Cat 320D\nR$ 400.000 | Entrada: 30% + máquina ano 2012 com 7.777 horas\nRio Verde - GO",
    "Escavadeira Cat 320D\nR$ 400.000 | Entrada: pix ou máquina de 2012 | 7.777 h\nRio Verde - GO",
    "Escavadeira Cat 320D\nR$ 400.000 | Entrada: pix ou S-10 2012 | Ano 2012\nRio Verde - GO",
    "Escavadeira Cat 320D\nR$ 400.000 | Entrada 30% + S/10 2012 | Ano 2012\nRio Verde - GO",
    "Escavadeira Cat 320D\nR$ 400.000 | Entrada 50 mil + equipamento modelo 2012 | horímetro 7.777\nRio Verde - GO",
    "Escavadeira Cat 320D\nR$ 400.000 | Entrada 30% + bem ano 2012\nRio Verde - GO",
    "Vendo ou troco | por pix ou Case 580N 2012\nEscavadeira Cat 320D\nAno 2018\nHorímetro 4.500 h\nR$ 250.000\nRio Verde - GO",
    "Vendo ou troco | por pix ou Case 580N 2012\nEscavadeira Cat 320D 2018 - 4.500 horas\nR$ 250.000\nRio Verde - GO",
    "Escavadeira Cat 320D\nRio Verde - GO\nR$ 250.000\nVendo ou troco | por dinheiro ou trator | 7.777 h",
    "Escavadeira Cat 320D\nRio Verde - GO\nR$ 250.000\nVendo ou troco ! por pix e trator | 7.777 h",
    "Escavadeira Cat 320D\nRio Verde - GO\nR$ 250.000\nVendo ou troco em Rio Verde GO à vista por pix ou Case 580N 2012 | 7.777 h",
    "Escavadeira Cat 320D\nRio Verde - GO\nR$ 250.000\nVendo ou troco / pra Hilux | 90.000 km",
    "Escavadeira Cat 320D 2018 | Vendo ou troco » pra Hilux | 90.000 km",
    "Vendo ou troco | p/ mais um Case 580N 2012\nEscavadeira Cat 320D\nAno 2018\nHorímetro 4.500 h\nR$ 250.000\nRio Verde - GO",
    "Escavadeira Cat 320D 2018\nPego na entrada Hilux 2016 | 90.000 km\nRio Verde - GO",
    "Escavadeira Cat 320D 2018\nPego na entrada um trator 2012 | 7.777 h\nRio Verde - GO",
    "Escavadeira Cat 320D 2018\nPego na entrada um carro, moto ou caminhão | Ano 2015 | 90.000 km\nRio Verde - GO",
  ]) {
    const a = lerAnuncio(t);
    if (!["", "2018"].includes(a.ano) || !["", "4.500 h"].includes(a.horas) || OBJETO.test(a.titulo) || !["", "Rio Verde - GO"].includes(a.cidadePublica)) vaza.push(`${JSON.stringify(t)} => ${a.titulo}|${a.ano}|${a.horas}|${a.cidadePublica}`);
  }
  assert.deepEqual(vaza, []);
  // formatos comuns que não podem passar a bloquear: título, ano e horas da máquina continuam
  const perde = [];
  for (const t of [
    "Escavadeira Cat 320D 2018 | Dou garantia e a máquina vai revisada | 4.500 horas\nR$ 480.000\nRio Verde - GO",
    "Escavadeira Cat 320D\nDou garantia e a máquina vai revisada. Ano 2018, 4.500 horas\nRio Verde - GO",
    "Escavadeira Cat 320D • Pego e entrego com caminhão prancha • Ano 2018 • 4.500 horas\nR$ 480.000\nRio Verde - GO",
    "Escavadeira Cat 320D 2018 | Pego e entrego de caminhão | 4.500 horas\nRio Verde - GO",
    "Escavadeira Cat 320D 4.500 h, Pego entrada e parcelo em 36x\nAno 2018\nR$ 480.000\nRio Verde - GO",
    "Escavadeira Cat 320D - 4.500 horas - Pego entrada de 30%\nAno 2018\nRio Verde - GO",
    "Dou um martelo hidráulico de brinde! Escavadeira Cat 320D 2018 4.500 h\nRio Verde - GO",
    "ESCAVADEIRA CAT 320D | Entrada facilitada. Máquina revisada | Ano 2018 | Horímetro 4.500 h\nR$ 400.000\nRio Verde - GO",
    "ESCAVADEIRA CAT 320D | Entrada R$50.000 | Ano 2018 | Horímetro 4.500 h\nR$ 400.000\nRio Verde - GO",
    "ESCAVADEIRA CAT 320D | Entrada 10% + juros de 1,2% ao mês | Ano 2018 | Horímetro 4.500 h\nR$ 400.000\nRio Verde - GO",
    "ESCAVADEIRA CAT 320D | Entrada facilitada / Ano 2018 / Horímetro 4.500 h\nR$ 400.000\nRio Verde - GO",
    "ESCAVADEIRA CAT 320D | Entrada 30% + saldo em até 60x com carência de 6 meses | Ano 2018 | Horímetro 4.500 h\nR$ 400.000\nRio Verde - GO",
    "ESCAVADEIRA CAT 320D | Entrada de R$ 50 mil + financiamento pelo Banco John Deere | Ano 2018 | Horímetro 4.500 h\nR$ 400.000\nRio Verde - GO",
    "ESCAVADEIRA CAT 320D | Entrada 30% e saldo em 3 safras | Ano 2018 | Horímetro 4.500 h\nR$ 400.000\nRio Verde - GO",
    "ESCAVADEIRA CAT 320D | Entrada 30% + 1ª parcela em 30 dias | Ano 2018 | Horímetro 4.500 h\nR$ 400.000\nRio Verde - GO",
    "ESCAVADEIRA CAT 320D | Entrada 30% c/ saldo em 36x | Ano 2018 | Horímetro 4.500 h\nR$ 400.000\nRio Verde - GO",
    "ESCAVADEIRA CAT 320D | Entrada com financiamento | Ano 2018 | Horímetro 4.500 h\nR$ 400.000\nRio Verde - GO",
    "Escavadeira Cat 320D\nRio Verde - GO\nR$ 250.000\nVendo ou troco | pra investir | Ano 2018 | Horímetro 4.500 h",
    "Escavadeira Cat 320D\nRio Verde - GO\nR$ 250.000\nVendo ou troco | pra viajar | Ano 2018 | Horímetro 4.500 h",
    "Escavadeira Cat 320D\nRio Verde - GO\nR$ 250.000\nAceito troca!! Na região | Ano 2018 | Horímetro 4.500 h",
    "Escavadeira Cat 320D\nPego todas as formas de pagamento. Ano 2018, 4.500 horas\nRio Verde - GO",
    "Vendo ou troco, pego e entrego. Escavadeira Cat 320D Ano 2018, 4.500 horas\nRio Verde - GO",
    "Escavadeira Cat 320D\nDou 10 mil de desconto. Ano 2018 - 4.500 horas\nRio Verde - GO",
    "Escavadeira Cat 320D\nVendo ou troco, pego carta de crédito. Ano 2018, 4.500 horas\nRio Verde - GO",
    "Escavadeira Cat 320D 2018 - 4.500 horas, motor pegando forte\nRio Verde - GO",
    "Escavadeira Cat 320D\nPego pix e cartão em até 12x. Ano 2018, 4.500 horas\nRio Verde - GO",
    "Escavadeira Cat 320D\nDou garantia de 6 meses e levo de carreta. Ano 2018, 4.500 horas\nRio Verde - GO",
    "Escavadeira Cat 320D\nDou nota fiscal e o trator pronto. Ano 2018, 4.500 horas\nRio Verde - GO",
    "Escavadeira Cat 320D\nVendo ou troco por motivo de saúde. Ano 2018, 4.500 horas\nRio Verde - GO",
    "Escavadeira Cat 320D\nVende-se ou troca-se / Rio Verde - GO\nAno 2018\nHorímetro 4.500 h",
    "Escavadeira Cat 320D\nVendo ou troco em Rio Verde GO à vista por pix | Ano 2018 | Horímetro 4.500 h",
  ]) {
    const a = lerAnuncio(t);
    if (a.titulo.replace(/ 2018$/, "").toLowerCase() !== "escavadeira cat 320d" || a.ano !== "2018" || a.horas !== "4.500 h") perde.push(`${JSON.stringify(t)} => ${a.titulo}|${a.ano}|${a.horas}`);
  }
  assert.deepEqual(perde, []);
  // "/" e "»" depois do slogan valem como o pipe: a preposição seguida de objeto bloqueia e o dado seguinte é do objeto
  for (const l of ["Vendo ou troco / pra Case 580N 2012 | 9.000 h", "Vendo ou troco » pra Dynapac CA250 2010 | 6.000 h", "Vendo ou troco / pra um trator Valtra BM 125 2014 | 7.777 h", "Vendo ou troco » pra Hilux | 90.000 km", "Vendo ou troco / pra Corsa 2008 | 90.000 km"]) for (const t of [`${l}\nEscavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO`, `Escavadeira Cat 320D 2018 | ${l}\nRio Verde - GO`]) {
    const a = lerAnuncio(t);
    assert.ok(["", "2018"].includes(a.ano) && ["", "4.500 h"].includes(a.horas) && !OBJETO.test(a.titulo), t);
  }
  for (const sp of ["/", "»", "→", "►"]) for (const f of ["pra investir", "por motivo de saúde", "p/ urgência", "por pix", "pra levar hoje", "por favor"]) {
    const a = lerAnuncio(`Escavadeira Cat 320D 2018 | Vendo ou troco ${sp} ${f} | 4.500 h\nRio Verde - GO`);
    assert.deepEqual([a.ano, a.horas], ["2018", "4.500 h"], `${sp} ${f}`);
  }
  // " - " separa o título depois de "Dou <benigno>" e de "Vendo ou troco | pra investir"
  for (const t of [
    "Dou garantia - Escavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO", "Dou um guincho de brinde - Escavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO",
    "Dou um martelo hidráulico de brinde - Escavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO", "Dou todos os documentos - Escavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO",
    "Vendo ou troco | pra investir - Escavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO", "Vendo ou troco | pra viajar - Escavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO",
  ]) {
    const a = lerAnuncio(t);
    assert.deepEqual([a.titulo, a.ano, a.horas], ["Escavadeira Cat 320D 2018", "2018", "4.500 h"], t);
  }
  // com artigo depois do traço o objeto continua sendo objeto
  for (const t of ["Dou garantia - um Corsa 2008 90.000 km\nEscavadeira Cat 320D\nRio Verde - GO", "Dou garantia - meu Corsa 2008 | 90.000 km\nEscavadeira Cat 320D\nRio Verde - GO"]) {
    const a = lerAnuncio(t);
    assert.deepEqual([a.ano, a.horas], ["", ""], t);
  }
  // achados da verificação final: objeto depois de "e"/"se levar"/";" com ano rotulado ou "80 mil km", marca sem ano, "pegando" no começo, separadores "=>", "⇒", "[", aspas e "●" depois do slogan
  const vaza2 = [];
  for (const t of [
    "Dou 10 mil de desconto no pix e Case 580N, ano 2014\nEscavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO",
    "Escavadeira Cat 320D\nR$ 400.000\nPego entrada; Kia Sportage 80 mil km\nRio Verde - GO",
    "Escavadeira Cat 320D 2018 - 4.500 horas\nDou 5% de desconto e Volvo FH, ano 2014\nRio Verde - GO",
    "Pego pix e Kia Sportage, ano 2014, 80.000 km\nEscavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO",
    "Pegando pix e Dynapac CA 250\nEscavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO",
    "Dou 10 mil de desconto se levar Kia Sportage, ano 2014\nEscavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO",
    "Vendo ou troco => pra trator Valtra BM 125 2014 7.777 h\nEscavadeira Cat 320D 2018\n4.500 h\nRio Verde - GO",
    "Vende-se ou troca-se ⇒ p/ Case 580N 2012 9.000 h\nEscavadeira Cat 320D 2018\n4.500 h\nRio Verde - GO",
    "Escavadeira Cat 320D 2018 - VENDO OU TROCO [pra trator Valtra BM 125 2014 7.777 h]\n4.500 h\nRio Verde - GO",
    "Escavadeira Cat 320D 2018 - Vendo ou troco \"pra trator Valtra BM 125 2014 7.777 h\" - Rio Verde - GO\n4.500 h",
    "Vendo ou troco ● pra trator Valtra BM 125 | 7.777 h\nEscavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO",
  ]) {
    const a = lerAnuncio(t);
    if (!["", "2018"].includes(a.ano) || !["", "4.500 h"].includes(a.horas) || OBJETO.test(a.titulo) || /volvo|ca ?250|mercedes|jeep|compass|ranger/i.test(a.titulo)) vaza2.push(`${JSON.stringify(t)} => ${a.titulo}|${a.ano}|${a.horas}`);
  }
  assert.deepEqual(vaza2, []);
  // formatos comuns com "Dou garantia"/"Pego pix" que não podem perder título, ano e horas
  const perde2 = [];
  for (const t of [
    "Vendo Escavadeira Cat 320D 2018 e dou garantia, com 4.500 horas, Rio Verde - GO",
    "Vendo Escavadeira Cat 320D 2018, dou garantia de 3 meses, com 4.500 horas, em Rio Verde - GO",
    "Escavadeira Cat 320D 2018 | Dou garantia de 500 horas | 4.500 horas | Rio Verde - GO",
    "Dou garantia na máquina | Escavadeira Cat 320D 2018 | 4.500 horas | Rio Verde - GO\nR$ 350.000",
    "Escavadeira Cat 320D 2018 / Dou garantia / 4.500 horas / Rio Verde - GO",
    "Dou garantia de 6 meses na Escavadeira Cat 320D 2018 - 4.500 horas\nRio Verde - GO",
    "Dou garantia na Escavadeira Cat 320D 2018 - Horímetro 4.500\nRio Verde - GO",
    "Escavadeira Cat 320D 2018\nDou frete até sua fazenda. Horímetro 4.500\nRio Verde - GO",
    "Escavadeira Cat 320D / Pego pix / Ano 2018 / Horímetro 4.500\nRio Verde - GO",
    "Escavadeira Cat 320D 2018 | Vendo ou troco por menos | 4.500 h | Rio Verde - GO",
  ]) {
    const a = lerAnuncio(t);
    if (a.ano !== "2018" || a.horas !== "4.500 h" || !/^escavadeira cat 320d/i.test(a.titulo)) perde2.push(`${JSON.stringify(t)} => ${a.titulo}|${a.ano}|${a.horas}`);
  }
  assert.deepEqual(perde2, []);
  // a pá carregadeira com horas antes do "Pego entrada" mantém ano e horas
  const pa = lerAnuncio("Pá Carregadeira Cat 950H 2019\n8.506 horas - Pego entrada de 30%\nLondrina - PR");
  assert.deepEqual([pa.titulo, pa.ano, pa.horas, pa.cidadePublica], ["Pá Carregadeira Cat 950H 2019", "2019", "8.506 h", "Londrina - PR"]);
  // custo: "Pego pix e", "Dou 10 mil de desconto", "Entrada" e "pegando" encadeados
  const t0 = Date.now();
  lerAnuncio("Vendo ou troco. " + "Pego pix e ".repeat(1500) + "trator | 7.777 h");
  lerAnuncio("ESCAVADEIRA CAT 320D\n" + "Dou 10 mil de desconto e ".repeat(1200) + "| 7.777 h");
  lerAnuncio("ESCAVADEIRA CAT 320D | " + "Entrada 30% e saldo em 36x. ".repeat(900) + "| Horímetro 4.500");
  lerAnuncio("Vendo ou troco | pegando ".repeat(500) + "trator | 4.500 h");
  assert.ok(Date.now() - t0 < 2500);
});
