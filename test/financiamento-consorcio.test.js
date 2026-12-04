// Aba "Financiamento e Consórcio": link em todos os menus, arquivos que a página usa e regras de atendimento.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";

const PASTA = "public/financiamento-e-consorcio";
const LINK = 'href="/financiamento-e-consorcio/"';
const html = await readFile(join(PASTA, "index.html"), "utf-8");

test("toda página com o menu lateral leva à aba de financiamento", async () => {
  const paginas = ["espelho/index.html", "espelho/ofertas.html",
    ...(await readdir("espelho/maquinas")).filter((n) => n.endsWith(".html")).map((n) => `espelho/maquinas/${n}`)];
  for (const p of paginas) {
    const s = await readFile(p, "utf-8");
    if (!s.includes('id="main-menu"')) continue;
    assert.ok(s.includes(LINK), `${p} sem o link de Financiamento e Consórcio no menu`);
  }
});

test("arquivos locais citados pela página existem e os PDFs são PDFs de verdade", async () => {
  const locais = [...html.matchAll(/(?:href|src)="(\/financiamento-e-consorcio\/[^"#?]+)/g)].map((m) => m[1]);
  assert.ok(locais.some((u) => u.endsWith(".pdf")), "a página deveria oferecer ao menos um PDF");
  for (const u of new Set(locais)) {
    const arquivo = join("public", u);
    assert.ok((await stat(arquivo)).size > 0, `${u} não existe`);
    if (u.endsWith(".pdf")) assert.equal((await readFile(arquivo)).subarray(0, 5).toString(), "%PDF-", `${u} não começa com %PDF-`);
  }
});

test("contato só pelo WhatsApp público da empresa e sem envio de documentos pelo site", async () => {
  const whatsapp = [...html.matchAll(/https:\/\/wa\.me\/(\d+)/g)].map((m) => m[1]);
  assert.ok(whatsapp.length > 0, "a página deveria ter um botão de WhatsApp");
  assert.deepEqual([...new Set(whatsapp)], ["5562999427276"]);
  // O formulário monta o link do WhatsApp no navegador com este número.
  const script = await readFile(join(PASTA, "atendimento.js"), "utf-8");
  assert.deepEqual([...new Set([...script.matchAll(/'(55\d{10,11})'/g)].map((m) => m[1]))], ["5562999427276"]);
  assert.ok(!/type="file"/i.test(html), "a página não pode receber arquivos/documentos");
});

test("a aba está no sitemap", async () => {
  const { sitemap } = await import("../lib/paginas.js");
  assert.match(sitemap([], []), /\/financiamento-e-consorcio\/<\/loc>/);
});
