// Leitura do anúncio colado do WhatsApp: casos de borda (troca no meio da frase, rótulos, cidade ambígua, horas implausíveis).
// Só telefones e nomes fictícios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lerAnuncio } from '../lib/whatsapp.js';
import { tituloEhLimpo, tituloLimpo, trechoDaMaquina } from '../lib/titulo-publico.js';
import { receberOferta } from '../lib/radar-entrada.js';

const E = 'Escavadeira Cat 320D';
const base = (...linhas) => lerAnuncio(linhas.join('\n'));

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
  assert.equal(base('Escavadeira Hyundai 320D', 'Ano 2018', 'Horas: 7.500', 'R$ 250.000', 'Goiânia - GO').horas, '');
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
