#!/usr/bin/env bash
# Instala o site da GOULLART no servidor aaPanel (www.goullartmaquinaspesadas.com.br):
#  1. site público estático (branch gh-pages), servido direto pelo nginx;
#  2. ADM (Radar, Pátio, CRM, Encontros) como serviço Node em 127.0.0.1, atrás de /adm,
#     com dados privados em /www/goullart-dados (fora do GitHub e da pasta pública);
#  3. atualização automática pelo cron a cada 10 minutos.
# O site antigo continua no disco e a configuração do nginx ganha backup antes de qualquer troca.
#
# Rodado à mão (como root), instala tudo e grava uma cópia deste script em
# /usr/local/bin/goullart-atualizar-site, que o cron roda com AUTOMATICO=1.
set -euo pipefail

DOMINIO="${DOMINIO:-goullartmaquinaspesadas.com.br}"
REPO="grupoxskill-cell/GOULLART-MAQUINAS-E-PECAS-LTDA"
GH_API="${GH_API:-https://api.github.com}"
SCRIPT_URL="$GH_API/repos/$REPO/contents/scripts/instalar-no-servidor.sh?ref=master"
# Repositório privado: token só de leitura (Contents: Read-only) em $TOKEN_FILE, gravado por
# scripts/instalar-github-token.sh. Sem o arquivo, funciona como antes (repositório público).
TOKEN_FILE="${TOKEN_FILE:-/etc/goullart/github-token}"
VHOST_DIR="${VHOST_DIR:-/www/server/panel/vhost/nginx}"
DESTINO="${DESTINO:-/www/wwwroot/goullart-site}"
APP_DIR="${APP_DIR:-/opt/goullart-app}"
DADOS="${DADOS:-/www/goullart-dados}"
PORTA="${PORTA:-3210}"
USUARIO="${USUARIO:-goullart}"
INCLUDE="${INCLUDE:-/www/server/panel/vhost/goullart-app.inc}"
SERVICO="${SERVICO:-/etc/systemd/system/goullart-app.service}"
NGINX="${NGINX:-$(command -v nginx || echo /www/server/nginx/sbin/nginx)}"
BIN="${BIN:-/usr/local/bin/goullart-atualizar-site}"
CRON_FILE="${CRON_FILE:-/etc/cron.d/goullart-site}"
BACKUP_DIR="${BACKUP_DIR:-/www/goullart-backups}"
BACKUP_BIN="${BACKUP_BIN:-/usr/local/bin/goullart-backup-dados}"
AUTOMATICO="${AUTOMATICO:-0}"
SEM_APP="${SEM_APP:-0}"
DATA=$(date +%Y%m%d-%H%M%S)

CONF=$(grep -lE "server_name.*[[:space:]](www\.)?${DOMINIO//./\\.}([[:space:];]|$)" "$VHOST_DIR"/*.conf 2>/dev/null | head -1 || true)
if [ -z "$CONF" ]; then
  echo "ERRO: não achei a configuração do nginx para $DOMINIO em $VHOST_DIR. Nada foi alterado."
  ls -1 "$VHOST_DIR" 2>/dev/null || true
  exit 1
fi
ROOT_ATUAL=$(grep -m1 -E '^[[:space:]]*root[[:space:]]' "$CONF" | awk '{print $2}' | tr -d ';')
BACKUP=""
fazer_backup() { [ -n "$BACKUP" ] || { BACKUP="$CONF.bak-$DATA"; cp "$CONF" "$BACKUP"; }; }
recarregar_nginx() {
  if "$NGINX" -t; then
    "$NGINX" -s reload
  else
    cp "$BACKUP" "$CONF"
    echo "ERRO: o nginx recusou a configuração; a configuração anterior foi restaurada."
    exit 1
  fi
}

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# Toda conversa com o GitHub passa por aqui. O token vai num arquivo de cabeçalho (0600), nunca na
# linha de comando: assim não aparece no `ps` nem no registro.
GH_AUTH=()
if [ -s "$TOKEN_FILE" ]; then
  (umask 077; printf 'Authorization: Bearer %s\n' "$(tr -d '[:space:]' < "$TOKEN_FILE")" > "$TMP/gh-auth")
  GH_AUTH=(-H "@$TMP/gh-auth")
fi
gh_curl() { curl -fsSL ${GH_AUTH[@]+"${GH_AUTH[@]}"} -H "X-GitHub-Api-Version: 2022-11-28" "$@"; }

# Baixa um branch do GitHub para uma pasta, trocando a antiga sem deixar o site pela metade.
# Devolve 0 se instalou versão nova, 1 se já estava atualizado.
# Chamada dentro de `if`, onde o bash ignora `set -e`: por isso cada passo tem sua própria checagem.
falhar() { echo "ERRO: $1"; exit 1; }
sincronizar() {
  local branch="$1" pasta="$2" teste="$3" versao origem
  versao=$(gh_curl -H "Accept: application/vnd.github.sha" "$GH_API/repos/$REPO/commits/$branch" || true)
  if [ -n "$versao" ] && [ -d "$pasta" ] && [ "$(cat "$pasta/.versao" 2>/dev/null)" = "$versao" ]; then return 1; fi
  rm -rf "$TMP/$branch" && mkdir -p "$TMP/$branch" "$(dirname "$pasta")" || falhar "não consegui preparar as pastas de $branch."
  # --no-same-owner/-permissions: nada do pacote vira arquivo de root com permissão especial.
  gh_curl "$GH_API/repos/$REPO/tarball/${versao:-$branch}" | tar -xz --no-same-owner --no-same-permissions -C "$TMP/$branch" \
    || falhar "download de $branch falhou. Nada foi alterado."
  origem=$(dirname "$(ls "$TMP/$branch"/*/"$teste" 2>/dev/null | head -1)")
  [ -f "$origem/$teste" ] || falhar "download de $branch incompleto. Nada foi alterado."
  rm -f "$origem/CNAME"
  if [ -n "$versao" ]; then echo "$versao" > "$origem/.versao"; fi
  rm -rf "$pasta.novo" "$pasta.velho"
  mv "$origem" "$pasta.novo" || falhar "não consegui copiar $branch. Nada foi alterado."
  if [ -d "$pasta" ]; then mv "$pasta" "$pasta.velho" || falhar "não consegui substituir $pasta."; fi
  mv "$pasta.novo" "$pasta" || { mv "$pasta.velho" "$pasta" 2>/dev/null; falhar "não consegui instalar $branch; versão anterior mantida."; }
  rm -rf "$pasta.velho"
  echo "$(date '+%F %T') $branch atualizado em $pasta (versão ${versao:-desconhecida})"
  return 0
}

# ---------- 1. Site público estático ----------
if sincronizar gh-pages "$DESTINO" index.html; then chown -R www:www "$DESTINO" 2>/dev/null || true; fi
if [ "$ROOT_ATUAL" != "$DESTINO" ]; then
  fazer_backup
  sed -i -E "0,/^[[:space:]]*root[[:space:]]+[^;]+;/s##    root $DESTINO;#" "$CONF"
  recarregar_nginx
  echo "PRONTO: $DOMINIO agora mostra o site novo."
  echo "Para voltar ao site antigo: cp '$BACKUP' '$CONF' && $NGINX -s reload"
fi

# ---------- 2. ADM (serviço Node) ----------
NODE=$(command -v node || true)
versao_node() { "$NODE" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }
if [ "$SEM_APP" != "1" ]; then
  if [ -z "$NODE" ] || [ "$(versao_node)" -lt 22 ]; then
    if [ "$AUTOMATICO" = "1" ]; then echo "Node.js 22 ausente; rode a instalação manual."; exit 0; fi
    echo "Instalando Node.js 22..."
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
    apt-get install -y nodejs >/dev/null
    NODE=$(command -v node)
  fi

  id "$USUARIO" >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin "$USUARIO"
  mkdir -p "$DADOS" && chown "$USUARIO:$USUARIO" "$DADOS" && chmod 700 "$DADOS"

  APP_NOVO=0
  if sincronizar master "$APP_DIR" server.js; then APP_NOVO=1; fi
  chown -R root:root "$APP_DIR"

  if [ "$AUTOMATICO" != "1" ]; then
    runuser -u "$USUARIO" -- env DATA_DIR="$DADOS" "$NODE" "$APP_DIR/scripts/criar-senha.mjs"
  fi

  cat > "$SERVICO.tmp" <<UNIT
[Unit]
Description=GOULLART site e ADM
After=network.target

[Service]
User=$USUARIO
Environment=PORT=$PORTA HOST=127.0.0.1 DATA_DIR=$DADOS NODE_ENV=production
ExecStart=$NODE $APP_DIR/server.js
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=$DADOS
# Serviço enxergando só o que precisa: sem dispositivos, sem kernel, sem namespaces, só rede IP/Unix,
# arquivos criados sempre privados (0600/0700). Nada disso muda o funcionamento do Node.
UMask=0077
PrivateDevices=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectKernelLogs=true
ProtectControlGroups=true
ProtectClock=true
ProtectHostname=true
RestrictNamespaces=true
RestrictSUIDSGID=true
RestrictRealtime=true
LockPersonality=true
SystemCallArchitectures=native
CapabilityBoundingSet=
AmbientCapabilities=
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX

[Install]
WantedBy=multi-user.target
UNIT
  if ! cmp -s "$SERVICO.tmp" "$SERVICO" 2>/dev/null; then mv "$SERVICO.tmp" "$SERVICO"; systemctl daemon-reload; APP_NOVO=1; else rm -f "$SERVICO.tmp"; fi
  systemctl enable goullart-app >/dev/null 2>&1 || true
  if [ "$APP_NOVO" = "1" ] || ! systemctl is-active --quiet goullart-app; then systemctl restart goullart-app; fi
  for _ in 1 2 3 4 5 6 7 8 9 10; do curl -fsS "http://127.0.0.1:$PORTA/health" >/dev/null 2>&1 && break; sleep 1; done
  curl -fsS "http://127.0.0.1:$PORTA/health" >/dev/null || { echo "ERRO: o ADM não respondeu. Veja: journalctl -u goullart-app -n 50"; exit 1; }

  cat > "$INCLUDE.tmp" <<NGX
# GOULLART: ADM, fotos do ADM e catálogo dinâmico vão para o serviço Node local.
# Canonical: domínio raiz redireciona permanentemente para www.
if (\$host = goullartmaquinaspesadas.com.br) {
    return 301 https://www.goullartmaquinaspesadas.com.br\$request_uri;
}
# Proteção do visitante: só HTTPS, sem adivinhar tipo de arquivo, sem embutir o site em outro.
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "SAMEORIGIN" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
# Arquivos ocultos e de controle nunca saem do servidor (.git, .env); .well-known fica para o certificado.
location ~ /\\.(?!well-known/) { return 404; }
# Página de "não encontrado" com a cara do site (vendida, endereço antigo), em vez da tela padrão do nginx.
error_page 404 /404.html;
location = /404.html { internal; }
location = /cliente { return 302 /?area=maquinas; }
location = /cliente/ { return 302 /?area=maquinas; }
location ^~ /adm {
    proxy_pass http://127.0.0.1:$PORTA;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-Host \$host;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    client_max_body_size 16m;
    # add_header em location apaga os do nível acima: repete os de proteção aqui.
    add_header X-Robots-Tag "noindex, nofollow" always;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
}
location ^~ /fotos/ {
    proxy_pass http://127.0.0.1:$PORTA;
    proxy_set_header Host \$host;
}
location ~ ^/(?:fichas-maquinas|maquinas)\.json$ {
    proxy_pass http://127.0.0.1:$PORTA;
    proxy_set_header Host \$host;
}
location = /sitemap.xml {
    proxy_pass http://127.0.0.1:$PORTA;
    proxy_set_header Host \$host;
}
location = /feed-google.xml {
    proxy_pass http://127.0.0.1:$PORTA;
    proxy_set_header Host \$host;
}
location = /api/interesse {
    proxy_pass http://127.0.0.1:$PORTA;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    client_max_body_size 4k;
}
# O serviço consulta a disponibilidade atual antes de servir cada ficha.
location ^~ /maquina/ {
    proxy_pass http://127.0.0.1:$PORTA;
    proxy_set_header Host \$host;
}
location @goullart_app {
    proxy_pass http://127.0.0.1:$PORTA;
    proxy_set_header Host \$host;
}
NGX
  # Troca o arquivo de rotas só se mudou; se o nginx recusar, volta o anterior.
  INCLUDE_NOVO=0
  if ! cmp -s "$INCLUDE.tmp" "$INCLUDE" 2>/dev/null; then
    [ -f "$INCLUDE" ] && cp "$INCLUDE" "$INCLUDE.anterior"
    mv "$INCLUDE.tmp" "$INCLUDE"
    INCLUDE_NOVO=1
  else
    rm -f "$INCLUDE.tmp"
  fi
  if ! grep -qF "include $INCLUDE;" "$CONF"; then
    fazer_backup
    sed -i -E "0,/^[[:space:]]*root[[:space:]]+[^;]+;/s##&\n    include $INCLUDE;#" "$CONF"
    recarregar_nginx
    echo "ADM LIGADO: https://www.$DOMINIO/adm"
  elif [ "$INCLUDE_NOVO" = "1" ]; then
    if "$NGINX" -t; then
      "$NGINX" -s reload
      echo "Rotas do ADM atualizadas."
    else
      if [ -f "$INCLUDE.anterior" ]; then mv "$INCLUDE.anterior" "$INCLUDE"; else rm -f "$INCLUDE"; fi
      echo "ERRO: o nginx recusou as rotas novas; as anteriores foram mantidas."
      exit 1
    fi
  elif [ "$APP_NOVO" = "1" ]; then
    echo "ADM atualizado."
  fi
fi

# ---------- 3. Atualização automática ----------
if [ "$AUTOMATICO" != "1" ]; then
  gh_curl -H "Accept: application/vnd.github.raw" "$SCRIPT_URL" -o "$BIN.tmp" && bash -n "$BIN.tmp" && chmod 755 "$BIN.tmp" && mv "$BIN.tmp" "$BIN"
  # Backup diário dos dados privados (CRM, senha, token, Radar, fotos): 14 cópias em $BACKUP_DIR, só root lê.
  mkdir -p "$BACKUP_DIR" && chmod 700 "$BACKUP_DIR"
  cat > "$BACKUP_BIN" <<BKP
#!/usr/bin/env bash
# Backup dos dados do ADM GOULLART. Restaurar: systemctl stop goullart-app; tar -xzf ARQUIVO -C /; systemctl start goullart-app
set -euo pipefail
umask 077
DADOS="$DADOS"; DESTINO="$BACKUP_DIR"; MANTER=14
[ -d "\$DADOS" ] || exit 0
ARQ="\$DESTINO/goullart-dados-\$(date +%Y%m%d-%H%M%S).tar.gz"
tar -czf "\$ARQ.tmp" -C / "\${DADOS#/}" && mv "\$ARQ.tmp" "\$ARQ"
tar -tzf "\$ARQ" >/dev/null || { echo "backup corrompido: \$ARQ"; rm -f "\$ARQ"; exit 1; }
ls -1t "\$DESTINO"/goullart-dados-*.tar.gz | tail -n +\$((MANTER+1)) | xargs -r rm -f
echo "\$(date '+%F %T') backup ok: \$ARQ (\$(du -h "\$ARQ" | cut -f1))"
BKP
  chmod 700 "$BACKUP_BIN"
  "$BACKUP_BIN" || echo "AVISO: o primeiro backup falhou; veja $BACKUP_BIN"
  cat > "$CRON_FILE" <<CRON
# Atualiza o site e o ADM da GOULLART a partir do GitHub (instalado por $SCRIPT_URL)
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
# A trava fica em /run (só o root escreve): em /tmp qualquer usuário local poderia segurar o arquivo e travar a atualização.
*/10 * * * * root AUTOMATICO=1 flock -n /run/goullart-site.lock $BIN >> /var/log/goullart-site.log 2>&1
# Backup diário dos dados privados do ADM (14 cópias em $BACKUP_DIR)
17 3 * * * root $BACKUP_BIN >> /var/log/goullart-backup.log 2>&1
CRON
  chmod 644 "$CRON_FILE"
  echo "ATUALIZAÇÃO AUTOMÁTICA LIGADA: o servidor confere o GitHub a cada 10 minutos."
  echo "BACKUP DIÁRIO LIGADO: $BACKUP_DIR (14 cópias; restauração explicada em $BACKUP_BIN)."
  echo "PRONTO."
fi
