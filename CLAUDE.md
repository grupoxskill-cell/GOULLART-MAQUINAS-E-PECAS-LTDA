# GOULLART — memória do projeto para o Claude

Este repositório é **público**. Nada pessoal, nenhum telefone particular, token, senha ou dado de cliente entra aqui.

## O que é

Site da GOULLART (máquinas pesadas, peças, locação) em `www.goullartmaquinaspesadas.com.br`.

### De onde o site sai de verdade (conferido em 04/12/2026)

- **Todo o domínio passa pelo Worker `goullart-site` da Cloudflare.** Ele entrega as páginas de uma **cópia guardada no KV**
  (chaves `f:<caminho>`, ex.: `f:/` é a home) e aplica ajustes próprios (menu, faixa de máquinas, máquinas `x:maquinas`).
- A VM antiga (nginx + Node "goullart-app") só responde ao `/adm/*` ao vivo e ao que não existe na cópia.
- **Mesclar no `master` NÃO muda o site público.** O `master` e o `gh-pages` servem de referência e de teste, não de publicação.
- Para mudar uma página pública: alterar a chave `f:<caminho>` no KV do `goullart-site` (guardar antes uma cópia em
  `bak:<data>:f:<caminho>`) e esperar até ~5 min pelo cache do Worker. Conferir no ar depois.
- Nunca copiar o `_site/` inteiro por cima do KV: apaga o que foi feito direto na Cloudflare (dados para o Google com telefone e
  blog, menu novo, máquinas próprias). Mudança feita no KV deve ser repetida no repositório quando fizer sentido, para os dois não se afastarem.

- `espelho/` → cópia aprovada do layout; `scripts/build.mjs` monta `_site/` (publicado em `gh-pages` pelo `pages.yml`).
- `server.js` + `lib/` → ADM em `/adm` (senha única, sessão em cookie), Radar, Pátio, CRM, catálogo dinâmico `/adm/catalogo.json`.
- `public/maquinas.json` → máquinas publicadas pelo repositório (inclui as do Radar aprovadas, ficha `radar-AAAA-MM-DD`).
- Dados privados ficam só em `DATA_DIR` no servidor (nunca no git).

## Regras fixas de Júnior (dono)

1. **Nada vai para o site sem o SIM de Júnior com o código exato** (`SIM RADAR-AAMMDD-NN`). Na dúvida, não publica.
2. Só **ofertas reais, recentes (≤ 15 dias) e com cidade/estado**; pelo menos 15% abaixo das parecidas.
3. **Fonte, link do anúncio, contato/nome do vendedor e preço de origem nunca** vão para o GitHub, para a arte nem para o site.
4. Preço do site = preço de origem + R$ 20.000 (margem do ADM).
5. Só máquinas: nada de Aurora, BotConversa ou outros projetos no site.
6. Não escrever no WhatsApp para ninguém além do próprio Júnior; não mudar configurações do iZap.
7. Máquina vendida sai do site inteiro: lista `vendidas` em `espelho/catalog-data.js`.
8. Nunca `git push --force`. Trabalhar no branch indicado, abrir PR e mesclar no `master`.

## Como validar antes de mesclar

```
npm test                 # ~65 testes (node:test)
node scripts/build.mjs   # gera _site/ (deve terminar sem erro)
```

Conferir o `_site/` num navegador (Playwright está instalado) para links, imagens e erros de console.
O painel ADM tem CSP estrita: nenhum script ou estilo embutido em `adm/index.html`.

## Trello

Quadros por função: RADAR, APROVAÇÃO (lista "⏳ Aguardando Júnior" → "✅ Aprovada"/"❌ Recusada"), SITE, PEDIDOS, CRM etc.
Cards do Radar levam código, máquina, ano, horas, preço anunciado → preço do site, cidade/UF e até 3 fotos.

## Proteção dos dados do ADM (resumo do que já existe)

- Só Júnior tem a senha; sessão expira com 2 h sem uso (máx. 12 h); sair ou trocar a senha derruba todas as sessões.
- `DATA_DIR` (0700) com arquivos 0600; fotos de ofertas não publicadas só abrem com sessão do ADM; backup diário em `/www/goullart-backups`.
- Auditoria em `auditoria.json` (acessos e ações, só IP/hora/alvo); "Últimos acessos" no painel; aviso de login de IP novo pelo webhook de Config.
- Token do Radar só como hash; CSP estrita no painel; serviço systemd confinado (`ProtectSystem=strict`, `UMask=0077`, sem capacidades).
- Revisão de 05/12/2026 (`test/protecao-dados.test.js`): cookie sempre `Secure` e HSTS em produção; senhas erradas têm cota própria na
  auditoria (não apagam logins e ações); aviso por webhook quando um IP é travado; webhook só para endereço externo, sem seguir
  redirecionamento (`postarJsonExterno`); links do painel sempre no domínio oficial (`hostPublico`); CRM lido por `lerCrm()` (ignora
  registro estragado) e importação recusa arquivo com item que não é registro; painel sem imagem de servidor de fora.

- Login em duas etapas (opcional, `lib/totp.js`, `test/duas-etapas.test.js`): Júnior liga em ADM > Config. com a senha atual e um código do
  aplicativo autenticador; 8 códigos reserva de uso único (só o hash fica no servidor). Celular e códigos perdidos:
  `DATA_DIR=... node scripts/desligar-2fa.mjs` no servidor.

## Pendências conhecidas (nov/2026)

- Proteger o `master` (ação do dono no GitHub): PR obrigatório com a verificação "validar", 0 aprovações, sem force push nem exclusão.
- Repositório privado, nesta ordem: (1) token só de leitura no servidor (`scripts/instalar-github-token.sh`) e instalador de novo; (2) conferir `/.versao` = topo do `gh-pages`; (3) trocar para privado; (4) conferir de novo. O Radar não depende do GitHub (`lib/whatsapp.js`).
- Branches antigas `radar-fila` e `radar-artes` (fluxo de antes de 13/11): guardam fotos e links de anúncios de terceiros (regra 3). Decisão de Júnior: apagar depois que o repositório for privado.
- RADAR-PC200-2018 está em `public/maquinas.json` sem registro de aprovação; decisão de Júnior.
