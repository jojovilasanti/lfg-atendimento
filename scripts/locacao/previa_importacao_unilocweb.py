"""Prévia da importação do Unilocweb (Locação, Etapa 3).

Lê as planilhas exportadas do Unilocweb (Relatórios → Listagens):
  - contratos-listagem.xlsx   (Listagem de contratos, Ativos, Detalhada)
  - pessoas-x-contratos.xlsx  (Pessoas x Contratos, Ativo: abas Locadores,
                               Inquilinos e Fiadores)

Não grava nada no banco. Gera:
  - <saida>/importacao.json : dados normalizados, prontos para a gravação
    (TEM DADOS PESSOAIS: fica fora do git, junto das planilhas);
  - <relatorio>             : resumo e pendências SEM dados pessoais (só
    números de contrato e contagens), para mostrar ao gestor.

Uso:
  python -I scripts/locacao/previa_importacao_unilocweb.py <pasta-das-planilhas> <relatorio.md>
"""
import collections
import datetime as dt
import json
import re
import sys
import unicodedata
from pathlib import Path

import openpyxl


def so_digitos(v):
    return re.sub(r"\D", "", str(v or ""))


def cpf_valido(d):
    if len(d) != 11 or d == d[0] * 11:
        return False
    for n in (9, 10):
        s = sum(int(d[i]) * (n + 1 - i) for i in range(n))
        if (s * 10 % 11) % 10 != int(d[n]):
            return False
    return True


def cnpj_valido(d):
    if len(d) != 14 or d == d[0] * 14:
        return False
    pesos = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    for n in (12, 13):
        p = pesos if n == 12 else [6] + pesos
        s = sum(int(d[i]) * p[i] for i in range(n))
        r = s % 11
        if (0 if r < 2 else 11 - r) != int(d[n]):
            return False
    return True


def doc_valido(d):
    return cpf_valido(d) if len(d) == 11 else cnpj_valido(d) if len(d) == 14 else False


def texto(v):
    s = str(v or "").strip()
    return re.sub(r"\s+", " ", s) or None


def data(v):
    if isinstance(v, dt.datetime):
        return None if v.year < 1900 else v.date().isoformat()
    s = str(v or "").strip()
    m = re.match(r"(\d{4})-(\d{2})-(\d{2})", s)
    if not m or m.group(1) in ("0000", "1899", "1900"):
        return None
    return f"{m.group(1)}-{m.group(2)}-{m.group(3)}"


def reais(v):
    s = str(v or "").replace("R$", "").strip()
    if not s:
        return None
    s = s.replace(".", "").replace(",", ".")
    try:
        return round(float(s), 2)
    except ValueError:
        return None


def numero(v):
    s = str(v or "").strip().replace(",", ".")
    m = re.search(r"-?\d+(\.\d+)?", s)
    return float(m.group(0)) if m else None


def ler(caminho):
    wb = openpyxl.load_workbook(caminho, read_only=True, data_only=True)
    abas = {}
    for ws in wb.worksheets:
        linhas = list(ws.iter_rows(values_only=True))
        cab = [str(x or "") for x in linhas[0]]
        abas[ws.title] = [dict(zip(cab, l)) for l in linhas[1:] if any(c not in (None, "") for c in l)]
    return abas


def coluna(linha, inicio):
    """Acha a coluna pelo começo do nome (os cabeçalhos vêm com acento quebrado)."""
    alvo = re.sub(r"[^a-z]", "", inicio.lower())
    for k, v in linha.items():
        if re.sub(r"[^a-z]", "", k.lower()).startswith(alvo):
            return v
    raise KeyError(inicio)


ESTADOS_CIVIS = {"casad": "casado", "solteir": "solteiro", "divorciad": "divorciado", "viuv": "viuvo", "viúv": "viuvo",
                 "desquitad": "separado", "sep": "separado", "uni": "uniao_estavel"}


def estado_civil(v):
    s = (texto(v) or "").lower()
    for k, e in ESTADOS_CIVIS.items():
        if s.startswith(k):
            return e
    return None


def rua_e_numero(v):
    """'Rua X,123' ou 'Rua X, 123' → ('Rua X', '123')."""
    s = texto(v)
    if not s:
        return None, None
    m = re.match(r"^(.*?)[,\s]+(\d+[A-Za-z]?|s/?n)\s*$", s, re.I)
    return (m.group(1).strip(" ,"), m.group(2)) if m else (s, None)


def endereco_do_imovel(v):
    """'Rua X, 96, Bloco A Apto 11 - Condomínio Y - Bairro' → partes."""
    s = texto(v) or ""
    partes = [x.strip() for x in s.split(" - ") if x.strip()]
    bairro = partes[-1] if len(partes) > 1 else None
    meio = partes[1:-1] if len(partes) > 2 else []
    primeira = [x.strip() for x in (partes[0] if partes else "").split(",") if x.strip()]
    logradouro = primeira[0] if primeira else None
    numero = primeira[1] if len(primeira) > 1 else None
    complemento = ", ".join(primeira[2:] + meio) or None
    return {"endereco": logradouro, "numero": numero, "complemento": complemento, "bairro": bairro}


REFERENCIA = {"apos": "apos_periodo", "durante": "no_periodo", "antes": "antes_periodo"}


def dia_e_referencia(v, repasse=False):
    s = unicodedata.normalize("NFD", str(v or "").lower())
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    n = numero(s)
    if "uteis" in s or "teis" in s or "rec." in s:  # "Dias Úteis Após Rec." (no relatório: "Utéis")
        return (int(n) if n else None), "dias_uteis_recebimento"
    for chave, ref in REFERENCIA.items():
        if chave in s.replace("ó", "o").replace("�", "o"):
            return (int(n) if n else None), ref
    return (int(n) if n else None), None


GARANTIAS = {
    "seguro a vista": "seguro_fianca_vista",
    "seguro parcelado pago junto com o aluguel": "seguro_fianca_parcelado",
    "fiador": "fiador",
    "caucao": "caucao",
    "cau��o": "caucao",
    "nenhum": "nenhuma",
    "titulo de capitalizacao": "titulo_capitalizacao",
    "carta fianca": "carta_fianca",
    "deposito de garantia": "deposito",
    "cartao de credito": "cartao_credito",
}


def garantia(v):
    s = str(v or "").strip().lower()
    s = s.replace("ç", "c").replace("ã", "a").replace("á", "a").replace("í", "i").replace("ó", "o")
    for k, g in GARANTIAS.items():
        if s == k or s.startswith(k):
            return g
    return None


def pessoa(l, papel):
    doc = so_digitos(l.get("cgc") or l.get("cic"))
    tel = [so_digitos(x) for x in (l.get("celular"), l.get("tel_res"), l.get("tel_com"), l.get("fone_emp")) if so_digitos(x)]
    p = {
        "codigo_unilocweb": texto(l.get("fkcodcli")),
        "papel": papel,
        "tipo": "pj" if len(doc) == 14 else "pf",
        "nome": texto(l.get("nome")),
        "documento": doc,
        "documento_valido": doc_valido(doc),
        "rg": texto(l.get("rg")),
        "nascimento": data(l.get("nascimento")),
        "estado_civil": texto(l.get("civil")),
        "nacionalidade": (texto(l.get("nacional")) or "").capitalize() or None,
        "profissao": texto(l.get("profissao")),
        "telefones": tel,
        "emails": [e for e in [texto(l.get("email"))] if e],
        "endereco": {
            "logradouro": texto(l.get("endereco")),
            "complemento": texto(l.get("compleme")),
            "bairro": texto(l.get("bairro")),
            "cidade": texto(l.get("cidade")),
            "uf": texto(l.get("uf")),
            "cep": so_digitos(l.get("cep")) or None,
        },
        "conjuge": {"nome": texto(l.get("conjuge")), "documento": so_digitos(l.get("cic_conj")) or None},
    }
    rua, num = rua_e_numero(l.get("endereco"))
    p["db"] = {
        "tipo": p["tipo"], "nome": p["nome"], "documento": doc, "rg": p["rg"], "nascimento": p["nascimento"],
        "estado_civil": estado_civil(l.get("civil")), "nacionalidade": p["nacionalidade"], "profissao": p["profissao"],
        "emails": p["emails"], "telefones": tel, "cep": p["endereco"]["cep"], "logradouro": rua, "numero": num,
        "complemento": p["endereco"]["complemento"], "bairro": p["endereco"]["bairro"], "cidade": p["endereco"]["cidade"],
        "uf": p["endereco"]["uf"], "conjuge_nome": p["conjuge"]["nome"], "conjuge_documento": p["conjuge"]["documento"],
        "origem_codigo": p["codigo_unilocweb"],
    }
    if papel == "locador":
        p["db"].update({
            "banco": " ".join(x for x in (texto(l.get("nbanco")), texto(l.get("banco"))) if x) or None,
            "agencia": "-".join(x for x in (texto(l.get("nagencia")), texto(l.get("dagencia"))) if x) or None,
            "conta": "-".join(x for x in (texto(l.get("conta")), texto(l.get("dconta"))) if x) or None,
            "conta_tipo": {"1": "corrente"}.get(texto(l.get("tipoconta")) or ""),
            "pix_tipo": {"CPF/CNPJ": "cpf_cnpj", "TELEFONE": "telefone", "EMAIL": "email", "E-MAIL": "email", "ALEATORIA": "aleatoria"}.get((texto(l.get("tipo_chave_pix")) or "").upper()),
            "pix_chave": texto(l.get("chave_pix")),
        })
        p["banco"] = {
            "banco": texto(l.get("banco")),
            "numero_banco": texto(l.get("nbanco")),
            "agencia": texto(l.get("nagencia")),
            "agencia_digito": texto(l.get("dagencia")),
            "conta": texto(l.get("conta")),
            "conta_digito": texto(l.get("dconta")),
            "tipo_conta": texto(l.get("tipoconta")),
            "pix_tipo": texto(l.get("tipo_chave_pix")),
            "pix_chave": texto(l.get("chave_pix")),
        }
        p["recebe"] = texto(l.get("recebe"))  # CRE = crédito em conta, IMO = na imobiliária, DIN, DOC
        p["regime_ibs_cbs"] = texto(l.get("regime_ibs_cbs"))
    return p


def main(pasta, relatorio):
    pasta = Path(pasta)
    contratos = ler(pasta / "contratos-listagem.xlsx")
    contratos = next(iter(contratos.values()))
    pessoas = ler(pasta / "pessoas-x-contratos.xlsx")

    por_contrato = collections.defaultdict(lambda: {"locadores": [], "inquilinos": [], "fiadores": []})
    for aba, chave, papel in (("Locadores", "locadores", "locador"), ("Inquilinos", "inquilinos", "locatario"), ("Fiadores", "fiadores", "fiador")):
        for l in pessoas.get(aba, []):
            cod = texto(l.get("codcon"))
            p = pessoa(l, papel)
            if papel == "locador":
                p["percentual"] = numero(l.get("percentual"))
            if papel == "locatario":
                p["principal"] = str(l.get("principal")) == "1"
            por_contrato[cod][chave].append(p)

    hoje = dt.date.today()
    saida, pend = [], collections.defaultdict(list)
    cont = collections.Counter()
    for l in contratos:
        cod = texto(coluna(l, "Contrato"))
        imovel_txt = texto(coluna(l, "Im")) or ""
        imovel_cod, _, imovel_end = imovel_txt.partition(" / ")
        dia_cob, ref_cob = dia_e_referencia(coluna(l, "Cobran"))
        dia_rep, ref_rep = dia_e_referencia(coluna(l, "Repasse"), repasse=True)
        taxa_txt = str(coluna(l, "Taxa Adm") or "")
        juros_txt = str(coluna(l, "Juros de") or "")
        inicio = data(coluna(l, "In"))
        prazo = int(numero(coluna(l, "Prazo")) or 0) or None
        venc = data(coluna(l, "Venc"))
        partes = por_contrato.get(cod, {"locadores": [], "inquilinos": [], "fiadores": []})
        c = {
            "origem": "unilocweb",
            "origem_codigo": cod,
            "imovel": {"codigo_unilocweb": imovel_cod.strip(), "endereco_completo": imovel_end.strip() or None,
                       **endereco_do_imovel(imovel_end), "cidade": "Campo Grande", "uf": "MS"},
            "inicio": inicio,
            "prazo_meses": prazo,
            "termino_unilocweb": venc,
            "reajuste_meses": int(numero(coluna(l, "Reajuste em")) or 12),
            "ultimo_reajuste_em": data(coluna(l, "ltimo reaj")),
            "indice": {"IGMP": "IGP-M"}.get(str(coluna(l, "ndice") or "").strip(), str(coluna(l, "ndice") or "").strip()),
            "dia_inicio_periodo": int(numero(coluna(l, "Dia do in")) or 1),
            "dia_cobranca": dia_cob,
            "cobranca_referencia": ref_cob,
            # Decisão do gestor (26/11/2026): no nosso sistema todos os contratos
            # repassam 5 dias úteis após o recebimento. O que estava no Unilocweb
            # fica guardado só para conferência.
            "dia_repasse": 5,
            "repasse_referencia": "dias_uteis_recebimento",
            "repasse_unilocweb": {"dia": dia_rep, "referencia": ref_rep},
            "valor_inicial": reais(coluna(l, "Valor inicial")),
            "valor_vigente": reais(coluna(l, "Valor atual")),
            "taxa_administracao": numero(taxa_txt),
            "taxa_base": "percentual_aluguel" if "percentual" in taxa_txt.lower() else "valor_fixo" if "fixo" in taxa_txt.lower() else "percentual_aluguel",
            "taxa_proporcional": "proporcional" in taxa_txt.lower(),
            "finalidade": str(coluna(l, "Finalidade") or "").strip().lower() or "residencial",
            "garantia_aluguel": str(coluna(l, "Garantia")).upper().startswith("SIM"),
            "garantia_tipo": garantia(coluna(l, "Garantia do")),
            "garantia_dados": {"valor": reais(coluna(l, "Valor do cau")), "bem": texto(coluna(l, "Bem"))},
            "multa_percentual": numero(coluna(l, "Multa por")),
            "multa_a_partir_dia": int(numero(coluna(l, "Cobrar multa")) or 1),
            "juros_percentual": numero(juros_txt),
            "juros_periodo": "dia",
            "juros_a_partir_dia": int(numero(coluna(l, "Cobrar juros")) or 1),
            "clausula_meses": False,
            "clausula_pintura": False,
            "fora_do_lote": not str(coluna(l, "Colocar")).upper().startswith("SIM"),
            "irrf_modo": "percentual",
            "locadores": partes["locadores"],
            "locatarios": partes["inquilinos"],
            "fiadores": partes["fiadores"],
        }
        # cláusulas e IRRF: cabeçalhos com acento quebrado, procura pelo resto do nome
        for k, v in l.items():
            nome = k.lower()
            if "sula meses" in nome:
                c["clausula_meses"] = str(v).upper().startswith("SIM")
            elif "sula pintura" in nome:
                c["clausula_pintura"] = str(v).upper().startswith("SIM")
            elif "lculo do irrf" in nome:
                s = str(v).lower()
                c["irrf_modo"] = "dividir" if "dividindo" in s or "mero" in s else "nao_calcular" if "não" in s or "nao" in s else "percentual"
        saida.append(c)

        # ---- pendências (sem dados pessoais: só o número do contrato) ----
        if not c["locadores"]:
            pend["Contrato sem locador na planilha de pessoas"].append(cod)
        if not c["locatarios"]:
            pend["Contrato sem locatário na planilha de pessoas"].append(cod)
        if c["garantia_tipo"] == "fiador" and not c["fiadores"]:
            pend["Garantia 'fiador', mas sem fiador cadastrado"].append(cod)
        if c["garantia_tipo"] == "caucao" and not c["garantia_dados"]["valor"]:
            pend["Caução sem valor informado"].append(cod)
        if c["garantia_tipo"] is None:
            pend["Tipo de garantia não reconhecido"].append(cod)
        if sum(x.get("percentual") or 0 for x in c["locadores"]) not in (100, 100.0) and c["locadores"]:
            pend["Locadores não somam 100%"].append(cod)
        if not inicio or not prazo:
            pend["Sem início ou prazo"].append(cod)
        if prazo and prazo < 6:
            pend[f"Prazo muito curto (menos de 6 meses)"].append(cod)
        if venc and dt.date.fromisoformat(venc) < hoje:
            pend["Vigência já vencida no Unilocweb (contrato segue ativo, prazo indeterminado?)"].append(cod)
        if inicio and prazo and venc:
            i = dt.date.fromisoformat(inicio)
            mes = i.month - 1 + prazo
            esperado = dt.date(i.year + mes // 12, mes % 12 + 1, 1)
            if abs((dt.date.fromisoformat(venc) - esperado).days) > 35:
                pend["Término no Unilocweb diferente de início + prazo (renovado ou aditado?)"].append(cod)
        if c["cobranca_referencia"] is None or c["dia_cobranca"] is None:
            pend["Dia/referência da cobrança não reconhecido"].append(cod)
        if c["repasse_referencia"] is None or c["dia_repasse"] is None:
            pend["Dia/referência do repasse não reconhecido"].append(cod)
        if c["dia_cobranca"] not in (5, 10):
            pend["Vencimento fora do dia 05/10 (mantido como está)"].append(cod)
        if c["taxa_proporcional"] or (c["taxa_administracao"] or 0) in (0, 0.0):
            pend["Taxa administrativa 0% ou 'valor proporcional' (conferir)"].append(cod)
        if "mês" in juros_txt.lower() or "m�s" in juros_txt.lower():
            cont["juros_ao_mes_no_relatorio"] += 1
        if (c["juros_percentual"] or 0) > 1:
            pend["Juros de mora fora do padrão (conferir)"].append(cod)
        for papel, lista in (("locador", c["locadores"]), ("locatário", c["locatarios"]), ("fiador", c["fiadores"])):
            for p in lista:
                if not p["documento_valido"]:
                    pend[f"CPF/CNPJ inválido ({papel})"].append(cod)
                if not p["telefones"]:
                    pend[f"Sem telefone ({papel})"].append(cod)
                if not p["emails"]:
                    pend[f"Sem e-mail ({papel})"].append(cod)
                if not p["endereco"]["logradouro"]:
                    pend[f"Sem endereço ({papel})"].append(cod)
                if papel == "locador" and p.get("recebe") == "CRE" and not ((p["banco"]["conta"] and p["banco"]["agencia"]) or p["banco"]["pix_chave"]):
                    pend["Locador recebe por crédito em conta, mas sem banco/PIX completo"].append(cod)

    # pessoas únicas por CPF/CNPJ, com os papéis somados
    unicas = {}
    conflitos = 0
    for c in saida:
        for lista in (c["locadores"], c["locatarios"], c["fiadores"]):
            for p in lista:
                u = unicas.get(p["documento"])
                if u is None:
                    unicas[p["documento"]] = {"nome": p["nome"], "papeis": {p["papel"]}}
                else:
                    u["papeis"].add(p["papel"])
                    if (u["nome"] or "").upper() != (p["nome"] or "").upper():
                        conflitos += 1

    (pasta / "importacao.json").write_text(json.dumps(saida, ensure_ascii=False, indent=1), encoding="utf-8")

    papeis = collections.Counter()
    for u in unicas.values():
        for x in u["papeis"]:
            papeis[x] += 1
    multi = sum(1 for u in unicas.values() if len(u["papeis"]) > 1)
    dist = lambda campo: collections.Counter(str(c[campo]) for c in saida).most_common()

    r = []
    r.append("# Prévia da importação do Unilocweb\n")
    r.append(f"Gerada em {dt.datetime.now():%d/%m/%Y %H:%M} a partir das planilhas exportadas do Unilocweb. **Nada foi gravado no banco.** "
             "Este relatório não tem nomes, documentos nem contatos: as pendências aparecem só pelo número do contrato no Unilocweb.\n")
    r.append("## O que entraria\n")
    r.append("| Item | Quantidade |\n|---|---|")
    r.append(f"| Contratos ativos | {len(saida)} |")
    r.append(f"| Imóveis (um por contrato) | {len({c['imovel']['codigo_unilocweb'] for c in saida})} |")
    r.append(f"| Pessoas diferentes (por CPF/CNPJ) | {len(unicas)} |")
    r.append(f"| … locadores | {papeis['locador']} |")
    r.append(f"| … locatários | {papeis['locatario']} |")
    r.append(f"| … fiadores | {papeis['fiador']} |")
    r.append(f"| Pessoas com mais de um papel | {multi} |")
    r.append(f"| Mesmo CPF/CNPJ com nome escrito diferente | {conflitos} |")
    r.append("")
    r.append("## Como os contratos estão configurados\n")
    for titulo, campo in (("Vencimento (dia)", "dia_cobranca"), ("Quando vence", "cobranca_referencia"), ("Repasse (dias)", "dia_repasse"),
                          ("Como repassa", "repasse_referencia"), ("Início do período (dia)", "dia_inicio_periodo"), ("Prazo (meses)", "prazo_meses"),
                          ("Índice", "indice"), ("Garantia", "garantia_tipo"), ("Finalidade", "finalidade"), ("Taxa de administração (%)", "taxa_administracao")):
        r.append(f"- **{titulo}:** " + ", ".join(f"{k} ({n})" for k, n in dist(campo)))
    r.append("")
    r.append("## Pendências para conferir antes de gravar\n")
    if not pend:
        r.append("Nenhuma.")
    for titulo, cods in sorted(pend.items(), key=lambda x: -len(x[1])):
        cods = sorted(set(cods), key=lambda x: int(x) if x and x.isdigit() else 0)
        r.append(f"- **{titulo}:** {len(cods)} contrato(s) — " + ", ".join(cods[:40]) + (" …" if len(cods) > 40 else ""))
    r.append("")
    if cont["juros_ao_mes_no_relatorio"]:
        r.append(f"Observação: a planilha diz \"0,033% ao mês\" em {cont['juros_ao_mes_no_relatorio']} contratos, mas na tela do contrato o Unilocweb mostra \"ao dia\". "
                 "A importação usa **ao dia** (0,033% ao dia ≈ 1% ao mês, o padrão da LFG).\n")
    Path(relatorio).write_text("\n".join(r) + "\n", encoding="utf-8")
    print(f"{len(saida)} contratos, {len(unicas)} pessoas, {sum(len(set(v)) for v in pend.values())} pendências (com repetição entre tipos)")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
