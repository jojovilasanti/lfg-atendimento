// Etapa 10 da Locação: repasses aos locadores.
// * Gerar: cobranças pagas (e as de aluguel garantido já vencidas) viram um
//   repasse por locador: aluguel × % − taxa de administração − débitos +
//   créditos − IRRF. Multa e juros ficam com a imobiliária.
// * Pagar em lote (data, conta, forma) gera o débito no caixa; estornar desfaz.
// * Extrato do repasse para imprimir.
import { useMemo, useState } from "react";
import Segmento from "../base/Segmento.jsx";
import Etapas from "../base/Etapas.jsx";
import Contador from "../base/Contador.jsx";
import { useAviso } from "../base/Avisos.jsx";
import { Carregando, dataHora, Erro, hojeIso, useCarregar } from "../comum.jsx";
import { Janela } from "../crm.jsx";
import { useSessao } from "../sessao.jsx";
import { chamarNfse, exigir, mensagemDeErro, supabase } from "../supabase.js";
import { formatarDocumento, reais } from "../locacao.js";

const PARTES = [["lista", "Repasses"], ["gerar", "Gerar repasses"], ["notas", "Notas fiscais"]];
const FILTROS = [["abertos", "A pagar"], ["atrasados", "Atrasados"], ["pagos", "Pagos"], ["cancelados", "Cancelados"], ["todos", "Todos"]];
const FORMAS = [["pix", "PIX"], ["ted", "TED"], ["deposito", "Depósito"], ["dinheiro", "Dinheiro"], ["compensacao", "Compensação (sem saída)"]];
const dataCurta = (d) => (d ? d.split("-").reverse().join("/") : "—");
const parametro = (chave) => new URLSearchParams(location.hash.split("?")[1] ?? "").get(chave);

export default function Repasses({ aberto }) {
  const [parte, setParte] = useState("lista");
  if (aberto) return <FichaRepasse id={aberto} />;
  return (
    <section className="vista">
      <div className="cabeca-vista">
        <div>
          <h2>Repasses</h2>
          <p>O que cada locador recebe: aluguel pago menos a taxa de administração e os débitos dele, mais os créditos. Multa e juros ficam com a imobiliária.</p>
        </div>
      </div>
      <Segmento rotulo="Partes dos repasses" valor={parte} aoMudar={setParte} opcoes={PARTES.map(([id, rotulo]) => ({ id, rotulo }))} />
      {parte === "lista" && <ListaDeRepasses key={parametro("contrato") ?? "todos"} />}
      {parte === "gerar" && <GerarRepasses aoGerar={() => setParte("lista")} />}
      {parte === "notas" && <NotasDosRepasses />}
    </section>
  );
}

function ListaDeRepasses() {
  const { versao } = useSessao();
  const contrato = parametro("contrato");
  const [filtro, setFiltro] = useState(contrato ? "todos" : "abertos");
  const [busca, setBusca] = useState("");
  const [agrupar, setAgrupar] = useState("nao");
  const [marcados, setMarcados] = useState(new Set());
  const [pagando, setPagando] = useState(false);
  const hoje = hojeIso();

  const { dados, erro } = useCarregar(async () => {
    let consulta = supabase.from("repasses")
      .select("id, numero, contrato_id, cobranca_id, locador_id, favorecido_id, percentual, periodo_inicio, periodo_fim, data_prevista, garantido, valor_aluguel, valor_creditos, valor_debitos, taxa_administracao, taxa_intermediacao, irrf, valor_liquido, situacao, pago_em, forma, contratos(numero), locador:pessoas!repasses_locador_id_fkey(nome), favorecido:pessoas!repasses_favorecido_id_fkey(nome)")
      .order("data_prevista").order("numero").limit(5000);
    if (contrato) consulta = consulta.eq("contrato_id", contrato);
    return exigir(await consulta);
  }, [versao, contrato]);

  const atrasado = (r) => r.situacao === "aberto" && r.data_prevista < hoje;
  const passa = (r) => ({ abertos: r.situacao === "aberto", atrasados: atrasado(r), pagos: r.situacao === "pago", cancelados: r.situacao === "cancelado", todos: true });
  const contas = useMemo(() => {
    const c = Object.fromEntries(FILTROS.map(([id]) => [id, 0]));
    for (const r of dados ?? []) for (const [id, ok] of Object.entries(passa(r))) if (ok) c[id] += 1;
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dados, hoje]);
  const nome = (r) => r.favorecido?.nome ?? r.locador?.nome ?? "—";
  const lista = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return (dados ?? []).filter((r) => passa(r)[filtro] && (!termo || [String(r.numero), String(r.contratos?.numero ?? ""), nome(r)].some((x) => x.toLowerCase().includes(termo))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dados, filtro, busca, hoje]);
  const grupos = useMemo(() => {
    if (agrupar === "nao") return [["", lista]];
    const m = new Map();
    for (const r of lista) {
      const chave = agrupar === "locador" ? nome(r) : `Contrato ${r.contratos?.numero}`;
      if (!m.has(chave)) m.set(chave, []);
      m.get(chave).push(r);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lista, agrupar]);
  const total = lista.reduce((s, r) => s + Number(r.valor_liquido), 0);
  const abertos = lista.filter((r) => r.situacao === "aberto");
  const totalMarcado = (dados ?? []).filter((r) => marcados.has(r.id)).reduce((s, r) => s + Number(r.valor_liquido), 0);
  const marcar = (id) => setMarcados((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <>
      {contrato && <p className="pequeno" style={{ margin: 0 }}>Repasses de um contrato. <a href="#repasses">Ver todos</a></p>}
      <div className="barra-filtros">
        <Segmento rotulo="Filtrar repasses" valor={filtro} aoMudar={(f) => { setFiltro(f); setMarcados(new Set()); }} opcoes={FILTROS.map(([id, rotulo]) => ({ id, rotulo, conta: contas[id] }))} />
        <div className="atalhos">
          <Segmento rotulo="Agrupar" pequeno valor={agrupar} aoMudar={setAgrupar} opcoes={[{ id: "nao", rotulo: "Lista" }, { id: "locador", rotulo: "Por locador" }, { id: "contrato", rotulo: "Por imóvel" }]} />
          <input type="search" aria-label="Buscar" placeholder="Nº, contrato ou locador" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ maxWidth: 220 }} />
        </div>
      </div>
      <div className="barra-ferramentas">
        <span className="mudo pequeno">{lista.length} repasse(s) · {reais(total)}{marcados.size ? ` · ${marcados.size} marcado(s): ${reais(totalMarcado)}` : ""}</span>
        <div className="atalhos">
          {abertos.length > 0 && <button type="button" className="link-botao pequeno" onClick={() => setMarcados(marcados.size === abertos.length ? new Set() : new Set(abertos.map((r) => r.id)))}>{marcados.size === abertos.length ? "Desmarcar todos" : "Marcar todos"}</button>}
          <button type="button" className="botao pequeno" disabled={!marcados.size} onClick={() => setPagando(true)}>Pagar marcados</button>
        </div>
      </div>
      <Erro mensagem={erro} />
      {!dados ? <Carregando /> : lista.length === 0 ? <p className="mudo">Nenhum repasse neste filtro. Para criar, use <b>Gerar repasses</b> (precisa de cobrança paga).</p> : grupos.map(([titulo, itens]) => (
        <div key={titulo || "lista"} className="formulario">
          {titulo && <h4 style={{ margin: "8px 0 0" }}>{titulo} <span className="mudo pequeno">· {itens.length} · {reais(itens.reduce((s, r) => s + Number(r.valor_liquido), 0))}</span></h4>}
          <div className="tabela-caixa">
            <table className="tabela-repasses tabela-cartoes">
              <thead><tr><th aria-label="Marcar" /><th>Nº</th><th>Previsto</th><th>Locador</th><th>Contrato</th><th>Período</th><th className="valor">Aluguel</th><th className="valor">Descontos</th><th className="valor">Líquido</th><th>Situação</th></tr></thead>
              <tbody>
                {itens.map((r, i) => {
                  const [rotulo, cor] = r.situacao === "pago" ? ["Pago", "pronto"] : r.situacao === "cancelado" ? ["Cancelado", "critico"] : atrasado(r) ? ["Atrasado", "alerta"] : ["A pagar", "azul"];
                  const descontos = Number(r.taxa_administracao) + Number(r.taxa_intermediacao) + Number(r.valor_debitos) + Number(r.irrf) - Number(r.valor_creditos);
                  return (
                    <tr key={r.id} className="entra-lista clicavel" style={{ animationDelay: `${Math.min(i, 15) * 20}ms` }} onClick={(e) => { if (!e.target.closest("input,a")) location.hash = `#repasses/${r.id}`; }}>
                      <td data-rotulo="Marcar">{r.situacao === "aberto" && <input type="checkbox" aria-label={`Marcar repasse ${r.numero}`} checked={marcados.has(r.id)} onChange={() => marcar(r.id)} />}</td>
                      <td data-rotulo="Nº"><a href={`#repasses/${r.id}`}>{r.numero}</a></td>
                      <td data-rotulo="Previsto" className={atrasado(r) ? "texto-alerta" : ""}>{dataCurta(r.data_prevista)}</td>
                      <td data-rotulo="Locador">{nome(r)}{r.garantido && <span className="mudo pequeno">aluguel garantido (sem pagamento)</span>}</td>
                      <td data-rotulo="Contrato"><a href={`#contratos/${r.contrato_id}`}>{r.contratos?.numero}</a></td>
                      <td data-rotulo="Período">{dataCurta(r.periodo_inicio)} a {dataCurta(r.periodo_fim)}</td>
                      <td data-rotulo="Aluguel" className="valor">{reais(r.valor_aluguel)}</td>
                      <td data-rotulo="Descontos" className="valor">{descontos ? reais(-descontos) : "—"}</td>
                      <td data-rotulo="Líquido" className={`valor${Number(r.valor_liquido) < 0 ? " texto-alerta" : ""}`}><b>{reais(r.valor_liquido)}</b></td>
                      <td data-rotulo="Situação"><span className={`etiqueta ${cor}`}>{rotulo}</span>{r.pago_em && <span className="mudo pequeno">em {dataCurta(r.pago_em)}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      {pagando && <PagarRepasses ids={[...marcados]} total={totalMarcado} aoFechar={(pagou) => { setPagando(false); if (pagou) setMarcados(new Set()); }} />}
    </>
  );
}

function PagarRepasses({ ids, total, aoFechar }) {
  const avisar = useAviso();
  const { recarregar } = useSessao();
  const { dados: contas } = useCarregar(async () => exigir(await supabase.from("contas_bancarias").select("id, nome, tipo, padrao, ativa").eq("ativa", true).order("tipo")), []);
  const [data, setData] = useState(hojeIso);
  const [conta, setConta] = useState("");
  const [forma, setForma] = useState("pix");
  const [erro, setErro] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const contaEscolhida = conta || contas?.find((c) => c.tipo === "banco" && c.padrao)?.id || contas?.[0]?.id || "";
  async function pagar(e) {
    e.preventDefault();
    setOcupado(true);
    setErro(null);
    try {
      const r = exigir(await supabase.rpc("pagar_repasses", { p_ids: ids, p_data: data, p_conta: contaEscolhida, p_forma: forma }));
      avisar(`${r.pagos} repasse(s) pago(s): ${reais(r.total)}${r.negativos ? `. ${r.negativos} com saldo negativo viraram débito do locador no mês seguinte` : ""}.`);
      recarregar();
      aoFechar(true);
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setOcupado(false);
    }
  }
  return (
    <Janela titulo={`Pagar ${ids.length} repasse(s) · ${reais(total)}`} aoFechar={() => aoFechar(false)}>
      <form className="formulario" onSubmit={pagar}>
        <div className="grade-campos">
          <label className="campo">Data do pagamento<input type="date" required max={hojeIso()} value={data} onChange={(e) => setData(e.target.value)} /></label>
          <label className="campo">Sai da conta<select value={contaEscolhida} onChange={(e) => setConta(e.target.value)}>{(contas ?? []).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></label>
          <label className="campo">Forma<select value={forma} onChange={(e) => setForma(e.target.value)}>{FORMAS.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
        </div>
        <p className="mudo pequeno" style={{ margin: 0 }}>Cada repasse vira um débito no controle de caixa. Repasse com saldo negativo não gera saída: o saldo vira débito do locador no mês seguinte.</p>
        <Erro mensagem={erro} />
        <button type="submit" className="botao" disabled={ocupado || !contaEscolhida}>{ocupado ? "Pagando…" : "Confirmar pagamento"}</button>
      </form>
    </Janela>
  );
}

function GerarRepasses({ aoGerar }) {
  const avisar = useAviso();
  const { recarregar } = useSessao();
  const [passo, setPasso] = useState(0);
  const [ate, setAte] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 15);
    return d.toISOString().slice(0, 10);
  });
  const [previa, setPrevia] = useState(null);
  const [marcadas, setMarcadas] = useState(new Set());
  const [erro, setErro] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  async function conferir() {
    setOcupado(true);
    setErro(null);
    try {
      const lista = exigir(await supabase.rpc("repasses_previa", { p_ate: ate }));
      setPrevia(lista);
      setMarcadas(new Set(lista.map((p) => p.cobranca_id)));
      setPasso(1);
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }
  async function gerar() {
    if (!window.confirm(`Gerar ${marcadas.size} repasse(s)? Depois é só pagar em Repasses.`)) return;
    setOcupado(true);
    setErro(null);
    try {
      const r = exigir(await supabase.rpc("gerar_repasses", { p_ate: ate, p_cobrancas: [...marcadas] }));
      avisar(`${r.gerados} repasse(s) gerado(s): ${reais(r.total)}.`);
      recarregar();
      aoGerar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }
  const marcar = (id) => setMarcadas((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const totais = useMemo(() => {
    const t = { n: 0, liquido: 0, taxas: 0, garantidos: 0 };
    for (const p of previa ?? []) if (marcadas.has(p.cobranca_id)) { t.n += 1; t.liquido += Number(p.valor_liquido); t.taxas += Number(p.taxas); if (p.garantido) t.garantidos += 1; }
    return t;
  }, [previa, marcadas]);

  const rodape = (
    <div className="atalhos" style={{ justifyContent: "flex-end" }}>
      {passo > 0 && <button type="button" className="botao secundario" disabled={ocupado} onClick={() => setPasso(0)}>Voltar</button>}
      {passo === 0 && <button type="button" className="botao" disabled={ocupado} onClick={conferir}>{ocupado ? "Calculando…" : "Conferir"}</button>}
      {passo === 1 && <button type="button" className="botao" disabled={ocupado || !marcadas.size} onClick={gerar}>Gerar {marcadas.size} repasse(s)</button>}
    </div>
  );

  return (
    <div className="painel formulario">
      <Etapas passos={["Até quando", "Conferir e gerar"]} atual={passo} aoIr={setPasso} rodape={rodape}>
        {passo === 0 && (
          <>
            <p className="mudo pequeno" style={{ margin: 0 }}>Entram as cobranças pagas que ainda não foram repassadas, com repasse previsto até a data escolhida. Contratos com aluguel garantido entram depois do vencimento mesmo sem pagamento.</p>
            <label className="campo" style={{ maxWidth: 240 }}>Repasse previsto até<input type="date" required value={ate} onChange={(e) => setAte(e.target.value)} /></label>
          </>
        )}
        {passo === 1 && previa && (previa.length === 0 ? <p className="mudo" style={{ margin: 0 }}>Nada para repassar até {dataCurta(ate)}. É preciso ter cobranças pagas (baixadas) em Cobranças.</p> : (
          <>
            <div className="indicadores indicadores-locacao">
              <div className="indicador destaque"><span className="rotulo">Repasses</span><b><Contador valor={totais.n} /></b></div>
              <div className="indicador"><span className="rotulo">Líquido aos locadores</span><b className="pequeno">{reais(totais.liquido)}</b></div>
              <div className="indicador"><span className="rotulo">Taxas da imobiliária</span><b className="pequeno">{reais(totais.taxas)}</b></div>
              <div className="indicador"><span className="rotulo">Garantidos sem pagamento</span><b><Contador valor={totais.garantidos} /></b></div>
            </div>
            <div className="tabela-caixa">
              <table className="tabela-repasses tabela-cartoes">
                <thead><tr><th aria-label="Marcar" /><th>Previsto</th><th>Locador</th><th>Contrato</th><th className="valor">Aluguel</th><th className="valor">Créditos</th><th className="valor">Débitos</th><th className="valor">Taxas</th><th className="valor">IRRF</th><th className="valor">Líquido</th></tr></thead>
                <tbody>
                  {previa.map((p, i) => (
                    <tr key={`${p.cobranca_id}-${p.locador_id}`} className="entra-lista" style={{ animationDelay: `${Math.min(i, 15) * 20}ms` }}>
                      <td data-rotulo="Marcar"><input type="checkbox" aria-label="Marcar" checked={marcadas.has(p.cobranca_id)} onChange={() => marcar(p.cobranca_id)} /></td>
                      <td data-rotulo="Previsto">{dataCurta(p.data_prevista)}</td>
                      <td data-rotulo="Locador">{p.locador}{p.percentual < 100 && <span className="mudo pequeno">{String(p.percentual).replace(".", ",")}%</span>}{p.garantido && <span className="mudo pequeno">aluguel garantido (sem pagamento)</span>}</td>
                      <td data-rotulo="Contrato"><a href={`#contratos/${p.contrato_id}`}>{p.contrato_numero}</a></td>
                      <td data-rotulo="Aluguel" className="valor">{reais(p.valor_aluguel)}</td>
                      <td data-rotulo="Créditos" className="valor">{Number(p.valor_creditos) ? reais(p.valor_creditos) : "—"}</td>
                      <td data-rotulo="Débitos" className="valor">{Number(p.valor_debitos) ? reais(-p.valor_debitos) : "—"}</td>
                      <td data-rotulo="Taxas" className="valor">{reais(-p.taxas)}</td>
                      <td data-rotulo="IRRF" className="valor">{Number(p.irrf) ? reais(-p.irrf) : "—"}</td>
                      <td data-rotulo="Líquido" className={`valor${Number(p.valor_liquido) < 0 ? " texto-alerta" : ""}`}><b>{reais(p.valor_liquido)}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ))}
        <Erro mensagem={erro} />
      </Etapas>
    </div>
  );
}

function FichaRepasse({ id }) {
  const avisar = useAviso();
  const { versao, recarregar } = useSessao();
  const [pagando, setPagando] = useState(false);
  const [erro, setErro] = useState(null);
  const { dados, erro: erroAoCarregar } = useCarregar(async () => {
    const [rr, ri] = await Promise.all([
      supabase.from("repasses").select("*, contratos(numero, imovel_codigo, imoveis_locacao(imoveis(referencia, endereco, numero, complemento, bairro))), locador:pessoas!repasses_locador_id_fkey(nome, documento, banco, agencia, conta, conta_tipo, pix_tipo, pix_chave), favorecido:pessoas!repasses_favorecido_id_fkey(nome, documento, banco, agencia, conta, conta_tipo, pix_tipo, pix_chave), cobrancas(numero, pago_em, valor_pago)").eq("id", id).maybeSingle(),
      supabase.from("repasse_itens").select("id, ordem, tipo, conta_codigo, descricao, valor").eq("repasse_id", id).order("ordem"),
    ]);
    const r = exigir(rr);
    if (!r) throw new Error("Repasse não encontrado.");
    return { r, itens: exigir(ri) };
  }, [id, versao]);

  const comMotivo = async (texto, rpc, aviso) => {
    const motivo = window.prompt(texto);
    if (motivo == null) return;
    setErro(null);
    try {
      exigir(await supabase.rpc(rpc, { p_id: id, p_motivo: motivo }));
      avisar(aviso);
      recarregar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  };

  if (erroAoCarregar) return <section className="vista"><a className="voltar" href="#repasses">← Repasses</a><Erro mensagem={erroAoCarregar} /></section>;
  if (!dados) return <section className="vista"><Carregando /></section>;
  const { r, itens } = dados;
  const quem = r.favorecido ?? r.locador;
  const im = r.contratos?.imoveis_locacao?.imoveis;
  const [rotulo, cor] = r.situacao === "pago" ? ["Pago", "pronto"] : r.situacao === "cancelado" ? ["Cancelado", "critico"] : ["A pagar", "azul"];
  return (
    <section className="vista">
      <a className="voltar" href="#repasses">← Repasses</a>
      <div className="cabeca-vista">
        <div>
          <h2>Repasse nº {r.numero}</h2>
          <p><span className={`etiqueta ${cor}`}>{rotulo}</span> · contrato <a href={`#contratos/${r.contrato_id}`}>{r.contratos?.numero}</a> · cobrança <a href={`#cobrancas/${r.cobranca_id}`}>{r.cobrancas?.numero}</a> · previsto para {dataCurta(r.data_prevista)}</p>
        </div>
        <div className="acoes-contrato">
          {r.situacao === "aberto" && <button type="button" className="botao pequeno" onClick={() => setPagando(true)}>Pagar</button>}
          <button type="button" className="botao secundario pequeno" onClick={() => window.print()}>Imprimir extrato</button>
          {r.situacao === "pago" && <button type="button" className="botao secundario pequeno" onClick={() => comMotivo("Estornar o pagamento deste repasse? Escreva o motivo:", "estornar_repasse", "Pagamento estornado.")}>Estornar</button>}
          {r.situacao === "aberto" && <button type="button" className="botao secundario pequeno" onClick={() => comMotivo("Cancelar este repasse? A cobrança volta para Gerar repasses. Escreva o motivo:", "cancelar_repasse", "Repasse cancelado.")}>Cancelar</button>}
        </div>
      </div>
      <Erro mensagem={erro} />
      <div className="boleto-simulado painel">
        <div className="boleto-topo">
          <b>LFG Imóveis · extrato de repasse</b>
          <span className="mudo pequeno">Período {dataCurta(r.periodo_inicio)} a {dataCurta(r.periodo_fim)}</span>
        </div>
        <div className="grade-campos">
          <div><span className="rotulo">{r.favorecido ? "Favorecido" : "Locador"}</span><b>{quem?.nome}</b><span className="mudo pequeno">{formatarDocumento(quem?.documento)}</span></div>
          <div><span className="rotulo">Imóvel</span><span>{im ? [im.referencia, [im.endereco, im.numero].filter(Boolean).join(", "), im.complemento, im.bairro].filter(Boolean).join(" · ") : r.contratos?.imovel_codigo}</span></div>
          <div><span className="rotulo">Recebimento</span><span>{quem?.pix_chave ? `PIX ${quem.pix_tipo ?? ""}: ${quem.pix_chave}` : quem?.banco ? `${quem.banco} · ag. ${quem.agencia ?? "—"} · conta ${quem.conta ?? "—"}` : "Sem dados bancários no cadastro"}</span></div>
          <div><span className="rotulo">Aluguel recebido</span><span>{r.garantido ? "Garantido (sem pagamento do locatário)" : r.cobrancas?.pago_em ? `em ${dataCurta(r.cobrancas.pago_em)}` : "—"}</span></div>
          {r.percentual < 100 && <div><span className="rotulo">Participação</span><span>{String(r.percentual).replace(".", ",")}%</span></div>}
        </div>
        <table className="tabela-itens">
          <thead><tr><th>Conta</th><th>Descrição</th><th className="valor">Valor</th></tr></thead>
          <tbody>
            {itens.map((x) => (
              <tr key={x.id} className={Number(x.valor) < 0 ? "desconto" : ""}><td className="mudo">{x.conta_codigo}</td><td>{x.descricao}</td><td className="valor">{reais(x.valor)}</td></tr>
            ))}
          </tbody>
          <tfoot><tr><td /><td><b>Líquido a receber</b></td><td className="valor"><b>{reais(r.valor_liquido)}</b></td></tr></tfoot>
        </table>
        {r.situacao === "pago" && <p className="pequeno" style={{ margin: 0 }}>Pago em <b>{dataCurta(r.pago_em)}</b> ({FORMAS.find(([f]) => f === r.forma)?.[1] ?? r.forma}).</p>}
        {r.situacao === "cancelado" && <p className="pequeno texto-alerta" style={{ margin: 0 }}>Cancelado: {r.motivo_cancelamento}</p>}
        {r.observacoes && <p className="mudo pequeno" style={{ margin: 0, whiteSpace: "pre-line" }}>{r.observacoes}</p>}
        <p className="mudo pequeno" style={{ margin: 0 }}>Gerado em {dataHora(r.criado_em)}.</p>
      </div>
      {r.situacao !== "cancelado" && <NotaDoRepasse repasse={r} />}
      {pagando && <PagarRepasses ids={[r.id]} total={Number(r.valor_liquido)} aoFechar={() => setPagando(false)} />}
    </section>
  );
}

// Etapa 13d-3: as notas fiscais de todos os repasses de um mês, num lugar só.
// Hoje confere as prévias em lote e mostra o que falta corrigir no cadastro.
// Emitir, cancelar e baixar o PDF entram quando o envio ao governo (13d-2,
// com o certificado A1) estiver pronto.
const FILTROS_NOTA = [["sem", "Sem prévia"], ["problema", "Com problema"], ["prontas", "Prontas"], ["emitidas", "Emitidas"], ["todas", "Todas"]];
const LOTE_PREVIA = 20;
const mesDe = (d) => (d ? d.slice(0, 7) : "");
const nomeDoMes = (m) => {
  const [a, n] = m.split("-");
  return `${["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][Number(n) - 1]}/${a}`;
};
function NotasDosRepasses() {
  const avisar = useAviso();
  const { versao } = useSessao();
  const [rodada, setRodada] = useState(0);
  const [mes, setMes] = useState("");
  const [filtro, setFiltro] = useState("sem");
  const [busca, setBusca] = useState("");
  const [progresso, setProgresso] = useState(null);
  const [erro, setErro] = useState(null);

  const { dados, erro: erroAoCarregar } = useCarregar(async () => exigir(await supabase.from("repasses")
    .select("id, numero, contrato_id, data_prevista, periodo_inicio, taxa_administracao, situacao, contratos(numero), locador:pessoas!repasses_locador_id_fkey(nome), notas_fiscais(id, situacao, valido, erros, avisos, valor, numero_nfse, dps_xml, criado_em)")
    .neq("situacao", "cancelado").order("data_prevista", { ascending: false }).order("numero").limit(5000)), [versao, rodada]);

  const meses = useMemo(() => [...new Set((dados ?? []).map((r) => mesDe(r.data_prevista)))].filter(Boolean), [dados]);
  const mesEscolhido = mes || meses[0] || "";
  const notaDe = (r) => (r.notas_fiscais ?? []).find((n) => n.situacao !== "cancelada") ?? null;
  const tipo = (r) => {
    const n = notaDe(r);
    if (!n) return "sem";
    if (n.situacao === "autorizada" || n.situacao === "enviada") return "emitidas";
    return n.valido ? "prontas" : "problema";
  };
  const doMes = useMemo(() => (dados ?? []).filter((r) => mesDe(r.data_prevista) === mesEscolhido), [dados, mesEscolhido]);
  const comTaxa = doMes.filter((r) => Number(r.taxa_administracao) > 0);
  const semTaxa = doMes.length - comTaxa.length;
  const contas = useMemo(() => {
    const c = Object.fromEntries(FILTROS_NOTA.map(([id]) => [id, 0]));
    for (const r of comTaxa) { c[tipo(r)] += 1; c.todas += 1; }
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doMes]);
  const lista = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return comTaxa.filter((r) => (filtro === "todas" || tipo(r) === filtro)
      && (!termo || [String(r.numero), String(r.contratos?.numero ?? ""), r.locador?.nome ?? ""].some((x) => x.toLowerCase().includes(termo))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doMes, filtro, busca]);
  const totalTaxas = comTaxa.reduce((s, r) => s + Number(r.taxa_administracao), 0);
  const paraConferir = comTaxa.filter((r) => ["sem", "problema", "prontas"].includes(tipo(r)));

  async function conferir(repasses) {
    if (!repasses.length) return;
    setErro(null);
    let feitos = 0;
    let certas = 0;
    setProgresso({ feitos, total: repasses.length });
    try {
      for (let i = 0; i < repasses.length; i += LOTE_PREVIA) {
        const lote = repasses.slice(i, i + LOTE_PREVIA).map((r) => r.id);
        const r = await chamarNfse("previa", { repasse_ids: lote });
        certas += (r?.notas ?? []).filter((n) => n.valido).length;
        feitos += lote.length;
        setProgresso({ feitos, total: repasses.length });
      }
      avisar(`${feitos} prévia(s) conferida(s): ${certas} certa(s), ${feitos - certas} com problema.`);
    } catch (e) {
      setErro(`${mensagemDeErro(e)} ${feitos ? `(${feitos} de ${repasses.length} já conferidas)` : ""}`.trim());
    } finally {
      setProgresso(null);
      setRodada((n) => n + 1);
    }
  }
  function baixarXml(r) {
    const n = notaDe(r);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([n.dps_xml], { type: "application/xml" }));
    link.download = `dps-repasse-${r.numero}-previa.xml`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  if (erroAoCarregar) return <Erro mensagem={erroAoCarregar} />;
  if (!dados) return <Carregando />;
  if (!meses.length) return <p className="mudo">Ainda não há repasses. A nota sai do repasse: gere os repasses primeiro.</p>;
  return (
    <>
      <p className="mudo pequeno" style={{ margin: 0 }}>A nota é da taxa de administração, com o locador como tomador. Por enquanto o sistema só confere as prévias no padrão do Emissor Nacional: nada é enviado ao governo e a nota oficial continua saindo pelo Unilocweb. Emitir, cancelar e baixar o PDF entram com o certificado digital.</p>
      <div className="barra-filtros">
        <label className="campo" style={{ maxWidth: 180 }}>Mês do repasse
          <select value={mesEscolhido} onChange={(e) => setMes(e.target.value)}>{meses.map((m) => <option key={m} value={m}>{nomeDoMes(m)}</option>)}</select>
        </label>
        <input type="search" aria-label="Buscar" placeholder="Nº, contrato ou locador" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ maxWidth: 220 }} />
      </div>
      <div className="indicadores indicadores-locacao">
        <div className="indicador destaque"><span className="rotulo">Notas do mês</span><b><Contador valor={comTaxa.length} /></b></div>
        <div className="indicador"><span className="rotulo">Valor das notas</span><b className="pequeno">{reais(totalTaxas)}</b></div>
        <div className="indicador"><span className="rotulo">Prontas</span><b><Contador valor={contas.prontas} /></b></div>
        <div className="indicador"><span className="rotulo">Com problema</span><b className={contas.problema ? "texto-alerta" : ""}><Contador valor={contas.problema} /></b></div>
      </div>
      {semTaxa > 0 && <p className="mudo pequeno" style={{ margin: 0 }}>{semTaxa} repasse(s) deste mês sem taxa de administração não geram nota.</p>}
      <div className="barra-ferramentas">
        <Segmento rotulo="Filtrar notas" valor={filtro} aoMudar={setFiltro} opcoes={FILTROS_NOTA.map(([id, rotulo]) => ({ id, rotulo, conta: contas[id] }))} />
        <button type="button" className="botao pequeno" disabled={!!progresso || !paraConferir.length} onClick={() => conferir(paraConferir)}>
          {progresso ? `Conferindo ${progresso.feitos} de ${progresso.total}…` : `Conferir ${paraConferir.length} prévia(s) do mês`}
        </button>
      </div>
      <Erro mensagem={erro} />
      {lista.length === 0 ? <p className="mudo">Nenhuma nota neste filtro.</p> : (
        <div className="tabela-caixa">
          <table className="tabela-repasses tabela-cartoes">
            <thead><tr><th>Repasse</th><th>Tomador (locador)</th><th>Contrato</th><th className="valor">Valor da nota</th><th>Situação</th><th>O que falta</th><th aria-label="Ações" /></tr></thead>
            <tbody>
              {lista.map((r, i) => {
                const n = notaDe(r);
                const t = tipo(r);
                const [rotulo, cor] = t === "sem" ? ["Sem prévia", "pendente"] : t === "problema" ? ["Com problema", "critico"] : t === "prontas" ? ["Pronta", "pronto"] : SITUACAO_NOTA[n.situacao] ?? [n.situacao, ""];
                return (
                  <tr key={r.id} className="entra-lista" style={{ animationDelay: `${Math.min(i, 15) * 20}ms` }}>
                    <td data-rotulo="Repasse"><a href={`#repasses/${r.id}`}>{r.numero}</a><span className="mudo pequeno">{dataCurta(r.data_prevista)}</span></td>
                    <td data-rotulo="Tomador">{r.locador?.nome ?? "—"}</td>
                    <td data-rotulo="Contrato"><a href={`#contratos/${r.contrato_id}`}>{r.contratos?.numero}</a></td>
                    <td data-rotulo="Valor da nota" className="valor">{reais(r.taxa_administracao)}</td>
                    <td data-rotulo="Situação"><span className={`etiqueta ${cor}`}>{rotulo}</span>{n?.numero_nfse && <span className="mudo pequeno">nº {n.numero_nfse}</span>}</td>
                    <td data-rotulo="O que falta" className="pequeno">
                      {t === "sem" ? <span className="mudo">Conferir a prévia</span>
                        : (n.erros ?? []).length ? <ul style={{ margin: 0, paddingLeft: 16 }}>{n.erros.map((e) => <li key={e} className="texto-alerta">{e}</li>)}</ul>
                        : (n.avisos ?? []).length ? <span className="mudo">{n.avisos.join(" ")}</span>
                        : <span className="mudo">—</span>}
                    </td>
                    <td data-rotulo="Ações">
                      <div className="atalhos">
                        {t !== "emitidas" && <button type="button" className="link-botao pequeno" disabled={!!progresso} onClick={() => conferir([r])}>Conferir</button>}
                        {n?.dps_xml && <button type="button" className="link-botao pequeno" onClick={() => baixarXml(r)}>XML</button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// Etapa 13d-1: prévia da nota fiscal (NFS-e) do repasse, no padrão do Emissor
// Nacional. Só confere: nada é enviado ao governo. A nota oficial continua no
// Unilocweb até a virada.
const SITUACAO_NOTA = { previa: ["Prévia", "pendente"], enviada: ["Enviada", "azul"], autorizada: ["Autorizada", "pronto"], rejeitada: ["Rejeitada", "critico"], cancelada: ["Cancelada", "critico"] };
function NotaDoRepasse({ repasse }) {
  const [rodada, setRodada] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState(null);
  const { dados: nota } = useCarregar(async () => exigir(await supabase.from("notas_fiscais")
    .select("id, situacao, ambiente, valor, valido, erros, avisos, dps_xml, atualizado_em, criado_em")
    .eq("repasse_id", repasse.id).neq("situacao", "cancelada").maybeSingle()) ?? false, [repasse.id, rodada]);

  async function gerarPrevia() {
    setOcupado(true);
    setErro(null);
    try {
      await chamarNfse("previa", { repasse_ids: [repasse.id] });
      setRodada((n) => n + 1);
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }
  function baixarXml() {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([nota.dps_xml], { type: "application/xml" }));
    link.download = `dps-repasse-${repasse.numero}-previa.xml`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  if (nota === undefined) return null;
  const [rotulo, cor] = nota ? SITUACAO_NOTA[nota.situacao] ?? [nota.situacao, ""] : [];
  return (
    <div className="painel formulario nao-imprimir" style={{ marginTop: 12 }}>
      <div className="barra-ferramentas">
        <b>Nota fiscal (NFS-e)</b>
        <div className="atalhos">
          {nota && <span className={`etiqueta ${cor}`}>{rotulo}</span>}
          {(!nota || nota.situacao === "previa") && (
            <button type="button" className="botao secundario pequeno" disabled={ocupado} onClick={gerarPrevia}>{ocupado ? "Conferindo…" : nota ? "Conferir de novo" : "Gerar prévia"}</button>
          )}
          {nota?.dps_xml && <button type="button" className="link-botao pequeno" onClick={baixarXml}>Baixar XML</button>}
        </div>
      </div>
      <p className="mudo pequeno" style={{ margin: 0 }}>Prévia no padrão do Emissor Nacional, conferida com o modelo oficial. Nada é enviado: a nota oficial continua saindo pelo Unilocweb.</p>
      <Erro mensagem={erro} />
      {nota && (
        <>
          {nota.valido
            ? <p className="aviso-ok pequeno" style={{ margin: 0 }}>Prévia certa: {reais(nota.valor)} de taxa de administração, com o locador como tomador. Conferida em {dataHora(nota.criado_em)}.</p>
            : <div className="aviso-erro">Prévia com problema:<ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>{(nota.erros ?? []).map((e) => <li key={e}>{e}</li>)}</ul></div>}
          {(nota.avisos ?? []).length > 0 && <ul className="pequeno" style={{ margin: 0, paddingLeft: 18 }}>{nota.avisos.map((a) => <li key={a}>{a}</li>)}</ul>}
        </>
      )}
    </div>
  );
}
