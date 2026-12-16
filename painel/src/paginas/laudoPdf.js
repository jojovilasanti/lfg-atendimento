// Página do laudo de vistoria que o gerador de PDF da VPS transforma em PDF
// (função "documentos"). HTML próprio, com estilo de documento impresso (A4,
// cabeçalho com a logo oficial, rodapé com página), independente do tema do painel.
// Imagens: logo embutida (data:) e fotos por link temporário do armazenamento.

const escapar = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const dataBr = (iso) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Campo_Grande" }) : "—");
const dataDia = (dia) => (dia ? dia.split("-").reverse().join("/") : "—");

// Logo oficial embutida no documento (o gerador não acessa o painel).
export async function logoEmbutida(url) {
  try {
    const resposta = await fetch(url);
    const blob = await resposta.blob();
    return await new Promise((resolver) => {
      const leitor = new FileReader();
      leitor.onload = () => resolver(leitor.result);
      leitor.onerror = () => resolver(null);
      leitor.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export const ESTILO_DOCUMENTO = `
@page { size: A4; margin: 22mm 16mm 20mm;
  @bottom-left { content: string(rodape); font: 8pt "DejaVu Sans", sans-serif; color: #667; }
  @bottom-right { content: "Página " counter(page) " de " counter(pages); font: 8pt "DejaVu Sans", sans-serif; color: #667; } }
* { box-sizing: border-box; }
body { font: 9.5pt/1.45 "DejaVu Sans", "Liberation Sans", sans-serif; color: #111; margin: 0; }
.rodape { string-set: rodape content(); display: none; }
header.doc { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #0b2a4a; padding-bottom: 8px; margin-bottom: 14px; }
header.doc img { height: 42px; }
header.doc .titulo { text-align: right; }
header.doc h1 { font-size: 14pt; margin: 0; color: #0b2a4a; }
header.doc p { margin: 2px 0 0; color: #445; font-size: 8.5pt; }
table.dados { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
table.dados td { border: 1px solid #ccd; padding: 4px 6px; vertical-align: top; }
table.dados td.r { width: 22%; background: #f2f4f8; font-weight: bold; color: #334; }
h2 { font-size: 11pt; color: #0b2a4a; margin: 16px 0 6px; border-bottom: 1px solid #ccd; padding-bottom: 3px; break-after: avoid; }
table.itens { width: 100%; border-collapse: collapse; }
table.itens th { background: #0b2a4a; color: #fff; text-align: left; font-size: 8.5pt; padding: 4px 6px; }
table.itens td { border-bottom: 1px solid #dde; padding: 5px 6px; vertical-align: top; }
table.itens tr { break-inside: avoid; }
.estado { font-weight: bold; }
.estado.ruim, .estado.danificado { color: #a11; }
.mudo { color: #556; font-size: 8.5pt; }
.fotos { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
.fotos img { width: 31%; height: 120px; object-fit: cover; border: 1px solid #ccd; }
.assinaturas { margin-top: 34px; display: flex; gap: 24px; break-inside: avoid; }
.assinaturas div { flex: 1; border-top: 1px solid #111; padding-top: 4px; text-align: center; font-size: 8.5pt; }
.total { margin-top: 10px; text-align: right; font-size: 10.5pt; }
`;

export function laudoHtml({ v, ambientes, urls, entrada, locatario, danos, empresa, logo, tipoNome, nomeEstado, reais }) {
  const imovel = [[v.imoveis?.endereco, v.imoveis?.numero].filter(Boolean).join(", "), v.imoveis?.complemento, v.imoveis?.bairro].filter(Boolean).join(" · ");
  const saida = v.tipo === "saida";
  const linhas = (a) => a.vistoria_itens.map((i) => {
    const ant = entrada[`${a.nome}|${i.nome}`];
    const fotos = (i.fotos ?? []).map((c) => urls[c]).filter(Boolean);
    return `<tr>
      <td><b>${escapar(i.nome)}</b>${saida && ant ? `<div class="mudo">Na entrada: ${escapar(nomeEstado[ant.estado] ?? "—")}${ant.observacao ? ` (${escapar(ant.observacao)})` : ""}</div>` : ""}</td>
      <td class="estado ${escapar(i.estado ?? "")}">${escapar(nomeEstado[i.estado] ?? "—")}</td>
      <td>${escapar(i.observacao ?? "")}${saida && Number(i.custo_reparo) ? `<div class="mudo">Reparo: ${escapar(reais(i.custo_reparo))} por conta do ${i.responsavel === "locador" ? "locador" : "locatário"}</div>` : ""}
        ${fotos.length ? `<div class="fotos">${fotos.map((u) => `<img src="${escapar(u)}">`).join("")}</div>` : ""}</td>
    </tr>`;
  }).join("");
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Laudo de vistoria nº ${escapar(v.numero)}</title><style>${ESTILO_DOCUMENTO}</style></head><body>
<span class="rodape">${escapar(empresa?.nome ?? "LFG Imóveis")} · Laudo de vistoria nº ${escapar(v.numero)} · gerado em ${escapar(dataBr(new Date().toISOString()))}</span>
<header class="doc">
  ${logo ? `<img src="${logo}" alt="">` : `<b>${escapar(empresa?.nome ?? "LFG Imóveis")}</b>`}
  <div class="titulo"><h1>Laudo de vistoria de ${escapar(tipoNome.toLowerCase())}</h1><p>Nº ${escapar(v.numero)}${v.contratos?.numero ? ` · Contrato nº ${escapar(v.contratos.numero)}` : ""}</p></div>
</header>
<table class="dados">
  <tr><td class="r">Imóvel</td><td>${escapar(v.imoveis?.referencia ?? v.imovel_codigo)}${imovel ? ` · ${escapar(imovel)}` : ""}</td></tr>
  <tr><td class="r">Locatário</td><td>${escapar(locatario || "—")}</td></tr>
  <tr><td class="r">Vistoriador</td><td>${escapar(v.vistoriador?.nome ?? "—")}</td></tr>
  <tr><td class="r">Realizada em</td><td>${escapar(dataDia(v.realizada_em))}</td></tr>
  <tr><td class="r">Leituras</td><td>Água: ${escapar(v.medidores?.agua || "—")} · Luz: ${escapar(v.medidores?.luz || "—")} · Gás: ${escapar(v.medidores?.gas || "—")}</td></tr>
  <tr><td class="r">Chaves</td><td>${escapar(v.chaves || "—")}</td></tr>
  ${v.observacoes ? `<tr><td class="r">Observações</td><td>${escapar(v.observacoes)}</td></tr>` : ""}
</table>
${ambientes.map((a) => `<h2>${escapar(a.nome)}</h2>${a.observacoes ? `<p class="mudo">${escapar(a.observacoes)}</p>` : ""}
<table class="itens"><thead><tr><th style="width:26%">Item</th><th style="width:14%">Estado</th><th>Observação e fotos</th></tr></thead><tbody>${linhas(a)}</tbody></table>`).join("")}
${saida ? `<p class="total">Danos por conta do locatário: <b>${escapar(reais(danos))}</b></p>` : ""}
<div class="assinaturas"><div>Vistoriador</div><div>Locatário</div><div>${escapar(empresa?.nome ?? "LFG Imóveis")}</div></div>
</body></html>`;
}
