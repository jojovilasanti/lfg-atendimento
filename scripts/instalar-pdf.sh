#!/usr/bin/env bash
# Instala ou atualiza na VPS o gerador de PDF (WeasyPrint) e a configuração do Caddy.
# Uso: PDF_TOKEN_SHA256=<hash> bash scripts/instalar-pdf.sh
#
# O token fica no Vault do Supabase (segredo "pdf_token"); a VPS guarda só o
# hash, em /etc/lfg-pdf.env. Para gerar o hash sem ver o token:
#   select encode(extensions.digest(decrypted_secret, 'sha256'), 'hex')
#   from vault.decrypted_secrets where name = 'pdf_token';
# Sem PDF_TOKEN_SHA256, o arquivo que já está na VPS continua valendo.
set -euo pipefail

SERVIDOR="root@200.141.19.215"
CHAVE="$HOME/.ssh/lfg_vps_ed25519"
VPS="$(cd "$(dirname "$0")/../vps" && pwd)"
HASH="${PDF_TOKEN_SHA256:-}"
if [ -n "$HASH" ] && ! [[ "$HASH" =~ ^[0-9a-f]{64}$ ]]; then
  echo "PDF_TOKEN_SHA256 precisa ser o hash SHA-256 em hexadecimal (64 caracteres)." >&2
  exit 1
fi

# 1) Arquivos para uma pasta temporária na VPS.
tar -C "$VPS" -czf - Caddyfile pdf | ssh -i "$CHAVE" -o BatchMode=yes "$SERVIDOR" \
  'rm -rf /root/lfg-implantacao-pdf && mkdir -p /root/lfg-implantacao-pdf && tar -xzf - -C /root/lfg-implantacao-pdf'

# 2) Instalação.

ssh -i "$CHAVE" -o BatchMode=yes "$SERVIDOR" "HASH='$HASH' bash -s" <<'REMOTO'
set -e
cd /root/lfg-implantacao-pdf

if [ -n "$HASH" ]; then
  printf 'TOKEN_SHA256=%s\nPORTA=8091\n' "$HASH" > /etc/lfg-pdf.env
fi
if [ ! -f /etc/lfg-pdf.env ]; then
  echo "Falta /etc/lfg-pdf.env: rode de novo com PDF_TOKEN_SHA256." >&2
  exit 1
fi

# Bibliotecas do WeasyPrint e fontes com acentos.
export DEBIAN_FRONTEND=noninteractive
apt-get install -y -q libpango-1.0-0 libpangoft2-1.0-0 libharfbuzz-subset0 fonts-dejavu-core fonts-liberation2 >/dev/null

id lfg-pdf >/dev/null 2>&1 || useradd --system --home-dir /opt/lfg-pdf --shell /usr/sbin/nologin lfg-pdf
mkdir -p /opt/lfg-pdf
cp pdf/servico.py pdf/requirements.txt /opt/lfg-pdf/
chown -R lfg-pdf: /opt/lfg-pdf
chown root:lfg-pdf /etc/lfg-pdf.env && chmod 640 /etc/lfg-pdf.env

cd /opt/lfg-pdf
[ -d venv ] || runuser -u lfg-pdf -- python3 -m venv venv
runuser -u lfg-pdf -- venv/bin/pip install -q --disable-pip-version-check -r requirements.txt

cp /root/lfg-implantacao-pdf/pdf/lfg-pdf.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now lfg-pdf
systemctl restart lfg-pdf

cp /root/lfg-implantacao-pdf/Caddyfile /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
systemctl reload caddy
sleep 2
systemctl is-active lfg-pdf
curl -fsS http://127.0.0.1:8091/pdf/saude
REMOTO
