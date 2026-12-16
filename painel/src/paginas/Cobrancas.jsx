// Etapa 8 da Locação: cobrança dos aluguéis.
// * Gerar por mês: o aluguel do período que vence no mês + os lançamentos do
//   locatário que vencem até o fim do mês (regra do Unilocweb).
// * Emitir: boleto SIMULADO (banco e PIX reais só na Etapa 13). Nada é enviado
//   ao cliente.
// * Baixa manual com multa e juros do contrato (dá para alterar antes de
//   confirmar), estorno da baixa e cancelamento.
import { useEffect, useMemo, useState } from "react";
import Segmento from "../base/Segmento.jsx";
import Etapas from "../base/Etapas.jsx";
import Contador from "../base/Contador.jsx";
import { useAviso } from "../base/Avisos.jsx";
import { Carregando, dataHora, Erro, hojeIso, useCarregar } from "../comum.jsx";
import { Janela } from "../crm.jsx";
import { useSessao } from "../sessao.jsx";
import { chamarDocumentos, exigir, mensagemDeErro, supabase } from "../supabase.js";
import { reais } from "../locacao.js";

const PARTES = [["lista", "Cobranças"], ["gerar", "Gerar cobranças"], ["remessas", "Remessas"], ["retornos", "Retornos"]];
const FILTROS = [["a_emitir", "A emitir"], ["emitidas", "Emitidas"], ["vencidas", "Vencidas"], ["pagas", "Pagas"], ["canceladas", "Canceladas"], ["todas", "Todas"]];
const SITUACAO = { aberta: ["A emitir", "pendente"], emitida: ["Emitida", "azul"], paga: ["Paga", "pronto"], cancelada: ["Cancelada", "critico"] };
const SITUACAO_PREVIA = { gerar: ["Gerar", "pronto"], ja_gerada: ["Já gerada", "azul"], sem_valor: ["Sem valor", "pendente"] };

const dataCurta = (d) => (d ? d.split("-").reverse().join("/") : "—");
const mesDeHoje = () => hojeIso().slice(0, 7);
const proximoMes = () => {
  const [a, m] = mesDeHoje().split("-").map(Number);
  return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;
};
const parametro = (chave) => new URLSearchParams(location.hash.split("?")[1] ?? "").get(chave);
const numeroBr = (texto) => Number(String(texto ?? "").replace(/\./g, "").replace(",", "."));
const paraCampo = (n) => (n == null ? "" : Number(n).toFixed(2).replace(".", ","));

export default function Cobrancas({ aberto }) {
  const [parte, setParte] = useState("lista");
  if (aberto) return <FichaCobranca id={aberto} />;
  return (
    <section className="vista">
      <div className="cabeca-vista">
        <div>
          <h2>Cobranças</h2>
          <p>Aluguel e lançamentos de cada mês, emissão e baixa. Boleto simulado: nada é enviado ao cliente até a escolha do banco.</p>
        </div>
      </div>
      <Segmento rotulo="Partes da cobrança" valor={parte} aoMudar={setParte} opcoes={PARTES.map(([id, rotulo]) => ({ id, rotulo }))} />
      {parte === "lista" && <ListaDeCobrancas key={parametro("contrato") ?? "todas"} />}
      {parte === "gerar" && <GerarCobrancas aoGerar={() => setParte("lista")} />}
      {parte === "remessas" && <Remessas />}
      {parte === "retornos" && <Retornos />}
    </section>
  );
}

// Etapa 13c: arquivo de retorno do Bradesco. Primeiro lê e mostra a prévia;
// a baixa só acontece no botão "Dar baixa".
const RESULTADO_RETORNO = {
  a_baixar: ["A baixar", "azul"], baixada: ["Baixada", "pronto"], ja_paga: ["Já paga", "pendente"],
  nao_encontrada: ["Não encontrada", "alerta"], rejeitada: ["Rejeitada", "critico"], informativo: ["Informativo", "pendente"], erro: ["Erro", "critico"],
};
const lerArquivo = (arquivo) => new Promise((ok, falha) => {
  const leitor = new FileReader();
  leitor.onload = () => ok(String(leitor.result));
  leitor.onerror = () => falha(new Error("Não foi possível ler o arquivo."));
  leitor.readAsText(arquivo, "ISO-8859-1");
});
function Retornos() {
  const avisar = useAviso();
  const { versao, recarregar } = useSessao();
  const [aberto, setAberto] = useState(null);
  const [erro, setErro] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const { dados, erro: erroAoCarregar } = useCarregar(async () => exigir(await supabase.from("retornos")
    .select("id, nome_arquivo, data_arquivo, quantidade, situacao, lido_em, processado_em")
    .order("lido_em", { ascending: false }).limit(200)), [versao]);

  async function escolher(e) {
    const arquivo = e.target.files?.[0];
    e.target.value = "";
    if (!arquivo) return;
    setOcupado(true);
    setErro(null);
    try {
      if (arquivo.size > 5 * 1024 * 1024) throw new Error("Arquivo grande demais para um retorno.");
      const r = exigir(await supabase.rpc("ler_retorno_bradesco", { p_nome: arquivo.name, p_conteudo: await lerArquivo(arquivo) }));
      avisar(`Retorno lido: ${r.quantidade} título(s). Confira a prévia antes de dar baixa.`);
      setAberto(r.id);
      recarregar();
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <>
      <div className="barra-ferramentas">
        <span className="mudo pequeno">Arquivo de retorno do Bradesco (CNAB 400). O sistema lê, mostra o que vai acontecer com cada título e só dá baixa quando você confirmar.</span>
        <div className="atalhos">
          <label className="botao pequeno" aria-disabled={ocupado} style={ocupado ? { opacity: 0.6, pointerEvents: "none" } : undefined}>
            {ocupado ? "Lendo..." : "Ler arquivo de retorno"}
            <input type="file" accept=".ret,.RET,.txt,.TXT" hidden disabled={ocupado} onChange={escolher} />
          </label>
        </div>
      </div>
      <Erro mensagem={erro ?? erroAoCarregar} />
      {aberto && <ItensDoRetorno id={aberto} aoFechar={() => setAberto(null)} />}
      {!dados ? <Carregando /> : dados.length === 0 ? <p className="mudo">Nenhum retorno lido ainda.</p> : (
        <div className="tabela-caixa">
          <table className="tabela-cartoes">
            <thead><tr><th>Arquivo</th><th>Data do arquivo</th><th>Títulos</th><th>Lido em</th><th>Situação</th><th aria-label="Ações" /></tr></thead>
            <tbody>
              {dados.map((r, i) => (
                <tr key={r.id} className="entra-lista clicavel" style={{ animationDelay: `${Math.min(i, 15) * 25}ms` }} onClick={() => setAberto(r.id)}>
                  <td data-rotulo="Arquivo">{r.nome_arquivo}</td>
                  <td data-rotulo="Data do arquivo">{dataCurta(r.data_arquivo)}</td>
                  <td data-rotulo="Títulos">{r.quantidade}</td>
                  <td data-rotulo="Lido em">{dataHora(r.lido_em)}</td>
                  <td data-rotulo="Situação"><span className={`etiqueta ${r.situacao === "processado" ? "pronto" : "azul"}`}>{r.situacao === "processado" ? "Processado" : "Aguardando baixa"}</span></td>
                  <td data-rotulo="Ações"><button type="button" className="link-botao pequeno" onClick={(e) => { e.stopPropagation(); setAberto(r.id); }}>Ver títulos</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function ItensDoRetorno({ id, aoFechar }) {
  const avisar = useAviso();
  const { versao, recarregar } = useSessao();
  const [erro, setErro] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const { dados, erro: erroAoCarregar } = useCarregar(async () => {
    const [r, itens] = await Promise.all([
      supabase.from("retornos").select("id, nome_arquivo, situacao").eq("id", id).single(),
      supabase.from("retorno_itens").select("id, linha, nosso_numero, ocorrencia_texto, data_ocorrencia, data_credito, valor_titulo, valor_pago, juros_mora, desconto, tarifa, cobranca_id, resultado, mensagem, cobrancas(numero)").eq("retorno_id", id).order("linha"),
    ]);
    return { r: exigir(r), itens: exigir(itens) };
  }, [id, versao]);
  const aBaixar = (dados?.itens ?? []).filter((x) => x.resultado === "a_baixar");
  const contas = useMemo(() => {
    const c = {};
    for (const x of dados?.itens ?? []) c[x.resultado] = (c[x.resultado] ?? 0) + 1;
    return c;
  }, [dados]);
  const tarifas = (dados?.itens ?? []).reduce((s, x) => s + Number(x.tarifa), 0);

  async function darBaixa() {
    const total = aBaixar.reduce((s, x) => s + Number(x.valor_pago), 0);
    if (!window.confirm(`Dar baixa em ${aBaixar.length} cobrança(s), total pago ${reais(total)}? O dinheiro entra como "conta".`)) return;
    setOcupado(true);
    setErro(null);
    try {
      const r = exigir(await supabase.rpc("processar_retorno", { p_id: id }));
      avisar(`${r.baixadas} cobrança(s) baixada(s)${r.erros ? `, ${r.erros} com erro` : ""}.`);
      recarregar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Janela titulo={dados ? `Retorno ${dados.r.nome_arquivo}` : "Retorno"} aoFechar={aoFechar}>
      <Erro mensagem={erro ?? erroAoCarregar} />
      {!dados ? <Carregando /> : (
        <>
          <div className="atalhos" style={{ flexWrap: "wrap" }}>
            {Object.entries(contas).map(([res, n]) => <span key={res} className={`etiqueta ${RESULTADO_RETORNO[res]?.[1] ?? ""}`}>{RESULTADO_RETORNO[res]?.[0] ?? res}: {n}</span>)}
            {tarifas > 0 && <span className="mudo pequeno">Tarifas do banco: {reais(tarifas)}</span>}
          </div>
          <div className="tabela-caixa">
            <table className="tabela-cartoes">
              <thead><tr><th>Nosso número</th><th>Cobrança</th><th>Ocorrência</th><th>Pago em</th><th>Valor pago</th><th>Multa e juros</th><th>Resultado</th></tr></thead>
              <tbody>
                {dados.itens.map((x) => {
                  const [nome, cor] = RESULTADO_RETORNO[x.resultado] ?? [x.resultado, ""];
                  return (
                    <tr key={x.id}>
                      <td data-rotulo="Nosso número">{x.nosso_numero}</td>
                      <td data-rotulo="Cobrança">{x.cobranca_id ? <a href={`#cobrancas/${x.cobranca_id}`}>{x.cobrancas?.numero}</a> : "—"}</td>
                      <td data-rotulo="Ocorrência">{x.ocorrencia_texto}</td>
                      <td data-rotulo="Pago em">{x.resultado === "informativo" || x.resultado === "rejeitada" ? "—" : dataCurta(x.data_ocorrencia)}</td>
                      <td data-rotulo="Valor pago">{Number(x.valor_pago) ? <b>{reais(x.valor_pago)}</b> : "—"}</td>
                      <td data-rotulo="Multa e juros">{Number(x.juros_mora) ? reais(x.juros_mora) : "—"}</td>
                      <td data-rotulo="Resultado"><span className={`etiqueta ${cor}`}>{nome}</span>{x.mensagem && <span className="mudo pequeno">{x.mensagem}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {dados.r.situacao === "lido" && (
            <div className="atalhos">
              <button type="button" className="botao" disabled={!aBaixar.length || ocupado} onClick={darBaixa}>
                {ocupado ? "Dando baixa..." : aBaixar.length ? `Dar baixa em ${aBaixar.length} cobrança(s)` : "Nada para baixar"}
              </button>
            </div>
          )}
        </>
      )}
    </Janela>
  );
}

// Etapa 13b: arquivo de remessa do Bradesco (CNAB 400) com as cobranças
// emitidas que ainda não foram ao banco. Na simulação, o arquivo não deve ser
// enviado: o Unilocweb continua sendo o oficial.
const MOTIVO_IGNORADA = { vencida: "já venceu", "locatário sem CPF/CNPJ": "locatário sem CPF/CNPJ", "locatário sem CEP": "locatário sem CEP" };
function Remessas() {
  const avisar = useAviso();
  const { versao, recarregar } = useSessao();
  const [erro, setErro] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [ignoradas, setIgnoradas] = useState(null);
  const { dados, erro: erroAoCarregar } = useCarregar(async () => ({
    remessas: exigir(await supabase.from("remessas")
      .select("id, numero, nome_arquivo, quantidade, valor_total, situacao, simulacao, gerada_em, motivo_cancelamento")
      .order("numero", { ascending: false }).limit(200)),
    simulacao: (exigir(await supabase.from("configuracoes").select("valor").eq("chave", "cobranca_bradesco").maybeSingle()))?.valor?.simulacao !== false,
  }), [versao]);

  async function gerar() {
    if (!window.confirm("Gerar o arquivo de remessa com todas as cobranças emitidas que ainda não foram ao banco?")) return;
    setOcupado(true);
    setErro(null);
    try {
      const r = exigir(await supabase.rpc("gerar_remessa_bradesco", { p_ids: null }));
      setIgnoradas(r.ignoradas ?? []);
      avisar(r.remessa ? `Remessa ${r.remessa.numero} gerada com ${r.remessa.quantidade} boleto(s).` : "Nenhuma cobrança para enviar.");
      recarregar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }
  async function baixar(r) {
    setErro(null);
    try {
      const { conteudo } = exigir(await supabase.from("remessas").select("conteudo").eq("id", r.id).single());
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([conteudo], { type: "text/plain" }));
      link.download = r.nome_arquivo;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  }
  async function cancelar(r) {
    const motivo = window.prompt(`Cancelar a remessa ${r.numero}? As cobranças voltam a poder entrar numa próxima. Motivo:`);
    if (motivo == null) return;
    setErro(null);
    try {
      exigir(await supabase.rpc("cancelar_remessa", { p_id: r.id, p_motivo: motivo }));
      avisar("Remessa cancelada.");
      recarregar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  }

  return (
    <>
      {dados?.simulacao && (
        <p className="aviso-locacao"><b>Simulação.</b> O arquivo serve para conferir o layout. <b>Não envie ao Bradesco</b>: a cobrança oficial continua pelo Unilocweb até a virada.</p>
      )}
      <div className="barra-ferramentas">
        <span className="mudo pequeno">Arquivo CNAB 400 do Bradesco (carteira 09) com as cobranças emitidas que ainda não foram em remessa. Ficam de fora as vencidas e as de locatário sem CPF/CNPJ ou CEP.</span>
        <div className="atalhos">
          <button type="button" className="botao pequeno" disabled={ocupado || !dados} onClick={gerar}>{ocupado ? "Gerando..." : "Gerar remessa"}</button>
        </div>
      </div>
      <Erro mensagem={erro ?? erroAoCarregar} />
      {ignoradas?.length > 0 && (
        <div className="aviso-locacao">
          <p style={{ marginTop: 0 }}><b>{ignoradas.length} cobrança(s) ficaram de fora.</b> Acerte o cadastro do locatário em Pessoas e gere de novo.</p>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {ignoradas.map((x) => <li key={x.numero}>Cobrança <a href={`#cobrancas/${x.id}`}>{x.numero}</a>: {MOTIVO_IGNORADA[x.motivo] ?? x.motivo}</li>)}
          </ul>
        </div>
      )}
      {!dados ? <Carregando /> : dados.remessas.length === 0 ? <p className="mudo">Nenhuma remessa gerada ainda.</p> : (
        <div className="tabela-caixa">
          <table className="tabela-cartoes">
            <thead><tr><th>Nº</th><th>Arquivo</th><th>Gerada em</th><th>Boletos</th><th>Valor</th><th>Situação</th><th aria-label="Ações" /></tr></thead>
            <tbody>
              {dados.remessas.map((r, i) => (
                <tr key={r.id} className="entra-lista" style={{ animationDelay: `${Math.min(i, 15) * 25}ms` }}>
                  <td data-rotulo="Nº">{r.numero}</td>
                  <td data-rotulo="Arquivo">{r.nome_arquivo}</td>
                  <td data-rotulo="Gerada em">{dataHora(r.gerada_em)}</td>
                  <td data-rotulo="Boletos">{r.quantidade}</td>
                  <td data-rotulo="Valor"><b>{reais(r.valor_total)}</b></td>
                  <td data-rotulo="Situação">
                    <span className={`etiqueta ${r.situacao === "cancelada" ? "critico" : r.simulacao ? "pendente" : "azul"}`}>{r.situacao === "cancelada" ? "Cancelada" : r.simulacao ? "Simulação" : "Gerada"}</span>
                    {r.motivo_cancelamento && <span className="mudo pequeno">{r.motivo_cancelamento}</span>}
                  </td>
                  <td data-rotulo="Ações">
                    <div className="atalhos">
                      <button type="button" className="botao secundario pequeno" onClick={() => baixar(r)}>Baixar arquivo</button>
                      {r.situacao === "gerada" && <button type="button" className="link-botao pequeno" onClick={() => cancelar(r)}>Cancelar</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function ListaDeCobrancas() {
  const avisar = useAviso();
  const { versao, recarregar } = useSessao();
  const contrato = parametro("contrato");
  const [filtro, setFiltro] = useState(contrato ? "todas" : "a_emitir");
  const [mes, setMes] = useState(contrato ? "" : proximoMes);
  const [busca, setBusca] = useState("");
  const [marcadas, setMarcadas] = useState(new Set());
  const [erro, setErro] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const hoje = hojeIso();

  const { dados, erro: erroAoCarregar } = useCarregar(async () => {
    let consulta = supabase.from("cobrancas")
      .select("id, numero, contrato_id, periodo_inicio, periodo_fim, vencimento, valor_aluguel, valor_debitos, valor_creditos, total, situacao, nosso_numero, pago_em, valor_pago, contratos(numero, contrato_partes(papel, ordem, pessoas!contrato_partes_pessoa_id_fkey(nome)))")
      .order("vencimento").order("numero").limit(3000);
    if (contrato) consulta = consulta.eq("contrato_id", contrato);
    if (mes) {
      const [a, m] = mes.split("-").map(Number);
      const fim = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
      consulta = consulta.gte("vencimento", `${mes}-01`).lte("vencimento", fim);
    }
    return exigir(await consulta);
  }, [versao, contrato, mes]);

  const locatario = (k) => (k.contratos?.contrato_partes ?? []).filter((p) => p.papel === "locatario").sort((a, b) => a.ordem - b.ordem).map((p) => p.pessoas?.nome).join(", ");
  const vencida = (k) => (k.situacao === "aberta" || k.situacao === "emitida") && k.vencimento < hoje;
  const passa = (k) => ({
    a_emitir: k.situacao === "aberta", emitidas: k.situacao === "emitida", vencidas: vencida(k), pagas: k.situacao === "paga",
    canceladas: k.situacao === "cancelada", todas: true,
  });
  const contas = useMemo(() => {
    const c = Object.fromEntries(FILTROS.map(([id]) => [id, 0]));
    for (const k of dados ?? []) for (const [id, ok] of Object.entries(passa(k))) if (ok) c[id] += 1;
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dados, hoje]);
  const lista = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return (dados ?? []).filter((k) => passa(k)[filtro] && (!termo || [String(k.numero), String(k.contratos?.numero ?? ""), locatario(k)].some((x) => x.toLowerCase().includes(termo))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dados, filtro, busca, hoje]);
  const total = lista.reduce((s, k) => s + Number(k.situacao === "paga" ? k.valor_pago : k.total), 0);
  const marcaveis = lista.filter((k) => k.situacao === "aberta" || k.situacao === "emitida");

  const marcar = (id) => setMarcadas((m) => { const n = new Set(m); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  async function emitir() {
    const ids = [...marcadas];
    if (!window.confirm(`Emitir ${ids.length} cobrança(s) como boleto simulado? Nada é enviado ao cliente.`)) return;
    setOcupado(true);
    setErro(null);
    try {
      const n = exigir(await supabase.rpc("emitir_cobrancas", { p_ids: ids, p_forma: "boleto_simulado" }));
      avisar(`${n} cobrança(s) emitida(s).`);
      setMarcadas(new Set());
      recarregar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <>
      {contrato && <p className="pequeno" style={{ margin: 0 }}>Cobranças de um contrato. <a href="#cobrancas">Ver todas</a></p>}
      <div className="barra-filtros">
        <Segmento rotulo="Filtrar cobranças" valor={filtro} aoMudar={(f) => { setFiltro(f); setMarcadas(new Set()); }} opcoes={FILTROS.map(([id, rotulo]) => ({ id, rotulo, conta: contas[id] }))} />
        <div className="atalhos">
          <label className="campo campo-linha">Vencimento em
            <input type="month" value={mes} onChange={(e) => setMes(e.target.value)} />
          </label>
          {mes && <button type="button" className="link-botao pequeno" onClick={() => setMes("")}>todos os meses</button>}
          <input type="search" aria-label="Buscar" placeholder="Nº, contrato ou locatário" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ maxWidth: 240 }} />
        </div>
      </div>
      <Erro mensagem={erro ?? erroAoCarregar} />
      {!dados ? <Carregando /> : lista.length === 0 ? <p className="mudo">Nenhuma cobrança neste filtro. Para criar as do mês, use <b>Gerar cobranças</b>.</p> : (
        <>
          <div className="barra-ferramentas">
            <span className="mudo pequeno">{lista.length} cobrança(s) · {reais(total)}{marcadas.size ? ` · ${marcadas.size} marcada(s)` : ""}</span>
            <div className="atalhos">
              {marcaveis.length > 0 && <button type="button" className="link-botao pequeno" onClick={() => setMarcadas(marcadas.size === marcaveis.length ? new Set() : new Set(marcaveis.map((k) => k.id)))}>{marcadas.size === marcaveis.length ? "Desmarcar todas" : "Marcar todas"}</button>}
              <button type="button" className="botao pequeno" disabled={!marcadas.size || ocupado} onClick={emitir}>Emitir marcadas</button>
            </div>
          </div>
          <div className="tabela-caixa">
            <table className="tabela-cobrancas tabela-cartoes">
              <thead><tr><th aria-label="Marcar" /><th>Nº</th><th>Contrato</th><th>Locatário</th><th>Período</th><th>Vencimento</th><th>Total</th><th>Situação</th></tr></thead>
              <tbody>
                {lista.map((k, i) => {
                  const [nome, cor] = vencida(k) ? ["Vencida", "alerta"] : SITUACAO[k.situacao];
                  return (
                    <tr key={k.id} className="entra-lista clicavel" style={{ animationDelay: `${Math.min(i, 15) * 25}ms` }} onClick={(e) => { if (!e.target.closest("input,a")) location.hash = `#cobrancas/${k.id}`; }}>
                      <td data-rotulo="Marcar">{(k.situacao === "aberta" || k.situacao === "emitida") && <input type="checkbox" aria-label={`Marcar cobrança ${k.numero}`} checked={marcadas.has(k.id)} onChange={() => marcar(k.id)} />}</td>
                      <td data-rotulo="Nº"><a href={`#cobrancas/${k.id}`}>{k.numero}</a></td>
                      <td data-rotulo="Contrato"><a href={`#contratos/${k.contrato_id}`}>{k.contratos?.numero}</a></td>
                      <td data-rotulo="Locatário">{locatario(k) || "—"}</td>
                      <td data-rotulo="Período">{dataCurta(k.periodo_inicio)} a {dataCurta(k.periodo_fim)}</td>
                      <td data-rotulo="Vencimento">{dataCurta(k.vencimento)}</td>
                      <td data-rotulo="Total"><b>{reais(k.situacao === "paga" ? k.valor_pago : k.total)}</b>{Number(k.valor_debitos) || Number(k.valor_creditos) ? <span className="mudo pequeno">aluguel {reais(k.valor_aluguel)}</span> : null}</td>
                      <td data-rotulo="Situação"><span className={`etiqueta ${cor}`}>{nome}</span>{k.pago_em && <span className="mudo pequeno">em {dataCurta(k.pago_em)}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

function GerarCobrancas({ aoGerar }) {
  const avisar = useAviso();
  const { recarregar } = useSessao();
  const [passo, setPasso] = useState(0);
  const [mes, setMes] = useState(proximoMes);
  const [previa, setPrevia] = useState(null);
  const [erro, setErro] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  async function conferir() {
    setOcupado(true);
    setErro(null);
    try {
      setPrevia(exigir(await supabase.rpc("cobrancas_previa", { p_mes: `${mes}-01` })));
      setPasso(1);
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }
  async function gerar() {
    const n = previa.filter((p) => p.situacao === "gerar").length;
    if (!window.confirm(`Gerar ${n} cobrança(s) com vencimento em ${mes.split("-").reverse().join("/")}? Os lançamentos do mês passam para "cobrado".`)) return;
    setOcupado(true);
    setErro(null);
    try {
      const r = exigir(await supabase.rpc("gerar_cobrancas", { p_mes: `${mes}-01` }));
      avisar(`${r.geradas} cobrança(s) gerada(s), ${reais(r.total)}.`);
      recarregar();
      aoGerar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  const totais = useMemo(() => {
    const t = { gerar: 0, ja_gerada: 0, sem_valor: 0, valor: 0, lancamentos: 0 };
    for (const p of previa ?? []) {
      t[p.situacao] += 1;
      if (p.situacao === "gerar") { t.valor += Number(p.total); t.lancamentos += p.lancamentos; }
    }
    return t;
  }, [previa]);

  const rodape = (
    <div className="atalhos" style={{ justifyContent: "flex-end" }}>
      {passo > 0 && <button type="button" className="botao secundario" disabled={ocupado} onClick={() => setPasso(0)}>Voltar</button>}
      {passo === 0 && <button type="button" className="botao" disabled={ocupado || !mes} onClick={conferir}>{ocupado ? "Calculando…" : "Conferir"}</button>}
      {passo === 1 && <button type="button" className="botao" disabled={ocupado || !totais.gerar} onClick={gerar}>Gerar {totais.gerar} cobrança(s)</button>}
    </div>
  );

  return (
    <div className="painel formulario">
      <Etapas passos={["Mês do vencimento", "Conferir e gerar"]} atual={passo} aoIr={setPasso} rodape={rodape}>
        {passo === 0 && (
          <>
            <p className="mudo pequeno" style={{ margin: 0 }}>Gera, para cada contrato ativo, a cobrança do período que vence no mês escolhido, com os lançamentos do locatário (IPTU, seguro, condomínio...) que vencem até o fim do mês. Contratos que já têm a cobrança do período não entram de novo.</p>
            <label className="campo" style={{ maxWidth: 240 }}>Vencimento em<input type="month" required value={mes} onChange={(e) => setMes(e.target.value)} /></label>
          </>
        )}
        {passo === 1 && previa && (
          previa.length === 0 ? <p className="mudo" style={{ margin: 0 }}>Nenhum período vence em {mes.split("-").reverse().join("/")}.</p> : (
            <>
              <div className="indicadores indicadores-locacao">
                <div className="indicador destaque"><span className="rotulo">A gerar</span><b><Contador valor={totais.gerar} /></b></div>
                <div className="indicador"><span className="rotulo">Valor</span><b className="pequeno">{reais(totais.valor)}</b></div>
                <div className="indicador"><span className="rotulo">Lançamentos juntos</span><b><Contador valor={totais.lancamentos} /></b></div>
                <div className="indicador"><span className="rotulo">Já geradas</span><b><Contador valor={totais.ja_gerada} /></b></div>
              </div>
              <div className="tabela-caixa">
                <table className="tabela-cartoes">
                  <thead><tr><th>Contrato</th><th>Locatário</th><th>Período</th><th>Vencimento</th><th>Aluguel</th><th>Lançamentos</th><th>Total</th><th>Situação</th></tr></thead>
                  <tbody>
                    {previa.map((p, i) => {
                      const [nome, cor] = SITUACAO_PREVIA[p.situacao];
                      return (
                        <tr key={`${p.contrato_id}-${p.periodo_numero}`} className="entra-lista" style={{ animationDelay: `${Math.min(i, 15) * 25}ms` }}>
                          <td data-rotulo="Contrato"><a href={`#contratos/${p.contrato_id}`}>{p.contrato_numero}</a></td>
                          <td data-rotulo="Locatário">{p.locatarios ?? "—"}</td>
                          <td data-rotulo="Período">{dataCurta(p.periodo_inicio)} a {dataCurta(p.periodo_fim)}</td>
                          <td data-rotulo="Vencimento">{dataCurta(p.vencimento)}</td>
                          <td data-rotulo="Aluguel">{reais(p.valor_aluguel)}</td>
                          <td data-rotulo="Lançamentos">{p.lancamentos ? `${p.lancamentos} · ${reais(Number(p.valor_debitos) - Number(p.valor_creditos))}` : "—"}</td>
                          <td data-rotulo="Total"><b>{reais(p.total)}</b></td>
                          <td data-rotulo="Situação"><span className={`etiqueta ${cor}`}>{nome}</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )
        )}
        <Erro mensagem={erro} />
      </Etapas>
    </div>
  );
}

function FichaCobranca({ id }) {
  const avisar = useAviso();
  const { versao, recarregar } = useSessao();
  const [baixando, setBaixando] = useState(false);
  const [gerandoBoleto, setGerandoBoleto] = useState(false);
  const [erro, setErro] = useState(null);
  const { dados, erro: erroAoCarregar } = useCarregar(async () => {
    const [rk, ri] = await Promise.all([
      supabase.from("cobrancas").select("*, contratos(numero, imovel_codigo, contrato_partes(papel, ordem, pessoas!contrato_partes_pessoa_id_fkey(nome, documento)), imoveis_locacao(imoveis(endereco, numero, complemento, bairro, cidade, uf)))").eq("id", id).maybeSingle(),
      supabase.from("cobranca_itens").select("id, ordem, tipo, conta_codigo, descricao, valor").eq("cobranca_id", id).order("ordem"),
    ]);
    const k = exigir(rk);
    if (!k) throw new Error("Cobrança não encontrada.");
    return { k, itens: exigir(ri) };
  }, [id, versao]);

  async function agir(acao, aviso) {
    setErro(null);
    try {
      await acao();
      if (aviso) avisar(aviso);
      recarregar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  }
  // Boleto do Bradesco em PDF, para baixar e mandar ao locatário. O servidor
  // monta o boleto a partir da cobrança: o painel só diz qual.
  async function baixarBoleto() {
    setErro(null);
    setGerandoBoleto(true);
    try {
      const { pdf_base64: base64, nome } = await chamarDocumentos("boleto", { cobranca_id: id });
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      link.download = nome;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setGerandoBoleto(false);
    }
  }
  const comMotivo = (texto, rpc, aviso) => {
    const motivo = window.prompt(texto);
    if (motivo == null) return;
    agir(async () => exigir(await supabase.rpc(rpc, { p_id: id, p_motivo: motivo })), aviso);
  };

  if (erroAoCarregar) return <section className="vista"><a className="voltar" href="#cobrancas">← Cobranças</a><Erro mensagem={erroAoCarregar} /></section>;
  if (!dados) return <section className="vista"><Carregando /></section>;
  const { k, itens } = dados;
  const partes = k.contratos?.contrato_partes ?? [];
  const locatarios = partes.filter((p) => p.papel === "locatario").sort((a, b) => a.ordem - b.ordem);
  const im = k.contratos?.imoveis_locacao?.imoveis;
  const [nomeSit, corSit] = SITUACAO[k.situacao];
  const aberta = k.situacao === "aberta" || k.situacao === "emitida";
  const soma = itens.reduce((s, x) => s + Number(x.valor), 0);

  return (
    <section className="vista">
      <a className="voltar" href="#cobrancas">← Cobranças</a>
      <div className="cabeca-vista">
        <div>
          <h2>Cobrança nº {k.numero}</h2>
          <p><span className={`etiqueta ${corSit}`}>{nomeSit}</span> · contrato <a href={`#contratos/${k.contrato_id}`}>{k.contratos?.numero}</a> · vence em {dataCurta(k.vencimento)}{k.emitida_em ? ` · emitida em ${dataHora(k.emitida_em)}` : ""}</p>
        </div>
        <div className="acoes-contrato">
          {aberta && <button type="button" className="botao pequeno" onClick={() => setBaixando(true)}>Baixar (recebido)</button>}
          {aberta && <button type="button" className="botao secundario pequeno" onClick={() => agir(async () => exigir(await supabase.rpc("emitir_cobrancas", { p_ids: [id], p_forma: "boleto_simulado" })), "Cobrança emitida.")}>{k.situacao === "emitida" ? "Emitir de novo" : "Emitir"}</button>}
          {k.situacao === "emitida" && <button type="button" className="botao secundario pequeno" disabled={gerandoBoleto} onClick={baixarBoleto}>{gerandoBoleto ? "Gerando boleto…" : "Boleto (PDF)"}</button>}
          <button type="button" className="botao secundario pequeno" onClick={() => window.print()}>Imprimir</button>
          {k.situacao === "paga" && <button type="button" className="botao secundario pequeno" onClick={() => comMotivo("Estornar a baixa? Escreva o motivo:", "estornar_baixa", "Baixa estornada.")}>Estornar baixa</button>}
          {aberta && <button type="button" className="botao secundario pequeno" onClick={() => comMotivo("Cancelar esta cobrança? Os lançamentos voltam para em aberto. Escreva o motivo:", "cancelar_cobranca", "Cobrança cancelada.")}>Cancelar</button>}
        </div>
      </div>
      <Erro mensagem={erro} />

      <div className="boleto-simulado painel">
        <div className="boleto-topo">
          <b>LFG Imóveis · {k.situacao === "paga" ? "recibo de pagamento de aluguel" : "cobrança de aluguel"}</b>
          {k.situacao === "paga" ? <span className="etiqueta pronto">Recebido em {dataCurta(k.pago_em)}: {reais(k.valor_pago)}</span> : <span className="etiqueta alerta">Simulação · sem valor bancário</span>}
        </div>
        <div className="grade-campos">
          <div><span className="rotulo">Locatário</span><b>{locatarios.map((p) => p.pessoas?.nome).join(", ") || "—"}</b></div>
          <div><span className="rotulo">Imóvel</span><span>{im ? [[im.endereco, im.numero].filter(Boolean).join(", "), im.complemento, im.bairro].filter(Boolean).join(" · ") : k.contratos?.imovel_codigo}</span></div>
          <div><span className="rotulo">Período</span><span>{dataCurta(k.periodo_inicio)} a {dataCurta(k.periodo_fim)}</span></div>
          <div><span className="rotulo">Vencimento</span><b>{dataCurta(k.vencimento)}</b></div>
          <div><span className="rotulo">Nosso número</span><span className="dado">{k.nosso_numero ?? "— (emita para gerar)"}</span></div>
        </div>
        <table className="tabela-itens">
          <thead><tr><th>Conta</th><th>Descrição</th><th className="valor">Valor</th></tr></thead>
          <tbody>
            {itens.map((x) => (
              <tr key={x.id} className={Number(x.valor) < 0 ? "credito" : ""}>
                <td className="mudo">{x.conta_codigo}</td><td>{x.descricao}</td><td className="valor">{reais(x.valor)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td /><td><b>Total</b></td><td className="valor"><b>{reais(soma)}</b></td></tr></tfoot>
        </table>
        {Number(k.desconto_pontualidade) > 0 && aberta && <p className="pequeno" style={{ margin: 0 }}>Pagando até o vencimento: desconto de {reais(k.desconto_pontualidade)}.</p>}
        {k.situacao === "paga" && <p className="pequeno" style={{ margin: 0 }}>Pago em <b>{dataCurta(k.pago_em)}</b>: {reais(k.valor_pago)} ({k.destino === "caixa" ? "caixa" : "conta"}){Number(k.multa) + Number(k.juros) > 0 ? ` · multa ${reais(k.multa)} e juros ${reais(k.juros)}` : ""}.</p>}
        {k.situacao === "cancelada" && <p className="pequeno texto-alerta" style={{ margin: 0 }}>Cancelada: {k.motivo_cancelamento}</p>}
        {k.observacoes && <p className="mudo pequeno" style={{ margin: 0, whiteSpace: "pre-line" }}>{k.observacoes}</p>}
      </div>

      {baixando && <BaixarCobranca cobranca={k} aoFechar={() => setBaixando(false)} />}
    </section>
  );
}

function BaixarCobranca({ cobranca: k, aoFechar }) {
  const avisar = useAviso();
  const { recarregar } = useSessao();
  const [data, setData] = useState(hojeIso);
  const [destino, setDestino] = useState("conta");
  const [calculo, setCalculo] = useState(null);
  const [multa, setMulta] = useState("");
  const [juros, setJuros] = useState("");
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const c = exigir(await supabase.rpc("calcular_baixa", { p_id: k.id, p_data: data }));
        if (!vivo) return;
        setCalculo(c);
        setMulta(paraCampo(c.multa));
        setJuros(paraCampo(c.juros));
        setErro(null);
      } catch (e) {
        if (vivo) setErro(mensagemDeErro(e));
      }
    })();
    return () => { vivo = false; };
  }, [k.id, data]);

  const total = calculo ? Number(calculo.valor) + numeroBr(multa) + numeroBr(juros) - Number(calculo.desconto) : null;
  // Multa ou juros diferentes do calculado precisam de motivo (o banco confere).
  const ajustado = calculo != null && (Math.abs(numeroBr(multa) - Number(calculo.multa)) > 0.05 || Math.abs(numeroBr(juros) - Number(calculo.juros)) > 0.05);

  async function confirmar(e) {
    e.preventDefault();
    setOcupado(true);
    setErro(null);
    try {
      exigir(await supabase.rpc("baixar_cobranca", { p_id: k.id, p_data: data, p_destino: destino, p_multa: numeroBr(multa), p_juros: numeroBr(juros), p_motivo: ajustado ? motivo.trim() : null }));
      avisar(`Cobrança nº ${k.numero} baixada: ${reais(total)}.`);
      recarregar();
      aoFechar();
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Janela titulo={`Baixar cobrança nº ${k.numero}`} aoFechar={aoFechar}>
      <form className="formulario" onSubmit={confirmar}>
        <div className="grade-campos">
          <label className="campo">Data do pagamento<input type="date" required max={hojeIso()} value={data} onChange={(e) => setData(e.target.value)} /></label>
          <label className="campo">O dinheiro entrou no
            <select value={destino} onChange={(e) => setDestino(e.target.value)}><option value="conta">Banco (conta)</option><option value="caixa">Caixa do escritório</option></select>
          </label>
        </div>
        {!calculo ? <Carregando linhas={2} /> : (
          <>
            <p className="pequeno" style={{ margin: 0 }}>
              Vencimento {dataCurta(k.vencimento)}{calculo.vencimento_util !== k.vencimento ? ` (dia útil: ${dataCurta(calculo.vencimento_util)})` : ""} ·{" "}
              {calculo.dias_atraso > 0 ? <b className="texto-alerta">{calculo.dias_atraso} dia(s) de atraso</b> : "em dia"}
            </p>
            <div className="grade-campos">
              <label className="campo">Valor da cobrança<input value={reais(calculo.valor)} disabled /></label>
              <label className="campo">Multa (R$)<input inputMode="decimal" value={multa} onChange={(e) => setMulta(e.target.value)} /></label>
              <label className="campo">Juros (R$)<input inputMode="decimal" value={juros} onChange={(e) => setJuros(e.target.value)} /></label>
              {Number(calculo.desconto) > 0 && <label className="campo">Desconto de pontualidade<input value={reais(calculo.desconto)} disabled /></label>}
            </div>
            <p style={{ margin: 0 }}>Total recebido: <b>{reais(total)}</b></p>
            <p className="mudo pequeno" style={{ margin: 0 }}>Multa e juros calculados pelas regras do contrato; dá para alterar antes de confirmar, com o motivo. Pagamento parcial não é aceito: a baixa é sempre do total.</p>
            {ajustado && (
              <label className="campo">Motivo da alteração
                <input required minLength={5} maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: multa perdoada pelo gestor" />
              </label>
            )}
          </>
        )}
        <Erro mensagem={erro} />
        <button type="submit" className="botao" disabled={ocupado || !calculo || (ajustado && motivo.trim().length < 5)}>{ocupado ? "Baixando…" : "Confirmar baixa"}</button>
      </form>
    </Janela>
  );
}
