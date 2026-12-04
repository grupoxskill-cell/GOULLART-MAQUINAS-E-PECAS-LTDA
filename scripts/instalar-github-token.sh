#!/usr/bin/env bash
# Guarda no servidor o token do GitHub (só leitura) que deixa o site se atualizar com o repositório privado.
# Uso (como root):  TOKEN='github_pat_...' bash instalar-github-token.sh
# O token fica em /etc/goullart/github-token (só root lê) e nunca é mostrado na tela.
set -euo pipefail

REPO="grupoxskill-cell/GOULLART-MAQUINAS-E-PECAS-LTDA"
GH_API="${GH_API:-https://api.github.com}"
TOKEN_FILE="${TOKEN_FILE:-/etc/goullart/github-token}"
TOKEN="$(printf '%s' "${TOKEN:-}" | tr -d '[:space:]')"

if [ -z "$TOKEN" ]; then
  echo "ERRO: informe o token assim: TOKEN='github_pat_...' bash instalar-github-token.sh"
  exit 1
fi

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
(umask 077; printf 'Authorization: Bearer %s\n' "$TOKEN" > "$TMP/auth")
# Testa antes de gravar: um token errado não substitui um que já funciona.
if ! curl -fsS -o /dev/null -D "$TMP/cabecalhos" -H "@$TMP/auth" -H "X-GitHub-Api-Version: 2022-11-28" "$GH_API/repos/$REPO/commits/master"; then
  echo "ERRO: token recusado pelo GitHub (confira se dá acesso de leitura a $REPO). Nada foi alterado."
  exit 1
fi
# Token clássico (ghp_) vale para todos os repositórios da conta e costuma ter escrita: só o GitHub o identifica assim.
if grep -qi '^x-oauth-scopes:' "$TMP/cabecalhos" 2>/dev/null; then
  echo "AVISO: este é um token clássico, com acesso amplo. Prefira um token fine-grained, só deste repositório, com Contents: Read-only."
fi
# Com o repositório ainda público, o teste acima passa com qualquer token válido. Só depois de privado ele prova o acesso.
# 200 = público; 404 = privado (a API não revela repositório privado a quem não tem acesso); qualquer outra resposta
# (403, 5xx, sem rede) não prova nada.
SONDA=$(curl -sS -o /dev/null -w '%{http_code}' -H "X-GitHub-Api-Version: 2022-11-28" "$GH_API/repos/$REPO/commits/master" 2>/dev/null || true)

mkdir -p "$(dirname "$TOKEN_FILE")"
chmod 700 "$(dirname "$TOKEN_FILE")"
(umask 077; printf '%s\n' "$TOKEN" > "$TOKEN_FILE.tmp")
chmod 600 "$TOKEN_FILE.tmp"
mv "$TOKEN_FILE.tmp" "$TOKEN_FILE"
case "$SONDA" in
  404)
    echo "TOKEN OK: guardado em $TOKEN_FILE. O site continua se atualizando mesmo com o repositório privado." ;;
  200)
    echo "TOKEN GUARDADO em $TOKEN_FILE, mas ainda NÃO CONFERIDO: o repositório está público, então qualquer token válido passa no teste."
    echo "Depois de deixar o repositório privado, rode este script de novo com o mesmo token para confirmar que ele dá acesso." ;;
  *)
    echo "TOKEN GUARDADO em $TOKEN_FILE, mas NÃO CONFERIDO: não deu para saber se o repositório é privado (resposta '${SONDA:-sem resposta}' do GitHub)."
    echo "Rode este script de novo mais tarde com o mesmo token." ;;
esac
