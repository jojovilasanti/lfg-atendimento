// Etapa 12 da Locação: relatórios (os mais usados do Unilocweb), só leitura.
// Cada relatório tem filtros, totais, "Exportar planilha" (CSV que abre no
// Excel) e "Imprimir". Cartões no estilo SpotlightCard do React Bits (luz que
// segue o mouse), feito com CSS.
import { useMemo, useState } from "react";
import { Carregando, Erro, hojeIso, useCarregar } from "../comum.jsx";
import { useSessao } from "../sessao.jsx";
import { exigir, supabase } from "../supabase.js";
import { formatarDocumento, reais } from "../locacao.js";

const dataCurta = (d) => (d ? d.split("-").reverse().join("/") : "");
const mesAno = (d) => (d ? `${d.slice(5, 7)}/${d.slice(0, 4)}` : "");
const primeiroDoMes = () => `${hojeIso().slice(0, 7)}-01`;
const fimDoMes = (d) => { const [a, m] = d.split("-").map(Number); return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10); };
const somaDias = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const partes = (c, papel) => (c?.contrato_partes ?? []).filter((p) => p.papel === papel).sort((a, b) => a.ordem - b.ordem);
const nomes = (c, papel) => partes(c, papel).map((p) => p.pessoas?.nome).join(", ");
const ref = (c) => c?.imoveis_locacao?.imoveis?.referencia ?? c?.imovel_codigo ?? "";
const enderecoImovel = (c) => { const i = c?.imoveis_locacao?.imoveis; return i ? [[i.endereco, i.numero].filter(Boolean).join(", "), i.complemento, i.bairro].filter(Boolean).join(" · ") : ""; };
const CONTRATO_SEL = "numero, imovel_codigo, contrato_partes(papel, ordem, pessoas!contrato_partes_pessoa_id_fkey(nome, documento, tipo, telefones)), imoveis_locacao(imoveis(referencia, endereco, numero, complemento, bairro, cidade, uf))";

const RELATORIOS = [
  { grupo: "Operacionais", id: "inadimplentes", nome: "Locatários inadimplentes", desc: "Cobranças vencidas e não pagas, com dias de atraso.", Comp: Inadimplentes },
  { grupo: "Operacionais", id: "recebimentos", nome: "Aluguéis recebidos", desc: "Cobranças pagas no período, com multa e juros.", Comp: Recebimentos },
  { grupo: "Operacionais", id: "previsao", nome: "Previsão de recebimento", desc: "O que vence no período: aluguel e lançamentos do locatário.", Comp: Previsao },
  { grupo: "Operacionais", id: "seguros", nome: "Seguros no período", desc: "Parcelas de seguro fiança e incêndio que vencem no período.", Comp: Seguros },
  { grupo: "Gerenciais", id: "taxas", nome: "Resumo de taxas da imobiliária", desc: "Taxa de administração, intermediação, multa e juros por mês.", Comp: Taxas },
  { grupo: "Gerenciais", id: "repasses", nome: "Repasses no período", desc: "O que foi pago aos locadores.", Comp: RepassesPeriodo },
  { grupo: "Gerenciais", id: "demonstrativo", nome: "Demonstrativo financeiro", desc: "Caixa e banco por plano de contas no período.", Comp: Demonstrativo },
  { grupo: "Contratos", id: "vencer", nome: "Contratos a vencer", desc: "Término nos próximos dias, para renovar.", Comp: AVencer },
  { grupo: "Contratos", id: "listagem", nome: "Listagem de contratos", desc: "Todos os contratos ativos com os dados principais.", Comp: Listagem },
  { grupo: "Recibos e IR", id: "informe", nome: "Informe de rendimentos", desc: "Por locador e ano: aluguel, taxas, IRRF e líquido mês a mês.", Comp: Informe },
  { grupo: "Recibos e IR", id: "dimob", nome: "Dados para a DIMOB", desc: "Por contrato no ano: locador, locatário, aluguel, comissão e IRRF.", Comp: Dimob },
];

export default function Relatorios() {
  const [aberto, setAberto] = useState(null);
  const rel = RELATORIOS.find((r) => r.id === aberto);
  if (rel) {
    const Comp = rel.Comp;
    return (
      <section className="vista">
        <button type="button" className="voltar" onClick={() => setAberto(null)}>← Relatórios</button>
        <div className="cabeca-vista"><div><h2>{rel.nome}</h2><p>{rel.desc}</p></div></div>
        <Comp titulo={rel.nome} />
      </section>
    );
  }
  const grupos = [...new Set(RELATORIOS.map((r) => r.grupo))];
  return (
    <section className="vista">
      <div className="cabeca-vista"><div><h2>Relatórios</h2><p>Consultas da locação para conferir, imprimir ou exportar para planilha. Recibo do locatário: na cobrança paga, botão Imprimir.</p></div></div>
      {grupos.map((g) => (
        <div key={g} className="formulario">
          <h3 style={{ margin: "8px 0 0" }}>{g}</h3>
          <div className="grade-relatorios">
            {RELATORIOS.filter((r) => r.grupo === g).map((r) => <CartaoRelatorio key={r.id} relatorio={r} aoAbrir={() => setAberto(r.id)} />)}
          </div>
        </div>
      ))}
    </section>
  );
}

function CartaoRelatorio({ relatorio, aoAbrir }) {
  const mover = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--x", `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty("--y", `${e.clientY - r.top}px`);
  };
  return (
    <button type="button" className="cartao-relatorio" onMouseMove={mover} onClick={aoAbrir}>
      <b>{relatorio.nome}</b>
      <span className="mudo pequeno">{relatorio.desc}</span>
    </button>
  );
}

// Tabela padrão: colunas [{ titulo, valor(l), dinheiro?, total? }], CSV e imprimir.
function TabelaRelatorio({ titulo, colunas, linhas, subtitulo }) {
  const totais = colunas.map((c) => (c.total ? linhas.reduce((s, l) => s + Number(c.valor(l) || 0), 0) : null));
  function exportar() {
    const esc = (v) => { const s = String(v ?? ""); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const num = (v) => (v == null || v === "" ? "" : Number(v).toFixed(2).replace(".", ","));
    const corpo = [colunas.map((c) => esc(c.titulo)).join(";")]
      .concat(linhas.map((l) => colunas.map((c) => (c.dinheiro ? num(c.valor(l)) : esc(c.valor(l)))).join(";")));
    if (totais.some((t) => t != null)) corpo.push(colunas.map((c, i) => (i === 0 ? "TOTAL" : totais[i] != null ? num(totais[i]) : "")).join(";"));
    const blob = new Blob(["﻿" + corpo.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${titulo.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-")}-${hojeIso()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  return (
    <div className="formulario relatorio-impresso">
      <div className="barra-ferramentas">
        <span className="mudo pequeno">{linhas.length} linha(s){subtitulo ? ` · ${subtitulo}` : ""}</span>
        <div className="atalhos">
          <button type="button" className="botao secundario pequeno" disabled={!linhas.length} onClick={exportar}>Exportar planilha</button>
          <button type="button" className="botao secundario pequeno" onClick={() => window.print()}>Imprimir</button>
        </div>
      </div>
      <div className="imprimir-cabecalho"><b>LFG Imóveis · {titulo}</b>{subtitulo ? ` · ${subtitulo}` : ""}</div>
      {linhas.length === 0 ? <p className="mudo">Nada neste filtro.</p> : (
        <div className="tabela-caixa">
          <table className="tabela-relatorio tabela-cartoes">
            <thead><tr>{colunas.map((c) => <th key={c.titulo} className={c.dinheiro ? "valor" : ""}>{c.titulo}</th>)}</tr></thead>
            <tbody>
              {linhas.map((l, i) => (
                <tr key={i}>{colunas.map((c) => <td key={c.titulo} data-rotulo={c.titulo} className={c.dinheiro ? "valor" : ""}>{c.dinheiro ? reais(c.valor(l)) : c.link ? <a href={c.link(l)}>{c.valor(l)}</a> : c.valor(l)}</td>)}</tr>
              ))}
            </tbody>
            {totais.some((t) => t != null) && (
              <tfoot><tr>{colunas.map((c, i) => <td key={c.titulo} className={c.dinheiro ? "valor" : ""}>{i === 0 ? <b>Total</b> : totais[i] != null ? <b>{c.dinheiro ? reais(totais[i]) : totais[i]}</b> : ""}</td>)}</tr></tfoot>
            )}
          </table>
        </div>
      )}
    </div>
  );
}

function Periodo({ de, ate, setDe, setAte }) {
  return (
    <div className="atalhos">
      <label className="campo campo-linha">De<input type="date" value={de} onChange={(e) => setDe(e.target.value)} /></label>
      <label className="campo campo-linha">Até<input type="date" value={ate} onChange={(e) => setAte(e.target.value)} /></label>
    </div>
  );
}

function usePeriodo(de0 = primeiroDoMes(), ate0 = fimDoMes(primeiroDoMes())) {
  const [de, setDe] = useState(de0);
  const [ate, setAte] = useState(ate0);
  return { de, ate, setDe, setAte, texto: `${dataCurta(de)} a ${dataCurta(ate)}` };
}

function Consulta({ carregar, deps, children }) {
  const { versao } = useSessao();
  const { dados, erro } = useCarregar(carregar, [...deps, versao]);
  if (erro) return <Erro mensagem={erro} />;
  if (!dados) return <Carregando />;
  return children(dados);
}

function Inadimplentes({ titulo }) {
  const [ate, setAte] = useState(hojeIso);
  return (
    <>
      <label className="campo campo-linha">Vencidas antes de<input type="date" value={ate} onChange={(e) => setAte(e.target.value)} /></label>
      <Consulta deps={[ate]} carregar={async () => exigir(await supabase.from("cobrancas").select(`id, numero, contrato_id, vencimento, total, situacao, contratos(${CONTRATO_SEL})`).in("situacao", ["aberta", "emitida"]).lt("vencimento", ate).order("vencimento"))}>
        {(linhas) => <TabelaRelatorio titulo={titulo} subtitulo={`até ${dataCurta(ate)}`} linhas={linhas} colunas={[
          { titulo: "Contrato", valor: (l) => l.contratos?.numero, link: (l) => `#contratos/${l.contrato_id}` },
          { titulo: "Locatário", valor: (l) => nomes(l.contratos, "locatario") },
          { titulo: "Telefone", valor: (l) => partes(l.contratos, "locatario")[0]?.pessoas?.telefones?.[0] ?? "" },
          { titulo: "Imóvel", valor: (l) => ref(l.contratos) },
          { titulo: "Cobrança", valor: (l) => l.numero, link: (l) => `#cobrancas/${l.id}` },
          { titulo: "Vencimento", valor: (l) => dataCurta(l.vencimento) },
          { titulo: "Dias de atraso", valor: (l) => Math.round((new Date(ate) - new Date(l.vencimento)) / 86400000) },
          { titulo: "Valor", valor: (l) => l.total, dinheiro: true, total: true },
        ]} />}
      </Consulta>
    </>
  );
}

function Recebimentos({ titulo }) {
  const p = usePeriodo();
  return (
    <>
      <Periodo {...p} />
      <Consulta deps={[p.de, p.ate]} carregar={async () => exigir(await supabase.from("cobrancas").select(`id, numero, contrato_id, vencimento, total, multa, juros, desconto_concedido, valor_pago, pago_em, destino, contratos(${CONTRATO_SEL})`).eq("situacao", "paga").gte("pago_em", p.de).lte("pago_em", p.ate).order("pago_em"))}>
        {(linhas) => <TabelaRelatorio titulo={titulo} subtitulo={p.texto} linhas={linhas} colunas={[
          { titulo: "Pago em", valor: (l) => dataCurta(l.pago_em) },
          { titulo: "Contrato", valor: (l) => l.contratos?.numero, link: (l) => `#contratos/${l.contrato_id}` },
          { titulo: "Locatário", valor: (l) => nomes(l.contratos, "locatario") },
          { titulo: "Vencimento", valor: (l) => dataCurta(l.vencimento) },
          { titulo: "Cobrança", valor: (l) => l.total, dinheiro: true, total: true },
          { titulo: "Multa", valor: (l) => l.multa, dinheiro: true, total: true },
          { titulo: "Juros", valor: (l) => l.juros, dinheiro: true, total: true },
          { titulo: "Desconto", valor: (l) => l.desconto_concedido, dinheiro: true, total: true },
          { titulo: "Recebido", valor: (l) => l.valor_pago, dinheiro: true, total: true },
          { titulo: "Entrou no", valor: (l) => (l.destino === "caixa" ? "Caixa" : "Banco") },
        ]} />}
      </Consulta>
    </>
  );
}

function Previsao({ titulo }) {
  const p = usePeriodo(primeiroDoMes(), fimDoMes(primeiroDoMes()));
  return (
    <>
      <Periodo {...p} />
      <Consulta deps={[p.de, p.ate]} carregar={async () => {
        const [rp, rk, rl] = await Promise.all([
          supabase.from("contrato_periodos").select(`contrato_id, numero, inicio, fim, vencimento, valor, contratos!inner(situacao, ${CONTRATO_SEL})`).in("contratos.situacao", ["ativo", "rescindido"]).eq("anterior_a_movimentacao", false).gte("vencimento", p.de).lte("vencimento", p.ate).order("vencimento").limit(5000),
          supabase.from("cobrancas").select("contrato_id, periodo_numero, situacao, total").neq("situacao", "cancelada").gte("vencimento", p.de).lte("vencimento", p.ate),
          supabase.from("contrato_lancamentos").select("contrato_id, valor, debito, credito, vencimento").in("situacao", ["aberto"]).or("debito.eq.locatario,credito.eq.locatario").lte("vencimento", fimDoMes(p.ate)).limit(10000),
        ]);
        const cob = new Map(exigir(rk).map((k) => [`${k.contrato_id}|${k.periodo_numero}`, k]));
        const lanc = new Map();
        for (const l of exigir(rl)) lanc.set(l.contrato_id, (lanc.get(l.contrato_id) ?? 0) + (l.debito === "locatario" ? Number(l.valor) : -Number(l.valor)));
        return exigir(rp).map((x) => {
          const k = cob.get(`${x.contrato_id}|${x.numero}`);
          return { ...x, cobranca: k, lancamentos: k ? 0 : lanc.get(x.contrato_id) ?? 0 };
        });
      }}>
        {(linhas) => <TabelaRelatorio titulo={titulo} subtitulo={p.texto} linhas={linhas} colunas={[
          { titulo: "Vencimento", valor: (l) => dataCurta(l.vencimento) },
          { titulo: "Contrato", valor: (l) => l.contratos?.numero, link: (l) => `#contratos/${l.contrato_id}` },
          { titulo: "Locatário", valor: (l) => nomes(l.contratos, "locatario") },
          { titulo: "Período", valor: (l) => `${dataCurta(l.inicio)} a ${dataCurta(l.fim)}` },
          { titulo: "Aluguel", valor: (l) => l.valor, dinheiro: true, total: true },
          { titulo: "Lançamentos", valor: (l) => l.lancamentos, dinheiro: true, total: true },
          { titulo: "Previsto", valor: (l) => (l.cobranca ? Number(l.cobranca.total) : Number(l.valor) + l.lancamentos), dinheiro: true, total: true },
          { titulo: "Cobrança", valor: (l) => (l.cobranca ? { aberta: "a emitir", emitida: "emitida", paga: "paga" }[l.cobranca.situacao] : "a gerar") },
        ]} />}
      </Consulta>
    </>
  );
}

function Seguros({ titulo }) {
  const p = usePeriodo();
  return (
    <>
      <Periodo {...p} />
      <Consulta deps={[p.de, p.ate]} carregar={async () => exigir(await supabase.from("contrato_lancamentos").select(`contrato_id, conta_codigo, descricao, vencimento, valor, situacao, dados, contratos(${CONTRATO_SEL})`).in("conta_codigo", ["3.1.7", "3.1.8"]).neq("situacao", "cancelado").gte("vencimento", p.de).lte("vencimento", p.ate).order("vencimento").limit(5000))}>
        {(linhas) => <TabelaRelatorio titulo={titulo} subtitulo={p.texto} linhas={linhas} colunas={[
          { titulo: "Vencimento", valor: (l) => dataCurta(l.vencimento) },
          { titulo: "Seguro", valor: (l) => (l.conta_codigo === "3.1.7" ? "Fiança" : "Incêndio") },
          { titulo: "Contrato", valor: (l) => l.contratos?.numero, link: (l) => `#lancamentos?contrato=${l.contrato_id}` },
          { titulo: "Locatário", valor: (l) => nomes(l.contratos, "locatario") },
          { titulo: "Descrição", valor: (l) => l.descricao },
          { titulo: "Apólice", valor: (l) => l.dados?.apolice ?? "" },
          { titulo: "Situação", valor: (l) => ({ aberto: "em aberto", cobrado: "na cobrança", pago: "pago" }[l.situacao] ?? l.situacao) },
          { titulo: "Valor", valor: (l) => l.valor, dinheiro: true, total: true },
        ]} />}
      </Consulta>
    </>
  );
}

function Taxas({ titulo }) {
  const ano = hojeIso().slice(0, 4);
  const p = usePeriodo(`${ano}-01-01`, `${ano}-12-31`);
  return (
    <>
      <Periodo {...p} />
      <Consulta deps={[p.de, p.ate]} carregar={async () => {
        const [rr, rk] = await Promise.all([
          supabase.from("repasses").select("pago_em, taxa_administracao, taxa_intermediacao").eq("situacao", "pago").gte("pago_em", p.de).lte("pago_em", p.ate),
          supabase.from("cobrancas").select("pago_em, multa, juros").eq("situacao", "paga").gte("pago_em", p.de).lte("pago_em", p.ate),
        ]);
        const m = new Map();
        const linha = (d) => { const k = d.slice(0, 7); if (!m.has(k)) m.set(k, { mes: k, adm: 0, inter: 0, multa: 0, juros: 0 }); return m.get(k); };
        for (const r of exigir(rr)) { const l = linha(r.pago_em); l.adm += Number(r.taxa_administracao); l.inter += Number(r.taxa_intermediacao); }
        for (const k of exigir(rk)) { const l = linha(k.pago_em); l.multa += Number(k.multa); l.juros += Number(k.juros); }
        return [...m.values()].sort((a, b) => a.mes.localeCompare(b.mes));
      }}>
        {(linhas) => <TabelaRelatorio titulo={titulo} subtitulo={p.texto} linhas={linhas} colunas={[
          { titulo: "Mês", valor: (l) => mesAno(`${l.mes}-01`) },
          { titulo: "Taxa de administração", valor: (l) => l.adm, dinheiro: true, total: true },
          { titulo: "Taxa de intermediação", valor: (l) => l.inter, dinheiro: true, total: true },
          { titulo: "Multas", valor: (l) => l.multa, dinheiro: true, total: true },
          { titulo: "Juros", valor: (l) => l.juros, dinheiro: true, total: true },
          { titulo: "Total", valor: (l) => l.adm + l.inter + l.multa + l.juros, dinheiro: true, total: true },
        ]} />}
      </Consulta>
    </>
  );
}

function RepassesPeriodo({ titulo }) {
  const p = usePeriodo();
  return (
    <>
      <Periodo {...p} />
      <Consulta deps={[p.de, p.ate]} carregar={async () => exigir(await supabase.from("repasses").select(`id, numero, contrato_id, pago_em, forma, valor_aluguel, valor_creditos, valor_debitos, taxa_administracao, taxa_intermediacao, irrf, valor_liquido, locador:pessoas!repasses_locador_id_fkey(nome), contratos(${CONTRATO_SEL})`).eq("situacao", "pago").gte("pago_em", p.de).lte("pago_em", p.ate).order("pago_em"))}>
        {(linhas) => <TabelaRelatorio titulo={titulo} subtitulo={p.texto} linhas={linhas} colunas={[
          { titulo: "Pago em", valor: (l) => dataCurta(l.pago_em) },
          { titulo: "Repasse", valor: (l) => l.numero, link: (l) => `#repasses/${l.id}` },
          { titulo: "Locador", valor: (l) => l.locador?.nome },
          { titulo: "Contrato", valor: (l) => l.contratos?.numero },
          { titulo: "Aluguel", valor: (l) => l.valor_aluguel, dinheiro: true, total: true },
          { titulo: "Créditos", valor: (l) => l.valor_creditos, dinheiro: true, total: true },
          { titulo: "Débitos", valor: (l) => l.valor_debitos, dinheiro: true, total: true },
          { titulo: "Taxas", valor: (l) => Number(l.taxa_administracao) + Number(l.taxa_intermediacao), dinheiro: true, total: true },
          { titulo: "IRRF", valor: (l) => l.irrf, dinheiro: true, total: true },
          { titulo: "Líquido", valor: (l) => l.valor_liquido, dinheiro: true, total: true },
        ]} />}
      </Consulta>
    </>
  );
}

function Demonstrativo({ titulo }) {
  const p = usePeriodo();
  return (
    <>
      <Periodo {...p} />
      <Consulta deps={[p.de, p.ate]} carregar={async () => {
        const movs = exigir(await supabase.from("movimentos_caixa").select("natureza, valor, plano_codigo, plano_contas(nome)").gte("data", p.de).lte("data", p.ate).limit(20000));
        const m = new Map();
        for (const x of movs) {
          const k = x.plano_codigo ?? "—";
          if (!m.has(k)) m.set(k, { codigo: k, nome: x.plano_contas?.nome ?? "Sem plano de contas", c: 0, d: 0 });
          const l = m.get(k);
          if (x.natureza === "C") l.c += Number(x.valor); else l.d += Number(x.valor);
        }
        return [...m.values()].sort((a, b) => a.codigo.localeCompare(b.codigo, undefined, { numeric: true }));
      }}>
        {(linhas) => <TabelaRelatorio titulo={titulo} subtitulo={p.texto} linhas={linhas} colunas={[
          { titulo: "Conta", valor: (l) => l.codigo },
          { titulo: "Plano de contas", valor: (l) => l.nome },
          { titulo: "Entradas", valor: (l) => l.c, dinheiro: true, total: true },
          { titulo: "Saídas", valor: (l) => l.d, dinheiro: true, total: true },
          { titulo: "Resultado", valor: (l) => l.c - l.d, dinheiro: true, total: true },
        ]} />}
      </Consulta>
    </>
  );
}

function AVencer({ titulo }) {
  const [dias, setDias] = useState(90);
  const ate = somaDias(hojeIso(), Number(dias) || 0);
  return (
    <>
      <label className="campo campo-linha">Nos próximos<select value={dias} onChange={(e) => setDias(e.target.value)}>{[30, 60, 90, 180, 365].map((d) => <option key={d} value={d}>{d} dias</option>)}</select></label>
      <Consulta deps={[ate]} carregar={async () => exigir(await supabase.from("contratos").select(`id, termino, valor_atual, proximo_reajuste, prazo_meses, ${CONTRATO_SEL}`).eq("situacao", "ativo").lte("termino", ate).order("termino"))}>
        {(linhas) => <TabelaRelatorio titulo={titulo} subtitulo={`término até ${dataCurta(ate)}`} linhas={linhas} colunas={[
          { titulo: "Término", valor: (l) => dataCurta(l.termino) },
          { titulo: "Dias", valor: (l) => Math.round((new Date(l.termino) - new Date(hojeIso())) / 86400000) },
          { titulo: "Contrato", valor: (l) => l.numero, link: (l) => `#contratos/${l.id}` },
          { titulo: "Locatário", valor: (l) => nomes(l, "locatario") },
          { titulo: "Locador", valor: (l) => nomes(l, "locador") },
          { titulo: "Imóvel", valor: (l) => ref(l) },
          { titulo: "Aluguel", valor: (l) => l.valor_atual, dinheiro: true, total: true },
        ]} />}
      </Consulta>
    </>
  );
}

function Listagem({ titulo }) {
  return (
    <Consulta deps={[]} carregar={async () => exigir(await supabase.from("contratos").select(`id, inicio, termino, prazo_meses, valor_atual, indice, proximo_reajuste, dia_cobranca, garantia_tipo, taxa_administracao, finalidade, ${CONTRATO_SEL}`).eq("situacao", "ativo").order("numero"))}>
      {(linhas) => <TabelaRelatorio titulo={titulo} subtitulo="contratos ativos" linhas={linhas} colunas={[
        { titulo: "Contrato", valor: (l) => l.numero, link: (l) => `#contratos/${l.id}` },
        { titulo: "Locatário", valor: (l) => nomes(l, "locatario") },
        { titulo: "Locador", valor: (l) => nomes(l, "locador") },
        { titulo: "Imóvel", valor: (l) => ref(l) },
        { titulo: "Endereço", valor: (l) => enderecoImovel(l) },
        { titulo: "Início", valor: (l) => dataCurta(l.inicio) },
        { titulo: "Término", valor: (l) => dataCurta(l.termino) },
        { titulo: "Vence dia", valor: (l) => l.dia_cobranca },
        { titulo: "Índice", valor: (l) => l.indice },
        { titulo: "Próx. reajuste", valor: (l) => dataCurta(l.proximo_reajuste) },
        { titulo: "Garantia", valor: (l) => l.garantia_tipo },
        { titulo: "Taxa adm. %", valor: (l) => String(l.taxa_administracao).replace(".", ",") },
        { titulo: "Aluguel", valor: (l) => l.valor_atual, dinheiro: true, total: true },
      ]} />}
    </Consulta>
  );
}

function Informe({ titulo }) {
  const [ano, setAno] = useState(String(Number(hojeIso().slice(0, 4))));
  const [locador, setLocador] = useState("");
  const { dados: locadores } = useCarregar(async () => exigir(await supabase.from("pessoas").select("id, nome, documento").contains("papeis", ["locador"]).order("nome").limit(2000)), []);
  const escolhido = locadores?.find((l) => l.id === locador);
  return (
    <>
      <div className="atalhos">
        <label className="campo campo-linha">Ano<input type="number" min={2020} max={2100} value={ano} onChange={(e) => setAno(e.target.value)} style={{ width: 100 }} /></label>
        <label className="campo campo-linha">Locador<select value={locador} onChange={(e) => setLocador(e.target.value)}><option value="">Escolha…</option>{(locadores ?? []).map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}</select></label>
      </div>
      {!locador ? <p className="mudo">Escolha o locador.</p> : (
        <Consulta deps={[ano, locador]} carregar={async () => {
          const reps = exigir(await supabase.from("repasses").select(`pago_em, contrato_id, valor_aluguel, valor_creditos, valor_debitos, taxa_administracao, taxa_intermediacao, irrf, valor_liquido, contratos(${CONTRATO_SEL})`).eq("situacao", "pago").eq("locador_id", locador).gte("pago_em", `${ano}-01-01`).lte("pago_em", `${ano}-12-31`).order("pago_em"));
          const m = new Map();
          for (const r of reps) {
            const k = r.pago_em.slice(0, 7);
            if (!m.has(k)) m.set(k, { mes: k, aluguel: 0, taxas: 0, irrf: 0, liquido: 0 });
            const l = m.get(k);
            l.aluguel += Number(r.valor_aluguel) + Number(r.valor_creditos);
            l.taxas += Number(r.taxa_administracao) + Number(r.taxa_intermediacao);
            l.irrf += Number(r.irrf);
            l.liquido += Number(r.valor_liquido);
          }
          const fontes = new Map();
          for (const r of reps) for (const p of partes(r.contratos, "locatario")) fontes.set(p.pessoas?.documento ?? p.pessoas?.nome, p.pessoas);
          return { meses: [...m.values()].sort((a, b) => a.mes.localeCompare(b.mes)), fontes: [...fontes.values()] };
        }}>
          {({ meses, fontes }) => (
            <>
              <div className="painel pequeno imprimir-sempre">
                <b>Informe de rendimentos de aluguéis · ano-calendário {ano}</b><br />
                Beneficiário: {escolhido?.nome} · {formatarDocumento(escolhido?.documento)}<br />
                Fonte(s) pagadora(s): {fontes.length ? fontes.map((f) => `${f?.nome} (${formatarDocumento(f?.documento)})`).join("; ") : "—"}<br />
                <span className="mudo">Valores dos repasses pagos pela LFG Imóveis no ano. O IRRF só aparece quando o locatário é pessoa jurídica e reteve.</span>
              </div>
              <TabelaRelatorio titulo={`${titulo} ${ano} - ${escolhido?.nome ?? ""}`} subtitulo={`${escolhido?.nome} · ${ano}`} linhas={meses} colunas={[
                { titulo: "Mês", valor: (l) => mesAno(`${l.mes}-01`) },
                { titulo: "Aluguel bruto", valor: (l) => l.aluguel, dinheiro: true, total: true },
                { titulo: "Taxas pagas à imobiliária", valor: (l) => l.taxas, dinheiro: true, total: true },
                { titulo: "IRRF retido", valor: (l) => l.irrf, dinheiro: true, total: true },
                { titulo: "Líquido recebido", valor: (l) => l.liquido, dinheiro: true, total: true },
              ]} />
            </>
          )}
        </Consulta>
      )}
    </>
  );
}

function Dimob({ titulo }) {
  const [ano, setAno] = useState(String(Number(hojeIso().slice(0, 4))));
  return (
    <>
      <label className="campo campo-linha">Ano<input type="number" min={2020} max={2100} value={ano} onChange={(e) => setAno(e.target.value)} style={{ width: 100 }} /></label>
      <p className="mudo pequeno" style={{ margin: 0 }}>Base para a DIMOB, a partir dos repasses pagos no ano. O arquivo oficial da Receita será montado quando o contador confirmar o layout.</p>
      <Consulta deps={[ano]} carregar={async () => {
        const reps = exigir(await supabase.from("repasses").select(`contrato_id, valor_aluguel, valor_creditos, taxa_administracao, taxa_intermediacao, irrf, locador:pessoas!repasses_locador_id_fkey(nome, documento), contratos(inicio, ${CONTRATO_SEL})`).eq("situacao", "pago").gte("pago_em", `${ano}-01-01`).lte("pago_em", `${ano}-12-31`).limit(20000));
        const m = new Map();
        for (const r of reps) {
          const k = `${r.contrato_id}|${r.locador?.documento}`;
          if (!m.has(k)) m.set(k, { r, aluguel: 0, comissao: 0, irrf: 0 });
          const l = m.get(k);
          l.aluguel += Number(r.valor_aluguel) + Number(r.valor_creditos);
          l.comissao += Number(r.taxa_administracao) + Number(r.taxa_intermediacao);
          l.irrf += Number(r.irrf);
        }
        return [...m.values()];
      }}>
        {(linhas) => <TabelaRelatorio titulo={`${titulo} ${ano}`} subtitulo={ano} linhas={linhas} colunas={[
          { titulo: "Contrato", valor: (l) => l.r.contratos?.numero },
          { titulo: "Início do contrato", valor: (l) => dataCurta(l.r.contratos?.inicio) },
          { titulo: "Locador", valor: (l) => l.r.locador?.nome },
          { titulo: "CPF/CNPJ locador", valor: (l) => formatarDocumento(l.r.locador?.documento) },
          { titulo: "Locatário", valor: (l) => nomes(l.r.contratos, "locatario") },
          { titulo: "CPF/CNPJ locatário", valor: (l) => formatarDocumento(partes(l.r.contratos, "locatario")[0]?.pessoas?.documento) },
          { titulo: "Endereço do imóvel", valor: (l) => enderecoImovel(l.r.contratos) },
          { titulo: "Aluguel", valor: (l) => l.aluguel, dinheiro: true, total: true },
          { titulo: "Comissão", valor: (l) => l.comissao, dinheiro: true, total: true },
          { titulo: "IRRF", valor: (l) => l.irrf, dinheiro: true, total: true },
        ]} />}
      </Consulta>
    </>
  );
}
