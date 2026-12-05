// Página própria de cada máquina (prévia com foto e preço no WhatsApp/Google), sitemap e slugs.
// Usado pelo build estático (catálogo do site) e pelo servidor (máquinas publicadas pelo ADM).
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import "../espelho/catalog-data.js";

export const SITE = "https://www.goullartmaquinaspesadas.com.br";

// Códigos da vitrine que são a mesma unidade de uma ficha pública antiga (identidade conferida uma a uma).
// Modelo/ano iguais não identificam uma unidade: só entra aqui o que foi conferido. Usada pelo build e pelo ADM.
export const FICHAS_DA_VITRINE = Object.freeze({
  "GOUL-330": "GOUL-306",
  "GOUL-331": "GOUL-307",
  // Mesmo anúncio (foto original, 71.020 km e oferta de 5 unidades conferidos).
  "GOUL-348": "GOUL-294",
  "GOUL-333": "GOUL-315",
  "GOUL-316": "GOUL-334",
  "GOUL-281": "GOUL-405",
});
const WHATSAPP = "5562999427276";
const MODELO = fileURLToPath(new URL("../public/maquinas.html", import.meta.url));
const ROTAS_CATEGORIAS_FICHA = new Map([
  ["Caminhões", "../maquinas/caminhoes/"],
  ["Geradores", "../maquinas/geradores/"],
  ["Outros equipamentos", "../maquinas/outros-equipamentos/"],
]);

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Regra de Júnior: máquina vendida (lista `vendidas` em espelho/catalog-data.js) sai do site inteiro,
// inclusive da página própria (/maquina/...), do /maquinas.json e do sitemap.
export const semVendidas = (lista) => lista.filter((m) => globalThis.GoullartCatalogData.visivel({ publicCode: m.referencia, category: "maquinas" }));

export function slugify(s) {
  return String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70);
}

// Máquinas do catálogo do site ficam com slug limpo (nome + ano); as do ADM (R-/P-) levam a referência,
// para o slug de uma máquina do site nunca mudar quando algo é publicado pelo ADM.
export function comSlugs(lista) {
  const usados = new Set();
  return lista.map((m) => {
    const ano = String(m.ano || "").match(/\d{4}/)?.[0];
    const base = slugify(`${m.titulo} ${ano || ""}`);
    let slug = /^[RP]-/.test(m.referencia) ? `${base}-${slugify(m.referencia)}` : base;
    if (usados.has(slug)) slug = `${base}-${slugify(m.referencia)}`;
    usados.add(slug);
    return { ...m, slug };
  });
}

// Fabricante pelo título, para o Google casar a busca ("Scania P 420") com a ficha certa.
// "motor X" é o motor, não a marca do equipamento; título com duas marcas (conjunto) fica sem marca.
const MARCAS = [["Caterpillar", /\bcaterpillar\b|\bcat\b/], ["Komatsu", /\bkomatsu\b/], ["Volvo", /\bvolvo\b/],
  ["Hyundai", /\bhyundai\b/], ["John Deere", /\bjohn deere\b/], ["New Holland", /\bnew holland\b/], ["Case", /\bcase\b/],
  ["JCB", /\bjcb\b/], ["Develon", /\bdevelon\b/], ["Doosan", /\bdoosan\b/], ["LiuGong", /\bliugong\b/], ["SANY", /\bsany\b/],
  ["XCMG", /\bxcmg\b/], ["Scania", /\bscania\b/], ["Mercedes-Benz", /\bmercedes\b/], ["Volkswagen", /\bvolkswagen\b|\bvw\b/],
  ["Ford", /\bford\b/], ["Valtra", /\bvaltra\b/], ["Dynapac", /\bdynapac\b/], ["Lonking", /\blonking\b/], ["Forza", /\bforza\b/],
  ["Randon", /\brandon\b/]];
export function marcaDe(titulo) {
  const t = String(titulo || "").toLowerCase().replace(/\bmotor\s+[\w-]+/g, "");
  const achadas = MARCAS.filter(([, re]) => re.test(t)).map(([nome]) => nome);
  return achadas.length === 1 ? achadas[0] : null;
}

const precoNum = (p) => { const m = String(p || "").match(/\d{1,3}(?:\.\d{3})+|\d{4,}/); return m ? Number(m[0].replace(/\./g, "")) : null; };

function descricao(m) {
  return [m.titulo, m.ano && `ano ${m.ano}`, m.horas, precoNum(m.preco) ? `preço anunciado ${m.preco}` : m.preco].filter(Boolean).join(", ") +
    ". GOULLART Pesados: máquinas pesadas, peças e locação.";
}

// Índice leve para busca e navegação quando os filtros ainda não carregaram.
export async function paginaCatalogo(maquinas, vitrine) {
  await import('../espelho/listing-policy.js');
  const modelo = await readFile(MODELO, 'utf8');
  const fichas = new Map(maquinas.map(m => [m.referencia, m.slug]));
  const categorias = new Set(await tiposDeMaquina());
  const vistos = new Set();
  const links = [];
  for (const item of globalThis.GoullartCatalogData.vitrine(vitrine).items) {
    if (item.category !== 'maquinas' || !item.publicCode || vistos.has(item.publicCode) ||
        item.privateOnly || item.archived || item.published === false ||
        !globalThis.GoullartListingPolicy.eligibleListing(item)) continue;
    vistos.add(item.publicCode);
    const referencia = FICHAS_DA_VITRINE[item.publicCode] || item.publicCode;
    const slug = fichas.get(referencia);
    let href = '/?area=maquinas&item='+encodeURIComponent(item.id);
    if (slug) href = '/maquina/'+slug+'.html';
    else if (categorias.has(item.machineType)) href = '/maquinas/'+item.machineType+'/#anuncio-'+encodeURIComponent(item.publicCode);
    links.push(`<li><a href="${esc(href)}">${esc(item.title)} · ${esc(item.publicCode)}</a></li>`);
  }
  const indice = links.length ? '<ul class="indice-maquinas">' + links.join('') + '</ul>' : '';
  return modelo.replace('<div id="maquinas-indice"></div>', () => '<div id="maquinas-indice">' + indice + '</div>')
    .replace('Carregando máquinas…', links.length ? 'Anúncios da vitrine' : 'Consulte a equipe sobre as máquinas disponíveis.');
}

// Topo e rodapé vêm de maquinas.html, para as páginas acompanharem o resto do site.
async function moldura() {
  const html = await readFile(MODELO, "utf-8");
  const pegar = (re) => html.match(re)?.[0] ?? "";
  const subir = (trecho) => trecho.replace(/(href|src)="(?!https?:|#|tel:|mailto:|\/)/g, '$1="../');
  return {
    topo: subir(pegar(/  <header class="topbar">[\s\S]*?<\/header>\n/)).replace(' aria-current="page"', ""),
    rodape: subir(pegar(/  <footer class="footer\b[^"]*">[\s\S]*?<\/footer>\n/)).replace(' aria-current="page"', ""),
    flutuante: subir(pegar(/<aside class="goullart-contact"[\s\S]*?<\/aside>/)),
  };
}

export async function paginaMaquina(m, todas) {
  const { topo, rodape, flutuante } = await moldura();
  const menuAtualizado = topo.replace(/<nav id="menu"[\s\S]*?<\/nav>/, `<nav id="menu" class="nav" aria-label="Navegação principal">
        <a href="/?area=maquinas">Máquinas</a>
        <a href="/?area=pecas">Peças</a>
        <a href="/?area=locacao">Locação</a>
        <a href="/?area=magazine">Magazine</a>
        <a href="/curso/">Curso</a>
        <a href="/texas/">Texas</a>
        <a href="/sobre.html">Sobre</a>
        <a class="btn btn-primary" href="https://wa.me/${WHATSAPP}" target="_blank" rel="noopener">WhatsApp</a>
      </nav>`);
  // A chave histórica continua identificando registros internos; o cliente vê o código da vitrine.
  const codigoPublico = m.codigoVitrine || m.referencia;
  const url = `${SITE}/maquina/${m.slug}.html`;
  const categoriaHref = ROTAS_CATEGORIAS_FICHA.get(m.categoria) || `../maquinas.html?tipo=${encodeURIComponent(m.categoria)}`;
  const fotoPrincipal = m.fotos?.[0] ? `${SITE}/${m.fotos[0]}` : `${SITE}/assets/slide-maquinas.jpg`;
  const interesse = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(`Tenho interesse na máquina: ${m.titulo} (ref. ${codigoPublico}). Ainda está disponível?\n${url}`)}`;
  const situacao = m.situacao || "A confirmar";
  const textoInteresse = situacao === "Vendida" ? "Quero uma igual a essa" : situacao === "Reservada" ? "Consultar reserva" : "Fale agora com a Equipe Goullart Agro Brasil";
  const destino = situacao === "Vendida" ? `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(textoInteresse + ": " + m.titulo + " (ref. " + codigoPublico + ")")}` : interesse;
  const disponibilidadeSchema = { "Disponível": "InStock", "Reservada": "OutOfStock", "Vendida": "SoldOut" }[situacao];
  const compartilhar = `https://wa.me/?text=${encodeURIComponent(`${m.titulo}${m.preco ? ` - ${m.preco}` : ""}\n${url}`)}`;
  const ficha = [["Tipo", m.categoria], ["Ano", m.ano], ["Horas / km", m.horas], ["Local", m.local || ""], ["Referência", codigoPublico]]
    .filter(([, v]) => v).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("");
  const fotos = (m.fotos || []).length
    ? m.fotos.map((f, i) => `<img src="../${esc(f)}" alt="${esc(m.titulo)} — foto ${i + 1}"${i ? ' loading="lazy"' : ""} decoding="async">`).join("\n          ")
    : '<div class="machine-nofoto">Foto sob consulta</div>';
  const parecidas = todas.filter((x) => x.slug !== m.slug && x.categoria === m.categoria && x.fotos?.length).slice(0, 3);
  const preco = precoNum(m.preco);
  const jsonLd = { "@context": "https://schema.org", "@type": "Product", name: m.titulo, image: (m.fotos || []).map((f) => `${SITE}/${f}`),
    description: descricao(m), category: m.categoria, sku: codigoPublico, ...(marcaDe(m.titulo) ? { brand: { "@type": "Brand", name: marcaDe(m.titulo) } } : {}),
    ...(preco ? { offers: { "@type": "Offer", price: preco, priceCurrency: "BRL", url, itemCondition: "https://schema.org/UsedCondition",
      ...(disponibilidadeSchema ? { availability: "https://schema.org/" + disponibilidadeSchema } : {}),
      seller: { "@type": "Organization", name: "GOULLART", url: SITE } } } : {}) };

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(m.titulo)}${m.ano ? ` ${esc(m.ano)}` : ""} | GOULLART Pesados</title>
  <meta name="description" content="${esc(descricao(m))}">
  <link rel="canonical" href="${url}">
  <meta property="og:type" content="product">
  <meta property="og:site_name" content="GOULLART Pesados">
  <meta property="og:locale" content="pt_BR">
  <meta property="og:title" content="${esc(m.titulo)}${m.preco ? ` — ${esc(m.preco)}` : ""}">
  <meta property="og:description" content="${esc([m.ano && `Ano ${m.ano}`, m.horas, "Disponibilidade: " + situacao].filter(Boolean).join(" · "))}">
  <meta property="og:image" content="${esc(fotoPrincipal)}">
  <meta property="og:url" content="${url}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="theme-color" content="#061e42">
  <link rel="stylesheet" href="../style.css?v=artes-20261105">
  <link rel="stylesheet" href="../customer-contact.css?v=20261029-1">
  <script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>
  <link rel="stylesheet" href="/site-typography.css?v=locacoes-20261101-2">
</head>
<body data-ref="${esc(m.referencia)}" data-public-code="${esc(codigoPublico)}">
  <a class="skip-link" href="#conteudo">Ir para o conteúdo</a>

${menuAtualizado}
  <main id="conteudo" class="section section-alt">
    <div class="wrap">
      <nav class="trilha" aria-label="Você está em"><a href="../index.html">Início</a> › <a href="../maquinas.html">Máquinas</a> › <a href="${esc(categoriaHref)}">${esc(m.categoria)}</a></nav>
      <div class="maquina">
        <div class="maquina-fotos${m.artwork ? ' approved-artwork' : ''}">
          ${fotos}
          ${m.textoSite ? `<p class="maquina-descricao">${esc(m.textoSite)}</p>` : ""}
        </div>
        <aside class="maquina-info">
          <span class="machine-cat">${esc(m.patio ? `No pátio GOULLART · ${m.categoria}` : m.categoria)}</span>
          <h1>${esc(m.titulo)}</h1>
          <dl class="detalhe-ficha">${ficha}</dl>
          ${m.video && /^https:\/\//i.test(m.video) ? `<p><a href="${esc(m.video)}" target="_blank" rel="noopener noreferrer">Ver vídeo do motor ligando</a></p>` : ""}
          <p class="maquina-preco">${esc(m.preco || "Preço sob consulta")}</p>
          <p class="machine-status" data-situacao>Disponibilidade · ${esc(situacao)}</p>
          <a href="/consulta-maquinas.html?ref=${encodeURIComponent(m.referencia)}">Comparar máquinas ou simular troca</a>
          <a class="btn btn-primary maquina-btn" data-interesse href="${esc(destino)}" target="_blank" rel="noopener">${esc(textoInteresse)}</a>
          <a class="btn btn-ghost-dark maquina-btn" href="${esc(compartilhar)}" target="_blank" rel="noopener">Compartilhar no WhatsApp</a>
        </aside>
      </div>
${parecidas.length ? `      <section class="parecidas" aria-labelledby="parecidas-titulo">
        <h2 id="parecidas-titulo">Mais em ${esc(m.categoria.toLowerCase())}</h2>
        <ul class="machines">
${parecidas.map((p) => `          <li class="machine"><a class="machine-abrir" href="${esc(p.slug)}.html"><img src="../${esc(p.fotos[0])}" alt="${esc(p.titulo)}" loading="lazy" decoding="async"></a><div class="machine-body"><span class="machine-cat">${esc(p.categoria)}</span><h3><a class="machine-titulo" href="${esc(p.slug)}.html">${esc(p.titulo)}</a></h3><p class="machine-dados">${esc([p.ano && `Ano ${p.ano}`, p.horas].filter(Boolean).join(" · "))}</p><p class="machine-preco">${esc(p.preco || "Preço sob consulta")}</p></div></li>`).join("\n")}
        </ul>
      </section>
` : ""}    </div>
  </main>

${rodape}
${flutuante}  <script src="../site.js"></script>
  <script defer src="/situacao-ficha.js"></script>
  <script src="../interesse.js"></script>
  <script defer src="../customer-contact.js?v=contato-manual-20261113"></script>
</body>
</html>
`;
}

// Páginas do layout novo (espelho/): ofertas, uma por tipo de máquina, cursos, Texas e central.
const PAGINAS_FIXAS = ["sobre.html", "noticias.html", "noticia-cotacao-rodante-hyundai.html", "noticia-curso-venda-maquinas-whatsapp.html", "noticia-locacao-maquina-orcamento-obra.html", "noticia-laudo-tecnico-pdf.html", "laudo-aberto.html", "noticia-catalogo-50-maquinas.html", "noticia-como-conferimos-ofertas.html", "goullart-pesados.html", "guia-escavadeira-usada.html", "guia-vender-maquina.html", "guia-pecas-locacao.html", "ofertas/", "curso/", "cursos/", "texas/", "central/", "financiamento-e-consorcio/"];
// Feed de produtos para as listagens gratuitas do Google Shopping (Merchant Center).
// Recebe SÓ ofertas confirmadas (filtre com ofertaConfirmada de lib/consulta-maquinas.js), como o /maquinas.json:
// a confirmação de disponibilidade fica no ADM e o Google não pode anunciar máquina sem ela.
// Só máquinas com preço em número e foto; sem preço ("sob consulta") o Google recusa o item.
// Disponibilidade segue a situação comercial (a mesma da ficha); vendida ou marcada como não confirmada fica fora.
// Sem situação definida ("A confirmar"), a máquina está anunciada à venda e a ficha não declara disponibilidade ao Google.
const DISPONIBILIDADE_FEED = { "Disponível": "in_stock", "Reservada": "out_of_stock" };
const xml = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);
export function feedGoogle(maquinas) {
  const itens = maquinas.filter((m) => m.slug && precoNum(m.preco) && m.fotos?.length &&
    m.situacao !== "Vendida" && m.disponibilidadeConfirmada !== false).map((m) => {
    const codigo = m.codigoVitrine || m.referencia;
    const titulo = m.ano && !String(m.titulo).includes(String(m.ano)) ? `${m.titulo} ${m.ano}` : m.titulo;
    const marca = marcaDe(m.titulo);
    const campos = [
      ["g:id", codigo], ["g:title", titulo.slice(0, 150)], ["g:description", (m.textoSite || descricao(m)).slice(0, 5000)],
      ["g:link", `${SITE}/maquina/${m.slug}.html`], ["g:image_link", `${SITE}/${m.fotos[0]}`],
      ...m.fotos.slice(1, 11).map((f) => ["g:additional_image_link", `${SITE}/${f}`]),
      ["g:price", `${precoNum(m.preco)}.00 BRL`], ["g:availability", DISPONIBILIDADE_FEED[m.situacao] || "in_stock"], ["g:condition", "used"],
      ...(marca ? [["g:brand", marca]] : []), ["g:identifier_exists", "no"], ["g:product_type", m.categoria],
    ];
    return `    <item>\n${campos.filter(([, v]) => v).map(([k, v]) => `      <${k}>${xml(v)}</${k}>`).join("\n")}\n    </item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">\n  <channel>\n` +
    `    <title>GOULLART Pesados — máquinas pesadas</title>\n    <link>${SITE}/</link>\n` +
    `    <description>Máquinas pesadas anunciadas pela GOULLART</description>\n${itens.join("\n")}\n  </channel>\n</rss>\n`;
}

export function sitemap(maquinas, tipos = []) {
  const urls = ["", "consulta-maquinas.html", ...PAGINAS_FIXAS, ...tipos.map((t) => `maquinas/${t}/`), "maquinas.html", "pecas.html",
    ...maquinas.map((m) => `maquina/${m.slug}.html`)];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${
    urls.map((u) => `  <url><loc>${SITE}/${u}</loc></url>`).join("\n")}\n</urlset>\n`;
}

// Tipos de máquina com página própria no layout (espelho/maquinas/<tipo>.html → /maquinas/<tipo>/).
const ESPELHO_MAQUINAS = fileURLToPath(new URL("../espelho/maquinas/", import.meta.url));
export async function tiposDeMaquina() {
  const { readdir } = await import("node:fs/promises");
  return (await readdir(ESPELHO_MAQUINAS).catch(() => [])).filter((n) => n.endsWith(".html")).map((n) => n.slice(0, -5)).sort();
}
