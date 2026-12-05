// Gera o site estático em _site: arquivos públicos, catálogo de peças, uma página por máquina,
// sitemap.xml e robots.txt. Usado pelo GitHub Actions (branch gh-pages) e pelo servidor via cron.
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { comSlugs, semVendidas, paginaMaquina, paginaCatalogo, sitemap, feedGoogle, tiposDeMaquina, SITE, FICHAS_DA_VITRINE } from "../lib/paginas.js";

await rm("_site", { recursive: true, force: true });
await mkdir("_site/maquina", { recursive: true });
await cp("public", "_site", { recursive: true });
// Mapa código público -> página individual da máquina (/maquina/<slug>.html), usado pelos cards do catálogo novo.
const { camposComerciais, ofertaConfirmada } = await import("../lib/consulta-maquinas.js");
const origemVitrine = globalThis.GoullartCatalogData.vitrine(JSON.parse(await readFile("espelho/api/catalog.json", "utf8")));
const codigoPublicoPorFicha = new Map(origemVitrine.items.filter(i => i.category === "maquinas")
  .map(i => [FICHAS_DA_VITRINE[i.publicCode] || i.publicCode, i.publicCode]));
const maquinas = comSlugs(semVendidas(JSON.parse(await readFile("public/maquinas.json", "utf-8"))))
  .map(m => ({...camposComerciais(m), codigoVitrine: codigoPublicoPorFicha.get(m.referencia) || m.referencia}))
  .filter(globalThis.GoullartCatalogData.publicavel);
globalThis.GoullartMachinePagesMap = Object.fromEntries(maquinas.filter((m) => m.referencia && m.slug).map((m) => [m.referencia, `/maquina/${m.slug}.html`]));
// Códigos da vitrine que usam a mesma foto e oferta da ficha pública (lista em lib/paginas.js).
const paginas = globalThis.GoullartMachinePagesMap;
for (const [codigo, referencia] of Object.entries(FICHAS_DA_VITRINE)) {
  if (paginas[referencia] && !paginas[codigo] && globalThis.GoullartCatalogData.visivel({ publicCode: codigo, category: "maquinas" })) {
    paginas[codigo] = paginas[referencia];
  }
}
// Layout aprovado (cópia do site do ChatGPT em espelho/) por cima dos arquivos públicos antigos.
await import("./preparar-espelho.mjs");
await cp("site-novo", "_site", { recursive: true });
await cp("data/catalogo.json", "_site/catalogo.json");
await writeFile("_site/.nojekyll", "");
const { maquinasDoCatalogo } = await import("../lib/adm.js");
const { consultaPublica } = await import("../lib/consulta-maquinas.js");
const { catalogoPdf, diaEmissao } = await import("../lib/catalogo-pdf.js");
const baseConsulta = JSON.parse(await readFile("_site/api/catalog.json", "utf8"));
const consulta = consultaPublica(maquinasDoCatalogo(baseConsulta, baseConsulta, null, maquinas), baseConsulta, maquinas);
await writeFile("_site/consulta-maquinas.json", JSON.stringify(consulta));
await writeFile("_site/catalogo-maquinas.pdf", catalogoPdf(consulta, diaEmissao()));

const vitrine = JSON.parse(await readFile("_site/api/catalog.json", "utf8"));
await writeFile("_site/maquinas.html", await paginaCatalogo(maquinas, vitrine));
const { aplicarLayoutCatalogo } = await import("./catalogo-layout.mjs");
await aplicarLayoutCatalogo("_site");
await writeFile("_site/maquinas.json", JSON.stringify(maquinas.filter(ofertaConfirmada), null, 1));
await writeFile("_site/fichas-maquinas.json",JSON.stringify(maquinas));
await writeFile("_site/paginas-maquinas.js", `window.GoullartMachinePages=${JSON.stringify(globalThis.GoullartMachinePagesMap)};\n`);
for (const m of maquinas) {
  await writeFile(`_site/maquina/${m.slug}.html`, await paginaMaquina(m, maquinas));
  if (m.slugAnterior && /^[a-z0-9-]+$/.test(m.slugAnterior) && !maquinas.some((atual) => atual.slug === m.slugAnterior)) {
    const destino = `/maquina/${m.slug}.html`;
    await writeFile(`_site/maquina/${m.slugAnterior}.html`, `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="robots" content="noindex"><link rel="canonical" href="${SITE}${destino}"><meta http-equiv="refresh" content="0;url=${destino}"><title>Ficha da máquina | GOULLART Pesados</title></head><body><a href="${destino}">Abrir ficha da máquina</a></body></html>`);
  }
}
// Renovar o script em todas as páginas, incluindo as copiadas de public/.
for (const path of await readdir('_site', {recursive: true})) {
  if (!path.endsWith('.html')) continue;
  const file = '_site/' + path;
  const html = await readFile(file, 'utf8');
  const updated = html.replace(/(customer-contact\.js)(?:\?v=[^"'<>\s]+)?/g, '$1?v=contato-manual-20261113');
  if (updated !== html) await writeFile(file, updated);
}
await writeFile("_site/sitemap.xml", sitemap(maquinas, await tiposDeMaquina()));
// Feed das listagens gratuitas do Google Shopping (cadastrar no Merchant Center: /feed-google.xml).
// Cópia estática só com ofertas confirmadas; em produção o nginx encaminha /feed-google.xml ao servidor (ADM ao vivo).
await writeFile("_site/feed-google.xml", feedGoogle(maquinas.filter(ofertaConfirmada)));
// Mesma fonte em todas as páginas: as que não vêm do espelho recebem fonte-goullart.css.
for (const rel of (await readdir("_site", { recursive: true })).filter((n) => n.endsWith(".html"))) {
  const f = `_site/${rel}`, html = await readFile(f, "utf-8");
  if (/\bhref=(["'])(?:\/|(?:\.\.?\/)*)(?:site-typography|fonte-goullart)\.css(?:[?#][^"']*)?\1/i.test(html) || !/<\/head>/i.test(html)) continue;
  // Uma ficha está uma pasta abaixo; outras páginas podem ter mais níveis ou usar a base da raiz.
  const prefixo = /<base\s+href=["']\/["']/i.test(html) ? "./" : "../".repeat(rel.split(/[\\/]/).length - 1) || "./";
  await writeFile(f, html.replace(/<\/head>/i, `<link rel="stylesheet" href="${prefixo}fonte-goullart.css?v=20261113"></head>`));
}
// Por último: cada CSS/JS ganha ?v=<resumo do conteúdo>, para mudanças aparecerem na hora (sem cache velho).
const { versionarArquivos } = await import("./versionar-arquivos.mjs");
await versionarArquivos("_site");
await writeFile("_site/robots.txt", `User-agent: *\nDisallow: /adm\nDisallow: /previa-visual/\nSitemap: ${SITE}/sitemap.xml\n`);
console.log(`Site estático gerado em _site (${maquinas.length} páginas de máquinas)`);
