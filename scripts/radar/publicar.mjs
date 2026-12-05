// Publica no site uma máquina do Radar aprovada pelo Júnior ("SIM RADAR-AAMMDD-NN" no WhatsApp).
// Uso: node scripts/radar/publicar.mjs dados.json
// dados.json: { codigo, titulo, categoria, ano, horas, local ("Cidade - UF"), precoSite (número), precoMercado (número, opcional:
//               mediana pública das parecidas, vira o selo "abaixo do mercado" em /ofertas), fotos [até 3 caminhos locais] }
// Só grava dados públicos em public/maquinas.json. Não aceita fonte, contato ou preço de origem.
import { readFile, writeFile } from "node:fs/promises";
import { CATEGORIAS, entradaPublica } from "../../lib/radar.js";
import { slugify } from "../../lib/paginas.js";
import { semMetadados } from "../../lib/radar-entrada.js";

const arquivo = process.argv[2];
if (!arquivo) {
  console.error("Uso: node scripts/radar/publicar.mjs dados.json");
  process.exit(1);
}
const d = JSON.parse(await readFile(arquivo, "utf8"));
const proibidos = ["fonte", "contato", "telefone", "vendedor", "precoOrigem", "link", "url"].filter((k) => k in d);
if (proibidos.length) throw new Error(`Dados privados não vão para o site: ${proibidos.join(", ")}`);
if (!CATEGORIAS.includes(d.categoria)) throw new Error(`Categoria fora da lista: ${d.categoria}`);
if (!(Number(d.precoSite) > 0)) throw new Error("precoSite precisa ser um número");
const fotosEntrada = [...(Array.isArray(d.fotos) ? d.fotos : []), ...(d.foto ? [d.foto] : [])].filter(Boolean).slice(0, 3);
if (!fotosEntrada.length) throw new Error("Sem foto original da máquina: não publica");

const catalogo = JSON.parse(await readFile("public/maquinas.json", "utf8"));
if (catalogo.some((m) => m.referencia === d.codigo)) {
  console.log(`${d.codigo} já está no site. Nada a fazer.`);
  process.exit(0);
}
// Título só da máquina, cidade só município, ano e horas só no formato certo (lib/radar.js): confere antes de copiar qualquer foto.
entradaPublica({ ...d, fotos: [] });
// Até 3 fotos reais da máquina (capa do site), gravadas em public/maquinas/ SEM metadados (GPS, EXIF, comentários: regra 3).
// O nome do arquivo sai só do título e do código (já conferidos), nunca de campo livre.
const fotos = [];
const lidas = [];
for (const origem of fotosEntrada) {
  const buf = await readFile(origem);
  if (buf.length < 100 || buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error(`foto precisa ser JPEG: ${origem}`);
  lidas.push(semMetadados(buf)); // foto inválida interrompe aqui, antes de gravar qualquer arquivo
}
for (const [n, limpa] of lidas.entries()) {
  const destino = `maquinas/${slugify(`radar ${d.titulo} ${d.codigo}`)}-${n + 1}.jpg`;
  await writeFile(`public/${destino}`, limpa);
  fotos.push(destino);
}
catalogo.push(entradaPublica({ ...d, fotos }));
await writeFile("public/maquinas.json", JSON.stringify(catalogo, null, 1));
console.log(`${d.codigo} publicado em public/maquinas.json${fotos.length ? ` com ${fotos.length} foto(s)` : " sem foto"}.`);
