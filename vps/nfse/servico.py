"""Nota fiscal de serviço (NFS-e) da LFG pelo Emissor Nacional - Etapa 13d.

Parte 13d-1 (esta): monta a DPS (Declaração de Prestação de Serviço, o pedido
de nota) a partir dos dados de um repasse e confere com o esquema oficial
(XSD 1.01 do gov.br). NÃO assina e NÃO envia: isso é a 13d-2, com o
certificado A1 da LFG, que nunca passa pelo chat nem pelo código.

POST /nfse/dps     Authorization: Bearer <token>
                   corpo: {"dados": {...}}  (montado por dados_nfse_do_repasse)
  -> {"xml": "...", "id": "DPS...", "valido": true|false, "erros": [...]}
GET  /nfse/saude   -> {"ok": true}

Modelo: a nota real nº 1 da LFG (04/11/2026, portal do Emissor Nacional):
serviço 10.02.02 (municipal 006, NBS 1.1001.12.90), Simples Nacional ME/EPP,
ISS tributável e não retido, grupo IBS/CBS com o endereço do imóvel.

O token fica no Vault do Supabase (segredo "nfse_token"); aqui só o hash.
O serviço escuta só em 127.0.0.1: o Caddy publica o caminho /nfse com https.
Para testar sem servidor: python servico.py --testar dados.json
"""
import hashlib
import hmac
import json
import os
import re
import sys
import unicodedata
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from lxml import etree

PASTA = Path(__file__).resolve().parent
NS = "http://www.sped.fazenda.gov.br/nfse"
VERSAO = "1.01"
VER_APLIC = "LFG-Locacao-1.0"
FUSO = timezone(timedelta(hours=-4))  # Campo Grande (sem horário de verão)
PORTA = int(os.environ.get("PORTA", "8092"))
LIMITE_BYTES = 256 * 1024

# Esquema oficial 1.01. Na cópia daqui, o padrão da série ("^0{0,4}\d{1,5}$")
# está sem ^ e $: em XSD esses símbolos contam como letras, e o original
# recusava até a nota real emitida pelo portal.
ESQUEMA = etree.XMLSchema(etree.parse(str(PASTA / "esquemas" / "DPS_v1.01.xsd")))
MUNICIPIOS = json.loads((PASTA / "municipios.json").read_text(encoding="utf-8"))


class ErroDados(Exception):
    """Falta ou erro nos dados do cadastro: vira aviso na prévia."""


def normalizar(texto):
    sem_acento = unicodedata.normalize("NFD", str(texto or "")).encode("ascii", "ignore").decode()
    return " ".join(sem_acento.upper().replace("'", " ").replace("-", " ").split())


def limpar(texto, limite=None):
    """Texto de uma linha, sem caracteres de controle, cortado no limite."""
    t = " ".join(re.sub(r"[\x00-\x1f\x7f]", " ", str(texto or "")).split())
    return t[:limite] if limite else t


def digitos(texto):
    return re.sub(r"\D", "", str(texto or ""))


def codigo_ibge(cidade, uf, quem):
    codigo = MUNICIPIOS.get(str(uf or "").strip().upper(), {}).get(normalizar(cidade))
    if not codigo:
        raise ErroDados(f"Cidade de {quem} não encontrada na tabela do IBGE: \"{cidade or '?'}\"/{uf or '?'}")
    return codigo


def valor(v):
    return f"{float(v):.2f}"


def montar_dps(d):
    """Monta a DPS (sem assinatura). Devolve (elemento, id)."""
    avisos = []
    p, t, im, sv, vl, ib = d["prestador"], d["tomador"], d["imovel"], d["servico"], d["valores"], d["ibscbs"]

    cnpj = digitos(p["cnpj"])
    if len(cnpj) != 14:
        raise ErroDados("CNPJ da LFG inválido na configuração")
    serie = digitos(d["serie"]) or "1"
    n_dps = int(d["n_dps"])
    c_loc_emi = str(p["c_mun"])
    id_dps = f"DPS{c_loc_emi}2{cnpj}{serie.zfill(5)}{str(n_dps).zfill(15)}"

    doc_tomador = digitos(t.get("documento"))
    if len(doc_tomador) not in (11, 14):
        raise ErroDados("Locador sem CPF/CNPJ válido")
    if float(vl["valor"]) <= 0:
        raise ErroDados("Valor da taxa de administração é zero")

    E = lambda tag, *filhos, **attrs: _el(tag, filhos, attrs)  # noqa: E731

    # Tomador (locador)
    toma = [E("CPF" if len(doc_tomador) == 11 else "CNPJ", doc_tomador), E("xNome", limpar(t.get("nome"), 300))]
    cep_t = digitos(t.get("cep"))
    if len(cep_t) == 8 and limpar(t.get("logradouro")) and limpar(t.get("bairro")):
        toma.append(E("end",
                      E("endNac", E("cMun", codigo_ibge(t.get("cidade"), t.get("uf"), "locador")), E("CEP", cep_t)),
                      E("xLgr", limpar(t["logradouro"], 255)),
                      E("nro", limpar(t.get("numero"), 60) or "S/N"),
                      *([E("xCpl", limpar(t["complemento"], 156))] if limpar(t.get("complemento")) else []),
                      E("xBairro", limpar(t["bairro"], 60))))
    else:
        avisos.append("Locador sem endereço completo (CEP, rua e bairro): a nota sai sem o endereço dele")
    email = limpar(t.get("email"), 80)
    if email and re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        toma.append(E("email", email))

    # Imóvel (descrição e grupo IBS/CBS)
    cep_i = digitos(im.get("cep"))
    if len(cep_i) != 8:
        raise ErroDados("Imóvel sem CEP (cadastre o CEP do imóvel)")
    if not limpar(im.get("logradouro")) or not limpar(im.get("bairro")):
        raise ErroDados("Imóvel sem rua ou bairro")
    endereco_texto = " - ".join(x for x in [
        ", ".join(x for x in [limpar(im["logradouro"]), limpar(im.get("numero"))] if x),
        limpar(im.get("complemento")), limpar(im["bairro"]),
        f"{limpar(im.get('cidade')).upper()}/{limpar(im.get('uf')).upper()}" if im.get("cidade") else "",
        f"CEP: {cep_i}"] if x)
    descricao = limpar(f"{sv['descricao']} - Imóvel localizado em: {endereco_texto}", 2000)

    inf = E("infDPS",
            E("tpAmb", str(d["ambiente"])),
            E("dhEmi", datetime.now(FUSO).replace(microsecond=0).isoformat()),
            E("verAplic", VER_APLIC),
            E("serie", serie),
            E("nDPS", str(n_dps)),
            E("dCompet", d["competencia"]),
            E("tpEmit", "1"),
            E("cLocEmi", c_loc_emi),
            E("prest",
              E("CNPJ", cnpj),
              *([E("fone", digitos(p["fone"]))] if digitos(p.get("fone")) else []),
              *([E("email", limpar(p["email"], 80))] if p.get("email") else []),
              E("regTrib", E("opSimpNac", str(p["op_simp_nac"])), E("regApTribSN", str(p["reg_ap_trib_sn"])),
                E("regEspTrib", str(p["reg_esp_trib"])))),
            E("toma", *toma),
            E("serv",
              E("locPrest", E("cLocPrestacao", str(sv["c_loc_prestacao"]))),
              E("cServ", E("cTribNac", sv["c_trib_nac"]), E("cTribMun", sv["c_trib_mun"]),
                E("xDescServ", descricao), E("cNBS", sv["c_nbs"]))),
            E("valores",
              E("vServPrest", E("vServ", valor(vl["valor"]))),
              E("trib",
                E("tribMun", E("tribISSQN", "1"), E("tpRetISSQN", "1")),
                E("tribFed", E("piscofins", E("CST", "00"), E("tpRetPisCofins", "0"))),
                E("totTrib", E("pTotTribSN", valor(vl["p_tot_trib_sn"]))))),
            E("IBSCBS",
              E("finNFSe", "0"), E("indFinal", "0"), E("cIndOp", ib["c_ind_op"]), E("indDest", "0"),
              E("imovel", E("end",
                            E("CEP", cep_i),
                            E("xLgr", limpar(im["logradouro"], 255)),
                            E("nro", limpar(im.get("numero"), 60) or "S/N"),
                            *([E("xCpl", limpar(im["complemento"], 156))] if limpar(im.get("complemento")) else []),
                            E("xBairro", limpar(im["bairro"], 60)))),
              E("valores", E("trib", E("gIBSCBS", E("CST", ib["cst"]), E("cClassTrib", ib["c_class_trib"]))))),
            Id=id_dps)
    return E("DPS", inf, versao=VERSAO), id_dps, avisos


def _el(tag, filhos, attrs):
    el = etree.Element(f"{{{NS}}}{tag}", nsmap={None: NS})
    for k, v in attrs.items():
        el.set(k, v)
    for f in filhos:
        if isinstance(f, str):
            el.text = f
        else:
            el.append(f)
    return el


def previa(dados):
    try:
        dps, id_dps, avisos = montar_dps(dados)
    except ErroDados as erro:
        return {"xml": None, "id": None, "valido": False, "erros": [str(erro)], "avisos": []}
    except (KeyError, TypeError, ValueError) as erro:
        return {"xml": None, "id": None, "valido": False, "erros": [f"Dado faltando ou inválido: {erro}"], "avisos": []}
    doc = etree.ElementTree(dps)
    valido = ESQUEMA.validate(doc)
    erros = [f"{e.path.split('}')[-1] if e.path else ''}: {e.message}"[:300] for e in ESQUEMA.error_log] if not valido else []
    xml = etree.tostring(doc, xml_declaration=True, encoding="utf-8").decode()
    return {"xml": xml, "id": id_dps, "valido": valido, "erros": erros, "avisos": avisos}


class Servico(BaseHTTPRequestHandler):
    def responder(self, status, corpo):
        dados = json.dumps(corpo, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(dados)))
        self.end_headers()
        self.wfile.write(dados)

    def do_GET(self):
        if self.path == "/nfse/saude":
            return self.responder(200, {"ok": True})
        self.responder(404, {"erro": "não encontrado"})

    def do_POST(self):
        if self.path != "/nfse/dps":
            return self.responder(404, {"erro": "não encontrado"})
        token = self.headers.get("Authorization", "").removeprefix("Bearer ").strip()
        if not hmac.compare_digest(hashlib.sha256(token.encode()).hexdigest(), os.environ["TOKEN_SHA256"]):
            return self.responder(401, {"erro": "token inválido"})
        tamanho = int(self.headers.get("Content-Length") or 0)
        if tamanho <= 0 or tamanho > LIMITE_BYTES:
            return self.responder(413, {"erro": "corpo vazio ou grande demais"})
        try:
            dados = json.loads(self.rfile.read(tamanho))["dados"]
        except (ValueError, KeyError, TypeError):
            return self.responder(400, {"erro": "corpo inválido"})
        self.responder(200, previa(dados))

    def log_message(self, formato, *args):  # sem dados pessoais no log
        print(f"{self.command} {self.path} {args[1] if len(args) > 1 else ''}", flush=True)


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--testar":
        print(json.dumps(previa(json.loads(Path(sys.argv[2]).read_text(encoding="utf-8"))), ensure_ascii=False, indent=1))
    else:
        ThreadingHTTPServer(("127.0.0.1", PORTA), Servico).serve_forever()
