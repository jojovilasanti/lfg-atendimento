// Módulo de Locação (substitui o Unilocweb). Só gestor e administrativo; o
// banco recusa o resto (interno.acessa_locacao). Etapa 1: a base do módulo,
// com os parâmetros padrão dos contratos e as unidades de captação.
// Plano completo: documentos/locacao/fase-0-plano.md.
import { useEffect, useState } from "react";
import Segmento from "../base/Segmento.jsx";
import Contador from "../base/Contador.jsx";
import { REFERENCIAS_COBRANCA, REFERENCIAS_REPASSE, reais } from "../locacao.js";
import { useAviso } from "../base/Avisos.jsx";
import { Carregando, dataHora, Erro, Interruptor, useCarregar } from "../comum.jsx";
import { useSessao } from "../sessao.jsx";
import { exigir, mensagemDeErro, supabase } from "../supabase.js";

const PARTES = [
  ["visao", "Visão geral"],
  ["parametros", "Parâmetros padrão"],
  ["unidades", "Unidades"],
  ["feriados", "Feriados"],
  ["historico", "Histórico"],
  ["importacao", "Importar do Unilocweb"],
];

// As etapas do plano, na ordem. "pronta" só muda quando a etapa vai ao ar.
const ETAPAS = [
  [1, "Base do módulo", "Acesso só da gestão, parâmetros padrão, unidades e histórico de alterações", "pronta"],
  [2, "Pessoas e imóveis administrados", "Cadastro com CPF/CNPJ, dados bancários e PIX; locadores com % de cada um", "pronta"],
  [3, "Importação do Unilocweb", "Pessoas, imóveis e contratos que já existem, com tela de pendências", "pronta"],
  [4, "Contratos", "Cadastro com simulação dos períodos, ativação e painel da locação", "pronta"],
  [5, "Contratos padrão", "Geração do contrato preenchido a partir dos modelos da LFG"],
  [6, "Reajustes", "Índices econômicos e reajuste em lote com histórico", "pronta"],
  [7, "Lançamentos", "IPTU, condomínio, seguros, acordos e parcelas", "pronta"],
  [8, "Cobrança", "Emissão individual e em lote, baixa com multa e juros", "pronta"],
  [9, "Financeiro", "Contas a pagar, plano de contas e controle de caixa", "pronta"],
  [10, "Repasses", "Por locador, por imóvel e em lote, com IRRF", "pronta"],
  [11, "Rescisões", "Cálculo da rescisão, estornos e imóvel de volta ao site", "pronta"],
  [12, "Relatórios e e-mails", "Recibos, informe de IR, DIMOB e listagens", "pronta"],
  [13, "Banco e notas fiscais", "Boleto, PIX, retorno do banco e NFS-e (escolha no fim do projeto)"],
  [14, "Vistoria", "Laudos de entrada e saída com fotos", "pronta"],
];

const INDICES = ["IGP-M", "IPCA", "INPC", "IVAR", "IGP-DI", "FIXO"];

export default function Locacao() {
  const [parte, setParte] = useState("visao");
  return (
    <section className="vista" aria-labelledby="t-locacao">
      <div className="cabeca-vista">
        <div>
          <h2 id="t-locacao">Locação</h2>
          <p>Contratos de aluguel, cobrança, repasse aos proprietários e rescisões. Só a gestão vê esta área.</p>
        </div>
      </div>
      <Segmento rotulo="Partes da Locação" valor={parte} aoMudar={setParte} opcoes={PARTES.map(([id, rotulo]) => ({ id, rotulo }))} />
      {parte === "visao" && <VisaoGeral />}
      {parte === "parametros" && <Parametros />}
      {parte === "unidades" && <Unidades />}
      {parte === "feriados" && <Feriados />}
      {parte === "historico" && <Historico />}
      {parte === "importacao" && <><Importacao /><ImportacaoLancamentos /></>}
    </section>
  );
}

// Números dos contratos (locacao_indicadores). Cada cartão abre a lista filtrada.
const INDICADORES = [
  ["ativos", "Contratos ativos", "", null],
  ["novos", "Novos nos últimos 30 dias", "destaque", "novos"],
  ["reajuste", "Reajuste até o fim do mês", "", "reajuste"],
  ["vencendo", "Vencem em até 15 dias", "alerta", "vencendo"],
  ["vencidos", "Vigência vencida", "alerta", "vencidos"],
  ["sem_garantia", "Sem garantia", "alerta", "sem_garantia"],
  ["rascunhos", "Rascunhos", "", null],
  ["rescisoes_abertas", "Rescisões em aberto", "alerta", null],
  ["rescisoes_executadas", "Rescisões executadas", "", null],
];

function NumerosDosContratos() {
  const { versao } = useSessao();
  const { dados, erro } = useCarregar(async () => exigir(await supabase.rpc("locacao_indicadores")), [versao]);
  if (erro) return <Erro mensagem={erro} />;
  return (
    <div className="indicadores indicadores-locacao">
      {INDICADORES.map(([chave, rotulo, cor, filtro]) => (
        <a key={chave} className={`indicador clicavel ${cor}`} href={chave === "reajuste" ? "#reajustes" : chave.startsWith("rescisoes") ? "#rescisoes" : filtro ? `#contratos?f=${filtro}` : "#contratos"}>
          <span className="rotulo">{rotulo}</span>
          <b>{dados ? <Contador valor={dados[chave] ?? 0} /> : "…"}</b>
        </a>
      ))}
    </div>
  );
}

function VisaoGeral() {
  return (
    <>
    <NumerosDosContratos />
    <div className="painel">
      <h3>Como o módulo vai ficando pronto</h3>
      <p className="mudo pequeno" style={{ marginTop: 0 }}>
        O Unilocweb continua sendo o oficial até a troca (prevista para maio de 2027). Cada etapa é mostrada e aprovada antes de ir ao ar.
      </p>
      <ol className="etapas-locacao">
        {ETAPAS.map(([n, titulo, texto, situacao]) => (
          <li key={n} className={situacao === "pronta" ? "pronta" : ""}>
            <span className="etapa-numero" aria-hidden="true">{situacao === "pronta" ? "✓" : n}</span>
            <div>
              <b>{titulo}</b>
              <span className="mudo pequeno">{texto}</span>
            </div>
            <span className={`etiqueta ${situacao === "pronta" ? "pronto" : "pendente"}`}>{situacao === "pronta" ? "no ar" : "em breve"}</span>
          </li>
        ))}
      </ol>
    </div>
    </>
  );
}

function Parametros() {
  const avisar = useAviso();
  const { versao } = useSessao();
  const { dados, erro } = useCarregar(async () => {
    const linha = exigir(await supabase.from("configuracoes").select("valor, atualizado_em").eq("chave", "locacao_padroes").maybeSingle());
    return linha;
  }, [versao]);
  const [campos, setCampos] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [erroSalvar, setErroSalvar] = useState(null);
  useEffect(() => {
    if (dados?.valor && !campos) setCampos(dados.valor);
  }, [dados, campos]);

  if (erro) return <Erro mensagem={erro} />;
  if (!campos) return <Carregando />;
  const numero = (chave) => (e) => setCampos({ ...campos, [chave]: e.target.value === "" ? "" : Number(e.target.value) });
  const escolha = (chave) => (e) => setCampos({ ...campos, [chave]: e.target.value });

  async function salvar(evento) {
    evento.preventDefault();
    setOcupado(true);
    setErroSalvar(null);
    try {
      const { confirmado: _ignorar, ...valor } = campos;
      exigir(await supabase.rpc("salvar_locacao_padroes", { p_valor: valor }));
      setCampos({ ...campos, confirmado: true });
      avisar("Parâmetros padrão salvos.");
    } catch (e) {
      setErroSalvar(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <form className="painel formulario" onSubmit={salvar}>
      {!campos.confirmado && (
        <p className="aviso-locacao">
          Estes são os valores da tela de referência. Confira e ajuste para o que a LFG usa; ao salvar, eles passam a valer para os contratos novos.
        </p>
      )}
      <p className="mudo pequeno" style={{ margin: 0 }}>Valem como ponto de partida de cada contrato novo. Em cada contrato dá para mudar.</p>

      <h3 style={{ margin: "8px 0 0" }}>Prazo e reajuste</h3>
      <div className="grade-3">
        <label className="campo">Prazo do contrato (meses)<input type="number" min={1} max={240} required value={campos.prazo_meses} onChange={numero("prazo_meses")} /></label>
        <label className="campo">Reajuste a cada (meses)<input type="number" min={1} max={60} required value={campos.reajuste_meses} onChange={numero("reajuste_meses")} /></label>
        <label className="campo">Índice de reajuste
          <select value={campos.indice} onChange={escolha("indice")}>{INDICES.map((i) => <option key={i} value={i}>{i === "FIXO" ? "Percentual fixo" : i}</option>)}</select>
        </label>
      </div>

      <h3 style={{ margin: "8px 0 0" }}>Cobrança e repasse</h3>
      <div className="grade-2">
        <label className="campo">Dia da cobrança do locatário
          <span className="campo-par">
            <select value={String(campos.dia_cobranca)} onChange={numero("dia_cobranca")} aria-label="Dia da cobrança">
              {[...new Set(["5", "10", String(campos.dia_cobranca)])].map((d) => <option key={d} value={d}>Dia {d.padStart(2, "0")}</option>)}
            </select>
            <select value={campos.cobranca_referencia} onChange={escolha("cobranca_referencia")} aria-label="Quando vence">
              {REFERENCIAS_COBRANCA.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
            </select>
          </span>
        </label>
        <label className="campo">{campos.repasse_referencia === "dias_uteis_recebimento" ? "Repasse ao locador (dias úteis)" : "Dia do repasse ao locador"}
          <span className="campo-par">
            <input type="number" min={1} max={31} required value={campos.dia_repasse} onChange={numero("dia_repasse")} aria-label="Dia ou dias úteis do repasse" />
            <select value={campos.repasse_referencia} onChange={escolha("repasse_referencia")} aria-label="Quando repassa">
              {REFERENCIAS_REPASSE.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
            </select>
          </span>
        </label>
        <label className="campo">Dia do início do período<input type="number" min={1} max={31} required value={campos.dia_inicio_periodo ?? 1} onChange={numero("dia_inicio_periodo")} /></label>
        <label className="campo">Desconto de pontualidade (%)<input type="number" min={0} max={100} step="0.01" required value={campos.desconto_pontualidade} onChange={numero("desconto_pontualidade")} /></label>
      </div>

      <h3 style={{ margin: "8px 0 0" }}>Taxas da imobiliária</h3>
      <div className="grade-3">
        <label className="campo">Taxa de administração<input type="number" min={0} step="0.01" required value={campos.taxa_administracao} onChange={numero("taxa_administracao")} /></label>
        <label className="campo">Calculada sobre
          <select value={campos.taxa_base} onChange={escolha("taxa_base")}>
            <option value="percentual_aluguel">% do aluguel</option>
            <option value="percentual_cobranca">% do total cobrado</option>
            <option value="valor_fixo">Valor fixo (R$)</option>
          </select>
        </label>
        <label className="campo">Taxa de intermediação (% do 1º aluguel)<input type="number" min={0} max={200} step="0.01" required value={campos.taxa_intermediacao} onChange={numero("taxa_intermediacao")} /></label>
      </div>

      <h3 style={{ margin: "8px 0 0" }}>Atraso</h3>
      <div className="grade-3">
        <label className="campo">Multa por atraso (%)<input type="number" min={0} max={100} step="0.01" required value={campos.multa_percentual} onChange={numero("multa_percentual")} /></label>
        <label className="campo">Forma da multa
          <select value={campos.multa_forma} onChange={escolha("multa_forma")}>
            <option value="integral">Integral após o vencimento</option>
            <option value="diaria_30">Diária até 30 dias após o vencimento</option>
          </select>
        </label>
        <label className="campo">Multa sobre
          <select value={campos.multa_base} onChange={escolha("multa_base")}>
            <option value="total">Valor total da cobrança</option>
            <option value="aluguel">Só o aluguel</option>
          </select>
        </label>
        <label className="campo">Multa a partir do dia (após o vencimento)<input type="number" min={0} max={60} required value={campos.multa_a_partir_dia} onChange={numero("multa_a_partir_dia")} /></label>
        <label className="campo">Juros de mora (%)<input type="number" min={0} step="0.001" required value={campos.juros_percentual} onChange={numero("juros_percentual")} /></label>
        <label className="campo">Juros
          <select value={campos.juros_periodo} onChange={escolha("juros_periodo")}>
            <option value="dia">Ao dia</option>
            <option value="mes">Ao mês</option>
          </select>
        </label>
        <label className="campo">Juros a partir do dia (após o vencimento)<input type="number" min={0} max={60} required value={campos.juros_a_partir_dia} onChange={numero("juros_a_partir_dia")} /></label>
      </div>

      <h3 style={{ margin: "8px 0 0" }}>Rescisão</h3>
      <div className="grade-3">
        <label className="campo">Multa rescisória (nº de aluguéis)<input type="number" min={0} max={12} step="0.5" required value={campos.multa_rescisoria_alugueis} onChange={numero("multa_rescisoria_alugueis")} /></label>
      </div>

      <Erro mensagem={erroSalvar} />
      <div className="atalhos" style={{ justifyContent: "space-between", alignItems: "center" }}>
        <span className="mudo pequeno">{dados?.atualizado_em ? `Última alteração em ${dataHora(dados.atualizado_em)}` : ""}</span>
        <button type="submit" className="botao" disabled={ocupado}>{ocupado ? "Salvando…" : "Salvar parâmetros"}</button>
      </div>
    </form>
  );
}

function Unidades() {
  const avisar = useAviso();
  const [rodada, setRodada] = useState(0);
  const { dados, erro } = useCarregar(async () => exigir(await supabase.from("locacao_unidades").select("id, nome, ativa").order("nome")), [rodada]);
  const [nova, setNova] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erroAcao, setErroAcao] = useState(null);

  async function salvar(id, nome, ativa) {
    setOcupado(true);
    setErroAcao(null);
    try {
      exigir(await supabase.rpc("salvar_locacao_unidade", { p_id: id, p_nome: nome, p_ativa: ativa }));
      setRodada((n) => n + 1);
      return true;
    } catch (e) {
      setErroAcao(mensagemDeErro(e));
      return false;
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="painel formulario">
      <p className="mudo pequeno" style={{ margin: 0 }}>Unidade que captou cada contrato. Aparece no cadastro do contrato e nos relatórios.</p>
      <Erro mensagem={erro || erroAcao} />
      {!dados ? <Carregando /> : (
        <ul className="lista unidades-locacao">
          {dados.map((u) => (
            <li key={u.id}>
              <b>{u.nome}</b>
              <label className="linha-interruptor" style={{ alignItems: "center" }}>
                <Interruptor ligado={u.ativa} aoMudar={(ligada) => salvar(u.id, u.nome, ligada)} rotulo={`${u.ativa ? "Desativar" : "Ativar"} a unidade ${u.nome}`} desativado={ocupado} />
                <span className="pequeno mudo">{u.ativa ? "ativa" : "desativada"}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <form className="atalhos" onSubmit={async (e) => { e.preventDefault(); if (await salvar(null, nova, true)) { avisar(`Unidade ${nova.trim()} criada.`); setNova(""); } }}>
        <label className="campo" style={{ flex: 1, margin: 0 }}>
          <span className="invisivel">Nome da nova unidade</span>
          <input placeholder="Nova unidade (ex.: Filial Centro)" maxLength={80} value={nova} onChange={(e) => setNova(e.target.value)} />
        </label>
        <button type="submit" className="botao secundario" disabled={ocupado || nova.trim().length < 2}>Adicionar</button>
      </form>
    </div>
  );
}

// Feriados que entram na conta dos dias úteis (vencimento e repasse). Vêm
// prontos de 2026 a 2040 (nacionais, sem expediente bancário, MS e Campo
// Grande); a gestão inclui, muda ou tira datas. Regras no banco
// (salvar_feriado, excluir_feriado).
const TIPOS_DE_FERIADO = [
  ["nacional", "Nacional"],
  ["bancario", "Sem expediente bancário"],
  ["estadual", "Estadual (MS)"],
  ["municipal", "Municipal (Campo Grande)"],
];
const NOME_DO_TIPO_DE_FERIADO = Object.fromEntries(TIPOS_DE_FERIADO);
const DIAS_DA_SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const diaDaSemanaDe = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay();
const ehFimDeSemana = (iso) => [0, 6].includes(diaDaSemanaDe(iso));
const dataDoFeriado = (iso) => `${DIAS_DA_SEMANA[diaDaSemanaDe(iso)]}, ${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const vazioFeriado = (ano) => ({ original: null, data: `${ano}-01-01`, nome: "", abrangencia: "municipal" });

function Feriados() {
  const avisar = useAviso();
  const anoAtual = new Date().getFullYear();
  const [ano, setAno] = useState(anoAtual);
  const [rodada, setRodada] = useState(0);
  const { dados, erro } = useCarregar(async () => exigir(await supabase
    .from("feriados").select("data, nome, abrangencia")
    .gte("data", `${ano}-01-01`).lte("data", `${ano}-12-31`).order("data")), [ano, rodada]);
  const [editando, setEditando] = useState(null); // { original, data, nome, abrangencia }
  const [apagando, setApagando] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [erroAcao, setErroAcao] = useState(null);

  async function agir(acao, mensagem) {
    setOcupado(true);
    setErroAcao(null);
    try {
      await acao();
      avisar(mensagem);
      setEditando(null);
      setApagando(null);
      setRodada((n) => n + 1);
    } catch (e) {
      setErroAcao(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }
  const salvar = (e) => {
    e.preventDefault();
    const f = editando;
    agir(async () => {
      exigir(await supabase.rpc("salvar_feriado", { p_data_original: f.original, p_data: f.data, p_nome: f.nome, p_abrangencia: f.abrangencia }));
      if (Number(f.data.slice(0, 4)) !== ano) setAno(Number(f.data.slice(0, 4)));
    }, f.original ? "Feriado alterado." : "Feriado incluído.");
  };

  return (
    <div className="painel formulario">
      <p className="mudo pequeno" style={{ margin: 0 }}>
        Dias úteis são de segunda a sexta, sem estes feriados. Eles mudam o vencimento e o dia do repasse que caem num feriado.
        Uma mudança vale para os próximos cálculos: cobranças e repasses já gerados continuam como estão.
      </p>
      <div className="cabeca-feriados">
        <div className="navegar-calendario" role="group" aria-label="Ano">
          <button type="button" className="botao secundario pequeno" onClick={() => setAno((a) => a - 1)} aria-label="Ano anterior">‹</button>
          <b className="titulo-periodo">{ano}</b>
          <button type="button" className="botao secundario pequeno" onClick={() => setAno((a) => a + 1)} aria-label="Próximo ano">›</button>
          {ano !== anoAtual && <button type="button" className="link-botao pequeno" onClick={() => setAno(anoAtual)}>Voltar a {anoAtual}</button>}
        </div>
        {!editando && <button type="button" className="botao" onClick={() => { setErroAcao(null); setEditando(vazioFeriado(ano)); }}>Incluir feriado</button>}
      </div>

      {editando && (
        <form className="form-feriado" onSubmit={salvar}>
          <b>{editando.original ? "Alterar feriado" : "Novo feriado"}</b>
          <div className="grade-prazos">
            <label className="campo">Data<input type="date" required value={editando.data} onChange={(e) => setEditando({ ...editando, data: e.target.value })} /></label>
            <label className="campo">Nome<input required minLength={2} maxLength={120} value={editando.nome} onChange={(e) => setEditando({ ...editando, nome: e.target.value })} placeholder="Ex.: Ponto facultativo municipal" /></label>
            <label className="campo">Tipo
              <select value={editando.abrangencia} onChange={(e) => setEditando({ ...editando, abrangencia: e.target.value })}>
                {TIPOS_DE_FERIADO.map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}
              </select>
            </label>
          </div>
          {editando.data && ehFimDeSemana(editando.data) && <p className="aviso-locacao" style={{ margin: 0 }}>Essa data cai num fim de semana, que já não é dia útil: o feriado não muda nenhuma conta.</p>}
          <div className="atalhos" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="botao secundario" onClick={() => setEditando(null)} disabled={ocupado}>Cancelar</button>
            <button type="submit" className="botao" disabled={ocupado}>{ocupado ? "Salvando…" : "Salvar"}</button>
          </div>
        </form>
      )}

      <Erro mensagem={erro || erroAcao} />
      {!dados ? <Carregando /> : !dados.length ? (
        <p className="mudo" style={{ margin: 0 }}>Nenhum feriado em {ano}.</p>
      ) : (
        <ul className="lista-feriados entra-lista">
          {dados.map((f) => (
            <li key={f.data} className={ehFimDeSemana(f.data) ? "fim-de-semana" : ""}>
              <span className="data-feriado dado">{dataDoFeriado(f.data)}</span>
              <span className="nome-feriado">
                <b>{f.nome}</b>
                <span className="mudo pequeno">{NOME_DO_TIPO_DE_FERIADO[f.abrangencia] ?? f.abrangencia}{ehFimDeSemana(f.data) ? " · cai no fim de semana" : ""}</span>
              </span>
              <span className="acoes-feriado">
                {apagando === f.data ? (
                  <>
                    <button type="button" className="botao perigo pequeno" disabled={ocupado} onClick={() => agir(async () => exigir(await supabase.rpc("excluir_feriado", { p_data: f.data })), "Feriado tirado.")}>Confirmar</button>
                    <button type="button" className="botao secundario pequeno" onClick={() => setApagando(null)}>Não</button>
                  </>
                ) : (
                  <>
                    <button type="button" className="botao secundario pequeno" onClick={() => { setErroAcao(null); setEditando({ original: f.data, data: f.data, nome: f.nome, abrangencia: f.abrangencia }); }}>Alterar</button>
                    <button type="button" className="botao secundario pequeno" onClick={() => setApagando(f.data)} aria-label={`Tirar ${f.nome}`}>Tirar</button>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const NOME_DA_TABELA = { locacao_unidades: "Unidade", configuracoes: "Parâmetros padrão", feriados: "Feriado", contrato_documentos: "Documento do contrato" };
const NOME_DA_ACAO = { criar: "criou", alterar: "alterou", excluir: "excluiu" };

function Historico() {
  const { versao } = useSessao();
  const { dados, erro } = useCarregar(async () => {
    const [rLinhas, rEquipe] = await Promise.all([
      supabase.from("locacao_auditoria").select("id, tabela, registro_id, acao, antes, depois, corretor_id, criado_em").order("criado_em", { ascending: false }).limit(100),
      supabase.from("corretores").select("id, nome"),
    ]);
    return { linhas: exigir(rLinhas), nomes: new Map(exigir(rEquipe).map((c) => [c.id, c.nome])) };
  }, [versao]);
  if (erro) return <Erro mensagem={erro} />;
  if (!dados) return <Carregando />;
  return (
    <div className="painel">
      <p className="mudo pequeno" style={{ marginTop: 0 }}>Toda alteração na Locação fica registrada aqui: quem fez, o quê e quando. As operações financeiras também vão entrar.</p>
      {dados.linhas.length === 0 ? <p className="mudo" style={{ margin: 0 }}>Nada alterado ainda.</p> : (
        <ul className="lista historico-locacao">
          {dados.linhas.map((l) => (
            <li key={l.id}>
              <span className="dado pequeno">{dataHora(l.criado_em)}</span>
              <span><b>{dados.nomes.get(l.corretor_id) ?? "Sistema"}</b> {NOME_DA_ACAO[l.acao]} {(NOME_DA_TABELA[l.tabela] ?? l.tabela).toLowerCase()}{(l.depois ?? l.antes)?.nome ? `: ${(l.depois ?? l.antes).nome}` : ""}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Importação do Unilocweb (Etapa 3). O arquivo importacao.json sai do script
// scripts/locacao/previa_importacao_unilocweb.py, a partir das planilhas
// exportadas do Unilocweb. Primeiro "Ensaiar" (faz e desfaz); depois "Gravar".
// Rodar de novo não duplica nada.
const NOMES_DA_IMPORTACAO = [
  ["contratos_importados", "Contratos"], ["imoveis_novos", "Imóveis novos"], ["pessoas_novas", "Pessoas novas"],
  ["pessoas_existentes", "Pessoas que já existiam"], ["periodos", "Períodos gerados"], ["ja_importados", "Já importados antes"],
];

function Importacao() {
  const avisar = useAviso();
  const { recarregar } = useSessao();
  const [arquivo, setArquivo] = useState(null);
  const [contratos, setContratos] = useState(null);
  const [resultado, setResultado] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState(null);

  async function escolher(e) {
    const f = e.target.files?.[0];
    setResultado(null);
    setErro(null);
    setContratos(null);
    setArquivo(f ?? null);
    if (!f) return;
    try {
      const lista = JSON.parse(await f.text());
      if (!Array.isArray(lista) || !lista.every((c) => c && c.origem_codigo)) throw new Error("Esse arquivo não é a lista de contratos da prévia (importacao.json).");
      setContratos(lista);
    } catch (falha) {
      setErro(falha instanceof SyntaxError ? "Não consegui ler o arquivo. Escolha o importacao.json gerado pela prévia." : mensagemDeErro(falha));
    }
  }

  async function rodar(gravar) {
    if (gravar && !window.confirm(`Gravar ${contratos.length} contratos do Unilocweb no sistema? Depois do ensaio, isso grava de verdade.`)) return;
    setOcupado(true);
    setErro(null);
    try {
      const r = exigir(await supabase.rpc("importar_unilocweb", { p_contratos: contratos, p_gravar: gravar }));
      setResultado(r);
      if (gravar) {
        avisar(`${r.contratos_importados} contratos importados.`);
        recarregar();
      }
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="painel formulario">
      <h3 style={{ margin: 0 }}>Importar do Unilocweb</h3>
      <p className="mudo pequeno" style={{ margin: 0 }}>
        Escolha o arquivo <b>importacao.json</b> (gerado pela prévia a partir das planilhas do Unilocweb). Primeiro clique em <b>Ensaiar</b>: o sistema faz a importação e desfaz no fim, só para mostrar o resultado. Se estiver certo, clique em <b>Gravar</b>. Rodar de novo não duplica nada.
      </p>
      <label className="campo" style={{ maxWidth: 420 }}>Arquivo da prévia
        <input type="file" accept=".json,application/json" onChange={escolher} disabled={ocupado} />
      </label>
      {contratos && <p className="pequeno" style={{ margin: 0 }}>{arquivo?.name}: <b>{contratos.length}</b> contratos no arquivo.</p>}
      <Erro mensagem={erro} />
      <div className="atalhos">
        <button type="button" className="botao secundario" disabled={!contratos || ocupado} onClick={() => rodar(false)}>{ocupado ? "Processando…" : "Ensaiar"}</button>
        <button type="button" className="botao" disabled={!contratos || ocupado || !resultado || resultado.gravado} onClick={() => rodar(true)}>Gravar</button>
      </div>
      {resultado && (
        <>
          <p className={resultado.gravado ? "etiqueta pronto" : "aviso-locacao"} style={{ margin: 0, alignSelf: "flex-start" }}>
            {resultado.gravado ? "Importação gravada." : "Ensaio: nada foi gravado. Confira e clique em Gravar."}
          </p>
          <div className="indicadores indicadores-locacao">
            {NOMES_DA_IMPORTACAO.map(([chave, rotulo]) => (
              <div key={chave} className="indicador"><span className="rotulo">{rotulo}</span><b><Contador valor={resultado[chave] ?? 0} /></b></div>
            ))}
          </div>
          {resultado.erros?.length > 0 && (
            <div>
              <h4 style={{ margin: "4px 0" }}>Não entraram ({resultado.erros.length})</h4>
              <ul className="lista">
                {resultado.erros.map((x) => <li key={x.contrato} className="pequeno"><b className="dado">{x.contrato}</b> — {x.erro}</li>)}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// Lançamentos em aberto do Unilocweb (IPTU, seguro fiança, condomínio...),
// gerados por scripts/locacao/previa_lancamentos_unilocweb.py (lancamentos.json).
// Os contratos precisam ter sido importados antes.
function ImportacaoLancamentos() {
  const avisar = useAviso();
  const { recarregar } = useSessao();
  const [arquivo, setArquivo] = useState(null);
  const [itens, setItens] = useState(null);
  const [resultado, setResultado] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState(null);

  async function escolher(e) {
    const f = e.target.files?.[0];
    setResultado(null);
    setErro(null);
    setItens(null);
    setArquivo(f ?? null);
    if (!f) return;
    try {
      const lista = JSON.parse(await f.text());
      if (!Array.isArray(lista) || !lista.every((x) => x && x.origem_codigo && x.conta_codigo)) throw new Error("Esse arquivo não é a lista de lançamentos da prévia (lancamentos.json).");
      setItens(lista);
    } catch (falha) {
      setErro(falha instanceof SyntaxError ? "Não consegui ler o arquivo. Escolha o lancamentos.json gerado pela prévia." : mensagemDeErro(falha));
    }
  }

  async function rodar(gravar) {
    if (gravar && !window.confirm(`Gravar ${itens.length} lançamentos do Unilocweb? Depois do ensaio, isso grava de verdade.`)) return;
    setOcupado(true);
    setErro(null);
    try {
      const r = exigir(await supabase.rpc("importar_lancamentos_unilocweb", { p_itens: itens, p_gravar: gravar }));
      setResultado(r);
      if (gravar) {
        avisar(`${r.lancamentos_importados} lançamentos importados.`);
        recarregar();
      }
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  const total = itens?.reduce((s, x) => s + Number(x.valor), 0) ?? 0;
  return (
    <div className="painel formulario">
      <h3 style={{ margin: 0 }}>Importar lançamentos do Unilocweb</h3>
      <p className="mudo pequeno" style={{ margin: 0 }}>
        Escolha o arquivo <b>lancamentos.json</b> (gerado pela prévia a partir do relatório Lançamentos de Contratos). Entram só os lançamentos em aberto. Primeiro <b>Ensaiar</b>, depois <b>Gravar</b>. Rodar de novo não duplica nada.
      </p>
      <label className="campo" style={{ maxWidth: 420 }}>Arquivo dos lançamentos
        <input type="file" accept=".json,application/json" onChange={escolher} disabled={ocupado} />
      </label>
      {itens && <p className="pequeno" style={{ margin: 0 }}>{arquivo?.name}: <b>{itens.length}</b> lançamentos, somando <b>{reais(total)}</b>.</p>}
      <Erro mensagem={erro} />
      <div className="atalhos">
        <button type="button" className="botao secundario" disabled={!itens || ocupado} onClick={() => rodar(false)}>{ocupado ? "Processando…" : "Ensaiar"}</button>
        <button type="button" className="botao" disabled={!itens || ocupado || !resultado || resultado.gravado} onClick={() => rodar(true)}>Gravar</button>
      </div>
      {resultado && (
        <>
          <p className={resultado.gravado ? "etiqueta pronto" : "aviso-locacao"} style={{ margin: 0, alignSelf: "flex-start" }}>
            {resultado.gravado ? "Lançamentos gravados." : "Ensaio: nada foi gravado. Confira e clique em Gravar."}
          </p>
          <div className="indicadores indicadores-locacao">
            <div className="indicador destaque"><span className="rotulo">Lançamentos</span><b><Contador valor={resultado.lancamentos_importados ?? 0} /></b></div>
            <div className="indicador"><span className="rotulo">Valor</span><b className="pequeno">{reais(resultado.valor_total)}</b></div>
            <div className="indicador"><span className="rotulo">Já importados antes</span><b><Contador valor={resultado.ja_importados ?? 0} /></b></div>
            <div className="indicador"><span className="rotulo">Não entraram</span><b><Contador valor={resultado.erros?.length ?? 0} /></b></div>
          </div>
          {Object.keys(resultado.por_conta ?? {}).length > 0 && (
            <p className="pequeno" style={{ margin: 0 }}>Por conta: {Object.entries(resultado.por_conta).sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c} (${n})`).join(" · ")}</p>
          )}
          {resultado.erros?.length > 0 && (
            <ul className="lista">
              {resultado.erros.map((x, i) => <li key={i} className="pequeno"><b className="dado">{x.contrato}</b> — {x.erro}</li>)}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
