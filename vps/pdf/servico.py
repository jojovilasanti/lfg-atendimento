"""Gerador de PDF da LFG (WeasyPrint): transforma uma página HTML em PDF.
Usado pela função "documentos" do Supabase (laudos, contratos, recibos).

POST /pdf          Authorization: Bearer <token>
                   corpo: {"html": "<!doctype html>..."}
  -> o PDF (application/pdf)
GET  /pdf/saude    -> {"ok": true}

O token fica no Vault do Supabase (segredo "pdf_token"); aqui guardamos só o
hash SHA-256 (TOKEN_SHA256). O serviço escuta só em 127.0.0.1: o Caddy publica
o caminho /pdf com https.
Imagens: só as do armazenamento do Supabase (links assinados) e as embutidas
(data:). Qualquer outro endereço é recusado, para o serviço não ser usado para
acessar outros sites a partir da VPS.
"""
import hashlib
import hmac
import json
import logging
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from weasyprint import HTML, default_url_fetcher

TOKEN_SHA256 = os.environ["TOKEN_SHA256"]
PORTA = int(os.environ.get("PORTA", "8091"))
LIMITE_BYTES = 5 * 1024 * 1024
ORIGENS_PERMITIDAS = tuple(
    o.strip() for o in os.environ.get(
        "ORIGENS_PERMITIDAS", "https://nlbonjxmzmwsyuirxnzu.supabase.co/storage/v1/object/"
    ).split(",") if o.strip()
)
# A VPS tem 2 núcleos e também transcreve áudios: um PDF por vez.
trava = threading.Semaphore(1)
logging.getLogger("weasyprint").setLevel(logging.ERROR)


def buscar_arquivo(url, timeout=10, ssl_context=None):
    if url.startswith("data:") or url.startswith(ORIGENS_PERMITIDAS):
        return default_url_fetcher(url, timeout=timeout, ssl_context=ssl_context)
    raise ValueError(f"endereço não permitido: {url[:80]}")


class Servico(BaseHTTPRequestHandler):
    def responder(self, status, corpo):
        dados = json.dumps(corpo, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(dados)))
        self.end_headers()
        self.wfile.write(dados)

    def do_GET(self):
        if self.path == "/pdf/saude":
            return self.responder(200, {"ok": True})
        self.responder(404, {"erro": "não encontrado"})

    def do_POST(self):
        if self.path != "/pdf":
            return self.responder(404, {"erro": "não encontrado"})
        token = self.headers.get("Authorization", "").removeprefix("Bearer ").strip()
        if not hmac.compare_digest(hashlib.sha256(token.encode()).hexdigest(), TOKEN_SHA256):
            return self.responder(401, {"erro": "token inválido"})
        tamanho = int(self.headers.get("Content-Length") or 0)
        if tamanho <= 0 or tamanho > LIMITE_BYTES:
            return self.responder(413, {"erro": "página vazia ou maior que 5 MB"})
        try:
            html = json.loads(self.rfile.read(tamanho)).get("html") or ""
        except (ValueError, AttributeError):
            return self.responder(400, {"erro": "corpo inválido"})
        if not html.strip():
            return self.responder(400, {"erro": "página vazia"})
        inicio = time.monotonic()
        try:
            with trava:
                pdf = HTML(string=html, url_fetcher=buscar_arquivo).write_pdf()
        except Exception as erro:  # noqa: BLE001 - devolve o motivo para quem chamou
            return self.responder(422, {"erro": f"não foi possível gerar o PDF: {erro}"[:300]})
        self.send_response(200)
        self.send_header("Content-Type", "application/pdf")
        self.send_header("Content-Length", str(len(pdf)))
        self.send_header("X-Processamento-S", f"{time.monotonic() - inicio:.2f}")
        self.end_headers()
        self.wfile.write(pdf)

    def log_message(self, formato, *args):  # sem o conteúdo dos documentos no log
        print(f"{self.command} {self.path} {args[1] if len(args) > 1 else ''}", flush=True)


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", PORTA), Servico).serve_forever()
