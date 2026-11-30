import { useState } from "react";
import Contador from "../base/Contador.jsx";
import { Carregando, contagem, Erro, EtiquetaPrazo, Interruptor, jaVenceu, OPERACAO, PRAZO_ATENCAO_LEAD, quando, Temperatura, useAgora, useCarregar, venceAteHoje } from "../comum.jsx";
import { useSessao } from "../sessao.jsx";
import { exigir, mensagemDeErro, supabase } from "../supabase.js";
import { ProximoDoRodizio } from "./FilaRodizio.jsx";

function inicioDoMes() {
  const agora = new Date();
  return new Date(agora.getFullYear(), agora.getMonth(), 1).toISOString();
}

function mesmoPeriodoDoMesPassado() {
  const agora = new Date();
  const inicio = new Date(agora.getFullYear(), agora.getMonth() - 1, 1);
  // Dia 31 num mês de 30 dias vira o último dia do mês passado.
  const ultimoDia = new Date(agora.getFullYear(), agora.getMonth(), 0).getDate();
  const fim = new Date(agora.getFullYear(), agora.getMonth() - 1, Math.min(agora.getDate(), ultimoDia), agora.getHours(), agora.getMinutes());
  return { inicio: inicio.toISOString(), fim: fim.toISOString() };
}

// "▲ 12% · mesmo período do mês passado (40)". Sem base para comparar, fica o texto simples.
function Variacao({ agora, antes }) {
  if (antes == null) return <small>sem contar os testes</small>;
  if (antes === 0) return <small>{agora > 0 ? "sem leads no mês passado até este dia, para comparar" : "sem contar os testes"}</small>;
  const pct = Math.round(((agora - antes) / antes) * 100);
  const classe = pct > 0 ? "sobe" : pct < 0 ? "desce" : "igual";
  return (
    <small className="variacao-linha" title={`Mês passado, do dia 1 até hoje: ${antes} leads`}>
      <span className={`variacao ${classe}`}>{pct > 0 ? "▲" : pct < 0 ? "▼" : "="} {Math.abs(pct)}%</span> vs. mesmo período do mês passado ({antes})
    </small>
  );
}

// 451 s vira "7 min 31 s"; 2 h e pouco vira "2 h 05 min".
function duracao(segundos) {
  if (segundos == null) return "—";
  const total = Math.round(Number(segundos));
  if (total < 60) return `${total} s`;
  if (total < 3600) return `${Math.floor(total / 60)} min${total % 60 ? ` ${total % 60} s` : ""}`;
  const minutos = Math.round((total % 3600) / 60);
  return `${Math.floor(total / 3600)} h${minutos ? ` ${String(minutos).padStart(2, "0")} min` : ""}`;
}

// O administrativo não acompanha atendimentos: o Início dele são atalhos grandes
// para o que ele mais usa. Cada um escolhe e ordena os seus (fica no cadastro
// dele, corretores.atalhos_inicio, e vale em qualquer aparelho).
const ATALHOS_PADRAO = ["imoveis", "locacao", "agenda", "cobrancas"];

function InicioAdministrativo({ ir, telas }) {
  const { eu, recarregar } = useSessao();
  const disponiveis = telas.filter(([id]) => id !== "inicio");
  const porId = new Map(disponiveis.map((t) => [t[0], t]));
  const escolhidos = (eu.atalhos_inicio?.length ? eu.atalhos_inicio : ATALHOS_PADRAO).filter((id) => porId.has(id));
  const [editando, setEditando] = useState(null); // lista de ids enquanto personaliza
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState(null);

  const marcar = (id, marcado) => setEditando((l) => (marcado ? [...l, id] : l.filter((x) => x !== id)));
  const mover = (id, passo) => setEditando((l) => {
    const i = l.indexOf(id);
    const j = i + passo;
    if (i < 0 || j < 0 || j >= l.length) return l;
    const nova = [...l];
    [nova[i], nova[j]] = [nova[j], nova[i]];
    return nova;
  });
  async function salvar(lista) {
    setOcupado(true);
    setErro(null);
    try {
      exigir(await supabase.rpc("salvar_meus_atalhos", { p_atalhos: lista }));
      setEditando(null);
      recarregar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }
  const icone = (t) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">{t[3]}</svg>;

  return (
    <section className="vista" aria-labelledby="t-inicio">
      <div className="cabeca-vista">
        <div>
          <h2 id="t-inicio">Olá, {eu.nome.split(" ")[0]}</h2>
          <p>Por onde você quer começar?</p>
        </div>
        {!editando && <button type="button" className="botao secundario" onClick={() => setEditando(escolhidos)}>Personalizar atalhos</button>}
      </div>
      {editando ? (
        <div className="painel personalizar-atalhos">
          <h3>Seus atalhos</h3>
          <p className="mudo pequeno" style={{ margin: 0 }}>Marque as telas que quer no Início e use as setas para mudar a ordem.</p>
          <ul className="lista-atalhos">
            {[...editando, ...disponiveis.map((t) => t[0]).filter((id) => !editando.includes(id))].map((id) => {
              const t = porId.get(id);
              const marcado = editando.includes(id);
              const pos = editando.indexOf(id);
              return (
                <li key={id} className={marcado ? "marcado" : ""}>
                  <label>
                    <input type="checkbox" checked={marcado} onChange={(e) => marcar(id, e.target.checked)} />
                    {icone(t)}
                    <span><b>{t[1]}</b><small className="mudo">{t[2]}</small></span>
                  </label>
                  {marcado && (
                    <span className="ordem">
                      <button type="button" className="botao secundario pequeno" disabled={pos === 0} onClick={() => mover(id, -1)} aria-label={`Subir ${t[1]}`}>↑</button>
                      <button type="button" className="botao secundario pequeno" disabled={pos === editando.length - 1} onClick={() => mover(id, 1)} aria-label={`Descer ${t[1]}`}>↓</button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <Erro mensagem={erro} />
          <div className="atalhos" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="botao secundario" style={{ marginRight: "auto" }} disabled={ocupado} onClick={() => salvar([])}>Voltar ao padrão</button>
            <button type="button" className="botao secundario" disabled={ocupado} onClick={() => setEditando(null)}>Cancelar</button>
            <button type="button" className="botao" disabled={ocupado || !editando.length} onClick={() => salvar(editando)}>{ocupado ? "Salvando…" : "Salvar"}</button>
          </div>
        </div>
      ) : (
        <div className="atalhos-inicio entra-lista">
          {escolhidos.map((id) => {
            const t = porId.get(id);
            return (
              <button key={id} type="button" className="painel atalho-inicio" onClick={() => ir(id)}>
                <span className="icone-atalho">{icone(t)}</span>
                <b>{t[1]}</b>
                <span className="mudo">{t[2]}</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default function Inicio(props) {
  const { eu } = useSessao();
  return eu.papel === "administrativo" ? <InicioAdministrativo ir={props.ir} telas={props.telas ?? []} /> : <InicioDaEquipe {...props} />;
}

function InicioDaEquipe({ abrirLead, ir }) {
  const { eu, versao, souGestor } = useSessao();
  const agora = useAgora();
  const mes = new Date().toLocaleDateString("pt-BR", { month: "long", year: "numeric" });

  const resumo = useCarregar(async () => exigir(await supabase.rpc("painel_resumo", { p_desde: inicioDoMes() })), [versao]);
  // Mesmo pedaço do mês passado (do dia 1 até hoje, neste horário), para comparar.
  const mesPassado = useCarregar(async () => {
    const { inicio, fim } = mesmoPeriodoDoMesPassado();
    const resposta = await supabase.from("leads").select("id", { count: "exact", head: true }).gte("criado_em", inicio).lt("criado_em", fim).not("whatsapp", "like", "sim-%");
    exigir(resposta);
    return resposta.count ?? 0;
  }, [versao]);
  const fila = useCarregar(async () => {
    const ofertas = exigir(
      await supabase.from("atribuicoes").select("id, lead_id, corretor_id, prazo_em").eq("status", "pendente").order("prazo_em"),
    );
    const aguardando = exigir(
      await supabase
        .from("leads")
        .select("id, nome, whatsapp, status, temperatura, interesse, resumo, corretor_id")
        .in("status", ["aguardando_corretor", "com_corretor"])
        .order("ultima_mensagem_em", { ascending: false, nullsFirst: false })
        .limit(30),
    );
    return { ofertas, aguardando };
  }, [versao]);

  const passos = useCarregar(async () => {
    const tarefas = exigir(
      await supabase.from("tarefas").select("id, lead_id, titulo, vence_em, leads(nome)").eq("corretor_id", eu.id).is("concluida_em", null).order("vence_em").limit(50),
    );
    return tarefas.filter((t) => venceAteHoje(t.vence_em));
  }, [versao, eu.id]);

  const r = resumo.dados;
  const ofertasMinhas = (fila.dados?.ofertas ?? []).filter((o) => o.corretor_id === eu.id);
  const leadsPorId = new Map((fila.dados?.aguardando ?? []).map((l) => [l.id, l]));
  const paraFazer = (fila.dados?.aguardando ?? []).filter((l) =>
    souGestor ? l.status === "aguardando_corretor" : l.corretor_id === eu.id || ofertasMinhas.some((o) => o.lead_id === l.id),
  );
  const funil = r
    ? [
        ["Chegaram", r.leads, "clientes falaram com a IA"],
        ["Qualificados", r.qualificados, "com interesse, região e orçamento"],
        ["Passados ao corretor", r.passados, "entraram no rodízio"],
        ["Assumidos", r.assumidos, "um corretor pegou o lead"],
      ]
    : [];

  return (
    <section className="vista" aria-labelledby="t-inicio">
      <div className="cabeca-vista">
        <div>
          <h2 id="t-inicio">Olá, {eu.nome.split(" ")[0]}</h2>
          <p>{souGestor ? "Como está o atendimento da LFG neste mês e o que precisa da equipe agora." : "Seus leads e o que precisa de você agora."}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <ProximoDoRodizio ir={ir} />
          {!souGestor && eu.no_rodizio && <MeuPlantao />}
          <span className="seletor"><span className="rotulo">Mês</span>{mes}</span>
        </div>
      </div>

      {ofertasMinhas.length > 0 && (
        <div className="painel" style={{ borderColor: "var(--limao)" }}>
          <h3>Leads oferecidos a você <span className="etiqueta pronto">{ofertasMinhas.length}</span></h3>
          <div className="lista">
            {ofertasMinhas.map((oferta) => {
              const lead = leadsPorId.get(oferta.lead_id);
              return (
                <button type="button" key={oferta.id} className="tarefa quente" onClick={() => abrirLead(oferta.lead_id)}>
                  <div>
                    <div className="linha1">{lead?.nome ?? "Cliente sem nome"} <Temperatura valor={lead?.temperatura} /> <EtiquetaPrazo prazo={oferta.prazo_em} atencaoMin={PRAZO_ATENCAO_LEAD} agora={agora}>assumir em {contagem(oferta.prazo_em, agora)}</EtiquetaPrazo></div>
                    <p>{lead?.resumo ?? "Abra para ver a conversa."}</p>
                  </div>
                  <span className="ir">Abrir →</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="painel">
        <h3>
          Para fazer agora <span className="etiqueta alerta">{paraFazer.length}</span>
          <button type="button" className="link-botao acao" onClick={() => ir("leads")}>Ver todos os leads</button>
        </h3>
        {fila.dados === undefined ? <Carregando /> : paraFazer.length === 0 ? (
          <div className="vazio"><span className="marcador pronto">✓</span><div><b>Nada pendente</b><p>Quando a IA passar um lead, ele aparece aqui.</p></div></div>
        ) : (
          <div className="lista">
            {paraFazer.map((l) => (
              <button type="button" key={l.id} className={`tarefa ${l.temperatura === "quente" ? "quente" : ""}`} onClick={() => abrirLead(l.id)}>
                <div>
                  <div className="linha1">{l.nome ?? "Cliente sem nome"} <Temperatura valor={l.temperatura} /> {l.interesse && <span className="etiqueta pendente">{OPERACAO[l.interesse]}</span>} {l.whatsapp.startsWith("sim-") && <span className="etiqueta pendente">teste</span>}</div>
                  <p>{l.resumo ?? "Sem resumo ainda."}</p>
                </div>
                <span className="ir">Abrir →</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {passos.dados?.length > 0 && (
        <div className="painel">
          <h3>
            Seus próximos passos para hoje <span className="etiqueta alerta">{passos.dados.length}</span>
            <button type="button" className="link-botao acao" onClick={() => ir("leads")}>Ver os leads</button>
          </h3>
          <div className="lista">
            {passos.dados.map((t) => (
              <button type="button" key={t.id} className={`tarefa ${jaVenceu(t.vence_em) ? "quente" : ""}`} onClick={() => abrirLead(t.lead_id)}>
                <div>
                  <div className="linha1">{t.leads?.nome ?? "Cliente sem nome"} <EtiquetaPrazo prazo={t.vence_em}>{quando(t.vence_em)}</EtiquetaPrazo></div>
                  <p>{t.titulo}</p>
                </div>
                <span className="ir">Abrir →</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <Erro mensagem={resumo.erro ?? passos.erro} />
      {!r ? <Carregando /> : (
        <>
          <div className="indicadores">
            <div className="indicador"><span className="rotulo">Leads no mês</span><b><Contador valor={r.leads} /></b><Variacao agora={r.leads} antes={mesPassado.dados} /></div>
            <div className="indicador alerta"><span className="rotulo">Aguardando corretor</span><b><Contador valor={r.aguardando} /></b><small>passados e ainda sem dono</small></div>
            <div className="indicador alerta"><span className="rotulo">Prazos vencidos</span><b><Contador valor={r.prazos_vencidos} /></b><small>corretor não assumiu a tempo</small></div>
            <div className="indicador destaque"><span className="rotulo">Leads quentes</span><b><Contador valor={r.quentes} /></b><small>prontos para avançar</small></div>
          </div>
          <div className="grade-3-1">
            <div className="painel">
              <h3>Do primeiro contato ao corretor</h3>
              <div className="funil">
                {funil.map(([titulo, n, descricao], i) => (
                  <div key={titulo} className={`etapa ${i === funil.length - 1 ? "fim" : ""}`}>
                    <span className="rotulo">{titulo}</span><b><Contador valor={n} /></b><span>{descricao}</span>
                    <span className="faixa"><i style={{ width: `${r.leads ? (n / r.leads) * 100 : 0}%` }} /></span>
                  </div>
                ))}
              </div>
            </div>
            <div className="painel">
              <h3>Tempo de resposta</h3>
              <dl className="pares">
                <dt>IA</dt><dd><b className="dado" style={{ fontSize: 20 }}>{duracao(r.resposta_ia_segundos)}</b></dd>
                <dt>Corretor assumir</dt><dd><b className="dado" style={{ fontSize: 20 }}>{duracao(r.assumir_segundos)}</b></dd>
              </dl>
            </div>
          </div>
        </>
      )}

    </section>
  );
}

// O corretor liga e desliga o próprio plantão aqui (a tela Plantão é da gestão).
function MeuPlantao() {
  const { eu, recarregar } = useSessao();
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState(null);
  async function mudar(ligado) {
    setOcupado(true);
    setErro(null);
    try {
      exigir(await supabase.rpc("definir_meu_plantao", { p_de_plantao: ligado }));
      recarregar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }
  return (
    <span className="seletor meu-plantao" title={eu.de_plantao ? "Você está na fila e recebe leads no WhatsApp" : "Ligue para entrar na fila do rodízio"}>
      <span className="rotulo">Meu plantão</span>
      <Interruptor ligado={eu.de_plantao} aoMudar={mudar} rotulo={eu.de_plantao ? "Sair do plantão" : "Entrar no plantão"} desativado={ocupado} />
      <b>{eu.de_plantao ? "de plantão" : "fora"}</b>
      {erro && <span className="texto-critico pequeno">{erro}</span>}
    </span>
  );
}
