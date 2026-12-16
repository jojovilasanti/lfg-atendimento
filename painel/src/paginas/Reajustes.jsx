// Etapa 6 da Locação: reajuste dos contratos, no mesmo jeito do Unilocweb.
// * Automático: índice de cada contrato, acumulado dos 12 meses que terminam no
//   mês do reajuste; opção de usar o mês anterior se o do mês ainda não saiu.
// * Ou um percentual informado para os selecionados.
// * Acumulado negativo: o aluguel fica igual.
// Os índices vêm do Banco Central (o painel busca e grava); o IVAR é digitado.
import { useMemo, useState } from "react";
import Segmento from "../base/Segmento.jsx";
import Etapas from "../base/Etapas.jsx";
import Contador from "../base/Contador.jsx";
import { useAviso } from "../base/Avisos.jsx";
import { Carregando, dataHora, Erro, useCarregar } from "../comum.jsx";
import { useSessao } from "../sessao.jsx";
import { exigir, mensagemDeErro, supabase } from "../supabase.js";
import { reais } from "../locacao.js";

const PARTES = [["reajustar", "Reajustar"], ["indices", "Índices"], ["historico", "Histórico"]];
const INDICES = ["IGP-M", "IPCA", "INPC", "IGP-DI", "IVAR"];
// Séries do Banco Central (SGS): variação mensal em %.
const SERIES_BCB = { "IGP-M": 189, IPCA: 433, INPC: 188, "IGP-DI": 190 };
const SITUACOES = { apto: ["Reajustar", "pronto"], negativo: ["Negativo: fica igual", "alerta"], sem_indice: ["Sem índice do mês", "pendente"] };

const pct = (n) => (n == null ? "—" : `${Number(n).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}%`);
const dataCurta = (d) => (d ? d.split("-").reverse().join("/") : "—");
const mesAno = (d) => (d ? `${d.slice(5, 7)}/${d.slice(0, 4)}` : "—");
function mesDeHoje() {
  const hoje = new Date();
  return `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}`;
}

// Busca no Banco Central os últimos 36 meses de cada índice e grava.
async function atualizarIndicesBcb() {
  const itens = [];
  for (const [indice, serie] of Object.entries(SERIES_BCB)) {
    const resposta = await fetch(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.${serie}/dados/ultimos/36?formato=json`);
    if (!resposta.ok) throw new Error(`O Banco Central não respondeu (${indice}). Tente de novo em instantes.`);
    for (const { data, valor } of await resposta.json()) {
      const [, mes, ano] = data.split("/");
      itens.push({ indice, mes: `${ano}-${mes}-01`, variacao: Number(valor), fonte: "bcb" });
    }
  }
  return exigir(await supabase.rpc("salvar_indices", { p_itens: itens }));
}

export default function Reajustes() {
  const [parte, setParte] = useState("reajustar");
  return (
    <section className="vista">
      <div className="cabeca-vista">
        <div>
          <h2>Reajustes</h2>
          <p>Reajuste dos aluguéis pelo índice de cada contrato, com conferência antes de aplicar.</p>
        </div>
      </div>
      <Segmento rotulo="Partes dos reajustes" valor={parte} aoMudar={setParte} opcoes={PARTES.map(([id, rotulo]) => ({ id, rotulo }))} />
      {parte === "reajustar" && <Reajustar />}
      {parte === "indices" && <Indices />}
      {parte === "historico" && <Historico />}
    </section>
  );
}

function Reajustar() {
  const avisar = useAviso();
  const { recarregar } = useSessao();
  const [passo, setPasso] = useState(0);
  const [mes, setMes] = useState(mesDeHoje);
  const [forma, setForma] = useState("automatico");
  const [usarAnterior, setUsarAnterior] = useState(false);
  const [percentual, setPercentual] = useState("");
  const [previa, setPrevia] = useState(null);
  const [marcados, setMarcados] = useState(new Set());
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState(null);
  const [resultado, setResultado] = useState(null);

  const parametros = () => ({
    p_mes: `${mes}-01`, p_forma: forma, p_percentual: forma === "percentual" ? Number(String(percentual).replace(",", ".")) : null, p_usar_anterior: usarAnterior,
  });

  async function agir(acao) {
    setOcupado(true);
    setErro(null);
    try {
      await acao();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  const conferir = () => agir(async () => {
    if (forma === "percentual" && !String(percentual).trim()) throw new Error("Informe o percentual.");
    const lista = exigir(await supabase.rpc("reajustes_previa", parametros()));
    setPrevia(lista);
    setMarcados(new Set(lista.filter((l) => l.situacao !== "sem_indice").map((l) => l.contrato_id)));
    setResultado(null);
    setPasso(2);
  });

  const atualizar = () => agir(async () => {
    const n = await atualizarIndicesBcb();
    avisar(n ? `${n} meses de índices atualizados.` : "Os índices já estavam em dia.");
  });

  const reajustar = () => agir(async () => {
    const ids = [...marcados];
    if (!ids.length) throw new Error("Marque ao menos um contrato.");
    if (!window.confirm(`Reajustar ${ids.length} contrato(s)? O valor novo passa a valer a partir da data do reajuste de cada um.`)) return;
    const r = exigir(await supabase.rpc("aplicar_reajustes", { ...parametros(), p_contratos: ids }));
    setResultado(r);
    avisar(`${r.aplicados} reajustado(s)${r.negativos ? `, ${r.negativos} com índice negativo (ficaram iguais)` : ""}.`);
    setPrevia(exigir(await supabase.rpc("reajustes_previa", parametros())));
    setMarcados(new Set());
    recarregar();
  });

  const totais = useMemo(() => {
    const t = { apto: 0, negativo: 0, sem_indice: 0, antes: 0, depois: 0 };
    for (const l of previa ?? []) {
      t[l.situacao] += 1;
      if (marcados.has(l.contrato_id)) { t.antes += Number(l.valor_atual); t.depois += Number(l.valor_novo ?? l.valor_atual); }
    }
    return t;
  }, [previa, marcados]);

  const marcar = (id) => setMarcados((m) => { const n = new Set(m); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const rodape = (
    <div className="atalhos" style={{ justifyContent: "flex-end" }}>
      {passo > 0 && <button type="button" className="botao secundario" disabled={ocupado} onClick={() => setPasso(passo - 1)}>Voltar</button>}
      {passo === 0 && <button type="button" className="botao" onClick={() => setPasso(1)}>Avançar</button>}
      {passo === 1 && <button type="button" className="botao secundario" disabled={ocupado} onClick={atualizar}>Atualizar índices</button>}
      {passo === 1 && <button type="button" className="botao" disabled={ocupado} onClick={conferir}>{ocupado ? "Calculando…" : "Avançar"}</button>}
      {passo === 2 && previa?.length > 0 && <button type="button" className="botao" disabled={ocupado || !marcados.size} onClick={reajustar}>Reajustar {marcados.size} contrato(s)</button>}
    </div>
  );

  return (
    <div className="painel formulario">
      <Etapas passos={["Selecionar", "Forma de cálculo", "Conferir e reajustar"]} atual={passo} aoIr={setPasso} rodape={rodape}>
        {passo === 0 && (
          <>
            <p className="mudo pequeno" style={{ margin: 0 }}>O sistema acha sozinho os contratos ativos com reajuste até o fim do mês escolhido (os atrasados entram também).</p>
            <label className="campo" style={{ maxWidth: 240 }}>Mês / ano
              <input type="month" required value={mes} onChange={(e) => setMes(e.target.value)} />
            </label>
          </>
        )}
        {passo === 1 && (
          <div className="formulario">
            <label className="linha-marcar"><input type="radio" name="forma" checked={forma === "automatico"} onChange={() => setForma("automatico")} /> <b>Automático:</b> pelo índice de cada contrato (acumulado de 12 meses até o mês do reajuste).</label>
            <label className="linha-marcar" style={{ marginLeft: 26 }}>
              <input type="checkbox" checked={usarAnterior} disabled={forma !== "automatico"} onChange={(e) => setUsarAnterior(e.target.checked)} />
              Se o índice do mês ainda não saiu, usar o do mês anterior
            </label>
            <label className="linha-marcar"><input type="radio" name="forma" checked={forma === "percentual"} onChange={() => setForma("percentual")} /> <b>Percentual informado:</b> o mesmo percentual para todos os selecionados.</label>
            {forma === "percentual" && (
              <label className="campo" style={{ maxWidth: 200, marginLeft: 26 }}>Aplicar o percentual de (%)
                <input inputMode="decimal" value={percentual} onChange={(e) => setPercentual(e.target.value)} placeholder="Ex.: 4,5" />
              </label>
            )}
            <p className="mudo pequeno" style={{ margin: 0 }}>Antes de avançar, clique em <b>Atualizar índices</b> para buscar os números mais recentes no Banco Central. Índice negativo não diminui o aluguel: ele fica igual.</p>
          </div>
        )}
        {passo === 2 && previa && (
          previa.length === 0 ? <p className="mudo" style={{ margin: 0 }}>Nenhum contrato com reajuste até {mes.split("-").reverse().join("/")}.</p> : (
            <>
              <div className="indicadores-locacao">
                <div className="indicador destaque"><span className="rotulo">Para reajustar</span><b><Contador valor={totais.apto} /></b></div>
                <div className="indicador"><span className="rotulo">Índice negativo</span><b><Contador valor={totais.negativo} /></b></div>
                <div className="indicador"><span className="rotulo">Sem índice do mês</span><b><Contador valor={totais.sem_indice} /></b></div>
                <div className="indicador"><span className="rotulo">Aluguéis marcados</span><b className="pequeno">{reais(totais.antes)} → {reais(totais.depois)}</b></div>
              </div>
              {totais.sem_indice > 0 && <p className="aviso-locacao">{totais.sem_indice} contrato(s) sem o índice do mês. Atualize os índices, marque "usar o do mês anterior" ou informe um percentual.</p>}
              <div className="tabela-caixa">
                <table className="tabela-reajustes tabela-cartoes">
                  <thead><tr><th aria-label="Marcar" /><th>Contrato</th><th>Locador</th><th>Locatário</th><th>Reajuste em</th><th>Índice</th><th>%</th><th>Valor</th><th>Valor reajustado</th><th>Situação</th></tr></thead>
                  <tbody>
                    {previa.map((l) => {
                      const [nome, cor] = SITUACOES[l.situacao];
                      return (
                        <tr key={l.contrato_id} className={`reajuste-${l.situacao}`}>
                          <td data-rotulo="Marcar"><input type="checkbox" aria-label={`Marcar contrato ${l.numero}`} disabled={l.situacao === "sem_indice"} checked={marcados.has(l.contrato_id)} onChange={() => marcar(l.contrato_id)} /></td>
                          <td data-rotulo="Contrato"><a href={`#contratos/${l.contrato_id}`}>{l.numero}</a></td>
                          <td data-rotulo="Locador">{l.locadores ?? "—"}</td>
                          <td data-rotulo="Locatário">{l.locatarios ?? "—"}</td>
                          <td data-rotulo="Reajuste em">{dataCurta(l.data_reajuste)}</td>
                          <td data-rotulo="Índice">{l.indice}{l.mes_indice ? ` · até ${mesAno(l.mes_indice)}` : ""}</td>
                          <td data-rotulo="%">{pct(l.percentual)}</td>
                          <td data-rotulo="Valor">{reais(l.valor_atual)}</td>
                          <td data-rotulo="Valor reajustado"><b>{l.valor_novo == null ? "—" : reais(l.valor_novo)}</b></td>
                          <td data-rotulo="Situação"><span className={`etiqueta ${cor}`}>{nome}</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {resultado && <p className="etiqueta pronto" style={{ alignSelf: "flex-start", margin: 0 }}>Feito: {resultado.aplicados} reajustado(s), {resultado.negativos} negativo(s) sem mudança.</p>}
            </>
          )
        )}
        <Erro mensagem={erro} />
      </Etapas>
    </div>
  );
}

function Indices() {
  const avisar = useAviso();
  const { versao, recarregar } = useSessao();
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState(null);
  const [manual, setManual] = useState({ indice: "IVAR", mes: mesDeHoje(), variacao: "" });
  const { dados, erro: erroAoCarregar } = useCarregar(async () =>
    exigir(await supabase.from("indices_economicos").select("indice, mes, variacao, fonte, atualizado_em").order("mes", { ascending: false }).limit(600)), [versao]);

  // Tabela: últimos 13 meses × índices, com o acumulado de 12 meses.
  const tabela = useMemo(() => {
    if (!dados) return null;
    const mapa = new Map(dados.map((d) => [`${d.indice}|${d.mes}`, Number(d.variacao)]));
    const meses = [...new Set(dados.map((d) => d.mes))].sort().reverse().slice(0, 13);
    const acumulado = (indice, mes) => {
      let fator = 1;
      const [a, m] = mes.split("-").map(Number);
      for (let i = 0; i < 12; i++) {
        const d = new Date(Date.UTC(a, m - 1 - i, 1)).toISOString().slice(0, 10);
        const v = mapa.get(`${indice}|${d}`);
        if (v == null) return null;
        fator *= 1 + v / 100;
      }
      return (fator - 1) * 100;
    };
    return { meses, mapa, acumulado, ultima: dados.reduce((x, d) => (d.atualizado_em > x ? d.atualizado_em : x), "") };
  }, [dados]);

  async function agir(acao) {
    setOcupado(true);
    setErro(null);
    try {
      await acao();
      recarregar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  const atualizar = () => agir(async () => {
    const n = await atualizarIndicesBcb();
    avisar(n ? `${n} meses de índices atualizados.` : "Os índices já estavam em dia.");
  });
  const gravarManual = (e) => {
    e.preventDefault();
    agir(async () => {
      exigir(await supabase.rpc("salvar_indices", { p_itens: [{ indice: manual.indice, mes: `${manual.mes}-01`, variacao: Number(String(manual.variacao).replace(",", ".")), fonte: "manual" }] }));
      avisar(`${manual.indice} de ${manual.mes.split("-").reverse().join("/")} gravado.`);
      setManual((m) => ({ ...m, variacao: "" }));
    });
  };

  return (
    <div className="painel formulario">
      <div className="cabeca-vista" style={{ margin: 0 }}>
        <div>
          <h3 style={{ margin: 0 }}>Índices econômicos</h3>
          <p className="mudo pequeno" style={{ margin: 0 }}>Variação de cada mês (%). IGP-M, IPCA, INPC e IGP-DI vêm do Banco Central; o IVAR é digitado.{tabela?.ultima ? ` Última atualização: ${dataHora(tabela.ultima)}.` : ""}</p>
        </div>
        <button type="button" className="botao" disabled={ocupado} onClick={atualizar}>{ocupado ? "Atualizando…" : "Atualizar índices"}</button>
      </div>
      <Erro mensagem={erro ?? erroAoCarregar} />
      {!tabela ? <Carregando /> : tabela.meses.length === 0 ? <p className="mudo" style={{ margin: 0 }}>Nenhum índice ainda. Clique em <b>Atualizar índices</b>.</p> : (
        <div className="tabela-caixa">
          <table className="tabela-indices">
            <thead>
              <tr><th>Mês</th>{INDICES.map((i) => <th key={i} colSpan={2}>{i}</th>)}</tr>
              <tr><th />{INDICES.map((i) => [<th key={`${i}m`} className="mudo pequeno">no mês</th>, <th key={`${i}a`} className="mudo pequeno">12 meses</th>])}</tr>
            </thead>
            <tbody>
              {tabela.meses.map((m) => (
                <tr key={m}>
                  <td><b>{mesAno(m)}</b></td>
                  {INDICES.map((i) => [
                    <td key={`${i}m`}>{pct(tabela.mapa.get(`${i}|${m}`))}</td>,
                    <td key={`${i}a`} className={tabela.acumulado(i, m) < 0 ? "texto-alerta" : ""}>{pct(tabela.acumulado(i, m))}</td>,
                  ])}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <form className="grade-campos" onSubmit={gravarManual}>
        <label className="campo">Índice
          <select value={manual.indice} onChange={(e) => setManual((m) => ({ ...m, indice: e.target.value }))}>{INDICES.map((i) => <option key={i}>{i}</option>)}</select>
        </label>
        <label className="campo">Mês<input type="month" required value={manual.mes} onChange={(e) => setManual((m) => ({ ...m, mes: e.target.value }))} /></label>
        <label className="campo">Variação no mês (%)<input inputMode="decimal" required value={manual.variacao} onChange={(e) => setManual((m) => ({ ...m, variacao: e.target.value }))} placeholder="Ex.: 0,45" /></label>
        <button type="submit" className="botao secundario" disabled={ocupado} style={{ alignSelf: "flex-end" }}>Gravar índice</button>
      </form>
    </div>
  );
}

function Historico() {
  const { versao } = useSessao();
  const { dados, erro } = useCarregar(async () =>
    exigir(await supabase.from("contrato_reajustes").select("id, contrato_id, data_reajuste, forma, indice, mes_indice, percentual, negativo, valor_anterior, valor_novo, criado_em, contratos(numero)").order("criado_em", { ascending: false }).limit(300)), [versao]);
  if (erro) return <Erro mensagem={erro} />;
  if (!dados) return <Carregando />;
  return (
    <div className="painel formulario">
      <h3 style={{ margin: 0 }}>Reajustes aplicados</h3>
      {dados.length === 0 ? <p className="mudo" style={{ margin: 0 }}>Nenhum reajuste aplicado pelo sistema ainda.</p> : (
        <div className="tabela-caixa">
          <table className="tabela-cartoes">
            <thead><tr><th>Aplicado em</th><th>Contrato</th><th>Reajuste em</th><th>Índice</th><th>%</th><th>De</th><th>Para</th></tr></thead>
            <tbody>
              {dados.map((r) => (
                <tr key={r.id}>
                  <td data-rotulo="Aplicado em">{dataHora(r.criado_em)}</td>
                  <td data-rotulo="Contrato"><a href={`#contratos/${r.contrato_id}`}>{r.contratos?.numero ?? "—"}</a></td>
                  <td data-rotulo="Reajuste em">{dataCurta(r.data_reajuste)}</td>
                  <td data-rotulo="Índice">{r.indice ?? "—"}{r.mes_indice ? ` · até ${mesAno(r.mes_indice)}` : ""}</td>
                  <td data-rotulo="%">{pct(r.percentual)}{r.negativo ? " (negativo, sem mudança)" : ""}</td>
                  <td data-rotulo="De">{reais(r.valor_anterior)}</td>
                  <td data-rotulo="Para"><b>{reais(r.valor_novo)}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
