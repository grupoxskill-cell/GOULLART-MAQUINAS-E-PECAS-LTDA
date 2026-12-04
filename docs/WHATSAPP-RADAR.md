# WhatsApp do Radar (API oficial da Meta, sem iZap)

O servidor do site conversa direto com o WhatsApp da empresa. Código em `lib/whatsapp.js`, testes em `test/whatsapp.test.js`.

## Como funciona

1. O **aprovador** (Júnior) encaminha o anúncio (fotos + texto) para o **número da empresa**.
2. A Meta entrega as mensagens em `POST /adm/entrada/whatsapp`. O servidor confere a assinatura (`X-Hub-Signature-256`, App Secret).
3. Cada anúncio vira **uma oferta** no Radar do ADM ("Aguardando você"), com a ficha interna (texto original, link, preço de origem). **O texto fecha o anúncio:** as fotos que chegam antes dele (ou a foto com o texto na legenda) são dele; um texto novo começa o anúncio seguinte. Por isso, encaminhe **as fotos primeiro e o texto depois**. Fotos sozinhas geram um aviso pedindo o texto. O anúncio em montagem fica salvo em disco: um reinício do servidor não o perde.
4. Se a oferta passa nas regras (`lib/radar.js`: preço, cidade e estado, foto real, pelo menos 15% abaixo das parecidas do catálogo), o aprovador recebe **a foto com o código** `RADAR-AAMMDD-NN`, a origem, o preço do site (origem + margem do ADM) e o desconto. Senão, recebe o motivo; a oferta fica no ADM.
5. O aprovador responde **`SIM RADAR-AAMMDD-NN`** → a máquina é publicada no site na hora (mesmas regras do botão Publicar do ADM: precisa de foto própria e preço). **`NÃO RADAR-AAMMDD-NN`** → descartada.

Regras que o código garante:
- Só o número do aprovador é atendido. **Mensagens de clientes são ignoradas e não são guardadas** (atendimento continua humano, no aplicativo).
- Nada vai para o site sem o SIM com o código exato, vindo do aprovador.
- Fonte, vendedor, link e preço de origem ficam só no ADM. O site recebe título, ano, horas, foto e preço do site.
- A mesma mensagem entregue duas vezes não repete a oferta; o mesmo anúncio (título + preço) em 7 dias também não.
- O código `RADAR-AAMMDD-NN` nunca se repete no dia, mesmo se a oferta for apagada no ADM.
- O título público é **montado, não filtrado** (`lib/titulo-publico.js`): `[tipo] MARCA [linha da marca] NÚMERO-DO-MODELO [sufixos] [ano/tração/kVA/motor X…]`, cada peça de lista fechada. Marcas coladas ("Cat Ford") não ancoram o título; marca de motor (MWM, Cummins, Perkins…) só vale em "motor X" ou "150 kVA"; número solto de 3 a 4 algarismos que seja igual a um valor do anúncio, venha antes de "mil/k/neg/à vista" ou seja metade de telefone não vira modelo. Letra + um só algarismo ("A1", "M3", "R3", "G2") é sigla de revenda, não modelo (exceção: Cat D3 a D9); sufixo "M" igual ao preço ("250M" com R$ 250.000) não vira modelo; o ano nunca completa um telefone ("Cat 3232 4567 2018" fica "Cat"); horas, km e litros depois do número ("Cat 320 500 horas") não derrubam o modelo. Nome de vendedor ou de revenda, telefone (com ou sem DDD), link, perfil, preço sem "R$", placa e código nunca entram. Marcas compostas ou com sigla ("Massey Ferguson MF 275", "Fiat Allis FR 15", "Allis Chalmers", "Sinotruk Howo") valem inteiras; "A"/"E" maiúsculos em palavra separada ("Valtra A 750", "New Holland E 215") são prefixo de modelo; em caminhão, "Scania 124 360 2005" mantém o modelo quando o anúncio cita um preço que não é a soma dos grupos. Formatos fora da lista (marca ou tipo desconhecidos, "Link-Belt", "Rolo pé de carneiro") deixam o título em branco para Júnior preencher no ADM. Sem tipo/marca/modelo a linha é descartada e o título fica em branco para Júnior preencher no ADM.
- Linhas de troca, compra ou condição ("Vendo ou troco por Cat 320D", "Pago a diferença em…", "Aceito/aceita troca…", "Pega troca", "Compramos…", "Procura-se…", "Tenho também…", "Também tenho…", "Temos também…", "Veja também…", "Outras ofertas…") são cortadas a partir da palavra de troca: o que vem depois não descreve a máquina à venda. Forma de pagamento ("Aceita financiamento/cartão/pix: …") e "Compramos e vendemos: …" são cabeçalho de loja e não cortam a linha.
- **Contato por emoji** (👤 🧑 👨 👩 🙋 📞 ☎ 📱 📲 💬 ✉ 📧) vale como "contato": a linha é cortada ali e a cidade dessa linha não vira cidade pública. Despedidas ("Att", "Abraço", "Obrigado") antes do nome também invalidam a cidade. Emoji de contato logo no início da linha, composto ou não ("👨‍🌾 TRATOR VALTRA BM 125", "💬 ESCAVADEIRA CAT 320D"), é enfeite quando o que vem depois já começa pela máquina; se vem um nome ("👤 Carlos Machado - MG"), segue sendo contato.
- **Valores citados** (usados para não confundir preço com modelo) são só os números colados a uma palavra de valor ("R$", "por 185 mil", "12x de 5.000", "250 neg", "à vista") ou em linha que começa com ela; "Cat 140K" ou "VW 1620 por 185 mil" mantêm o modelo.
- **Ano e horas** passam por conferência de formato (ano `2018`/`2018/2019`; medição `3.500 h`/`120.000 km`); horário de atendimento ou de visita ("das 8 às 18 h", "visita até 17h"), endereço ou distância ("BR-153 km 502", "fica a 120 km de Goiânia"), nome de loja ("Tratores 24 Horas": sem a palavra "horímetro", menos de 100 h não vale) e quilometragem abaixo de 1.000 km não viram horímetro; o ano da linha de cima nunca vira horas. O mesmo vale no ADM (publicar e editar ficha no ar), na API do Radar, no GitHub (`entradaPublica`), na arte e na via do cliente do painel, que usam só o título/ano/horas "oficiais" que o servidor confirma. O ADM confia no modelo que Júnior digita (um "Cat 320" com preço de R$ 320.000 publica normalmente): só a entrada automática (WhatsApp e API) compara o número do título com o preço.
- **Fotos no GitHub**: `scripts/radar/publicar.mjs` regrava cada foto sem metadados (GPS, EXIF, comentários e marcadores JPEG de extensão), só aceita JPEG, e o nome do arquivo sai apenas do título e do código.
- **Publicar exige título limpo** (só a máquina) **e município público**. O mesmo vale para a edição de uma ficha já publicada no ADM, para a API de entrada do Radar (`/adm/entrada/radar`), para o GitHub (`entradaPublica`) e para a arte (`scripts/radar/arte.mjs`): o título é reduzido ao trecho da máquina (com aviso) e, se não sobrar máquina, a publicação é recusada com "use: …". Fichas publicadas antes com título sujo deixam de aparecer no site até Júnior corrigir o título no ADM.
- A cidade pública só vale se o último trecho antes da UF for **exatamente** um município da lista do IBGE (`lib/municipios.js`). "Fazenda Santa Luzia - MG" ou "Contato: Carlos Machado - MG" deixam a cidade em branco; a cidade completa (campo privado `local`) fica só no ADM. Município que começa por "Cidade" ("Cidade Ocidental - GO") mantém o nome inteiro; "Cidade:" com dois pontos continua sendo rótulo. Cidade ambígua (dois municípios em linhas soltas, sem rótulo "Local:"/"Cidade:") também fica em branco; rótulo de contato, de fazenda, dígitos de telefone ou "@" em trechos anteriores invalidam a cidade. **Publicar exige a cidade pública**: se faltar, o SIM volta com o motivo e Júnior informa o município no ADM.
- **O aprovador recebe todas as fotos que irão ao site** (até 3) **antes** do código: as fotos extras vão primeiro, sem o código, e a última mensagem traz a legenda com `SIM RADAR-…` e a **cidade que o site vai mostrar** (o local original, quando difere, vem numa linha à parte, "só no ADM"). A oferta nasce bloqueada para o SIM por WhatsApp e só é liberada quando todas as fotos foram entregues; se um envio falhar, o aprovador é avisado, nenhum código sai, e o SIM com o código (que dá para ver no ADM) responde "bloqueado": a publicação passa a ser pelo ADM. Fotos têm GPS/EXIF removidos (só o APP0 JFIF original é mantido).
- A referência de mercado calculada fica na ficha: depois do SIM, a máquina ganha o selo de oferta no site quando está abaixo do mercado.
- O token e o App Secret ficam só em `DATA_DIR/config.json` (0600). O painel nunca os mostra de volta. Nada disso vai para o GitHub.
- Respostas livres do WhatsApp só podem ser enviadas até 24 h depois da última mensagem do aprovador para o número da empresa. Como o fluxo começa com ele encaminhando um anúncio, a janela está sempre aberta.

## Passo a passo na Meta (feito pelo dono)

> Antes de confirmar qualquer tela que fale em **migrar** o número ou **desconectar o aplicativo WhatsApp**, pare e confira: o número da empresa é usado no celular pela equipe.

1. **developers.facebook.com** → Meus apps → Criar app → tipo **Empresa** → ligar ao portfólio **Goullart - Máquinas Pesadas**.
2. No app, adicionar o produto **WhatsApp** → **Configuração da API**: escolher/adicionar o número da empresa e copiar o **ID do número de telefone** (Phone number ID).
3. **Configurações do negócio** (business.facebook.com) → Usuários → **Usuários do sistema** → Adicionar (Administrador) → Atribuir ativos: o app e a conta do WhatsApp → **Gerar token** com as permissões `whatsapp_business_messaging` e `whatsapp_business_management`, sem expiração. Copiar o token.
4. No app: Configurações → Básico → **Chave secreta do app** (App Secret) → Mostrar → copiar.
5. No ADM: **Config. → WhatsApp do Radar** → colar ID do número, número do aprovador (55 + DDD + número), token e App Secret → **Salvar**.
6. Copiar do ADM a **URL de retorno** e o **Token de verificação**. Na Meta: WhatsApp → **Configuração** → Webhook → Editar → colar os dois → Verificar e salvar → em "Campos do webhook", **assinar `messages`**.
7. Publicar o app (modo **Ao vivo**) se a Meta pedir para receber mensagens reais.
8. No ADM, tocar em **Enviar mensagem de teste ao aprovador**. Depois, encaminhar um anúncio de teste.

### Cloudflare

Se a verificação do webhook falhar, confira em Cloudflare → Segurança → Eventos se pedidos para `/adm/entrada/whatsapp` foram bloqueados (modo de luta contra bots ou desafio). Crie uma regra para **pular** desafios só nesse caminho. A segurança do endereço vem da assinatura da Meta, conferida pelo servidor.

## Problemas comuns

- **"Falta configurar" no ADM**: falta algum dos 5 campos (ID, aprovador, token, App Secret, token de verificação).
- **Teste falha com 401/190**: token errado ou expirado. Gere outro no usuário do sistema.
- **Encaminhei e nada chegou**: veja "Última mensagem recebida" no ADM. Se estiver vazio, o webhook não está assinado em `messages` ou a Cloudflare bloqueou.
- **Chegou "Não virou oferta"**: o anúncio não tinha preço, cidade e estado, foto, ou não estava 15% abaixo das parecidas. A oferta fica no Radar do ADM; dá para editar e publicar por lá.
