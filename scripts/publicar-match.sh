#!/usr/bin/env bash
# Publica o Match LFG (www.lfgimoveis.com.br/match) na VPS da Hostinger.
#
# Monta a página a partir do commit atual (HEAD), numa cópia limpa do projeto:
# alterações que ainda não foram para o commit (de qualquer sessão) não vão junto.
# Os arquivos vão para /var/www/lfg-match, fora da pasta do gerador do site.
# A troca é atômica: a versão anterior fica em /var/www/lfg-match.anterior.
#
# O endereço /match no Caddy vem de vps/Caddyfile (scripts/instalar-site.sh).
# Ligar e desligar o Match é na tela Site → Match do painel.
# Uso: bash scripts/publicar-match.sh
set -euo pipefail

SERVIDOR="root@200.141.19.215"
CHAVE="$HOME/.ssh/lfg_vps_ed25519"
DESTINO="/var/www/lfg-match"
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"

TEMP="$(mktemp -d)"
ARVORE="$TEMP/arvore"
limpar() {
  git -C "$RAIZ" worktree remove --force "$ARVORE" 2>/dev/null || true
  rm -rf "$TEMP"
}
trap limpar EXIT

echo "Montando o Match do commit $(git -C "$RAIZ" rev-parse --short HEAD)..."
git -C "$RAIZ" worktree add --detach --quiet "$ARVORE" HEAD

cd "$ARVORE/painel"
npm ci --no-audit --no-fund
MATCH_SO=1 npx vite build

# Pacote: index.html, assets/ e as imagens de public/match (moldura e ícone).
PACOTE="$TEMP/pacote"
mkdir -p "$PACOTE"
cp dist-match/match/index.html "$PACOTE/index.html"
cp -r dist-match/assets "$PACOTE/assets"
cp public/match/* "$PACOTE/"

# A chave do simulador nunca pode ir para o navegador.
if grep -rqi "simulador" "$PACOTE/assets"; then
  echo "O pacote menciona o simulador: publicação cancelada." >&2
  exit 1
fi

tar -C "$PACOTE" -czf - . | ssh -i "$CHAVE" -o BatchMode=yes "$SERVIDOR" "
  set -e
  rm -rf '$DESTINO.nova' && mkdir -p '$DESTINO.nova'
  tar -xzf - -C '$DESTINO.nova'
  chmod -R a+rX '$DESTINO.nova'
  rm -rf '$DESTINO.anterior'
  if [ -d '$DESTINO' ]; then mv '$DESTINO' '$DESTINO.anterior'; fi
  mv '$DESTINO.nova' '$DESTINO'
"
echo "Match publicado em https://www.lfgimoveis.com.br/match"
