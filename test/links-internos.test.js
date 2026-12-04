// Todo link interno do site gerado (_site, montado pelo pretest) aponta para um arquivo que existe,
// e todo endereço do sitemap.xml também. Pega PDF, imagem, CSS ou página removidos sem atualizar quem os cita.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import { join, dirname, posix } from "node:path";

const RAIZ = "_site";
// Respondidas pelo servidor Node/nginx, não por arquivo estático.
const ROTAS_SERVIDOR = /^\/(adm|api|fotos|cliente)(\/|$)/;

async function arquivo(p) {
  try {
    const s = await stat(p);
    if (s.isFile()) return true;
    return (await stat(join(p, "index.html"))).isFile();
  } catch { return false; }
}
async function existe(url) {
  let caminho;
  try { caminho = decodeURIComponent(url.split(/[?#]/)[0]); } catch { return false; }
  if (caminho === "/") caminho = "/index.html";
  return (await arquivo(join(RAIZ, caminho))) || (await arquivo(join(RAIZ, caminho + ".html")));
}

const paginas = (await readdir(RAIZ, { recursive: true })).filter((n) => n.endsWith(".html"));

test("o site gerado tem páginas para conferir", () => {
  assert.ok(paginas.length > 50, `só ${paginas.length} páginas em _site`);
});

test("nenhum link interno aponta para arquivo inexistente", async () => {
  const quebrados = [];
  for (const rel of paginas) {
    const html = await readFile(join(RAIZ, rel), "utf-8");
    for (const [, bruto] of html.matchAll(/\s(?:href|src)="([^"]*)"/g)) {
      // Externos, âncoras, e-mail, telefone, dados embutidos e links montados em JavaScript ficam de fora.
      if (!bruto || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(bruto) || /\$\{|'\s*\+/.test(bruto)) continue;
      // Relativos (../style.css, foto.jpg) são resolvidos a partir da pasta da página.
      const url = bruto.startsWith("/") ? bruto : posix.join("/", dirname(rel), bruto);
      if (ROTAS_SERVIDOR.test(url)) continue;
      if (!(await existe(url))) quebrados.push(`${bruto} (em ${rel})`);
    }
  }
  assert.deepEqual(quebrados, []);
});

test("todo endereço do sitemap existe no site gerado", async () => {
  const mapa = await readFile(join(RAIZ, "sitemap.xml"), "utf-8");
  const locs = [...mapa.matchAll(/<loc>https:\/\/www\.goullartmaquinaspesadas\.com\.br(\/[^<]*)<\/loc>/g)].map((m) => m[1]);
  assert.ok(locs.length > 20, "sitemap quase vazio");
  const faltando = [];
  for (const loc of locs) if (!(await existe(loc))) faltando.push(loc);
  assert.deepEqual(faltando, []);
});
