// Feed do Google Shopping (_site/feed-google.xml, montado pelo pretest) e marca nas fichas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { marcaDe, feedGoogle, SITE } from "../lib/paginas.js";

test("marca vem do título, sem confundir motor nem conjunto de duas marcas", () => {
  assert.equal(marcaDe("Caminhão basculante Scania P 420"), "Scania");
  assert.equal(marcaDe("Escavadeira John Deere 210G"), "John Deere");
  assert.equal(marcaDe("Retroescavadeira Caterpillar 416 4x4"), "Caterpillar");
  assert.equal(marcaDe("Gerador 100 kVA - motor Caterpillar"), null);
  assert.equal(marcaDe("Conjunto: VW Fuscão 26260 + Ford Cargo"), null);
  assert.equal(marcaDe("Retroescavadeira Case 580N"), "Case");
  assert.equal(marcaDe("Caso especial sem marca"), null);
});

test("feed só leva máquina com preço numérico e foto, com os campos que o Google exige", () => {
  const feed = feedGoogle([
    { slug: "a", referencia: "GOUL-1", titulo: "Escavadeira Volvo EC220DL", ano: "2015", preco: "R$ 380.000", fotos: ["maquinas/a.jpg", "maquinas/b.jpg"], categoria: "Escavadeiras" },
    { slug: "b", referencia: "GOUL-2", titulo: "Trator sem preço", preco: "Sob consulta", fotos: ["maquinas/c.jpg"] },
    { slug: "c", referencia: "GOUL-3", titulo: "Pá sem foto", preco: "R$ 100.000", fotos: [] },
    { slug: "d", referencia: "GOUL-4", titulo: "Caminhão <Ford> & cia", preco: "R$ 90.000", fotos: ["maquinas/d.jpg"] },
  ]);
  assert.equal((feed.match(/<item>/g) || []).length, 2);
  assert.match(feed, /<g:id>GOUL-1<\/g:id>/);
  assert.match(feed, /<g:title>Escavadeira Volvo EC220DL 2015<\/g:title>/);
  assert.match(feed, /<g:price>380000\.00 BRL<\/g:price>/);
  assert.match(feed, /<g:brand>Volvo<\/g:brand>/);
  assert.match(feed, /<g:additional_image_link>https:\/\/www\.goullartmaquinaspesadas\.com\.br\/maquinas\/b\.jpg<\/g:additional_image_link>/);
  assert.match(feed, /Caminhão &lt;Ford&gt; &amp; cia/);
  assert.doesNotMatch(feed, /GOUL-2|GOUL-3/);
});

test("disponibilidade do feed acompanha a situação da ficha", () => {
  const base = { preco: "R$ 100.000", fotos: ["maquinas/x.jpg"], titulo: "Escavadeira Volvo" };
  const feed = feedGoogle([
    { ...base, slug: "a", referencia: "GOUL-A", situacao: "Disponível" },
    { ...base, slug: "r", referencia: "GOUL-R", situacao: "Reservada" },
    { ...base, slug: "v", referencia: "GOUL-V", situacao: "Vendida" },
    { ...base, slug: "n", referencia: "GOUL-N", disponibilidadeConfirmada: false },
    { ...base, slug: "c", referencia: "GOUL-C" },
  ]);
  const disp = (id) => feed.split("<item>").find((i) => i.includes(`<g:id>${id}<`))?.match(/<g:availability>(\w+)</)?.[1];
  assert.equal(disp("GOUL-A"), "in_stock");
  assert.equal(disp("GOUL-R"), "out_of_stock");
  assert.equal(disp("GOUL-C"), "in_stock");
  assert.doesNotMatch(feed, /GOUL-V|GOUL-N/);
});

test("feed estático só leva ofertas confirmadas (as mesmas do maquinas.json público)", async () => {
  const feed = await readFile("_site/feed-google.xml", "utf-8");
  const confirmadas = new Set(JSON.parse(await readFile("_site/maquinas.json", "utf-8")).map((m) => m.codigoVitrine || m.referencia));
  const ids = [...feed.matchAll(/<g:id>([^<]+)<\/g:id>/g)].map((m) => m[1]);
  assert.deepEqual(ids.filter((id) => !confirmadas.has(id)), []);
});

test("feed gerado: cada item tem link e imagem do próprio site e preço em BRL", async () => {
  // Itens de exemplo, porque o feed estático depende das confirmações do ADM (hoje pode estar vazio).
  const feed = feedGoogle(JSON.parse(await readFile("_site/fichas-maquinas.json", "utf-8")));
  const itens = feed.split("<item>").slice(1);
  assert.ok(itens.length > 20, `só ${itens.length} itens no feed`);
  for (const item of itens) {
    for (const campo of ["g:id", "g:title", "g:description", "g:link", "g:image_link", "g:price", "g:availability", "g:condition"])
      assert.match(item, new RegExp(`<${campo}>[^<]+</${campo}>`), `item sem ${campo}`);
    for (const [, url] of item.matchAll(/<g:(?:link|image_link|additional_image_link)>([^<]+)</g))
      assert.ok(url.startsWith(`${SITE}/`), `URL de fora do site: ${url}`);
    assert.match(item, /<g:price>\d+\.00 BRL<\/g:price>/);
  }
});
