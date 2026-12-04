// Página do boleto do Bradesco (carteira 09) que o gerador de PDF da VPS
// transforma em PDF. Montada aqui no servidor, só a partir do id da cobrança:
// os números (nosso número, código de barras, linha digitável) vêm do banco
// (boleto_da_cobranca). Assim ninguém consegue mandar um "boleto da LFG" com
// outra linha digitável ou outro beneficiário (auditoria de 01/12/2026, 4b).
// Recibo do pagador + ficha de compensação + código de barras "2 de 5
// intercalado" (ITF), no padrão FEBRABAN. Na simulação (Unilocweb ainda
// oficial), o boleto sai marcado "NÃO PAGAR".

// deno-lint-ignore no-explicit-any
export type Boleto = Record<string, any>;

const escapar = (t: unknown) =>
  String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const dinheiro = (n: unknown) => Number(n ?? 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dataBr = (d: unknown) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");
const documento = (d: unknown) => {
  const n = String(d ?? "").replace(/\D/g, "");
  if (n.length === 11) return n.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
  if (n.length === 14) return n.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
  return n;
};

// Código de barras ITF: cada par de dígitos = 5 barras (1º dígito) intercaladas
// com 5 espaços (2º dígito); n = estreito, w = largo (3x).
const PADROES = ["nnwwn", "wnnnw", "nwnnw", "wwnnn", "nnwnw", "wnwnn", "nwwnn", "nnnww", "wnnwn", "nwnwn"];
const ESTREITO = 0.25; // mm
const LARGO = 0.75;
function barrasItf(codigo: string): string {
  if (!/^\d{44}$/.test(codigo)) throw new Error("Código de barras inválido");
  const partes: string[] = [];
  const barra = (largura: number, preta: boolean) => partes.push(`<i style="width:${largura}mm;background:${preta ? "#000" : "#fff"}"></i>`);
  // Início: barra, espaço, barra, espaço (todos estreitos).
  barra(ESTREITO, true); barra(ESTREITO, false); barra(ESTREITO, true); barra(ESTREITO, false);
  for (let i = 0; i < codigo.length; i += 2) {
    const a = PADROES[Number(codigo[i])];
    const b = PADROES[Number(codigo[i + 1])];
    for (let k = 0; k < 5; k++) {
      barra(a[k] === "w" ? LARGO : ESTREITO, true);
      barra(b[k] === "w" ? LARGO : ESTREITO, false);
    }
  }
  // Fim: barra larga, espaço estreito, barra estreita.
  barra(LARGO, true); barra(ESTREITO, false); barra(ESTREITO, true);
  return `<div class="barras">${partes.join("")}</div>`;
}

// Mesma base do laudo (painel/src/paginas/laudoPdf.js), com o que o boleto usa.
const ESTILO = `
* { box-sizing: border-box; }
body { color: #111; margin: 0; }
@page { size: A4; margin: 12mm 10mm; }
body { font: 8pt/1.25 "DejaVu Sans", "Liberation Sans", sans-serif; }
.simulacao { position: fixed; top: 110mm; left: 0; right: 0; text-align: center; font: bold 54pt "DejaVu Sans"; color: rgba(200,0,0,.16); transform: rotate(-24deg); }
.aviso-simulacao { border: 1.5px solid #c00; color: #c00; padding: 4px 8px; font-weight: bold; text-align: center; margin-bottom: 6px; }
.cabeca { display: flex; align-items: flex-end; border-bottom: 2px solid #000; padding-bottom: 2px; }
.cabeca .banco { font: bold 13pt "DejaVu Sans"; padding-right: 8px; border-right: 2px solid #000; }
.cabeca .codigo { font: bold 13pt "DejaVu Sans Mono", monospace; padding: 0 8px; border-right: 2px solid #000; }
.cabeca .linha { flex: 1; text-align: right; padding-left: 10px; white-space: nowrap; font: bold 10pt "DejaVu Sans Mono", monospace; }
table.ficha { width: 100%; border-collapse: collapse; }
table.ficha td { border: 1px solid #000; padding: 1px 4px 2px; vertical-align: top; }
table.ficha td small { display: block; font-size: 6pt; color: #333; }
table.ficha td b { font-size: 8.5pt; }
table.ficha td.dir { text-align: right; width: 34mm; }
.corte { border-top: 1px dashed #000; margin: 9mm 0 4mm; position: relative; }
.corte span { position: absolute; right: 0; top: -9px; font-size: 6pt; background: #fff; padding-left: 4px; }
.titulo-parte { font-size: 7pt; font-weight: bold; text-align: right; margin: 1px 0 3px; }
.barras { display: flex; height: 13mm; margin: 4mm 0 0 2mm; }
.barras i { display: block; height: 100%; }
.marca { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; }
.marca img { height: 30px; }
`;

// logo: data URI (image/png ou jpeg) já baixada pelo servidor, ou null.
export function boletoHtml(b: Boleto, { logo, empresa }: { logo: string | null; empresa: { nome?: string } | null }): string {
  const codigoBeneficiario = `${escapar(b.agencia)}-${escapar(b.agencia_dv)} / ${escapar(b.conta)}-${escapar(b.conta_dv)}`;
  const nossoNumero = `${b.carteira}/${b.nosso_numero}-${b.nosso_numero_dv}`;
  const pagador = b.pagador ?? {};
  const linhaPagador = `${escapar(pagador.nome ?? "")}${pagador.documento ? ` · CPF/CNPJ ${escapar(documento(pagador.documento))}` : ""}`;
  const enderecoPagador = [pagador.endereco, pagador.cidade, pagador.cep ? `CEP ${pagador.cep}` : null].filter(Boolean).map(escapar).join(" · ");
  const beneficiario = `${escapar(b.beneficiario)}${b.cnpj ? ` · CNPJ ${escapar(documento(b.cnpj))}` : ""}`;
  const instrucoes = [
    Number(b.desconto_pontualidade) > 0 ? `Até o vencimento, conceder desconto de R$ ${dinheiro(b.desconto_pontualidade)} (pontualidade).` : null,
    b.instrucoes,
    `Aluguel ${b.referencia} · contrato nº ${b.contrato_numero}.`,
  ].filter(Boolean);
  const cabeca = `<div class="cabeca"><span class="banco">Bradesco</span><span class="codigo">237-2</span><span class="linha">${escapar(b.linha_digitavel)}</span></div>`;
  const linhaValores = `
    <tr><td colspan="4"><small>Local de pagamento</small><b>${escapar(b.local_pagamento)}</b></td><td class="dir"><small>Vencimento</small><b>${escapar(dataBr(b.vencimento))}</b></td></tr>
    <tr><td colspan="4"><small>Beneficiário</small><b>${beneficiario}</b></td><td class="dir"><small>Agência / Código do beneficiário</small><b>${codigoBeneficiario}</b></td></tr>
    <tr><td><small>Data do documento</small><b>${escapar(dataBr(b.emitida_em))}</b></td><td><small>Nº do documento</small><b>${escapar(b.numero_documento)}</b></td><td><small>Espécie doc.</small><b>DM</b></td><td><small>Aceite / Data processamento</small><b>N · ${escapar(dataBr(b.emitida_em))}</b></td><td class="dir"><small>Carteira / Nosso número</small><b>${escapar(nossoNumero)}</b></td></tr>
    <tr><td colspan="4" rowspan="3"><small>Instruções (texto de responsabilidade do beneficiário)</small>${instrucoes.map((t) => `<div>${escapar(t)}</div>`).join("")}</td><td class="dir"><small>(=) Valor do documento</small><b>${dinheiro(b.valor)}</b></td></tr>
    <tr><td class="dir"><small>(-) Desconto / Abatimento</small>&nbsp;</td></tr>
    <tr><td class="dir"><small>(+) Mora / Multa · (=) Valor cobrado</small>&nbsp;</td></tr>
    <tr><td colspan="5"><small>Pagador</small><b>${linhaPagador}</b><div>${enderecoPagador}</div></td></tr>`;
  const marca = logo && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo)
    ? `<img src="${logo}" alt="">`
    : `<b>${escapar(empresa?.nome ?? b.beneficiario)}</b>`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Boleto ${escapar(b.numero_documento)}</title><style>${ESTILO}</style></head><body>
${b.simulacao ? `<div class="simulacao">NÃO PAGAR</div><div class="aviso-simulacao">SIMULAÇÃO · este boleto não está registrado no banco e não deve ser pago. A cobrança oficial continua pelo Unilocweb.</div>` : ""}
<div class="marca">${marca}<span>Aluguel ${escapar(b.referencia)} · contrato nº ${escapar(b.contrato_numero)}</span></div>
<div class="titulo-parte">Recibo do pagador</div>
${cabeca}
<table class="ficha">${linhaValores}</table>
<div class="corte"><span>Corte na linha pontilhada</span></div>
<div class="titulo-parte">Ficha de compensação · Autenticação mecânica</div>
${cabeca}
<table class="ficha">${linhaValores}</table>
${barrasItf(String(b.codigo_barras ?? ""))}
</body></html>`;
}
