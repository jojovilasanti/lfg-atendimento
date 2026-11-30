// Etapa 7 da Locação: lançamentos dos contratos (IPTU, condomínio, seguros,
// acordos, consumo, reparos, descontos...). Mesmo modelo do Unilocweb: conta do
// plano de contas (grupo 3), débito de quem, crédito para quem, vencimento e
// valor; parcelado vira vários lançamentos. A cobrança (Etapa 8) e o repasse
// (Etapa 10) vão ler esta lista.
import { useMemo, useState } from "react";
import Segmento from "../base/Segmento.jsx";
import Etapas from "../base/Etapas.jsx";
import { useAviso } from "../base/Avisos.jsx";
import { Carregando, Erro, hojeIso, useCarregar } from "../comum.jsx";
import { Janela } from "../crm.jsx";
import { useSessao } from "../sessao.jsx";
import { exigir, mensagemDeErro, supabase } from "../supabase.js";
import { reais } from "../locacao.js";

export const PARTES_LANCAMENTO = { locatario: "Locatário", locador: "Locador", imobiliaria: "Imobiliária", terceiro: "Terceiro" };

// Atalhos por tipo: conta e lados já preenchidos (dá para mudar no passo 3).
const TIPOS = [
  { id: "iptu", nome: "IPTU", conta: "3.1.3", debito: "locatario", credito: "terceiro", ajuda: "Cobrado do locatário; a imobiliária paga a prefeitura." },
  { id: "condominio", nome: "Condomínio", conta: "3.1.2", debito: "locatario", credito: "terceiro", ajuda: "Cobrado do locatário; a imobiliária paga o condomínio." },
  { id: "seguro_incendio", nome: "Seguro incêndio", conta: "3.1.8", debito: "locatario", credito: "terceiro", ajuda: "Cobrado do locatário; a imobiliária paga a seguradora." },
  { id: "seguro_fianca", nome: "Seguro fiança", conta: "3.1.7", debito: "locatario", credito: "terceiro", ajuda: "Parcelas do seguro fiança cobradas com o aluguel." },
  { id: "acordo", nome: "Acordo / parcelamento", conta: "3.1.12", debito: "locatario", credito: "locador", ajuda: "Dívida do locatário parcelada; o valor vai para o locador." },
  { id: "consumo", nome: "Água, luz ou gás", conta: "3.1.5", debito: "locatario", credito: "terceiro", ajuda: "Conta de consumo paga pela imobiliária e cobrada do locatário." },
  { id: "reparo", nome: "Reparo / benfeitoria", conta: "3.1.9", debito: "locador", credito: "terceiro", ajuda: "Pago pela imobiliária e descontado no repasse do locador." },
  { id: "desconto", nome: "Desconto ao locatário", conta: "3.1.14", debito: "locador", credito: "locatario", ajuda: "Abate da cobrança do locatário e do repasse do locador." },
  { id: "avulso", nome: "Outro", conta: "3.1.25", debito: "locatario", credito: "locador", ajuda: "Escolha a conta e os lados." },
];
const NOME_DO_TIPO = Object.fromEntries(TIPOS.map((t) => [t.id, t.nome]));
const FILTROS = [["abertos", "Em aberto"], ["vencidos", "Vencidos"], ["cancelados", "Cancelados"], ["todos", "Todos"]];

const dataCurta = (d) => (d ? d.split("-").reverse().join("/") : "—");
const numeroBr = (texto) => Number(String(texto ?? "").replace(/\./g, "").replace(",", "."));
const somarMeses = (iso, n) => {
  const [a, m, d] = iso.split("-").map(Number);
  const alvo = new Date(Date.UTC(a, m - 1 + n, 1));
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  alvo.setUTCDate(Math.min(d, ultimo));
  return alvo.toISOString().slice(0, 10);
};
const filtroDoEndereco = (chave) => new URLSearchParams(location.hash.split("?")[1] ?? "").get(chave);

export default function Lancamentos({ aberto, ir }) {
  if (aberto === "novo") return <NovoLancamento contratoInicial={filtroDoEndereco("contrato")} voltar={() => history.length > 1 ? history.back() : ir("lancamentos")} />;
  // A chave refaz a lista quando o endereço troca o contrato filtrado.
  return <ListaDeLancamentos key={filtroDoEndereco("contrato") ?? "todos"} ir={ir} />;
}

function ListaDeLancamentos() {
  const avisar = useAviso();
  const { versao, recarregar } = useSessao();
  const [filtro, setFiltro] = useState("abertos");
  const [busca, setBusca] = useState("");
  const [contrato] = useState(() => filtroDoEndereco("contrato"));
  const [editando, setEditando] = useState(null);
  const [erro, setErro] = useState(null);
  const hoje = hojeIso();

  const { dados, erro: erroAoCarregar } = useCarregar(async () => {
    let consulta = supabase.from("contrato_lancamentos")
      .select("id, contrato_id, conta_codigo, tipo, descricao, vencimento, valor, debito, credito, cobrar, incide_taxa, parcela, parcelas, grupo_id, situacao, motivo_cancelamento, observacoes, dados, contratos(numero), plano_contas(nome)")
      .order("vencimento").limit(2000);
    if (contrato) consulta = consulta.eq("contrato_id", contrato);
    return exigir(await consulta);
  }, [versao, contrato]);

  const lista = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return (dados ?? []).filter((l) => {
      if (filtro === "abertos" && l.situacao !== "aberto") return false;
      if (filtro === "vencidos" && !(l.situacao === "aberto" && l.vencimento < hoje)) return false;
      if (filtro === "cancelados" && l.situacao !== "cancelado") return false;
      if (!termo) return true;
      return [String(l.contratos?.numero ?? ""), l.descricao, l.conta_codigo, l.plano_contas?.nome].some((x) => String(x ?? "").toLowerCase().includes(termo));
    });
  }, [dados, filtro, busca, hoje]);
  const contas = useMemo(() => {
    const c = { abertos: 0, vencidos: 0, cancelados: 0, todos: dados?.length ?? 0 };
    for (const l of dados ?? []) {
      if (l.situacao === "aberto") { c.abertos += 1; if (l.vencimento < hoje) c.vencidos += 1; } else c.cancelados += 1;
    }
    return c;
  }, [dados, hoje]);
  const total = lista.reduce((s, l) => s + (l.situacao === "aberto" ? Number(l.valor) : 0), 0);

  async function cancelar(l) {
    const motivo = window.prompt(`Cancelar "${l.descricao}" (${reais(l.valor)})? Escreva o motivo:`);
    if (motivo == null) return;
    try {
      setErro(null);
      exigir(await supabase.rpc("cancelar_lancamentos", { p_ids: [l.id], p_motivo: motivo }));
      avisar("Lançamento cancelado.");
      recarregar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  }

  return (
    <section className="vista">
      <div className="cabeca-vista">
        <div>
          <h2>Lançamentos</h2>
          <p>IPTU, condomínio, seguros, acordos e outros valores dos contratos, além do aluguel.{contrato && dados?.[0] ? ` Contrato nº ${dados[0].contratos?.numero}.` : ""}</p>
        </div>
        <a className="botao" href={`#lancamentos/novo${contrato ? `?contrato=${contrato}` : ""}`}>Novo lançamento</a>
      </div>
      {contrato && <p className="pequeno" style={{ margin: 0 }}><a href="#lancamentos">Ver os lançamentos de todos os contratos</a></p>}
      <div className="barra-filtros">
        <Segmento rotulo="Filtrar lançamentos" valor={filtro} aoMudar={setFiltro} opcoes={FILTROS.map(([id, rotulo]) => ({ id, rotulo, conta: contas[id] }))} />
        <input type="search" aria-label="Buscar" placeholder="Buscar por contrato, descrição ou conta" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ maxWidth: 320 }} />
      </div>
      <Erro mensagem={erro ?? erroAoCarregar} />
      {!dados ? <Carregando /> : lista.length === 0 ? (
        <p className="mudo">Nenhum lançamento {filtro === "todos" ? "" : "neste filtro"}.</p>
      ) : (
        <>
          <p className="mudo pequeno" style={{ margin: 0 }}>{lista.length} lançamento(s){total ? ` · em aberto: ${reais(total)}` : ""}</p>
          <div className="tabela-caixa">
            <table className="tabela-lancamentos tabela-cartoes">
              <thead><tr><th>Vencimento</th><th>Contrato</th><th>Descrição</th><th>Conta</th><th>Débito → crédito</th><th>Valor</th><th>Situação</th><th aria-label="Ações" /></tr></thead>
              <tbody>
                {lista.map((l, i) => {
                  const vencido = l.situacao === "aberto" && l.vencimento < hoje;
                  return (
                    <tr key={l.id} className="entra-lista" style={{ animationDelay: `${Math.min(i, 15) * 30}ms` }}>
                      <td data-rotulo="Vencimento" className={vencido ? "texto-alerta" : ""}>{dataCurta(l.vencimento)}</td>
                      <td data-rotulo="Contrato"><a href={`#contratos/${l.contrato_id}`}>{l.contratos?.numero ?? "—"}</a></td>
                      <td data-rotulo="Descrição"><b>{l.descricao}</b><span className="mudo pequeno">{NOME_DO_TIPO[l.tipo] ?? l.tipo}{l.cobrar ? "" : " · não entra na cobrança"}{l.incide_taxa ? " · com taxa adm." : ""}</span></td>
                      <td data-rotulo="Conta">{l.conta_codigo} · {l.plano_contas?.nome}</td>
                      <td data-rotulo="Débito → crédito">{PARTES_LANCAMENTO[l.debito]} → {PARTES_LANCAMENTO[l.credito]}</td>
                      <td data-rotulo="Valor"><b>{reais(l.valor)}</b></td>
                      <td data-rotulo="Situação">
                        {l.situacao === "cancelado"
                          ? <span className="etiqueta critico" title={l.motivo_cancelamento ?? ""}>Cancelado</span>
                          : <span className={`etiqueta ${vencido ? "alerta" : "azul"}`}>{vencido ? "Vencido" : "Em aberto"}</span>}
                      </td>
                      <td data-rotulo="Ações">
                        {l.situacao === "aberto" && (
                          <span className="atalhos">
                            <button type="button" className="link-botao pequeno" onClick={() => setEditando(l)}>Alterar</button>
                            <button type="button" className="link-botao pequeno" onClick={() => cancelar(l)}>Cancelar</button>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      {editando && <EditarLancamento lancamento={editando} aoFechar={() => setEditando(null)} />}
    </section>
  );
}

function EditarLancamento({ lancamento: l, aoFechar }) {
  const avisar = useAviso();
  const { recarregar } = useSessao();
  const [campos, setCampos] = useState({
    descricao: l.descricao, vencimento: l.vencimento, valor: String(l.valor).replace(".", ","), debito: l.debito, credito: l.credito,
    cobrar: l.cobrar, incide_taxa: l.incide_taxa, observacoes: l.observacoes ?? "",
  });
  const [erro, setErro] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const mudar = (k) => (e) => setCampos((c) => ({ ...c, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  async function salvar(e) {
    e.preventDefault();
    setOcupado(true);
    setErro(null);
    try {
      exigir(await supabase.rpc("editar_lancamento", { p_id: l.id, p: { ...campos, valor: numeroBr(campos.valor) } }));
      avisar("Lançamento alterado.");
      recarregar();
      aoFechar();
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Janela titulo={`Alterar lançamento · contrato ${l.contratos?.numero ?? ""}`} aoFechar={aoFechar}>
      <form className="formulario" onSubmit={salvar}>
        <label className="campo">Descrição<input required value={campos.descricao} onChange={mudar("descricao")} /></label>
        <div className="grade-campos">
          <label className="campo">Vencimento<input type="date" required value={campos.vencimento} onChange={mudar("vencimento")} /></label>
          <label className="campo">Valor (R$)<input inputMode="decimal" required value={campos.valor} onChange={mudar("valor")} /></label>
        </div>
        <LadosDoLancamento campos={campos} setCampos={setCampos} />
        <label className="campo">Observações<textarea rows={2} value={campos.observacoes} onChange={mudar("observacoes")} /></label>
        <Erro mensagem={erro} />
        <button type="submit" className="botao" disabled={ocupado}>{ocupado ? "Salvando…" : "Salvar"}</button>
      </form>
    </Janela>
  );
}

// Débito, crédito, "entra na cobrança" e "incide taxa" (usado no novo e no alterar).
function LadosDoLancamento({ campos, setCampos }) {
  const mudar = (k) => (e) => setCampos((c) => ({ ...c, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  return (
    <>
      <div className="grade-campos">
        <label className="campo">Débito de (quem paga)
          <select value={campos.debito} onChange={mudar("debito")}>{["locatario", "locador", "imobiliaria"].map((k) => <option key={k} value={k}>{PARTES_LANCAMENTO[k]}</option>)}</select>
        </label>
        <label className="campo">Crédito para (quem recebe)
          <select value={campos.credito} onChange={mudar("credito")}>{["locador", "locatario", "imobiliaria", "terceiro"].map((k) => <option key={k} value={k}>{PARTES_LANCAMENTO[k]}{k === "terceiro" ? " (a imobiliária paga)" : ""}</option>)}</select>
        </label>
      </div>
      <label className="linha-marcar"><input type="checkbox" checked={campos.cobrar} onChange={mudar("cobrar")} /> Entra na cobrança / repasse do mês do vencimento</label>
      <label className="linha-marcar"><input type="checkbox" checked={campos.incide_taxa} onChange={mudar("incide_taxa")} /> A taxa de administração incide sobre este valor</label>
    </>
  );
}

function NovoLancamento({ contratoInicial, voltar }) {
  const avisar = useAviso();
  const { recarregar } = useSessao();
  const [passo, setPasso] = useState(0);
  const [contratoId, setContratoId] = useState(contratoInicial);
  const [busca, setBusca] = useState("");
  const [tipo, setTipo] = useState(null);
  const [campos, setCampos] = useState({
    conta_codigo: "", descricao: "", primeiro_vencimento: "", valor: "", valor_modo: "total", parcelas: "1",
    debito: "locatario", credito: "terceiro", cobrar: true, incide_taxa: false, observacoes: "", dados: {},
  });
  const [erro, setErro] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  const { dados, erro: erroAoCarregar } = useCarregar(async () => {
    const [rContratos, rContas] = await Promise.all([
      supabase.from("contratos").select("id, numero, valor_atual, dia_cobranca, contrato_partes(papel, ordem, pessoas!contrato_partes_pessoa_id_fkey(nome)), imoveis_locacao(imoveis(endereco, numero, complemento, bairro))").eq("situacao", "ativo").order("numero"),
      supabase.from("plano_contas").select("codigo, nome, nivel").like("codigo", "3.%").gte("nivel", 3).eq("ativo", true).order("ordem"),
    ]);
    return { contratos: exigir(rContratos), contas: exigir(rContas) };
  }, []);

  const nomes = (c, papel) => (c.contrato_partes ?? []).filter((p) => p.papel === papel).sort((a, b) => a.ordem - b.ordem).map((p) => p.pessoas?.nome).join(", ");
  const endereco = (c) => { const i = c.imoveis_locacao?.imoveis; return i ? [[i.endereco, i.numero].filter(Boolean).join(", "), i.complemento, i.bairro].filter(Boolean).join(" · ") : ""; };
  const contrato = dados?.contratos.find((c) => c.id === contratoId);
  const encontrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const todos = dados?.contratos ?? [];
    // Sem busca: o contrato já escolhido vem primeiro.
    if (!termo) return [...todos.filter((c) => c.id === contratoId), ...todos.filter((c) => c.id !== contratoId)].slice(0, 30);
    return todos.filter((c) => [String(c.numero), nomes(c, "locatario"), nomes(c, "locador"), endereco(c)].some((x) => x.toLowerCase().includes(termo))).slice(0, 30);
  }, [dados, busca, contratoId]);

  const escolherTipo = (t) => {
    setTipo(t.id);
    setCampos((c) => ({ ...c, conta_codigo: t.conta, debito: t.debito, credito: t.credito, descricao: t.id === "avulso" ? "" : t.nome.toUpperCase(), dados: {} }));
    setPasso(2);
  };
  const mudar = (k) => (e) => setCampos((c) => ({ ...c, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const mudarDado = (k) => (e) => setCampos((c) => ({ ...c, dados: { ...c.dados, [k]: e.target.value } }));

  const parcelas = Math.max(1, Math.min(120, parseInt(campos.parcelas, 10) || 1));
  const valor = numeroBr(campos.valor);
  const previa = useMemo(() => {
    if (!campos.primeiro_vencimento || !(valor > 0)) return [];
    const cada = campos.valor_modo === "total" ? Math.trunc((valor / parcelas) * 100) / 100 : Math.round(valor * 100) / 100;
    const resto = campos.valor_modo === "total" ? Math.round((valor - cada * parcelas) * 100) / 100 : 0;
    return Array.from({ length: parcelas }, (_, i) => ({
      n: i + 1, vencimento: somarMeses(campos.primeiro_vencimento, i), valor: cada + (i === parcelas - 1 ? resto : 0),
    }));
  }, [campos.primeiro_vencimento, campos.valor_modo, valor, parcelas]);

  function avancar() {
    setErro(null);
    if (passo === 0 && !contrato) return setErro("Escolha o contrato.");
    if (passo === 2) {
      if (!campos.descricao.trim()) return setErro("Informe a descrição.");
      if (!campos.conta_codigo) return setErro("Escolha a conta.");
      if (!campos.primeiro_vencimento) return setErro("Informe o vencimento.");
      if (!(valor > 0)) return setErro("Informe o valor.");
      if (campos.debito === campos.credito) return setErro("Débito e crédito precisam ser de pessoas diferentes.");
    }
    setPasso(passo + 1);
  }

  async function gravar() {
    setOcupado(true);
    setErro(null);
    try {
      exigir(await supabase.rpc("criar_lancamentos", { p: { ...campos, contrato_id: contratoId, tipo, valor, parcelas } }));
      avisar(parcelas > 1 ? `${parcelas} parcelas lançadas.` : "Lançamento gravado.");
      recarregar();
      location.hash = `#lancamentos?contrato=${contratoId}`;
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  const tipoAtual = TIPOS.find((t) => t.id === tipo);
  const rodape = (
    <div className="atalhos" style={{ justifyContent: "flex-end" }}>
      {passo > 0 && <button type="button" className="botao secundario" disabled={ocupado} onClick={() => setPasso(passo - 1)}>Voltar</button>}
      {passo === 0 && <button type="button" className="botao" onClick={avancar}>Avançar</button>}
      {passo === 2 && <button type="button" className="botao" onClick={avancar}>Conferir</button>}
      {passo === 3 && <button type="button" className="botao" disabled={ocupado} onClick={gravar}>{ocupado ? "Gravando…" : parcelas > 1 ? `Lançar ${parcelas} parcelas` : "Gravar lançamento"}</button>}
    </div>
  );

  return (
    <section className="vista">
      <button type="button" className="voltar" onClick={voltar}>← Lançamentos</button>
      <div className="cabeca-vista"><div><h2>Novo lançamento</h2><p>{contrato ? `Contrato nº ${contrato.numero} · ${nomes(contrato, "locatario") || "sem locatário"}` : "Escolha o contrato, o tipo e os valores."}</p></div></div>
      <Erro mensagem={erroAoCarregar} />
      {!dados ? <Carregando /> : (
        <div className="painel formulario">
          <Etapas passos={["Contrato", "Tipo", "Valores", "Conferir"]} atual={passo} aoIr={setPasso} rodape={rodape}>
            {passo === 0 && (
              <>
                <input type="search" aria-label="Buscar contrato" placeholder="Número do contrato, locatário, locador ou endereço" value={busca} onChange={(e) => setBusca(e.target.value)} autoFocus />
                <ul className="lista lista-escolha">
                  {encontrados.map((c) => (
                    <li key={c.id}>
                      <label className={`opcao-escolha${contratoId === c.id ? " escolhida" : ""}`}>
                        <input type="radio" name="contrato" checked={contratoId === c.id} onChange={() => setContratoId(c.id)} />
                        <span><b>{c.numero}</b> · {nomes(c, "locatario") || "—"}<span className="mudo pequeno">{endereco(c)} · locador: {nomes(c, "locador") || "—"} · {reais(c.valor_atual)}</span></span>
                      </label>
                    </li>
                  ))}
                </ul>
                {encontrados.length === 0 && <p className="mudo" style={{ margin: 0 }}>Nenhum contrato ativo encontrado.</p>}
              </>
            )}
            {passo === 1 && (
              <div className="grade-tipos">
                {TIPOS.map((t) => (
                  <button key={t.id} type="button" className={`cartao-tipo${tipo === t.id ? " escolhido" : ""}`} onClick={() => escolherTipo(t)}>
                    <b>{t.nome}</b><span className="mudo pequeno">{t.ajuda}</span>
                  </button>
                ))}
              </div>
            )}
            {passo === 2 && (
              <>
                {tipoAtual && <p className="mudo pequeno" style={{ margin: 0 }}>{tipoAtual.nome}: {tipoAtual.ajuda}</p>}
                <div className="grade-campos">
                  <label className="campo">Descrição<input required value={campos.descricao} onChange={mudar("descricao")} placeholder="Ex.: IPTU 2027" /></label>
                  <label className="campo">Conta do plano de contas
                    <select value={campos.conta_codigo} onChange={mudar("conta_codigo")}>
                      <option value="">Escolha…</option>
                      {dados.contas.map((c) => <option key={c.codigo} value={c.codigo}>{c.codigo} · {c.nome}</option>)}
                    </select>
                  </label>
                </div>
                {tipo === "iptu" && (
                  <div className="grade-campos">
                    <label className="campo">Ano do IPTU<input inputMode="numeric" value={campos.dados.ano ?? ""} onChange={mudarDado("ano")} /></label>
                    <label className="campo">Inscrição na prefeitura<input value={campos.dados.inscricao ?? ""} onChange={mudarDado("inscricao")} /></label>
                  </div>
                )}
                {(tipo === "seguro_incendio" || tipo === "seguro_fianca") && (
                  <div className="grade-campos">
                    <label className="campo">Seguradora<input value={campos.dados.seguradora ?? ""} onChange={mudarDado("seguradora")} /></label>
                    <label className="campo">Nº da apólice<input value={campos.dados.apolice ?? ""} onChange={mudarDado("apolice")} /></label>
                    <label className="campo">Vigência: início<input type="date" value={campos.dados.vigencia_inicio ?? ""} onChange={mudarDado("vigencia_inicio")} /></label>
                    <label className="campo">Vigência: fim<input type="date" value={campos.dados.vigencia_fim ?? ""} onChange={mudarDado("vigencia_fim")} /></label>
                  </div>
                )}
                <div className="grade-campos">
                  <label className="campo">Valor (R$)<input inputMode="decimal" required value={campos.valor} onChange={mudar("valor")} placeholder="Ex.: 1.250,00" /></label>
                  <label className="campo">Esse valor é
                    <select value={campos.valor_modo} onChange={mudar("valor_modo")}><option value="total">o total (dividir nas parcelas)</option><option value="parcela">de cada parcela</option></select>
                  </label>
                  <label className="campo">Parcelas<input type="number" min={1} max={120} value={campos.parcelas} onChange={mudar("parcelas")} /></label>
                  <label className="campo">Vencimento{parcelas > 1 ? " da 1ª parcela" : ""}<input type="date" required value={campos.primeiro_vencimento} onChange={mudar("primeiro_vencimento")} /></label>
                </div>
                <LadosDoLancamento campos={campos} setCampos={setCampos} />
                <label className="campo">Observações<textarea rows={2} value={campos.observacoes} onChange={mudar("observacoes")} /></label>
              </>
            )}
            {passo === 3 && (
              <>
                <div className="resumo-escolha">
                  <div>
                    <b>{campos.descricao}</b>
                    <span className="mudo pequeno">Contrato {contrato?.numero} · conta {campos.conta_codigo} · {PARTES_LANCAMENTO[campos.debito]} → {PARTES_LANCAMENTO[campos.credito]}{campos.cobrar ? "" : " · não entra na cobrança"}{campos.incide_taxa ? " · com taxa adm." : ""}</span>
                  </div>
                </div>
                <div className="tabela-caixa">
                  <table className="tabela-cartoes">
                    <thead><tr><th>Parcela</th><th>Vencimento</th><th>Valor</th></tr></thead>
                    <tbody>
                      {previa.map((p) => (
                        <tr key={p.n}><td data-rotulo="Parcela">{p.n}/{parcelas}</td><td data-rotulo="Vencimento">{dataCurta(p.vencimento)}</td><td data-rotulo="Valor"><b>{reais(p.valor)}</b></td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="pequeno" style={{ margin: 0 }}>Total: <b>{reais(previa.reduce((s, p) => s + p.valor, 0))}</b></p>
              </>
            )}
            <Erro mensagem={erro} />
          </Etapas>
        </div>
      )}
    </section>
  );
}
