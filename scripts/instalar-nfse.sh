#!/usr/bin/env bash
# Instala ou atualiza na VPS o serviço de NFS-e (vps/nfse) e a configuração do Caddy.
# Uso: NFSE_TOKEN_SHA256=<hash> bash scripts/instalar-nfse.sh
#
# O token fica no Vault do Supabase (segredo "nfse_token"); a VPS guarda só o
# hash, em /etc/lfg-nfse.env. Para gerar o hash sem ver o token:
#   select encode(extensions.digest(decrypted_secret, 'sha256'), 'hex')
#   from vault.decrypted_secrets where name = 'nfse_token';
# Sem NFSE_TOKEN_SHA256, o arquivo que já está na VPS continua valendo.
set -euo pipefail

SERVIDOR="root@200.141.19.215"
CHAVE="$HOME/.ssh/lfg_vps_ed25519"
VPS="$(cd "$(dirname "$0")/../vps" && pwd)"
HASH="${NFSE_TOKEN_SHA256:-}"
if [ -n "$HASH" ] && ! [[ "$HASH" =~ ^[0-9a-f]{64}$ ]]; then
  echo "NFSE_TOKEN_SHA256 precisa ser o hash SHA-256 em hexadecimal (64 caracteres)." >&2
  exit 1
fi

# 1) Arquivos para uma pasta temporária na VPS.
tar -C "$VPS" -czf - Caddyfile nfse | ssh -i "$CHAVE" -o BatchMode=yes "$SERVIDOR" \
  'rm -rf /root/lfg-implantacao-nfse && mkdir -p /root/lfg-implantacao-nfse && tar -xzf - -C /root/lfg-implantacao-nfse'

# 2) Instalação.

ssh -i "$CHAVE" -o BatchMode=yes "$SERVIDOR" "HASH='$HASH' bash -s" <<'REMOTO'
set -e
cd /root/lfg-implantacao-nfse

if [ -n "$HASH" ]; then
  printf 'TOKEN_SHA256=%s\nPORTA=8092\n' "$HASH" > /etc/lfg-nfse.env
fi
if [ ! -f /etc/lfg-nfse.env ]; then
  echo "Falta /etc/lfg-nfse.env: rode de novo com NFSE_TOKEN_SHA256." >&2
  exit 1
fi


id lfg-nfse >/dev/null 2>&1 || useradd --system --home-dir /opt/lfg-nfse --shell /usr/sbin/nologin lfg-nfse
mkdir -p /opt/lfg-nfse
cp nfse/servico.py nfse/requirements.txt nfse/municipios.json /opt/lfg-nfse/
rm -rf /opt/lfg-nfse/esquemas && cp -r nfse/esquemas /opt/lfg-nfse/
chown -R lfg-nfse: /opt/lfg-nfse
chown root:lfg-nfse /etc/lfg-nfse.env && chmod 640 /etc/lfg-nfse.env

cd /opt/lfg-nfse
[ -d venv ] || runuser -u lfg-nfse -- python3 -m venv venv
runuser -u lfg-nfse -- venv/bin/pip install -q --disable-pip-version-check -r requirements.txt

cp /root/lfg-implantacao-nfse/nfse/lfg-nfse.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now lfg-nfse
systemctl restart lfg-nfse

cp /root/lfg-implantacao-nfse/Caddyfile /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
systemctl reload caddy
sleep 2
systemctl is-active lfg-nfse
curl -fsS http://127.0.0.1:8092/nfse/saude
REMOTO
