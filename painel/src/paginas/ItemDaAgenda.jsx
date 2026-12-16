// Tipos de item da Agenda (lugar único de compromissos e tarefas) e o
// formulário dos que não são visita.
// Visita (aluguel e venda) e captação ficam na tabela "visitas", com a grade de
// horários e o aviso ao cliente (formulário em Agenda.jsx). Demanda, ligação,
// reunião, vistoria e assinatura ficam na tabela "demandas", com responsável,
// participantes e status (migração agenda_unificada). As regras ficam no banco;
// a tela só esconde o que a pessoa não pode fazer.
import { useMemo, useState } from "react";
import { diaPorExtenso, Erro, hora, nomeTipo } from "../comum.jsx";
import { Janela } from "../crm.jsx";
import { semAcento } from "../imoveis.js";
import { useSessao } from "../sessao.jsx";
import { exigir, mensagemDeErro, supabase } from "../supabase.js";

// [id, nome, nome curto, para que serve, ícone]
export const TIPOS_DA_AGENDA = [
  ["visita", "Visita", "Visita", "Cliente conhece um imóvel (aluguel ou venda)", <g key="v"><path d="M4 21V9l8-6 8 6v12" /><path d="M9 21v-6h6v6" /></g>],
  ["captacao", "Captação", "Captação", "Visita ao proprietário para captar o imóvel", <g key="c"><circle cx="11" cy="11" r="6" /><path d="m20 20-4.5-4.5M11 8v6M8 11h6" /></g>],
  ["demanda", "Demanda", "Demanda", "Tarefa para alguém da equipe", <g key="d"><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></g>],
  ["ligacao", "Ligação/Retorno", "Ligação", "Ligar ou dar retorno a um cliente", <path key="l" d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />],
  ["reuniao", "Reunião/Treinamento", "Reunião", "Reunião ou treinamento da equipe", <g key="r"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5c2 .7 3.5 2.6 3.5 5.5" /></g>],
  ["vistoria", "Vistoria", "Vistoria", "Vistoria de entrada ou de saída", <g key="vi"><path d="M3 7h4l2-3h6l2 3h4v13H3z" /><circle cx="12" cy="13" r="4" /></g>],
  ["assinatura", "Assinatura de contrato", "Assinatura", "Assinatura de contrato com cliente", <g key="a"><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4M9.5 17c1.5-2 2.5-2 3 0s1.5 1 2.5-.5" /></g>],
];
// Compromissos antigos do tipo "outro" (de antes da Agenda unificada).
const OUTRO = ["outro", "Outro compromisso", "Outro", "Compromisso", <g key="o"><circle cx="12" cy="12" r="9" /><path d="M8 12h.01M12 12h.01M16 12h.01" /></g>];
export const TIPO_POR_ID = new Map([...TIPOS_DA_AGENDA, OUTRO].map((t) => [t[0], t]));
// Tipos guardados em "demandas" (os outros vão para "visitas").
export const TIPOS_DE_TAREFA = new Set(["demanda", "ligacao", "reuniao", "vistoria", "assinatura"]);
// Imóvel ao lado do título nesses tipos; contato (nome/telefone) nesses outros.
const COM_IMOVEL = new Set(["vistoria", "assinatura", "ligacao", "reuniao"]);
const COM_CONTATO = new Set(["ligacao", "vistoria", "assinatura"]);
const DURACAO_PADRAO = { demanda: 30, ligacao: 15, reuniao: 60, vistoria: 60, assinatura: 60 };

// Grupo do filtro e da cor: visita de aluguel e de venda são "visita".
export const categoriaDo = (v) => (v.origem === "demanda" ? v.tipo : v.tipo === "aluguel" || v.tipo === "venda" ? "visita" : v.tipo);
// Classe da cor: visitas mantêm a cor de aluguel e de venda.
export const classeDoTipo = (v) => `tipo-${v.origem === "demanda" ? v.tipo : v.tipo}`;
export const IconeDoTipo = ({ id }) => (
  <svg className="icone-tipo" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">{TIPO_POR_ID.get(id)?.[4]}</svg>
);

// Situação para o filtro: cada tabela tem os próprios status.
export const SITUACOES = [
  ["todos", "Todos"],
  ["pendente", "Pendentes"],
  ["concluido", "Concluídos"],
  ["cancelado", "Cancelados"],
];
const SITUACAO_DO_STATUS = {
  agendada: "pendente", confirmada: "pendente", pendente: "pendente", em_andamento: "pendente",
  realizada: "concluido", concluida: "concluido",
  cancelada: "cancelado", nao_compareceu: "cancelado",
};
export const situacaoDo = (v) => SITUACAO_DO_STATUS[v.status] ?? "pendente";

export const STATUS_DA_TAREFA = {
  pendente: ["Pendente", "pendente"],
  em_andamento: ["Em andamento", "alerta"],
  concluida: ["Concluída", "pronto"],
  cancelada: ["Cancelada", "alerta"],
};

// Demanda vira item da agenda, no mesmo formato das visitas.
export function itemDaTarefa(d) {
  return {
    ...d,
    id: `d-${d.id}`,
    tarefaId: d.id,
    origem: "demanda",
    inicio: d.prazo,
    fim: new Date(new Date(d.prazo).getTime() + (d.duracao_minutos ?? 30) * 60000).toISOString(),
    corretor_id: d.responsavel_id,
    participantes: (d.demanda_participantes ?? []).map((p) => p.corretor_id),
  };
}

const rotuloDuracao = (m) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}` : `${m / 60} h`);

// Data e hora no fuso do aparelho, no formato do campo datetime-local.
function paraCampo(data) {
  const ajustada = new Date(data.getTime() - data.getTimezoneOffset() * 60000);
  return ajustada.toISOString().slice(0, 16);
}

// Primeiro passo do "+ Novo": o tipo do item.
export function EscolherTipo({ aoEscolher, aoFechar }) {
  return (
    <Janela titulo="O que você quer marcar?" aoFechar={aoFechar}>
      <div className="escolher-tipo">
        {TIPOS_DA_AGENDA.map(([id, nome, , texto]) => (
          <button key={id} type="button" className={`tipo-${id === "visita" ? "aluguel" : id}`} onClick={() => aoEscolher(id)}>
            <span className="icone-escolha"><IconeDoTipo id={id} /></span>
            <span><b>{nome}</b><small className="mudo">{texto}</small></span>
          </button>
        ))}
      </div>
    </Janela>
  );
}

// Formulário de demanda, ligação, reunião, vistoria e assinatura.
export function FormularioTarefa({ item, tipoInicial, equipe, imoveis, aoFechar, aoSalvar }) {
  const { eu, souGestorPleno } = useSessao();
  const nova = !item;
  const podeEditar = nova || souGestorPleno || item.criada_por === eu.id;
  const podeMudarStatus = podeEditar || item.responsavel_id === eu.id || (item.participantes ?? []).includes(eu.id);
  const nomes = useMemo(() => new Map(equipe.map((c) => [c.id, c.nome])), [equipe]);
  const [tipo, setTipo] = useState(item?.tipo ?? tipoInicial ?? "demanda");
  const [participantes, setParticipantes] = useState(() => new Set(item?.participantes ?? []));
  const [titulo, setTitulo] = useState(item?.titulo ?? "");
  const [descricao, setDescricao] = useState(item?.descricao ?? "");
  const [responsavel, setResponsavel] = useState(item?.responsavel_id ?? eu.id);
  const [prazo, setPrazo] = useState(() => paraCampo(item ? new Date(item.prazo) : new Date(Date.now() + 3600 * 1000)));
  const [duracao, setDuracao] = useState(item?.duracao_minutos ?? DURACAO_PADRAO[tipo] ?? 30);
  const [codigo, setCodigo] = useState(item?.imovel_codigo ?? "");
  const [buscaImovel, setBuscaImovel] = useState("");
  const [contato, setContato] = useState(item?.contato ?? "");
  const [status, setStatus] = useState(item?.status ?? "pendente");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState(null);
  const [confirmarExclusao, setConfirmarExclusao] = useState(false);
  const imovel = imoveis.find((i) => i.codigo === codigo);
  const candidatos = useMemo(() => {
    const termo = semAcento(buscaImovel);
    if (!termo) return [];
    return imoveis.filter((i) => semAcento(`${i.referencia} ${i.codigo} ${i.bairro} ${i.titulo}`).includes(termo)).slice(0, 8);
  }, [buscaImovel, imoveis]);

  const trocarTipo = (novo) => {
    setTipo(novo);
    if (nova) setDuracao(DURACAO_PADRAO[novo] ?? 30);
  };
  const marcarParticipante = (id, marcado) => setParticipantes((atual) => {
    const novo = new Set(atual);
    if (marcado) novo.add(id);
    else novo.delete(id);
    return novo;
  });
  async function agir(acao) {
    setOcupado(true);
    setErro(null);
    try {
      await acao();
      aoSalvar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }
  const salvar = (evento) => {
    evento.preventDefault();
    agir(async () => {
      if (podeEditar) {
        exigir(await supabase.rpc("salvar_demanda", {
          p_id: item?.tarefaId ?? null, p_titulo: titulo, p_descricao: descricao, p_responsavel_id: responsavel,
          p_prazo: new Date(prazo).toISOString(), p_status: status,
          // Só o gestor mexe nos participantes; para os outros vai nulo (não muda nada).
          p_participantes: souGestorPleno ? [...participantes].filter((id) => id !== responsavel) : null,
          p_tipo: tipo, p_duracao: Number(duracao) || 30,
          p_imovel: COM_IMOVEL.has(tipo) ? codigo || null : null,
          p_contato: COM_CONTATO.has(tipo) ? contato : null,
        }));
      } else {
        exigir(await supabase.rpc("mudar_status_demanda", { p_id: item.tarefaId, p_status: status }));
      }
    });
  };
  const excluir = () => agir(async () => exigir(await supabase.rpc("excluir_demanda", { p_id: item.tarefaId })));
  const nomeDoTipo = TIPO_POR_ID.get(tipo)?.[1] ?? "Item";

  return (
    <Janela titulo={nova ? `Nova ${nomeDoTipo.toLowerCase()}` : podeEditar ? `Editar ${nomeDoTipo.toLowerCase()}` : nomeDoTipo} aoFechar={aoFechar}>
      <form className="formulario" onSubmit={salvar}>
        {podeEditar && (
          <div className="seletor-tipo" role="radiogroup" aria-label="Tipo">
            {TIPOS_DA_AGENDA.filter(([id]) => TIPOS_DE_TAREFA.has(id)).map(([id, , curto]) => (
              <button key={id} type="button" role="radio" aria-checked={tipo === id} className={`tipo-${id}`} onClick={() => trocarTipo(id)}>{curto}</button>
            ))}
          </div>
        )}
        <label className="campo">
          Título
          <input required minLength={2} maxLength={160} value={titulo} disabled={!podeEditar} onChange={(e) => setTitulo(e.target.value)}
            placeholder={tipo === "ligacao" ? "Ex.: retornar sobre a proposta" : tipo === "reuniao" ? "Ex.: treinamento de captação" : ""} />
        </label>
        {COM_CONTATO.has(tipo) && (
          <label className="campo">
            {tipo === "ligacao" ? "Para quem ligar" : "Cliente"} <small className="mudo">(nome e telefone, opcional)</small>
            <input maxLength={160} value={contato} disabled={!podeEditar} onChange={(e) => setContato(e.target.value)} autoComplete="off" />
          </label>
        )}
        {COM_IMOVEL.has(tipo) && (
          <div className="campo">
            <span>Imóvel <small className="mudo">(opcional)</small></span>
            {imovel ? (
              <div className="escolhido">
                <span><b>{imovel.referencia}</b> · {nomeTipo(imovel.tipo)}{imovel.bairro ? ` · ${imovel.bairro}` : ""}</span>
                {podeEditar && <button type="button" className="link-botao pequeno" onClick={() => setCodigo("")}>Trocar</button>}
              </div>
            ) : podeEditar ? (
              <>
                <input type="search" placeholder="Buscar pela referência ou bairro" value={buscaImovel} onChange={(e) => setBuscaImovel(e.target.value)} autoComplete="off" aria-label="Buscar imóvel" />
                {candidatos.length > 0 && (
                  <ul className="sugestoes">
                    {candidatos.map((i) => (
                      <li key={i.codigo}><button type="button" onClick={() => { setCodigo(i.codigo); setBuscaImovel(""); }}><b>{i.referencia}</b> <span className="mudo">{nomeTipo(i.tipo)} · {i.bairro}</span></button></li>
                    ))}
                  </ul>
                )}
              </>
            ) : <span className="mudo">—</span>}
          </div>
        )}
        <label className="campo">
          Descrição <small className="mudo">(opcional)</small>
          <textarea rows={3} maxLength={4000} value={descricao} disabled={!podeEditar} onChange={(e) => setDescricao(e.target.value)} />
        </label>
        <div className="grade-prazos">
          <label className="campo">
            Responsável
            <select value={responsavel} disabled={!podeEditar || !souGestorPleno} onChange={(e) => setResponsavel(e.target.value)}>
              {(souGestorPleno ? equipe : equipe.filter((c) => c.id === responsavel)).map((c) => <option key={c.id} value={c.id}>{c.id === eu.id ? `${c.nome} (eu)` : c.nome}</option>)}
            </select>
          </label>
          <label className="campo">
            {tipo === "demanda" ? "Prazo" : "Data e hora"}
            <input type="datetime-local" required value={prazo} disabled={!podeEditar} onChange={(e) => setPrazo(e.target.value)} />
          </label>
          <label className="campo">
            Duração
            <select value={duracao} disabled={!podeEditar} onChange={(e) => setDuracao(Number(e.target.value))}>
              {[...new Set([15, 30, 45, 60, 90, 120, 180, 240, Number(duracao)])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{rotuloDuracao(m)}</option>)}
            </select>
          </label>
        </div>
        {souGestorPleno && podeEditar ? (
          <fieldset className="participantes-campo">
            <legend>Participantes <small className="mudo">(opcional · cada um recebe notificação e o item entra na agenda dele)</small></legend>
            <div className="participantes-opcoes">
              {equipe.filter((c) => c.id !== responsavel).map((c) => (
                <label key={c.id} className={`participante-opcao${participantes.has(c.id) ? " marcado" : ""}`}>
                  <input type="checkbox" checked={participantes.has(c.id)} onChange={(e) => marcarParticipante(c.id, e.target.checked)} />
                  {c.id === eu.id ? `${c.nome} (eu)` : c.nome}
                </label>
              ))}
            </div>
          </fieldset>
        ) : (item?.participantes ?? []).length > 0 && (
          <p className="pequeno" style={{ margin: 0 }}><b>Participantes:</b> {item.participantes.map((id) => nomes.get(id) ?? "—").join(", ")}</p>
        )}
        <fieldset className="grupo-status" disabled={!podeMudarStatus}>
          <legend>Status</legend>
          <div className="filtros">
            {Object.entries(STATUS_DA_TAREFA).map(([id, [nome]]) => (
              <button key={id} type="button" className="filtro" aria-pressed={status === id} onClick={() => setStatus(id)}>{nome}</button>
            ))}
          </div>
        </fieldset>
        {!nova && (
          <p className="mudo pequeno" style={{ margin: 0 }}>
            Criado por {nomes.get(item.criada_por) ?? "—"} em {diaPorExtenso(item.criado_em)}
            {item.concluida_em && ` · concluído em ${diaPorExtenso(item.concluida_em)} às ${hora(item.concluida_em)}`}
          </p>
        )}
        <Erro mensagem={erro} />
        <div className="atalhos" style={{ justifyContent: "flex-end" }}>
          {!nova && podeEditar && (confirmarExclusao ? (
            <button type="button" className="botao perigo" onClick={excluir} disabled={ocupado} style={{ marginRight: "auto" }}>Confirmar exclusão</button>
          ) : (
            <button type="button" className="botao secundario" onClick={() => setConfirmarExclusao(true)} style={{ marginRight: "auto" }}>Excluir</button>
          ))}
          <button type="button" className="botao secundario" onClick={aoFechar}>Voltar</button>
          {podeMudarStatus && <button type="submit" className="botao" disabled={ocupado}>{ocupado ? "Salvando…" : nova ? "Criar" : "Salvar"}</button>}
        </div>
      </form>
    </Janela>
  );
}
