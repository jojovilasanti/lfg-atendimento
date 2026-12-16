// Etapa 11 da Locação: rescisões (assistente em 4 passos, como no Unilocweb).
// * Multa rescisória = aluguel × nº de aluguéis da multa ÷ prazo × meses que
//   faltam (dias exatos). Aluguel do período da saída proporcional aos dias.
// * Executar: o último período termina na saída, os seguintes saem, os itens
//   viram lançamentos (entram na cobrança final e no repasse), lançamentos que
//   vencem depois são cancelados e o contrato fica rescindido.
import { useEffect, useMemo, useState } from "react";
import Segmento from "../base/Segmento.jsx";
import Etapas from "../base/Etapas.jsx";
import { useAviso } from "../base/Avisos.jsx";
import { Carregando, dataHora, Erro, hojeIso, useCarregar } from "../comum.jsx";
import { useSessao } from "../sessao.jsx";
import { exigir, mensagemDeErro, supabase } from "../supabase.js";
import { reais } from "../locacao.js";

const LADOS = { locatario: "Locatário", locador: "Locador", imobiliaria: "Imobiliária", terceiro: "Terceiro" };
const FILTROS = [["aberta", "Em aberto"], ["executada", "Executadas"], ["cancelada", "Canceladas"], ["todas", "Todas"]];
const dataCurta = (d) => (d ? d.split("-").reverse().join("/") : "—");
const parametro = (chave) => new URLSearchParams(location.hash.split("?")[1] ?? "").get(chave);
const numeroBr = (texto) => Number(String(texto ?? "").replace(/\./g, "").replace(",", "."));
const paraCampo = (n) => (n == null || n === "" ? "" : Number(n).toFixed(2).replace(".", ","));

export default function Rescisoes({ aberto }) {
  if (aberto === "novo") return <AssistenteRescisao contratoInicial={parametro("contrato")} />;
  if (aberto) return <FichaRescisao id={aberto} />;
  return <ListaDeRescisoes />;
}

function ListaDeRescisoes() {
  const { versao } = useSessao();
  const [filtro, setFiltro] = useState("aberta");
  const { dados, erro } = useCarregar(async () => exigir(await supabase.from("rescisoes")
    .select("id, numero, contrato_id, situacao, data_rescisao, data_saida, data_vistoria, motivo, total_locatario, total_locador, executada_em, contratos(numero, contrato_partes(papel, ordem, pessoas!contrato_partes_pessoa_id_fkey(nome)))")
    .order("criado_em", { ascending: false }).limit(1000)), [versao]);
  const contas = useMemo(() => {
    const c = { aberta: 0, executada: 0, cancelada: 0, todas: dados?.length ?? 0 };
    for (const r of dados ?? []) c[r.situacao] += 1;
    return c;
  }, [dados]);
  const lista = (dados ?? []).filter((r) => filtro === "todas" || r.situacao === filtro);
  const locatario = (r) => (r.contratos?.contrato_partes ?? []).filter((p) => p.papel === "locatario").map((p) => p.pessoas?.nome).join(", ");
  return (
    <section className="vista">
      <div className="cabeca-vista">
        <div>
          <h2>Rescisões</h2>
          <p>Saída do locatário: aluguel proporcional, multa rescisória pelo tempo que falta, caução e outros acertos.</p>
        </div>
        <a className="botao" href="#rescisoes/novo">Nova rescisão</a>
      </div>
      <Segmento rotulo="Filtrar rescisões" valor={filtro} aoMudar={setFiltro} opcoes={FILTROS.map(([id, rotulo]) => ({ id, rotulo, conta: contas[id] }))} />
      <Erro mensagem={erro} />
      {!dados ? <Carregando /> : lista.length === 0 ? <p className="mudo">Nenhuma rescisão neste filtro.</p> : (
        <div className="tabela-caixa">
          <table className="tabela-repasses tabela-cartoes">
            <thead><tr><th>Nº</th><th>Contrato</th><th>Locatário</th><th>Rescisão</th><th>Saída</th><th>Vistoria</th><th className="valor">Locatário deve</th><th>Situação</th></tr></thead>
            <tbody>
              {lista.map((r, i) => {
                const [rotulo, cor] = r.situacao === "executada" ? ["Executada", "pronto"] : r.situacao === "cancelada" ? ["Cancelada", "critico"] : ["Em aberto", "alerta"];
                return (
                  <tr key={r.id} className="entra-lista clicavel" style={{ animationDelay: `${Math.min(i, 15) * 25}ms` }} onClick={(e) => { if (!e.target.closest("a")) location.hash = `#rescisoes/${r.id}`; }}>
                    <td data-rotulo="Nº"><a href={`#rescisoes/${r.id}`}>{r.numero}</a></td>
                    <td data-rotulo="Contrato"><a href={`#contratos/${r.contrato_id}`}>{r.contratos?.numero}</a></td>
                    <td data-rotulo="Locatário">{locatario(r) || "—"}</td>
                    <td data-rotulo="Rescisão">{dataCurta(r.data_rescisao)}</td>
                    <td data-rotulo="Saída">{dataCurta(r.data_saida)}</td>
                    <td data-rotulo="Vistoria">{dataCurta(r.data_vistoria)}</td>
                    <td data-rotulo="Locatário deve" className="valor"><b>{reais(r.total_locatario)}</b></td>
                    <td data-rotulo="Situação"><span className={`etiqueta ${cor}`}>{rotulo}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function AssistenteRescisao({ contratoInicial, rescisao }) {
  const avisar = useAviso();
  const { recarregar } = useSessao();
  const [passo, setPasso] = useState(rescisao ? 1 : contratoInicial ? 1 : 0);
  const [contratoId, setContratoId] = useState(rescisao?.contrato_id ?? contratoInicial ?? null);
  const [busca, setBusca] = useState("");
  const [detalhes, setDetalhes] = useState({
    data_rescisao: rescisao?.data_rescisao ?? hojeIso(), data_saida: rescisao?.data_saida ?? hojeIso(), data_vistoria: rescisao?.data_vistoria ?? "",
    motivo: rescisao?.motivo ?? "", chaves_entregues: rescisao?.chaves_entregues ?? false, controle_entregue: rescisao?.controle_entregue ?? false,
    isentar_multa: rescisao?.isentar_multa ?? false, observacoes: rescisao?.observacoes ?? "",
  });
  const [calculo, setCalculo] = useState(null);
  const [itens, setItens] = useState(null);
  const [erro, setErro] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  const { dados: contratos } = useCarregar(async () => exigir(await supabase.from("contratos")
    .select("id, numero, valor_atual, inicio, termino, prazo_meses, garantia_tipo, multa_rescisoria_alugueis, contrato_partes(papel, ordem, pessoas!contrato_partes_pessoa_id_fkey(nome)), imoveis_locacao(imoveis(referencia, endereco, numero, bairro))")
    .eq("situacao", "ativo").order("numero")), []);
  const nomes = (c, papel) => (c?.contrato_partes ?? []).filter((p) => p.papel === papel).sort((a, b) => a.ordem - b.ordem).map((p) => p.pessoas?.nome).join(", ");
  const contrato = contratos?.find((c) => c.id === contratoId);
  const encontrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const todos = contratos ?? [];
    const lista = termo ? todos.filter((c) => [String(c.numero), nomes(c, "locatario"), nomes(c, "locador"), c.imoveis_locacao?.imoveis?.referencia ?? ""].some((x) => x.toLowerCase().includes(termo))) : todos;
    return [...lista.filter((c) => c.id === contratoId), ...lista.filter((c) => c.id !== contratoId)].slice(0, 30);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contratos, busca, contratoId]);

  // Itens já salvos (ao alterar uma rescisão em aberto).
  useEffect(() => {
    if (!rescisao) return;
    (async () => {
      const r = await supabase.from("rescisao_itens").select("tipo, conta_codigo, descricao, debito, credito, valor, vencimento, observacoes").eq("rescisao_id", rescisao.id).order("ordem");
      if (!r.error) setItens(r.data.map((x) => ({ ...x, valor: paraCampo(x.valor) })));
    })();
  }, [rescisao]);

  async function calcular() {
    setOcupado(true);
    setErro(null);
    try {
      const c = exigir(await supabase.rpc("calcular_rescisao", { p_contrato: contratoId, p_data_saida: detalhes.data_saida, p_isentar_multa: detalhes.isentar_multa }));
      setCalculo(c);
      // Recalcula os itens automáticos e mantém os que a equipe acrescentou.
      setItens((atuais) => [
        ...c.itens.map((x) => ({ ...x, valor: paraCampo(x.valor), observacoes: "" })),
        ...(atuais ?? []).filter((x) => !["multa_rescisoria", "devolucao_proporcional", "caucao"].includes(x.tipo)),
      ]);
      setPasso(2);
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  const mudarItem = (i, k) => (e) => setItens((l) => l.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)));
  const tirarItem = (i) => setItens((l) => l.filter((_, j) => j !== i));
  const novoItem = (tipo) => setItens((l) => [...(l ?? []), {
    tipo, conta_codigo: tipo === "vistoria" ? "3.1.20" : tipo === "pintura" ? "3.1.9" : "3.1.25",
    descricao: tipo === "vistoria" ? "DANOS APONTADOS NA VISTORIA" : tipo === "pintura" ? "PINTURA DO IMÓVEL (cláusula de pintura)" : "",
    debito: "locatario", credito: tipo === "manual" ? "locador" : "terceiro", valor: "", vencimento: calculo?.vencimento_final ?? "", observacoes: "",
  }]);

  const totais = useMemo(() => {
    let locatario = 0;
    let locador = 0;
    for (const x of itens ?? []) {
      const v = numeroBr(x.valor) || 0;
      if (x.debito === "locatario") locatario += v; if (x.credito === "locatario") locatario -= v;
      if (x.credito === "locador") locador += v; if (x.debito === "locador") locador -= v;
    }
    const proporcional = calculo && calculo.cobranca_do_periodo?.situacao !== "paga" ? Number(calculo.aluguel_proporcional) : 0;
    return { locatario: locatario + proporcional, locador, proporcional };
  }, [itens, calculo]);

  async function salvar(executar) {
    if (executar && !window.confirm(`Executar a rescisão do contrato ${contrato?.numero}? O contrato fica rescindido, os períodos depois da saída saem e os lançamentos futuros são cancelados. Isso não se desfaz pela tela.`)) return;
    setOcupado(true);
    setErro(null);
    try {
      const id = exigir(await supabase.rpc("salvar_rescisao", {
        p_id: rescisao?.id ?? null,
        p: { ...detalhes, contrato_id: contratoId, itens: (itens ?? []).map((x) => ({ ...x, valor: numeroBr(x.valor) })) },
      }));
      if (executar) {
        const r = exigir(await supabase.rpc("executar_rescisao", { p_id: id }));
        avisar(`Rescisão executada: ${r.lancamentos_criados} lançamento(s) criado(s), ${r.lancamentos_cancelados} cancelado(s), ${r.cobrancas_canceladas} cobrança(s) cancelada(s).`);
      } else {
        avisar("Rescisão salva em aberto.");
      }
      recarregar();
      location.hash = `#rescisoes/${id}`;
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  const rodape = (
    <div className="atalhos" style={{ justifyContent: "flex-end" }}>
      {passo > 0 && <button type="button" className="botao secundario" disabled={ocupado} onClick={() => setPasso(passo - 1)}>Voltar</button>}
      {passo === 0 && <button type="button" className="botao" disabled={!contrato} onClick={() => setPasso(1)}>Avançar</button>}
      {passo === 1 && <button type="button" className="botao" disabled={ocupado || !detalhes.data_saida} onClick={calcular}>{ocupado ? "Calculando…" : "Calcular"}</button>}
      {passo === 2 && <button type="button" className="botao" onClick={() => setPasso(3)}>Conferir</button>}
      {passo === 3 && <button type="button" className="botao secundario" disabled={ocupado} onClick={() => salvar(false)}>Salvar em aberto</button>}
      {passo === 3 && <button type="button" className="botao" disabled={ocupado} onClick={() => salvar(true)}>Executar rescisão</button>}
    </div>
  );

  return (
    <section className="vista">
      <a className="voltar" href="#rescisoes">← Rescisões</a>
      <div className="cabeca-vista"><div><h2>{rescisao ? `Rescisão nº ${rescisao.numero}` : "Nova rescisão"}</h2><p>{contrato ? `Contrato nº ${contrato.numero} · ${nomes(contrato, "locatario") || "—"}` : "Escolha o contrato."}</p></div></div>
      <div className="painel formulario">
        <Etapas passos={["Contrato", "Detalhes", "Lançamentos", "Conferir"]} atual={passo} aoIr={setPasso} rodape={rodape}>
          {passo === 0 && (
            !contratos ? <Carregando /> : (
              <>
                <input type="search" aria-label="Buscar contrato" placeholder="Número, locatário, locador ou referência" value={busca} onChange={(e) => setBusca(e.target.value)} autoFocus />
                <ul className="lista lista-escolha">
                  {encontrados.map((c) => (
                    <li key={c.id}>
                      <label className={`opcao-escolha${contratoId === c.id ? " escolhida" : ""}`}>
                        <input type="radio" name="contrato" checked={contratoId === c.id} onChange={() => setContratoId(c.id)} />
                        <span><b>{c.numero}</b> · {nomes(c, "locatario") || "—"}<span className="mudo pequeno">{c.imoveis_locacao?.imoveis?.referencia ?? ""} · {reais(c.valor_atual)} · termina em {dataCurta(c.termino)}</span></span>
                      </label>
                    </li>
                  ))}
                </ul>
              </>
            )
          )}
          {passo === 1 && (
            <>
              {contrato && <p className="mudo pequeno" style={{ margin: 0 }}>Aluguel {reais(contrato.valor_atual)} · início {dataCurta(contrato.inicio)} · término {dataCurta(contrato.termino)} · prazo {contrato.prazo_meses} meses · multa de {contrato.multa_rescisoria_alugueis} aluguéis proporcional · garantia: {contrato.garantia_tipo}</p>}
              <div className="grade-campos">
                <label className="campo">Data da rescisão (aviso)<input type="date" value={detalhes.data_rescisao} onChange={(e) => setDetalhes((d) => ({ ...d, data_rescisao: e.target.value }))} /></label>
                <label className="campo">Data de saída (entrega das chaves)<input type="date" required value={detalhes.data_saida} onChange={(e) => setDetalhes((d) => ({ ...d, data_saida: e.target.value }))} /></label>
                <label className="campo">Data da vistoria<input type="date" value={detalhes.data_vistoria} onChange={(e) => setDetalhes((d) => ({ ...d, data_vistoria: e.target.value }))} /></label>
              </div>
              <label className="campo">Motivo<input value={detalhes.motivo} onChange={(e) => setDetalhes((d) => ({ ...d, motivo: e.target.value }))} placeholder="Ex.: mudança de cidade" /></label>
              <label className="linha-marcar"><input type="checkbox" checked={detalhes.chaves_entregues} onChange={(e) => setDetalhes((d) => ({ ...d, chaves_entregues: e.target.checked }))} /> Chaves entregues</label>
              <label className="linha-marcar"><input type="checkbox" checked={detalhes.controle_entregue} onChange={(e) => setDetalhes((d) => ({ ...d, controle_entregue: e.target.checked }))} /> Controle remoto entregue</label>
              <label className="linha-marcar"><input type="checkbox" checked={detalhes.isentar_multa} onChange={(e) => setDetalhes((d) => ({ ...d, isentar_multa: e.target.checked }))} /> Isentar a multa rescisória (acordo, fim do prazo, transferência…)</label>
            </>
          )}
          {passo === 2 && calculo && (
            <>
              <div className="indicadores indicadores-locacao">
                <div className="indicador"><span className="rotulo">Aluguel proporcional</span><b className="pequeno">{reais(calculo.aluguel_proporcional)}</b><span className="mudo pequeno">{calculo.dias_usados} de {calculo.dias_do_mes} dias · período {dataCurta(calculo.periodo.inicio)} a {dataCurta(calculo.periodo.fim)}</span></div>
                <div className="indicador"><span className="rotulo">Meses que faltam</span><b className="pequeno">{String(calculo.meses_restantes).replace(".", ",")}</b><span className="mudo pequeno">até {dataCurta(calculo.termino)}</span></div>
                <div className="indicador destaque"><span className="rotulo">Multa rescisória</span><b className="pequeno">{reais(calculo.multa)}</b><span className="mudo pequeno">{detalhes.isentar_multa ? "isentada" : `${calculo.multa_alugueis} aluguéis ÷ ${calculo.prazo_meses} × meses que faltam`}</span></div>
                <div className="indicador"><span className="rotulo">Cobrança final vence</span><b className="pequeno">{dataCurta(calculo.vencimento_final)}</b></div>
              </div>
              {calculo.cobranca_do_periodo?.situacao === "paga" && <p className="aviso-locacao">O período da saída já foi cobrado e pago: a parte não usada volta ao locatário como crédito.</p>}
              <div className="tabela-caixa">
                <table className="tabela-cartoes tabela-itens-rescisao">
                  <thead><tr><th>Descrição</th><th>Débito</th><th>Crédito</th><th>Vence</th><th className="valor">Valor (R$)</th><th aria-label="Tirar" /></tr></thead>
                  <tbody>
                    {(itens ?? []).map((x, i) => (
                      <tr key={i}>
                        <td data-rotulo="Descrição"><input aria-label="Descrição" value={x.descricao} onChange={mudarItem(i, "descricao")} /></td>
                        <td data-rotulo="Débito"><select aria-label="Débito" value={x.debito} onChange={mudarItem(i, "debito")}>{["locatario", "locador", "imobiliaria"].map((k) => <option key={k} value={k}>{LADOS[k]}</option>)}</select></td>
                        <td data-rotulo="Crédito"><select aria-label="Crédito" value={x.credito} onChange={mudarItem(i, "credito")}>{["locador", "locatario", "imobiliaria", "terceiro"].map((k) => <option key={k} value={k}>{LADOS[k]}</option>)}</select></td>
                        <td data-rotulo="Vence"><input type="date" aria-label="Vencimento" value={x.vencimento ?? ""} onChange={mudarItem(i, "vencimento")} /></td>
                        <td data-rotulo="Valor" className="valor"><input inputMode="decimal" aria-label="Valor" value={x.valor} onChange={mudarItem(i, "valor")} style={{ maxWidth: 120, textAlign: "right" }} /></td>
                        <td data-rotulo="Tirar"><button type="button" className="link-botao pequeno" onClick={() => tirarItem(i)}>Tirar</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="atalhos">
                <button type="button" className="botao secundario pequeno" onClick={() => novoItem("vistoria")}>+ Danos da vistoria</button>
                <button type="button" className="botao secundario pequeno" onClick={() => novoItem("pintura")}>+ Pintura</button>
                <button type="button" className="botao secundario pequeno" onClick={() => novoItem("manual")}>+ Outro lançamento</button>
              </div>
              <p className="mudo pequeno" style={{ margin: 0 }}>Cada item vira um lançamento do contrato e entra na cobrança final (e no repasse do locador). O aluguel proporcional já entra pelo último período, não precisa de item.</p>
            </>
          )}
          {passo === 3 && calculo && (
            <>
              <div className="indicadores indicadores-locacao">
                <div className="indicador destaque"><span className="rotulo">Locatário deve (acerto)</span><b className="pequeno">{reais(totais.locatario)}</b><span className="mudo pequeno">inclui o aluguel proporcional {reais(totais.proporcional)}</span></div>
                <div className="indicador"><span className="rotulo">Itens para o locador</span><b className="pequeno">{reais(totais.locador)}</b></div>
                <div className="indicador"><span className="rotulo">Lançamentos futuros cancelados</span><b className="pequeno">{calculo.lancamentos_cancelados.length}</b></div>
                <div className="indicador"><span className="rotulo">Cobranças canceladas</span><b className="pequeno">{calculo.cobrancas_abertas.filter((k) => k.cancela).length}</b></div>
              </div>
              <ul className="lista">
                <li className="pequeno">Saída em <b>{dataCurta(detalhes.data_saida)}</b>; o último período fica de {dataCurta(calculo.periodo.inicio)} a {dataCurta(detalhes.data_saida < calculo.periodo.fim ? detalhes.data_saida : calculo.periodo.fim)}, cobrado em {dataCurta(calculo.vencimento_final)}.</li>
                {(itens ?? []).filter((x) => numeroBr(x.valor) > 0).map((x, i) => <li key={i} className="pequeno">{x.descricao}: {reais(numeroBr(x.valor))} ({LADOS[x.debito]} → {LADOS[x.credito]})</li>)}
                {calculo.lancamentos_cancelados.length > 0 && <li className="pequeno">Cancelados (vencem depois): {calculo.lancamentos_cancelados.slice(0, 6).map((l) => `${l.descricao} ${reais(l.valor)}`).join("; ")}{calculo.lancamentos_cancelados.length > 6 ? `… e mais ${calculo.lancamentos_cancelados.length - 6}` : ""}</li>}
                <li className="pequeno">O contrato fica <b>rescindido</b>. Imóvel do Univen volta ao site pela sincronização; imóvel cadastrado aqui fica inativo até a equipe publicar.</li>
              </ul>
              <label className="campo">Observações<textarea rows={2} value={detalhes.observacoes} onChange={(e) => setDetalhes((d) => ({ ...d, observacoes: e.target.value }))} /></label>
            </>
          )}
          <Erro mensagem={erro} />
        </Etapas>
      </div>
    </section>
  );
}

function FichaRescisao({ id }) {
  const avisar = useAviso();
  const { versao, recarregar } = useSessao();
  const [alterando, setAlterando] = useState(false);
  const [erro, setErro] = useState(null);
  const { dados, erro: erroAoCarregar } = useCarregar(async () => {
    const [rr, ri] = await Promise.all([
      supabase.from("rescisoes").select("*, contratos(numero, valor_atual, contrato_partes(papel, ordem, pessoas!contrato_partes_pessoa_id_fkey(nome)))").eq("id", id).maybeSingle(),
      supabase.from("rescisao_itens").select("id, ordem, tipo, conta_codigo, descricao, debito, credito, valor, vencimento, lancamento_id").eq("rescisao_id", id).order("ordem"),
    ]);
    const r = exigir(rr);
    if (!r) throw new Error("Rescisão não encontrada.");
    return { r, itens: exigir(ri) };
  }, [id, versao]);

  if (alterando && dados) return <AssistenteRescisao rescisao={dados.r} />;
  if (erroAoCarregar) return <section className="vista"><a className="voltar" href="#rescisoes">← Rescisões</a><Erro mensagem={erroAoCarregar} /></section>;
  if (!dados) return <section className="vista"><Carregando /></section>;
  const { r, itens } = dados;
  const c = r.calculo ?? {};
  const locatario = (r.contratos?.contrato_partes ?? []).filter((p) => p.papel === "locatario").map((p) => p.pessoas?.nome).join(", ");
  const [rotulo, cor] = r.situacao === "executada" ? ["Executada", "pronto"] : r.situacao === "cancelada" ? ["Cancelada", "critico"] : ["Em aberto", "alerta"];

  async function executar() {
    if (!window.confirm("Executar esta rescisão? O contrato fica rescindido e os lançamentos futuros são cancelados.")) return;
    setErro(null);
    try {
      const x = exigir(await supabase.rpc("executar_rescisao", { p_id: id }));
      avisar(`Rescisão executada: ${x.lancamentos_criados} lançamento(s) criado(s), ${x.lancamentos_cancelados} cancelado(s).`);
      recarregar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  }
  async function cancelar() {
    const motivo = window.prompt("Cancelar esta rescisão em aberto? Escreva o motivo:");
    if (motivo == null) return;
    setErro(null);
    try {
      exigir(await supabase.rpc("cancelar_rescisao", { p_id: id, p_motivo: motivo }));
      avisar("Rescisão cancelada.");
      recarregar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  }

  return (
    <section className="vista">
      <a className="voltar" href="#rescisoes">← Rescisões</a>
      <div className="cabeca-vista">
        <div>
          <h2>Rescisão nº {r.numero}</h2>
          <p><span className={`etiqueta ${cor}`}>{rotulo}</span> · contrato <a href={`#contratos/${r.contrato_id}`}>{r.contratos?.numero}</a> · {locatario}{r.executada_em ? ` · executada em ${dataHora(r.executada_em)}` : ""}</p>
        </div>
        <div className="acoes-contrato">
          {r.situacao === "aberta" && <button type="button" className="botao pequeno" onClick={executar}>Executar</button>}
          {r.situacao === "aberta" && <button type="button" className="botao secundario pequeno" onClick={() => setAlterando(true)}>Alterar</button>}
          <button type="button" className="botao secundario pequeno" onClick={() => window.print()}>Imprimir</button>
          {r.situacao === "executada" && <a className="botao secundario pequeno" href={`#cobrancas?contrato=${r.contrato_id}`}>Cobranças do contrato</a>}
          {r.situacao === "aberta" && <button type="button" className="botao secundario pequeno" onClick={cancelar}>Cancelar</button>}
        </div>
      </div>
      <Erro mensagem={erro} />
      <div className="boleto-simulado painel">
        <div className="boleto-topo"><b>LFG Imóveis · termo de rescisão (resumo)</b><span className="mudo pequeno">Contrato {r.contratos?.numero}</span></div>
        <div className="grade-campos">
          <div><span className="rotulo">Rescisão (aviso)</span><span>{dataCurta(r.data_rescisao)}</span></div>
          <div><span className="rotulo">Saída</span><b>{dataCurta(r.data_saida)}</b></div>
          <div><span className="rotulo">Vistoria</span><span>{dataCurta(r.data_vistoria)}</span></div>
          <div><span className="rotulo">Chaves / controle</span><span>{r.chaves_entregues ? "chaves entregues" : "chaves pendentes"} · {r.controle_entregue ? "controle entregue" : "controle pendente"}</span></div>
          <div><span className="rotulo">Motivo</span><span>{r.motivo ?? "—"}</span></div>
        </div>
        <table className="tabela-itens">
          <thead><tr><th>Descrição</th><th>Débito → crédito</th><th className="valor">Valor</th></tr></thead>
          <tbody>
            <tr><td>ALUGUEL PROPORCIONAL ({c.dias_usados} de {c.dias_do_mes} dias)</td><td>Locatário → Locador</td><td className="valor">{reais(c.aluguel_proporcional)}</td></tr>
            {itens.map((x) => <tr key={x.id}><td>{x.descricao}</td><td>{LADOS[x.debito]} → {LADOS[x.credito]}</td><td className="valor">{reais(x.valor)}</td></tr>)}
          </tbody>
          <tfoot><tr><td><b>Acerto do locatário</b></td><td /><td className="valor"><b>{reais(r.total_locatario)}</b></td></tr></tfoot>
        </table>
        {c.meses_restantes != null && <p className="mudo pequeno" style={{ margin: 0 }}>Multa: {r.isentar_multa ? "isentada" : `${c.multa_alugueis ?? 3} aluguéis ÷ ${c.prazo_meses} meses × ${String(c.meses_restantes).replace(".", ",")} meses que faltam = ${reais(c.multa)}`}.</p>}
        {r.observacoes && <p className="mudo pequeno" style={{ margin: 0, whiteSpace: "pre-line" }}>{r.observacoes}</p>}
        {r.situacao === "cancelada" && <p className="pequeno texto-alerta" style={{ margin: 0 }}>Cancelada: {r.motivo_cancelamento}</p>}
      </div>
    </section>
  );
}
