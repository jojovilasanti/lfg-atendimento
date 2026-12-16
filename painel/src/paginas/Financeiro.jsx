// Etapa 9 da Locação: financeiro.
// * Controle de caixa: extrato com saldo corrido, crédito (C) e débito (D),
//   conferência em lote, movimento manual e transferência entre contas.
//   Baixa de cobrança e pagamento de conta entram sozinhos (e só saem estornando).
// * Contas a pagar: IPTU, condomínio, seguros e consumo que a imobiliária paga
//   (vêm dos lançamentos) e despesas avulsas. Pagar em lote gera o débito.
// * Contas bancárias: banco e caixa do escritório, com saldo inicial.
import { useMemo, useState } from "react";
import Segmento from "../base/Segmento.jsx";
import Contador from "../base/Contador.jsx";
import { useAviso } from "../base/Avisos.jsx";
import { Carregando, dataHora, Erro, hojeIso, useCarregar } from "../comum.jsx";
import { Janela } from "../crm.jsx";
import { useSessao } from "../sessao.jsx";
import { exigir, mensagemDeErro, supabase } from "../supabase.js";
import { reais } from "../locacao.js";

const PARTES = [["caixa", "Controle de caixa"], ["pagar", "Contas a pagar"], ["contas", "Contas bancárias"]];
const dataCurta = (d) => (d ? d.split("-").reverse().join("/") : "—");
const numeroBr = (texto) => Number(String(texto ?? "").replace(/\./g, "").replace(",", "."));
const fimDoMes = (mes) => { const [a, m] = mes.split("-").map(Number); return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10); };

export default function Financeiro() {
  const [parte, setParte] = useState("caixa");
  return (
    <section className="vista">
      <div className="cabeca-vista">
        <div>
          <h2>Financeiro</h2>
          <p>Caixa e banco da locação, contas a pagar e conferência. O que é recebido e pago no sistema entra aqui sozinho.</p>
        </div>
      </div>
      <Segmento rotulo="Partes do financeiro" valor={parte} aoMudar={setParte} opcoes={PARTES.map(([id, rotulo]) => ({ id, rotulo }))} />
      {parte === "caixa" && <ControleDeCaixa />}
      {parte === "pagar" && <ContasAPagar />}
      {parte === "contas" && <ContasBancarias />}
    </section>
  );
}

function useContasBancarias() {
  const { versao } = useSessao();
  return useCarregar(async () => {
    const [rc, rs] = await Promise.all([
      supabase.from("contas_bancarias").select("*").order("tipo").order("nome"),
      supabase.rpc("saldos_contas"),
    ]);
    const saldos = new Map(exigir(rs).map((s) => [s.conta_bancaria_id, s]));
    return exigir(rc).map((c) => ({ ...c, ...saldos.get(c.id) }));
  }, [versao]);
}

function ControleDeCaixa() {
  const avisar = useAviso();
  const { versao, recarregar } = useSessao();
  const { dados: contas } = useContasBancarias();
  const [conta, setConta] = useState("");
  const [mes, setMes] = useState(() => hojeIso().slice(0, 7));
  const [exibir, setExibir] = useState("ambos");
  const [busca, setBusca] = useState("");
  const [marcados, setMarcados] = useState(new Set());
  const [janela, setJanela] = useState(null); // "movimento" | "transferencia"
  const [erro, setErro] = useState(null);

  const { dados, erro: erroAoCarregar } = useCarregar(async () => {
    let consulta = supabase.from("movimentos_caixa")
      .select("id, conta_bancaria_id, data, natureza, valor, plano_codigo, descricao, origem, origem_id, contrato_id, agrupador, conferido, conferido_em, plano_contas(nome)")
      .order("data").order("criado_em").limit(5000);
    if (mes) consulta = consulta.gte("data", `${mes}-01`).lte("data", fimDoMes(mes));
    if (conta) consulta = consulta.eq("conta_bancaria_id", conta);
    const [rm, ra] = await Promise.all([
      consulta,
      // Saldo antes do mês (para o saldo corrido começar certo).
      mes ? supabase.from("movimentos_caixa").select("natureza, valor, conta_bancaria_id, data").lt("data", `${mes}-01`).limit(20000) : { data: [], error: null },
    ]);
    return { movimentos: exigir(rm), anteriores: exigir(ra) };
  }, [versao, mes, conta]);

  const nomeConta = useMemo(() => new Map((contas ?? []).map((c) => [c.id, c.nome])), [contas]);
  const linhas = useMemo(() => {
    if (!dados || !contas) return null;
    const escolhidas = contas.filter((c) => !conta || c.id === conta);
    let saldo = escolhidas.reduce((s, c) => s + Number(c.saldo_inicial), 0);
    const inicio = new Map(escolhidas.map((c) => [c.id, c.saldo_inicial_em]));
    for (const m of dados.anteriores) {
      if (!inicio.has(m.conta_bancaria_id) || m.data < inicio.get(m.conta_bancaria_id)) continue;
      saldo += m.natureza === "C" ? Number(m.valor) : -Number(m.valor);
    }
    const termo = busca.trim().toLowerCase();
    return dados.movimentos.map((m) => {
      if (m.data >= (inicio.get(m.conta_bancaria_id) ?? "")) saldo += m.natureza === "C" ? Number(m.valor) : -Number(m.valor);
      return { ...m, saldo };
    }).filter((m) => (exibir === "ambos" || (exibir === "C") === (m.natureza === "C"))
      && (!termo || [m.descricao, m.plano_codigo, m.plano_contas?.nome].some((x) => String(x ?? "").toLowerCase().includes(termo))));
  }, [dados, contas, conta, exibir, busca]);

  const totais = useMemo(() => {
    const t = { c: 0, d: 0, n: 0 };
    for (const m of linhas ?? []) { t.n += 1; if (m.natureza === "C") t.c += Number(m.valor); else t.d += Number(m.valor); }
    return t;
  }, [linhas]);
  const saldoGeral = (contas ?? []).filter((c) => !conta || c.id === conta).reduce((s, c) => s + Number(c.saldo ?? 0), 0);

  const marcar = (id) => setMarcados((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  async function conferir(valor) {
    setErro(null);
    try {
      const n = exigir(await supabase.rpc("conferir_movimentos", { p_ids: [...marcados], p_conferido: valor }));
      avisar(`${n} movimento(s) ${valor ? "conferido(s)" : "desconferido(s)"}.`);
      setMarcados(new Set());
      recarregar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  }
  async function excluir(m) {
    if (!window.confirm(`Excluir "${m.descricao}" (${reais(m.valor)})?${m.origem === "transferencia" ? " As duas pontas da transferência saem juntas." : ""}`)) return;
    setErro(null);
    try {
      exigir(await supabase.rpc("excluir_movimento", { p_id: m.id }));
      avisar("Movimento excluído.");
      recarregar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  }

  const linkOrigem = (m) => (m.origem === "cobranca" ? `#cobrancas/${m.origem_id}` : m.contrato_id ? `#contratos/${m.contrato_id}` : null);

  return (
    <>
      <div className="indicadores indicadores-locacao">
        {(contas ?? []).filter((c) => c.ativa).map((c) => (
          <button key={c.id} type="button" className={`indicador clicavel${conta === c.id ? " destaque" : ""}`} onClick={() => setConta(conta === c.id ? "" : c.id)}>
            <span className="rotulo">{c.nome}</span>
            <b className={`pequeno${Number(c.saldo) < 0 ? " texto-alerta" : ""}`}>{reais(c.saldo ?? c.saldo_inicial)}</b>
            {c.nao_conferidos > 0 && <span className="mudo pequeno">{c.nao_conferidos} a conferir</span>}
          </button>
        ))}
      </div>
      <div className="barra-filtros">
        <Segmento rotulo="Exibir" pequeno valor={exibir} aoMudar={setExibir} opcoes={[{ id: "ambos", rotulo: "Débito / crédito" }, { id: "D", rotulo: "Débito" }, { id: "C", rotulo: "Crédito" }]} />
        <div className="atalhos">
          <label className="campo campo-linha">Mês<input type="month" value={mes} onChange={(e) => setMes(e.target.value)} /></label>
          <select aria-label="Conta" value={conta} onChange={(e) => setConta(e.target.value)}>
            <option value="">Todas as contas</option>
            {(contas ?? []).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select>
          <input type="search" aria-label="Buscar" placeholder="Buscar descrição ou conta" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ maxWidth: 220 }} />
        </div>
      </div>
      <div className="barra-ferramentas">
        <div className="atalhos">
          <button type="button" className="botao pequeno" onClick={() => setJanela("movimento")}>+ Movimento</button>
          <button type="button" className="botao secundario pequeno" onClick={() => setJanela("transferencia")}>Transferir entre contas</button>
          <button type="button" className="botao secundario pequeno" onClick={() => window.print()}>Imprimir</button>
        </div>
        <div className="atalhos">
          <span className="mudo pequeno">{marcados.size ? `${marcados.size} marcado(s)` : "Marque para conferir"}</span>
          <button type="button" className="botao secundario pequeno" disabled={!marcados.size} onClick={() => conferir(true)}>✓ Conferir</button>
          <button type="button" className="botao secundario pequeno" disabled={!marcados.size} onClick={() => conferir(false)}>Desconferir</button>
        </div>
      </div>
      <Erro mensagem={erro ?? erroAoCarregar} />
      {!linhas ? <Carregando /> : linhas.length === 0 ? <p className="mudo">Nenhum movimento {mes ? `em ${mes.split("-").reverse().join("/")}` : ""}.</p> : (
        <div className="tabela-caixa">
          <table className="tabela-extrato tabela-cartoes">
            <thead><tr><th aria-label="Marcar" /><th title="Conferido">C</th><th>Data</th><th>Plano de contas</th><th>Descrição</th><th className="valor">Valor</th><th className="valor">Saldo</th><th aria-label="Ações" /></tr></thead>
            <tbody>
              {linhas.map((m, i) => (
                <tr key={m.id} className={`entra-lista${m.agrupador ? " agrupado" : ""}`} style={{ animationDelay: `${Math.min(i, 15) * 20}ms` }}>
                  <td data-rotulo="Marcar"><input type="checkbox" aria-label="Marcar movimento" checked={marcados.has(m.id)} onChange={() => marcar(m.id)} /></td>
                  <td data-rotulo="Conferido">{m.conferido ? <span className="selo-conferido" title={`Conferido em ${dataHora(m.conferido_em)}`}>C</span> : ""}</td>
                  <td data-rotulo="Data">{dataCurta(m.data)}</td>
                  <td data-rotulo="Plano de contas" className="mudo">{m.plano_codigo ? `${m.plano_codigo} · ${m.plano_contas?.nome ?? ""}` : "—"}</td>
                  <td data-rotulo="Descrição">{linkOrigem(m) ? <a href={linkOrigem(m)}>{m.descricao}</a> : m.descricao}{!conta && <span className="mudo pequeno">{nomeConta.get(m.conta_bancaria_id)}</span>}</td>
                  <td data-rotulo="Valor" className="valor"><span className={`selo-natureza ${m.natureza === "C" ? "credito" : "debito"}`}>{m.natureza}</span> {reais(m.valor)}</td>
                  <td data-rotulo="Saldo" className={`valor${m.saldo < 0 ? " texto-alerta" : ""}`}>{reais(m.saldo)}</td>
                  <td data-rotulo="Ações">{(m.origem === "manual" || m.origem === "transferencia") && <button type="button" className="link-botao pequeno" onClick={() => excluir(m)}>Excluir</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {linhas && (
        <div className="indicadores indicadores-locacao">
          <div className="indicador destaque"><span className="rotulo">Saldo {conta ? "da conta" : "de todas"}</span><b className="pequeno">{reais(saldoGeral)}</b></div>
          <div className="indicador"><span className="rotulo">Lançamentos</span><b><Contador valor={totais.n} /></b></div>
          <div className="indicador"><span className="rotulo">Total de débitos</span><b className="pequeno texto-alerta">{reais(totais.d)}</b></div>
          <div className="indicador"><span className="rotulo">Total de créditos</span><b className="pequeno">{reais(totais.c)}</b></div>
        </div>
      )}
      {janela === "movimento" && <NovoMovimento contas={contas ?? []} aoFechar={() => setJanela(null)} />}
      {janela === "transferencia" && <Transferencia contas={contas ?? []} aoFechar={() => setJanela(null)} />}
    </>
  );
}

function NovoMovimento({ contas, aoFechar }) {
  const avisar = useAviso();
  const { recarregar } = useSessao();
  const { dados: plano } = useCarregar(async () => exigir(await supabase.from("plano_contas").select("codigo, nome").gte("nivel", 3).eq("ativo", true).order("ordem")).filter((p) => p.codigo.startsWith("1.") || p.codigo.startsWith("2.")), []);
  const [campos, setCampos] = useState({ conta_bancaria_id: contas.find((c) => c.tipo === "banco" && c.padrao)?.id ?? contas[0]?.id ?? "", data: hojeIso(), natureza: "D", plano_codigo: "", descricao: "", valor: "", observacoes: "" });
  const [erro, setErro] = useState(null);
  const mudar = (k) => (e) => setCampos((c) => ({ ...c, [k]: e.target.value }));
  async function salvar(e) {
    e.preventDefault();
    setErro(null);
    try {
      exigir(await supabase.rpc("criar_movimento", { p: { ...campos, valor: numeroBr(campos.valor) } }));
      avisar("Movimento lançado.");
      recarregar();
      aoFechar();
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    }
  }
  return (
    <Janela titulo="Novo movimento no caixa" aoFechar={aoFechar}>
      <form className="formulario" onSubmit={salvar}>
        <Segmento rotulo="Entrada ou saída" valor={campos.natureza} aoMudar={(v) => setCampos((c) => ({ ...c, natureza: v }))} opcoes={[{ id: "D", rotulo: "Saída (débito)" }, { id: "C", rotulo: "Entrada (crédito)" }]} />
        <div className="grade-campos">
          <label className="campo">Conta<select value={campos.conta_bancaria_id} onChange={mudar("conta_bancaria_id")}>{contas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></label>
          <label className="campo">Data<input type="date" required value={campos.data} onChange={mudar("data")} /></label>
          <label className="campo">Valor (R$)<input inputMode="decimal" required value={campos.valor} onChange={mudar("valor")} /></label>
        </div>
        <label className="campo">Plano de contas
          <select value={campos.plano_codigo} onChange={mudar("plano_codigo")}><option value="">—</option>{(plano ?? []).map((p) => <option key={p.codigo} value={p.codigo}>{p.codigo} · {p.nome}</option>)}</select>
        </label>
        <label className="campo">Descrição<input required value={campos.descricao} onChange={mudar("descricao")} /></label>
        <label className="campo">Observações<textarea rows={2} value={campos.observacoes} onChange={mudar("observacoes")} /></label>
        <Erro mensagem={erro} />
        <button type="submit" className="botao">Lançar</button>
      </form>
    </Janela>
  );
}

function Transferencia({ contas, aoFechar }) {
  const avisar = useAviso();
  const { recarregar } = useSessao();
  const [campos, setCampos] = useState({ de: contas.find((c) => c.tipo === "caixa")?.id ?? "", para: contas.find((c) => c.tipo === "banco")?.id ?? "", data: hojeIso(), valor: "", descricao: "" });
  const [erro, setErro] = useState(null);
  const mudar = (k) => (e) => setCampos((c) => ({ ...c, [k]: e.target.value }));
  async function salvar(e) {
    e.preventDefault();
    setErro(null);
    try {
      exigir(await supabase.rpc("transferir_entre_contas", { p_de: campos.de, p_para: campos.para, p_data: campos.data, p_valor: numeroBr(campos.valor), p_descricao: campos.descricao }));
      avisar("Transferência lançada.");
      recarregar();
      aoFechar();
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    }
  }
  return (
    <Janela titulo="Transferir entre contas" aoFechar={aoFechar}>
      <form className="formulario" onSubmit={salvar}>
        <div className="grade-campos">
          <label className="campo">Sai de<select value={campos.de} onChange={mudar("de")}>{contas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></label>
          <label className="campo">Entra em<select value={campos.para} onChange={mudar("para")}>{contas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></label>
          <label className="campo">Data<input type="date" required value={campos.data} onChange={mudar("data")} /></label>
          <label className="campo">Valor (R$)<input inputMode="decimal" required value={campos.valor} onChange={mudar("valor")} /></label>
        </div>
        <label className="campo">Descrição (opcional)<input value={campos.descricao} onChange={mudar("descricao")} placeholder="Ex.: depósito do caixa no banco" /></label>
        <Erro mensagem={erro} />
        <button type="submit" className="botao">Transferir</button>
      </form>
    </Janela>
  );
}

const FILTROS_PAGAR = [["abertas", "A pagar"], ["vencidas", "Vencidas"], ["pagas", "Pagas"], ["canceladas", "Canceladas"], ["todas", "Todas"]];

function ContasAPagar() {
  const avisar = useAviso();
  const { versao, recarregar } = useSessao();
  const { dados: contas } = useContasBancarias();
  const [filtro, setFiltro] = useState("abertas");
  const [mes, setMes] = useState(() => hojeIso().slice(0, 7));
  const [busca, setBusca] = useState("");
  const [marcadas, setMarcadas] = useState(new Set());
  const [janela, setJanela] = useState(null); // "pagar" | "despesa"
  const [erro, setErro] = useState(null);
  const hoje = hojeIso();

  const { dados, erro: erroAoCarregar } = useCarregar(async () => {
    let consulta = supabase.from("contas_pagar")
      .select("id, origem, lancamento_id, contrato_id, plano_codigo, favorecido, descricao, vencimento, valor, situacao, pago_em, valor_pago, conta_bancaria_id, motivo_cancelamento, observacoes, contratos(numero), plano_contas(nome)")
      .order("vencimento").limit(5000);
    if (mes) consulta = consulta.lte("vencimento", fimDoMes(mes));
    return exigir(await consulta);
  }, [versao, mes]);

  const vencida = (c) => c.situacao === "aberta" && c.vencimento < hoje;
  const passa = (c) => ({
    abertas: c.situacao === "aberta" && (!mes || c.vencimento >= `${mes}-01` || vencida(c)),
    vencidas: vencida(c), pagas: c.situacao === "paga" && (!mes || (c.pago_em ?? "") >= `${mes}-01`),
    canceladas: c.situacao === "cancelada", todas: true,
  });
  const contagem = useMemo(() => {
    const t = Object.fromEntries(FILTROS_PAGAR.map(([id]) => [id, 0]));
    for (const c of dados ?? []) for (const [id, ok] of Object.entries(passa(c))) if (ok) t[id] += 1;
    return t;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dados, mes, hoje]);
  const lista = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return (dados ?? []).filter((c) => passa(c)[filtro] && (!termo || [c.descricao, c.favorecido, c.plano_codigo, String(c.contratos?.numero ?? "")].some((x) => String(x ?? "").toLowerCase().includes(termo))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dados, filtro, busca, mes, hoje]);
  const total = lista.reduce((s, c) => s + Number(c.situacao === "paga" ? c.valor_pago : c.valor), 0);
  const abertasNaLista = lista.filter((c) => c.situacao === "aberta");
  const totalMarcado = (dados ?? []).filter((c) => marcadas.has(c.id)).reduce((s, c) => s + Number(c.valor), 0);

  const marcar = (id) => setMarcadas((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  async function comMotivo(c, texto, rpc, aviso) {
    const motivo = window.prompt(texto);
    if (motivo == null) return;
    setErro(null);
    try {
      exigir(await supabase.rpc(rpc, { p_id: c.id, p_motivo: motivo }));
      avisar(aviso);
      recarregar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  }

  return (
    <>
      <div className="barra-filtros">
        <Segmento rotulo="Filtrar contas" valor={filtro} aoMudar={(f) => { setFiltro(f); setMarcadas(new Set()); }} opcoes={FILTROS_PAGAR.map(([id, rotulo]) => ({ id, rotulo, conta: contagem[id] }))} />
        <div className="atalhos">
          <label className="campo campo-linha">Até o mês<input type="month" value={mes} onChange={(e) => setMes(e.target.value)} /></label>
          {mes && <button type="button" className="link-botao pequeno" onClick={() => setMes("")}>todos os meses</button>}
          <input type="search" aria-label="Buscar" placeholder="Descrição, favorecido ou contrato" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ maxWidth: 240 }} />
        </div>
      </div>
      <div className="barra-ferramentas">
        <div className="atalhos">
          <button type="button" className="botao secundario pequeno" onClick={() => setJanela("despesa")}>+ Despesa avulsa</button>
        </div>
        <div className="atalhos">
          <span className="mudo pequeno">{lista.length} conta(s) · {reais(total)}{marcadas.size ? ` · ${marcadas.size} marcada(s): ${reais(totalMarcado)}` : ""}</span>
          {abertasNaLista.length > 0 && <button type="button" className="link-botao pequeno" onClick={() => setMarcadas(marcadas.size === abertasNaLista.length ? new Set() : new Set(abertasNaLista.map((c) => c.id)))}>{marcadas.size === abertasNaLista.length ? "Desmarcar todas" : "Marcar todas"}</button>}
          <button type="button" className="botao pequeno" disabled={!marcadas.size} onClick={() => setJanela("pagar")}>Pagar marcadas</button>
        </div>
      </div>
      <Erro mensagem={erro ?? erroAoCarregar} />
      {!dados ? <Carregando /> : lista.length === 0 ? <p className="mudo">Nenhuma conta neste filtro.</p> : (
        <div className="tabela-caixa">
          <table className="tabela-pagar tabela-cartoes">
            <thead><tr><th aria-label="Marcar" /><th>Vencimento</th><th>Favorecido</th><th>Descrição</th><th>Conta</th><th className="valor">Valor</th><th>Situação</th><th aria-label="Ações" /></tr></thead>
            <tbody>
              {lista.map((c, i) => {
                const [nome, cor] = c.situacao === "paga" ? ["Paga", "pronto"] : c.situacao === "cancelada" ? ["Cancelada", "critico"] : vencida(c) ? ["Vencida", "alerta"] : ["A pagar", "azul"];
                return (
                  <tr key={c.id} className="entra-lista" style={{ animationDelay: `${Math.min(i, 15) * 20}ms` }}>
                    <td data-rotulo="Marcar">{c.situacao === "aberta" && <input type="checkbox" aria-label="Marcar conta" checked={marcadas.has(c.id)} onChange={() => marcar(c.id)} />}</td>
                    <td data-rotulo="Vencimento" className={vencida(c) ? "texto-alerta" : ""}>{dataCurta(c.vencimento)}</td>
                    <td data-rotulo="Favorecido">{c.favorecido ?? "—"}</td>
                    <td data-rotulo="Descrição">{c.contrato_id ? <a href={`#lancamentos?contrato=${c.contrato_id}`}>{c.descricao}</a> : c.descricao}<span className="mudo pequeno">{c.origem === "lancamento" ? "do lançamento do contrato" : "despesa avulsa"}{c.situacao === "cancelada" && c.motivo_cancelamento ? ` · ${c.motivo_cancelamento}` : ""}</span></td>
                    <td data-rotulo="Conta" className="mudo">{c.plano_codigo} · {c.plano_contas?.nome}</td>
                    <td data-rotulo="Valor" className="valor"><b>{reais(c.situacao === "paga" ? c.valor_pago : c.valor)}</b></td>
                    <td data-rotulo="Situação"><span className={`etiqueta ${cor}`}>{nome}</span>{c.pago_em && <span className="mudo pequeno">em {dataCurta(c.pago_em)}</span>}</td>
                    <td data-rotulo="Ações">
                      {c.situacao === "paga" && <button type="button" className="link-botao pequeno" onClick={() => comMotivo(c, "Estornar o pagamento? Escreva o motivo:", "estornar_pagamento_conta", "Pagamento estornado.")}>Estornar</button>}
                      {c.situacao === "aberta" && c.origem === "despesa" && <button type="button" className="link-botao pequeno" onClick={() => comMotivo(c, "Cancelar esta despesa? Escreva o motivo:", "cancelar_conta_pagar", "Despesa cancelada.")}>Cancelar</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {janela === "pagar" && <PagarContas ids={[...marcadas]} total={totalMarcado} contas={contas ?? []} aoFechar={(pagou) => { setJanela(null); if (pagou) setMarcadas(new Set()); }} />}
      {janela === "despesa" && <NovaDespesa aoFechar={() => setJanela(null)} />}
    </>
  );
}

function PagarContas({ ids, total, contas, aoFechar }) {
  const avisar = useAviso();
  const { recarregar } = useSessao();
  const [data, setData] = useState(hojeIso);
  const [conta, setConta] = useState(contas.find((c) => c.tipo === "banco" && c.padrao)?.id ?? contas[0]?.id ?? "");
  const [erro, setErro] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  async function pagar(e) {
    e.preventDefault();
    setOcupado(true);
    setErro(null);
    try {
      const r = exigir(await supabase.rpc("pagar_contas", { p_ids: ids, p_data: data, p_conta: conta }));
      avisar(`${r.pagas} conta(s) paga(s): ${reais(r.total)}.`);
      recarregar();
      aoFechar(true);
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setOcupado(false);
    }
  }
  return (
    <Janela titulo={`Pagar ${ids.length} conta(s) · ${reais(total)}`} aoFechar={() => aoFechar(false)}>
      <form className="formulario" onSubmit={pagar}>
        <div className="grade-campos">
          <label className="campo">Data do pagamento<input type="date" required max={hojeIso()} value={data} onChange={(e) => setData(e.target.value)} /></label>
          <label className="campo">Sai da conta<select value={conta} onChange={(e) => setConta(e.target.value)}>{contas.filter((c) => c.ativa).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></label>
        </div>
        <p className="mudo pequeno" style={{ margin: 0 }}>Cada conta vira um débito no controle de caixa. Para desfazer, use Estornar na conta paga.</p>
        <Erro mensagem={erro} />
        <button type="submit" className="botao" disabled={ocupado}>{ocupado ? "Pagando…" : "Confirmar pagamento"}</button>
      </form>
    </Janela>
  );
}

function NovaDespesa({ aoFechar }) {
  const avisar = useAviso();
  const { recarregar } = useSessao();
  const { dados: plano } = useCarregar(async () => exigir(await supabase.from("plano_contas").select("codigo, nome").like("codigo", "2.%").gte("nivel", 3).eq("ativo", true).order("ordem")), []);
  const [campos, setCampos] = useState({ plano_codigo: "", favorecido: "", descricao: "", vencimento: hojeIso(), valor: "", parcelas: "1", observacoes: "" });
  const [erro, setErro] = useState(null);
  const mudar = (k) => (e) => setCampos((c) => ({ ...c, [k]: e.target.value }));
  async function salvar(e) {
    e.preventDefault();
    setErro(null);
    try {
      exigir(await supabase.rpc("criar_despesa", { p: { ...campos, valor: numeroBr(campos.valor), parcelas: parseInt(campos.parcelas, 10) || 1 } }));
      avisar("Despesa lançada.");
      recarregar();
      aoFechar();
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    }
  }
  return (
    <Janela titulo="Nova despesa avulsa" aoFechar={aoFechar}>
      <form className="formulario" onSubmit={salvar}>
        <label className="campo">Plano de contas
          <select required value={campos.plano_codigo} onChange={mudar("plano_codigo")}><option value="">Escolha…</option>{(plano ?? []).map((p) => <option key={p.codigo} value={p.codigo}>{p.codigo} · {p.nome}</option>)}</select>
        </label>
        <div className="grade-campos">
          <label className="campo">Favorecido<input value={campos.favorecido} onChange={mudar("favorecido")} placeholder="Ex.: escritório de contabilidade" /></label>
          <label className="campo">Descrição<input required value={campos.descricao} onChange={mudar("descricao")} /></label>
          <label className="campo">Valor total (R$)<input inputMode="decimal" required value={campos.valor} onChange={mudar("valor")} /></label>
          <label className="campo">Parcelas<input type="number" min={1} max={120} value={campos.parcelas} onChange={mudar("parcelas")} /></label>
          <label className="campo">Vencimento{Number(campos.parcelas) > 1 ? " da 1ª" : ""}<input type="date" required value={campos.vencimento} onChange={mudar("vencimento")} /></label>
        </div>
        <label className="campo">Observações<textarea rows={2} value={campos.observacoes} onChange={mudar("observacoes")} /></label>
        <Erro mensagem={erro} />
        <button type="submit" className="botao">Lançar despesa</button>
      </form>
    </Janela>
  );
}

function ContasBancarias() {
  const { dados, erro } = useContasBancarias();
  const [editando, setEditando] = useState(null);
  if (erro) return <Erro mensagem={erro} />;
  if (!dados) return <Carregando />;
  return (
    <div className="painel formulario">
      <div className="barra-ferramentas">
        <p className="mudo pequeno" style={{ margin: 0 }}>A conta marcada como padrão recebe as baixas (banco ou caixa, conforme a escolha na baixa). Informe o saldo real de uma data para o extrato bater.</p>
        <button type="button" className="botao pequeno" onClick={() => setEditando({})}>+ Nova conta</button>
      </div>
      <div className="tabela-caixa">
        <table className="tabela-cartoes">
          <thead><tr><th>Conta</th><th>Tipo</th><th>Banco / agência / conta</th><th>Saldo inicial</th><th className="valor">Saldo hoje</th><th aria-label="Ações" /></tr></thead>
          <tbody>
            {dados.map((c) => (
              <tr key={c.id}>
                <td data-rotulo="Conta"><b>{c.nome}</b>{c.padrao && <span className="etiqueta azul" style={{ marginLeft: 6 }}>padrão</span>}{!c.ativa && <span className="etiqueta critico" style={{ marginLeft: 6 }}>inativa</span>}</td>
                <td data-rotulo="Tipo">{c.tipo === "caixa" ? "Caixa" : "Banco"}</td>
                <td data-rotulo="Banco">{[c.banco, c.agencia, c.conta].filter(Boolean).join(" · ") || "—"}</td>
                <td data-rotulo="Saldo inicial">{reais(c.saldo_inicial)} em {dataCurta(c.saldo_inicial_em)}</td>
                <td data-rotulo="Saldo hoje" className="valor"><b>{reais(c.saldo ?? c.saldo_inicial)}</b></td>
                <td data-rotulo="Ações"><button type="button" className="link-botao pequeno" onClick={() => setEditando(c)}>Alterar</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editando && <EditarContaBancaria conta={editando} aoFechar={() => setEditando(null)} />}
    </div>
  );
}

function EditarContaBancaria({ conta, aoFechar }) {
  const avisar = useAviso();
  const { recarregar } = useSessao();
  const [campos, setCampos] = useState({
    nome: conta.nome ?? "", tipo: conta.tipo ?? "banco", banco: conta.banco ?? "", agencia: conta.agencia ?? "", conta: conta.conta ?? "",
    saldo_inicial: conta.saldo_inicial != null ? String(conta.saldo_inicial).replace(".", ",") : "0", saldo_inicial_em: conta.saldo_inicial_em ?? hojeIso(),
    padrao: Boolean(conta.padrao), ativa: conta.ativa ?? true,
  });
  const [erro, setErro] = useState(null);
  const mudar = (k) => (e) => setCampos((c) => ({ ...c, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  async function salvar(e) {
    e.preventDefault();
    setErro(null);
    try {
      exigir(await supabase.rpc("salvar_conta_bancaria", { p_id: conta.id ?? null, p: { ...campos, saldo_inicial: numeroBr(campos.saldo_inicial) } }));
      avisar("Conta salva.");
      recarregar();
      aoFechar();
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    }
  }
  return (
    <Janela titulo={conta.id ? `Alterar ${conta.nome}` : "Nova conta"} aoFechar={aoFechar}>
      <form className="formulario" onSubmit={salvar}>
        <div className="grade-campos">
          <label className="campo">Nome<input required value={campos.nome} onChange={mudar("nome")} /></label>
          {!conta.id && <label className="campo">Tipo<select value={campos.tipo} onChange={mudar("tipo")}><option value="banco">Banco</option><option value="caixa">Caixa</option></select></label>}
          <label className="campo">Banco<input value={campos.banco} onChange={mudar("banco")} placeholder="Ex.: 237 Bradesco" /></label>
          <label className="campo">Agência<input value={campos.agencia} onChange={mudar("agencia")} /></label>
          <label className="campo">Conta<input value={campos.conta} onChange={mudar("conta")} /></label>
          <label className="campo">Saldo inicial (R$)<input inputMode="decimal" value={campos.saldo_inicial} onChange={mudar("saldo_inicial")} /></label>
          <label className="campo">Saldo na data<input type="date" value={campos.saldo_inicial_em} onChange={mudar("saldo_inicial_em")} /></label>
        </div>
        <label className="linha-marcar"><input type="checkbox" checked={campos.padrao} onChange={mudar("padrao")} /> Conta padrão do tipo (recebe as baixas)</label>
        {conta.id && <label className="linha-marcar"><input type="checkbox" checked={campos.ativa} onChange={mudar("ativa")} /> Conta ativa</label>}
        <Erro mensagem={erro} />
        <button type="submit" className="botao">Salvar</button>
      </form>
    </Janela>
  );
}
