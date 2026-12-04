"""Prévia da importação dos lançamentos do Unilocweb (Etapa 7).

Lê o relatório "Lançamentos de Contratos" exportado no modelo Geral, ordenado
por "Grupo / Plano de Conta". A planilha não traz a conta, mas vem agrupada:
cada vez que o número do contrato volta a ser menor, começa o bloco da conta
seguinte. Cada bloco foi identificado pelas descrições (ver BLOCOS abaixo).

Só entram os lançamentos em aberto (o que já foi pago fica no Unilocweb).

Uso:
  python -I scripts/locacao/previa_lancamentos_unilocweb.py <pasta-da-exportacao> <relatorio.md>

Gera <pasta>/lancamentos.json (dados do Unilocweb, fora do git) e o relatório
sem nomes de pessoas.
"""
import collections
import datetime as dt
import hashlib
import json
import sys
import warnings
from pathlib import Path

import openpyxl

warnings.filterwarnings("ignore")

# Bloco (na ordem do arquivo) -> (conta, tipo, nome). Identificado pelas
# descrições de cada bloco em 26/11/2026; blocos sem nada em aberto ficam
# como "Outros itens".
BLOCOS = {
    1: ("3.1.2", "condominio", "Condomínio"),
    2: ("3.1.3", "iptu", "IPTU"),
    3: ("3.1.4", "consumo", "Energia elétrica"),
    4: ("3.2.2", "avulso", "Multa e juros"),
    5: ("3.1.14", "desconto", "Créditos ao locatário"),
    6: ("3.1.14", "desconto", "Créditos ao locatário"),
    15: ("3.1.5", "consumo", "Água / esgoto"),
    # Parcelas com descrição em % (ex.: "11.33 %"): o gestor confirmou em
    # 26/11/2026 que são do seguro fiança.
    18: ("3.1.7", "seguro_fianca", "Seguro fiança"),
    19: ("3.1.7", "seguro_fianca", "Seguro fiança"),
    25: ("3.1.18", "avulso", "Taxa de locação"),
}
OUTROS = ("3.1.25", "avulso", "Outros itens")
LADOS = {"Locatário": "locatario", "Locador": "locador", "Imobiliária": "imobiliaria"}


def data(v):
    if isinstance(v, dt.datetime):
        return v.date().isoformat()
    if isinstance(v, dt.date):
        return v.isoformat()
    return None


def main(pasta, relatorio):
    pasta = Path(pasta)
    arquivo = sorted(pasta.glob("lancamentos-geral*.xlsx"))[-1]
    ws = openpyxl.load_workbook(arquivo, read_only=True, data_only=True).worksheets[0]
    linhas = [l for l in list(ws.iter_rows(values_only=True))[1:] if l and l[0]]

    bloco, anterior = 0, None
    saida, contagem, pendencias = [], collections.Counter(), collections.defaultdict(list)
    repetidos = collections.Counter()
    for l in linhas:
        contrato = int(l[0])
        if anterior is not None and contrato < anterior:
            bloco += 1
        anterior = contrato
        sit_deb, sit_cred = l[11], l[13]
        if sit_deb == "Pago" and sit_cred == "Pago":
            continue
        conta, tipo, nome = BLOCOS.get(bloco, OUTROS)
        debito, credito = LADOS.get(l[10]), LADOS.get(l[12])
        descricao = (l[1] or "").strip() or nome.upper()
        venc = data(l[6])
        chave = "|".join(str(x) for x in (contrato, bloco, descricao, venc, data(l[7]), l[9], debito, credito))
        repetidos[chave] += 1
        origem = hashlib.sha1(f"{chave}|{repetidos[chave]}".encode()).hexdigest()[:20]
        item = {
            "origem_codigo": origem,
            "contrato": str(contrato),
            "conta_codigo": conta,
            "tipo": tipo,
            "descricao": descricao[:200],
            "vencimento": venc,
            "valor": round(float(l[9]), 2),
            "debito": debito,
            "credito": credito,
            "dados": {"unilocweb": {"bloco": bloco, "vencimento_locador": data(l[7]), "situacao_debito": sit_deb, "situacao_credito": sit_cred}},
        }
        if sit_deb != sit_cred:
            pendencias["Um lado já pago no Unilocweb e o outro em aberto"].append(str(contrato))
        if venc and venc < "2026-11-01":
            pendencias["Vencido antes de novembro/2026 e ainda em aberto"].append(str(contrato))
        if not debito or not credito or debito == credito:
            pendencias["Débito ou crédito não reconhecido (não entra)"].append(str(contrato))
            continue
        if bloco not in BLOCOS:
            pendencias["Conta não identificada (entra como Outros itens)"].append(str(contrato))
        saida.append(item)
        contagem[(conta, nome)] += 1

    (pasta / "lancamentos.json").write_text(json.dumps(saida, ensure_ascii=False, indent=0), encoding="utf-8")

    total = sum(i["valor"] for i in saida)
    md = [
        "# Prévia da importação dos lançamentos do Unilocweb",
        "",
        f"Gerada em {dt.datetime.now():%d/%m/%Y %H:%M} a partir do relatório Lançamentos de Contratos (modelo Geral, por grupo). "
        "**Nada foi gravado.** Sem nomes de pessoas: as pendências aparecem só pelo número do contrato.",
        "",
        f"- Lançamentos no arquivo: {len(linhas)}; em aberto (entram): **{len(saida)}**, de {len({i['contrato'] for i in saida})} contratos, somando **R$ "
        + f"{total:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".") + "**",
        "- Já pagos (ficam só no Unilocweb): " + str(sum(1 for l in linhas if l[11] == "Pago" and l[13] == "Pago")),
        "",
        "## Por conta",
        "",
        "| Conta | Lançamentos |",
        "|---|---|",
    ]
    md += [f"| {c} · {n} | {q} |" for (c, n), q in sorted(contagem.items(), key=lambda x: -x[1])]
    md += ["", "## Quem paga → quem recebe", "", "| Débito → crédito | Lançamentos |", "|---|---|"]
    md += [f"| {d} → {c} | {q} |" for (d, c), q in collections.Counter((i["debito"], i["credito"]) for i in saida).most_common()]
    md += ["", "## Pendências para conferir", ""]
    for titulo, lista in sorted(pendencias.items(), key=lambda x: -len(x[1])):
        md.append(f"- **{titulo}:** {len(lista)} lançamento(s) — contratos {', '.join(sorted(set(lista), key=int))}")
    Path(relatorio).write_text("\n".join(md) + "\n", encoding="utf-8")
    print(f"{len(saida)} lançamentos em aberto; relatório em {relatorio}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
