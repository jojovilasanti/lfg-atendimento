import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Carregando, dataHora, Erro, useCarregar } from "../comum.jsx";
import { Janela } from "../crm.jsx";
import Segmento from "../base/Segmento.jsx";
import { useSessao } from "../sessao.jsx";
import { chamarComunicados, exigir, mensagemDeErro, supabase } from "../supabase.js";

// Comunicado aos inquilinos com contrato ativo, só o gestor. É separado dos
// Disparos. A Meta exige que cada comunicado seja aprovado antes de sair; as
// respostas dos inquilinos ficam aqui e não viram lead.

const SITUACAO = {
  rascunho: ["rascunho", "pendente"],
  em_aprovacao: ["em análise na Meta", "alerta"],
  aprovado: ["aprovado, pronto para enviar", "pronto"],
  recusado: ["recusado pela Meta", "pendente"],
  enviando: ["enviando", "alerta"],
  pausado: ["pausado", "pendente"],
  concluido: ["enviado", "pronto"],
  cancelado: ["cancelado", "pendente"],
};
const STATUS = {
  na_fila: ["na fila", "pendente"], enviado: ["enviado", "alerta"], entregue: ["entregue", "pronto"], lido: ["lido", "pronto"],
  respondeu: ["respondeu", "pronto"], falhou: ["falhou", "pendente"], ignorado: ["não enviado", "pendente"],
};
const RESULTADOS = [["na_fila", "Na fila"], ["enviado", "Enviados"], ["entregue", "Entregues"], ["lido", "Lidos"], ["respondeu", "Responderam"], ["falhou", "Falharam"], ["ignorado", "Não enviados"]];
const QUALIDADE = { GREEN: ["alta", "pronto"], YELLOW: ["média", "alerta"], RED: ["baixa", "pendente"] };
const LIMITE_IMAGEM = 5 * 1024 * 1024;
const LIMITE_PDF = 10 * 1024 * 1024;

const semAcento = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const telefoneLegivel = (n) => {
  const d = String(n ?? "").replace(/\D/g, "");
  return /^55\d{11}$/.test(d) ? `(${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}` : n || "—";
};
const preencher = (texto, dados) =>
  String(texto ?? "")
    .replace(/\{nome_inquilino\}/g, dados?.nome_mensagem || "Maria")
    .replace(/\{endereco_imovel\}/g, dados?.endereco || "Rua das Flores, 100, Centro");

function Previa({ texto, anexo, exemplo }) {
  return (
    <div className="previa-whatsapp" aria-label="Como a mensagem aparece no WhatsApp">
      <div className="balao">
        {anexo && <p className="mudo pequeno" style={{ margin: "0 0 6px" }}>{anexo.tipo === "image" ? "🖼️" : "📄"} {anexo.nome}</p>}
        <p style={{ whiteSpace: "pre-wrap" }}>{texto ? preencher(texto, exemplo) : "A prévia aparece aqui."}</p>
        <small>LFG Imóveis · Administração de locação</small>
      </div>
    </div>
  );
}

// Criar ou editar (rascunho ou recusado).
function Formulario({ editando, exemplo, aoSalvar, aoCancelar }) {
  const [titulo, setTitulo] = useState(editando?.titulo ?? "");
  const [texto, setTexto] = useState(editando?.texto ?? "");
  const [destino, setDestino] = useState(editando?.destino ?? "inquilino");
  const [anexo, setAnexo] = useState(editando?.anexo_caminho ? { caminho: editando.anexo_caminho, tipo: editando.anexo_tipo, nome: editando.anexo_nome } : null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState(null);
  const campoTexto = useRef(null);

  function inserir(variavel) {
    const el = campoTexto.current;
    const inicio = el?.selectionStart ?? texto.length;
    const fim = el?.selectionEnd ?? texto.length;
    setTexto(texto.slice(0, inicio) + `{${variavel}}` + texto.slice(fim));
    requestAnimationFrame(() => el?.focus());
  }

  async function escolherArquivo(evento) {
    const arquivo = evento.target.files?.[0];
    evento.target.value = "";
    if (!arquivo) return;
    setErro(null);
    const tipo = arquivo.type === "application/pdf" ? "document" : ["image/jpeg", "image/png"].includes(arquivo.type) ? "image" : null;
    if (!tipo) return setErro("Envie uma imagem JPG ou PNG, ou um PDF.");
    if (tipo === "image" && arquivo.size > LIMITE_IMAGEM) return setErro("A imagem precisa ter até 5 MB.");
    if (tipo === "document" && arquivo.size > LIMITE_PDF) return setErro("O PDF precisa ter até 10 MB.");
    setOcupado(true);
    try {
      const nome = arquivo.name.replace(/[^\w.\- ]+/g, "_").slice(-80);
      const caminho = `${crypto.randomUUID()}/${nome}`;
      exigir(await supabase.storage.from("comunicados").upload(caminho, arquivo, { contentType: arquivo.type }));
      setAnexo({ caminho, tipo, nome });
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  async function salvar(evento) {
    evento.preventDefault();
    setOcupado(true);
    setErro(null);
    try {
      const salvo = exigir(await supabase.rpc("salvar_comunicado", {
        p_id: editando?.id ?? null, p_titulo: titulo, p_texto: texto,
        p_anexo_caminho: anexo?.caminho ?? null, p_anexo_tipo: anexo?.tipo ?? null, p_anexo_nome: anexo?.nome ?? null,
      }));
      if ((salvo.destino ?? "inquilino") !== destino) await mudarDestino(salvo.id, destino);
      aoSalvar(salvo);
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <form className="painel formulario" onSubmit={salvar}>
      <h3 style={{ margin: 0 }}>{editando ? "Editar comunicado" : "Novo comunicado"}</h3>
      <p className="mudo pequeno" style={{ margin: 0 }}>
        Escreva como um aviso de serviço, sem propaganda: a Meta aprova como "Utilidade" e o texto não pode começar nem terminar com um campo variável.
      </p>
      <div className="grade-2">
        <div className="formulario">
          <label className="campo">Título (só para você)<input required maxLength={80} placeholder="Aviso de manutenção da rede de água" value={titulo} onChange={(e) => setTitulo(e.target.value)} /></label>
          <div className="campo" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 6 }}>
            Para quem vai
            <Segmento rotulo="Para quem vai o comunicado" valor={destino} aoMudar={setDestino} opcoes={QUEM_RECEBE.map(([id, rotulo]) => ({ id, rotulo }))} />
            <span className="mudo pequeno">Dá para trocar até a hora do envio.</span>
          </div>
          <label className="campo">Mensagem
            <textarea ref={campoTexto} required rows={8} maxLength={900} value={texto} onChange={(e) => setTexto(e.target.value)}
              placeholder={"Olá, {nome_inquilino}! Aqui é da LFG Imóveis. Informamos que no dia 15/12 haverá manutenção na rede de água do imóvel {endereco_imovel}, das 8h às 12h. Qualquer dúvida, responda esta mensagem."} />
          </label>
          <div className="atalhos">
            <button type="button" className="botao secundario pequeno" onClick={() => inserir("nome_inquilino")}>+ Nome da pessoa</button>
            <button type="button" className="botao secundario pequeno" onClick={() => inserir("endereco_imovel")}>+ Endereço do imóvel</button>
            <span className="mudo pequeno">{texto.length}/900</span>
          </div>
          <div className="campo">
            Anexo (opcional)
            <span className="mudo pequeno">Imagem JPG/PNG até 5 MB ou PDF até 10 MB. Vai no topo da mensagem.</span>
            <div className="atalhos">
              <label className="botao secundario pequeno">
                {anexo ? "Trocar arquivo" : "Escolher arquivo"}
                <input type="file" accept="image/jpeg,image/png,application/pdf" className="invisivel" onChange={escolherArquivo} />
              </label>
              {anexo && <>
                <span className="pequeno">{anexo.tipo === "image" ? "🖼️" : "📄"} {anexo.nome}</span>
                <button type="button" className="botao secundario pequeno" onClick={() => setAnexo(null)}>Tirar</button>
              </>}
            </div>
          </div>
        </div>
        <Previa texto={texto} anexo={anexo} exemplo={exemplo} />
      </div>
      <Erro mensagem={erro} />
      <div className="atalhos">
        <button className="botao" type="submit" disabled={ocupado}>{ocupado ? "Salvando…" : "Salvar rascunho"}</button>
        {aoCancelar && <button type="button" className="botao secundario" onClick={aoCancelar}>Cancelar</button>}
      </div>
    </form>
  );
}

// Números de um inquilino: o que vem do cadastro, o que o gestor incluiu ou
// excluiu. A escolha vale para os próximos comunicados e não muda o cadastro.
function NumerosDoInquilino({ inquilino, aoMudar }) {
  const [novo, setNovo] = useState("");
  const [ocupado, setOcupado] = useState(null);
  const [erro, setErro] = useState(null);

  async function mudar(telefone, acao) {
    setOcupado(`${telefone}-${acao}`);
    setErro(null);
    try {
      exigir(await supabase.rpc("mudar_numero_comunicado", { p_pessoa: inquilino.pessoa_id, p_telefone: telefone, p_acao: acao }));
      if (acao === "incluir" && telefone === novo) setNovo("");
      await aoMudar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(null);
    }
  }

  const situacao = (c) => {
    if (!c.ativo) return <span className="etiqueta pendente">não recebe</span>;
    if (c.repetido_de) return <span className="etiqueta alerta" title={`Este número já recebe por ${c.repetido_de}.`}>já recebe por {c.repetido_de}</span>;
    return <span className="etiqueta pronto">recebe</span>;
  };
  const origem = (c) => (c.origem === "adicionado" ? "adicionado por você" : c.principal ? "cadastro (principal)" : "cadastro");

  return (
    <div className="numeros-inquilino">
      <ul className="lista" style={{ margin: 0 }}>
        {(inquilino.contatos ?? []).map((c) => (
          <li key={c.telefone} className="pequeno" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <b>{telefoneLegivel(c.telefone)}</b>
            <span className="mudo">{origem(c)}</span>
            {situacao(c)}
            {c.saiu_da_divulgacao && <span className="etiqueta alerta">saiu da divulgação</span>}
            <span style={{ marginLeft: "auto" }}>
              {c.ativo
                ? <button type="button" className="botao secundario pequeno" disabled={!!ocupado} onClick={() => mudar(c.telefone, "excluir")}>{ocupado === `${c.telefone}-excluir` ? "Aguarde…" : "Excluir"}</button>
                : <button type="button" className="botao pequeno" disabled={!!ocupado} onClick={() => mudar(c.telefone, "incluir")}>{ocupado === `${c.telefone}-incluir` ? "Aguarde…" : "Incluir"}</button>}
            </span>
          </li>
        ))}
        {(inquilino.invalidos ?? []).map((t) => (
          <li key={`invalido-${t}`} className="pequeno mudo">{t} · não é WhatsApp (fixo ou incompleto)</li>
        ))}
        {!inquilino.contatos?.length && !inquilino.invalidos?.length && <li className="pequeno mudo">Sem telefone no cadastro.</li>}
      </ul>
      <form className="adicionar-numero" onSubmit={(e) => { e.preventDefault(); if (novo.trim()) mudar(novo.trim(), "incluir"); }}>
        <input type="tel" inputMode="tel" placeholder="Adicionar número: (67) 99999-0000" value={novo} onChange={(e) => setNovo(e.target.value)} aria-label="Novo número de WhatsApp" />
        <button type="submit" className="botao pequeno" disabled={!!ocupado || !novo.trim()}>{ocupado === `${novo.trim()}-incluir` ? "Aguarde…" : "Adicionar"}</button>
      </form>
      <Erro mensagem={erro} />
    </div>
  );
}

// Grupos que podem receber um comunicado.
const GRUPOS = {
  inquilino: { rotulo: "Inquilinos", um: "inquilino", varios: "inquilinos", coluna: "Inquilino", rpc: "inquilinos_para_comunicado" },
  proprietario: { rotulo: "Proprietários", um: "proprietário", varios: "proprietários", coluna: "Proprietário", rpc: "proprietarios_para_comunicado" },
};
const QUEM_RECEBE = [["inquilino", "Só inquilinos"], ["todos", "Inquilinos e proprietários"], ["proprietario", "Só proprietários"]];
const PARA_QUEM = Object.fromEntries(QUEM_RECEBE);
const mudarDestino = async (id, destino) => exigir(await supabase.rpc("mudar_destino_comunicado", { p_id: id, p_destino: destino }));
const plural = (n, g) => `${n} ${n === 1 ? GRUPOS[g].um : GRUPOS[g].varios}`;

// Lista de inquilinos e proprietários com contrato ativo: conferir os números
// e, com um comunicado aprovado, escolher quem recebe e enviar.
function EscolherDestinatarios({ comunicado, inquilinos, proprietarios, aoFechar, aoEnviar }) {
  const [listas, setListas] = useState({ inquilino: inquilinos, proprietario: proprietarios });
  const [quem, setQuem] = useState(comunicado?.destino ?? "inquilino");
  const grupos = !comunicado || quem === "todos" ? ["inquilino", "proprietario"] : [quem];
  const [aba, setAba] = useState("inquilino");
  const grupo = grupos.includes(aba) ? aba : grupos[0];
  const comWhatsapp = (g) => listas[g].filter((i) => i.telefones?.length);
  const [marcados, setMarcados] = useState(() => ({
    inquilino: new Set(comWhatsapp("inquilino").map((i) => i.pessoa_id)),
    proprietario: new Set(comWhatsapp("proprietario").map((i) => i.pessoa_id)),
  }));
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState("todos");
  const [abertos, setAbertos] = useState(() => new Set());
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState(null);

  const lista = listas[grupo];
  const termo = semAcento(busca.trim());
  const soNumeros = busca.replace(/\D/g, "");
  const visiveis = lista.filter((i) => {
    if (filtro === "sem" && i.telefones?.length) return false;
    if (filtro === "varios" && (i.contatos?.length ?? 0) < 2) return false;
    if (!termo) return true;
    if (semAcento(`${i.nome} ${i.endereco} ${(i.numeros ?? []).join(" ")}`).includes(termo)) return true;
    return soNumeros.length >= 4 && (i.contatos ?? []).some((c) => c.telefone.includes(soNumeros));
  });
  const escolhidos = (g) => (grupos.includes(g) ? comWhatsapp(g).filter((i) => marcados[g].has(i.pessoa_id)) : []);
  // O mesmo número nos dois grupos recebe uma vez só (fica com o inquilino).
  const numerosInquilinos = new Set(escolhidos("inquilino").flatMap((i) => i.telefones));
  const numerosProprietarios = new Set(escolhidos("proprietario").flatMap((i) => i.telefones).filter((t) => !numerosInquilinos.has(t)));
  const totalNumeros = numerosInquilinos.size + numerosProprietarios.size;
  const qtd = { inquilino: escolhidos("inquilino").length, proprietario: escolhidos("proprietario").length };
  const totalPessoas = qtd.inquilino + qtd.proprietario;
  const exemplo = escolhidos("inquilino")[0] ?? escolhidos("proprietario")[0];
  const resumo = grupos.filter((g) => qtd[g]).map((g) => plural(qtd[g], g)).join(" e ") || "ninguém";

  async function recarregarLista() {
    const nova = exigir(await supabase.rpc(GRUPOS[grupo].rpc));
    const antiga = listas[grupo];
    setListas((l) => ({ ...l, [grupo]: nova }));
    // Quem passou a ter número entra marcado; quem ficou sem sai.
    setMarcados((m) => {
      const novo = new Set();
      for (const i of nova) if (i.telefones?.length && (m[grupo].has(i.pessoa_id) || !antiga.find((a) => a.pessoa_id === i.pessoa_id)?.telefones?.length)) novo.add(i.pessoa_id);
      return { ...m, [grupo]: novo };
    });
  }

  const alternar = (id) => setMarcados((m) => {
    const novo = new Set(m[grupo]);
    if (novo.has(id)) novo.delete(id); else novo.add(id);
    return { ...m, [grupo]: novo };
  });
  const marcarTodos = (todos) => setMarcados((m) => ({ ...m, [grupo]: new Set(todos ? comWhatsapp(grupo).map((i) => i.pessoa_id) : []) }));
  const abrir = (id) => setAbertos((a) => {
    const novo = new Set(a);
    if (novo.has(id)) novo.delete(id); else novo.add(id);
    return novo;
  });

  async function enviar() {
    const numeros = totalNumeros === totalPessoas ? "" : ` (${totalNumeros} números)`;
    if (!confirm(`Enviar para ${resumo}${numeros}?\n\nAs mensagens saem aos poucos, respeitando o limite do número.`)) return;
    setOcupado(true);
    setErro(null);
    try {
      if (quem !== comunicado.destino) await mudarDestino(comunicado.id, quem);
      const r = exigir(await supabase.rpc("iniciar_comunicado", {
        p_id: comunicado.id,
        p_pessoas: escolhidos("inquilino").map((i) => i.pessoa_id),
        p_proprietarios: escolhidos("proprietario").map((i) => i.pessoa_id),
      }));
      aoEnviar(r);
    } catch (e) {
      setErro(mensagemDeErro(e));
      setOcupado(false);
    }
  }

  const semWhats = lista.length - comWhatsapp(grupo).length;
  return (
    <Janela titulo={comunicado ? `Enviar "${comunicado.titulo}"` : "Números de inquilinos e proprietários"} aoFechar={aoFechar} fecharBloqueado={ocupado} larga>
      <div className={comunicado ? "lista-inquilinos com-envio" : "lista-inquilinos"}>
        <div className="lista-principal">
          {comunicado && (
            <div className="quem-recebe">
              <span className="rotulo-periodo">Quem recebe este comunicado</span>
              <Segmento rotulo="Quem recebe o comunicado" valor={quem} aoMudar={setQuem} opcoes={QUEM_RECEBE.map(([id, rotulo]) => ({ id, rotulo }))} />
            </div>
          )}
          {grupos.length > 1 && (
            <div className="abas" role="tablist" aria-label="Lista">
              {grupos.map((g) => (
                <button key={g} type="button" role="tab" className="aba" aria-selected={grupo === g} onClick={() => { setAba(g); setAbertos(new Set()); }}>
                  {GRUPOS[g].rotulo} <span className="mudo">{comunicado ? `${qtd[g]} de ${comWhatsapp(g).length}` : listas[g].length}</span>
                </button>
              ))}
            </div>
          )}
          <p className="pequeno" style={{ margin: 0 }}>
            {comunicado
              ? <>Vão receber: <b>{resumo}</b>{totalNumeros !== totalPessoas && <>, em <b>{totalNumeros}</b> números</>}.</>
              : <>{comWhatsapp(grupo).length} de {plural(lista.length, grupo)} têm WhatsApp para receber comunicados.</>}
            {semWhats > 0 && <> {semWhats} {GRUPOS[grupo].varios} sem WhatsApp ficam de fora: toque em Números para adicionar.</>}
          </p>
          <p className="mudo pequeno" style={{ margin: 0 }}>
            Em <b>Números</b> você confere, adiciona ou exclui números de cada pessoa. Vale para os próximos comunicados e não muda o cadastro.
          </p>
          <div className="barra-busca">
            <input className="busca" type="search" placeholder="Buscar por nome, endereço, contrato ou telefone" value={busca} onChange={(e) => setBusca(e.target.value)} />
            <select value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Filtrar a lista">
              <option value="todos">Todos</option>
              <option value="sem">Sem WhatsApp</option>
              <option value="varios">Com mais de um número</option>
            </select>
            {comunicado && <>
              <button type="button" className="botao secundario pequeno" onClick={() => marcarTodos(true)}>Marcar todos</button>
              <button type="button" className="botao secundario pequeno" onClick={() => marcarTodos(false)}>Desmarcar todos</button>
            </>}
          </div>
          <div className="tabela-caixa">
            <table className="tabela-cartoes tabela-inquilinos">
              <thead><tr><th>{GRUPOS[grupo].coluna}</th><th>Contrato</th><th>Imóvel</th><th>WhatsApp</th><th></th></tr></thead>
              <tbody>
                {visiveis.map((i) => (
                  <Fragment key={i.pessoa_id}>
                    <tr>
                      <td>
                        {comunicado ? (
                          <label className="linha-marcar">
                            <input type="checkbox" disabled={!i.telefones?.length} checked={marcados[grupo].has(i.pessoa_id)} onChange={() => alternar(i.pessoa_id)} />
                            <span>{i.nome}</span>
                          </label>
                        ) : <span className="pequeno">{i.nome}</span>}
                        {i.saiu_da_divulgacao && <span className="etiqueta alerta" title="Pediu para não receber divulgação. O comunicado é sobre o contrato, então vai marcado.">saiu da divulgação</span>}
                      </td>
                      <td data-rotulo="Contrato">{(i.numeros ?? []).join(", ")}</td>
                      <td data-rotulo="Imóvel" className="c-largo">{i.endereco || "—"}</td>
                      <td data-rotulo="WhatsApp">
                        {i.telefones?.length
                          ? i.telefones.map((t) => (
                            <div key={t}>
                              {telefoneLegivel(t)}
                              {grupo === "proprietario" && numerosInquilinos.has(t) && <span className="etiqueta pendente" title="Este número também é de um inquilino marcado e recebe uma vez só.">também inquilino</span>}
                            </div>
                          ))
                          : <span className="texto-alerta">{i.motivo}</span>}
                      </td>
                      <td className="c-acoes">
                        <button type="button" className="botao secundario pequeno" aria-expanded={abertos.has(i.pessoa_id)} onClick={() => abrir(i.pessoa_id)}>
                          Números{(i.contatos?.length ?? 0) > 1 ? ` (${i.contatos.length})` : ""}
                        </button>
                      </td>
                    </tr>
                    {abertos.has(i.pessoa_id) && (
                      <tr className="linha-numeros"><td colSpan={5}><NumerosDoInquilino inquilino={i} aoMudar={recarregarLista} /></td></tr>
                    )}
                  </Fragment>
                ))}
                {visiveis.length === 0 && <tr><td colSpan={5} className="mudo pequeno">Ninguém encontrado.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
        {comunicado && <aside className="envio-lado">
          <div>
            <p className="mudo pequeno" style={{ margin: "0 0 6px" }}>Prévia{exemplo ? ` para ${exemplo.nome}` : ""}:</p>
            <Previa texto={comunicado.texto} anexo={comunicado.anexo_caminho ? { tipo: comunicado.anexo_tipo, nome: comunicado.anexo_nome } : null} exemplo={exemplo} />
          </div>
          <Erro mensagem={erro} />
          <button type="button" className="botao" disabled={ocupado || totalPessoas === 0} onClick={enviar} style={{ alignSelf: "flex-start" }}>
            {ocupado ? "Enviando…" : `Enviar para ${resumo}`}
          </button>
        </aside>}
      </div>
    </Janela>
  );
}

// Conversa com quem respondeu ao comunicado (inquilino ou proprietário).
function Conversa({ destinatario, aoFechar, aoMudar }) {
  const [rodada, setRodada] = useState(0);
  const respostas = useCarregar(async () => {
    const lista = exigir(await supabase.from("comunicado_respostas").select("*").eq("destinatario_id", destinatario.id).order("criado_em"));
    const caminhos = lista.filter((r) => r.midia_caminho).map((r) => r.midia_caminho);
    const links = caminhos.length ? exigir(await supabase.storage.from("midias").createSignedUrls(caminhos, 3600)) : [];
    const porCaminho = new Map(links.map((l) => [l.path, l.signedUrl]));
    if (lista.some((r) => !r.lida)) await supabase.rpc("marcar_respostas_lidas", { p_destinatario: destinatario.id });
    return lista.map((r) => ({ ...r, link: porCaminho.get(r.midia_caminho) }));
  }, [destinatario.id, rodada]);
  const [texto, setTexto] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState(null);
  useEffect(() => () => aoMudar(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const ultimaDoInquilino = [...(respostas.dados ?? [])].reverse().find((r) => r.autor === "inquilino");
  const podeResponder = ultimaDoInquilino && Date.now() - new Date(ultimaDoInquilino.criado_em).getTime() < 24 * 3600 * 1000;

  async function responder(evento) {
    evento.preventDefault();
    setOcupado(true);
    setErro(null);
    try {
      await chamarComunicados("responder", { destinatario_id: destinatario.id, texto });
      setTexto("");
      setRodada((n) => n + 1);
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Janela titulo={destinatario.nome ?? (destinatario.grupo === "proprietario" ? "Proprietário" : "Inquilino")} aoFechar={aoFechar}>
      <div className="formulario">
        <p className="mudo pequeno" style={{ margin: 0 }}>{telefoneLegivel(destinatario.telefone)} · {destinatario.endereco}</p>
        <Erro mensagem={respostas.erro} />
        {!respostas.dados ? <Carregando /> : respostas.dados.length === 0 ? <p className="mudo pequeno">Sem respostas.</p> : (
          <ul className="lista">
            {respostas.dados.map((r) => (
              <li key={r.id} className="pequeno">
                <b>{r.autor === "inquilino" ? (destinatario.grupo === "proprietario" ? "Proprietário" : "Inquilino") : "LFG"}</b> <span className="mudo">{dataHora(r.criado_em)}</span>
                {r.conteudo && <p style={{ margin: "2px 0 0", whiteSpace: "pre-wrap" }}>{r.conteudo}</p>}
                {r.link && <a href={r.link} target="_blank" rel="noreferrer">Abrir arquivo enviado</a>}
              </li>
            ))}
          </ul>
        )}
        {podeResponder ? (
          <form className="formulario" onSubmit={responder}>
            <label className="campo">Responder pelo WhatsApp<textarea rows={3} maxLength={2000} required value={texto} onChange={(e) => setTexto(e.target.value)} /></label>
            <Erro mensagem={erro} />
            <button className="botao pequeno" type="submit" disabled={ocupado} style={{ alignSelf: "flex-start" }}>{ocupado ? "Enviando…" : "Enviar resposta"}</button>
          </form>
        ) : respostas.dados?.length ? (
          <p className="mudo pequeno" style={{ margin: 0 }}>Passaram 24 horas da última mensagem da pessoa: a Meta não deixa responder com texto livre. Fale com ele pelo telefone ou mande outro comunicado.</p>
        ) : null}
      </div>
    </Janela>
  );
}

// Situação de cada pessoa num comunicado já enviado.
// O erro que a Meta devolve, em palavras da equipe.
const ERROS_DE_ENVIO = [
  [/undeliverable/i, "Não entregue: o número não tem WhatsApp ou não recebe mensagens de empresas."],
  [/not a valid whatsapp|invalid.*(phone|number)|recipient/i, "Número sem WhatsApp."],
  [/re-?engagement|24 ?hours?/i, "Fora da janela de 24 horas do WhatsApp."],
  [/spam|rate|limit|throughput/i, "O WhatsApp limitou o envio. Tente reenviar mais tarde."],
  [/opt.?out|descadastr|saiu/i, "A pessoa pediu para não receber mensagens."],
];
const erroLegivel = (erro) => {
  if (!erro) return null;
  const texto = String(erro).replace(/^falhou:\s*/i, "");
  return ERROS_DE_ENVIO.find(([re]) => re.test(texto))?.[1] ?? texto;
};

function Destinatarios({ comunicado, aoFechar }) {
  const [rodada, setRodada] = useState(0);
  const dados = useCarregar(async () => {
    const [lista, respostas] = await Promise.all([
      supabase.from("comunicado_destinatarios").select("*").eq("comunicado_id", comunicado.id).order("nome"),
      supabase.from("comunicado_respostas").select("destinatario_id, lida").eq("comunicado_id", comunicado.id).eq("autor", "inquilino"),
    ]);
    const novas = new Map();
    for (const r of exigir(respostas)) if (!r.lida) novas.set(r.destinatario_id, (novas.get(r.destinatario_id) ?? 0) + 1);
    return { lista: exigir(lista), novas };
  }, [comunicado.id, rodada]);
  const [filtro, setFiltro] = useState("");
  const [grupo, setGrupo] = useState("");
  const [busca, setBusca] = useState("");
  const [aberto, setAberto] = useState(null);

  const todos = dados.dados?.lista ?? [];
  const doGrupo = todos.filter((d) => !grupo || (d.grupo ?? "inquilino") === grupo);
  const contas = {};
  for (const d of doGrupo) contas[d.status] = (contas[d.status] ?? 0) + 1;
  const temProprietarios = todos.some((d) => d.grupo === "proprietario");
  const termo = semAcento(busca.trim());
  const soNumeros = busca.replace(/\D/g, "");
  const lista = doGrupo.filter((d) => {
    if (filtro && d.status !== filtro) return false;
    if (!termo) return true;
    if (semAcento(`${d.nome} ${d.endereco}`).includes(termo)) return true;
    return soNumeros.length >= 4 && String(d.telefone ?? "").includes(soNumeros);
  });

  return (
    <Janela titulo={`Quem recebeu "${comunicado.titulo}"`} aoFechar={aoFechar} larga>
      <div className="lista-principal quem-recebeu">
        <div className="filtros-situacao" role="group" aria-label="Filtrar por situação">
          <button type="button" aria-pressed={!filtro} onClick={() => setFiltro("")}>Todos <b>{doGrupo.length}</b></button>
          {RESULTADOS.filter(([k]) => contas[k]).map(([k, rotulo]) => (
            <button key={k} type="button" aria-pressed={filtro === k} className={`situacao-${STATUS[k]?.[1] ?? "pendente"}`} onClick={() => setFiltro(filtro === k ? "" : k)}>
              {rotulo} <b>{contas[k]}</b>
            </button>
          ))}
        </div>
        <div className="barra-busca">
          <input className="busca" type="search" placeholder="Buscar por nome, endereço ou telefone" value={busca} onChange={(e) => setBusca(e.target.value)} />
          {temProprietarios && (
            <select value={grupo} onChange={(e) => setGrupo(e.target.value)} aria-label="Inquilinos ou proprietários">
              <option value="">Inquilinos e proprietários</option>
              <option value="inquilino">Só inquilinos</option>
              <option value="proprietario">Só proprietários</option>
            </select>
          )}
        </div>
        <Erro mensagem={dados.erro} />
        {!dados.dados ? <Carregando /> : (
          <div className="tabela-caixa">
            <table className="tabela-cartoes tabela-inquilinos tabela-quem-recebeu">
              <thead><tr><th>Pessoa</th><th>Imóvel</th><th>Situação</th><th>WhatsApp</th><th>Respostas</th></tr></thead>
              <tbody>
                {lista.map((d) => {
                  const [rotulo, cor] = STATUS[d.status] ?? [d.status, "pendente"];
                  const novas = dados.dados.novas.get(d.id) ?? 0;
                  return (
                    <tr key={d.id}>
                      <td><b>{d.nome}</b>{d.grupo === "proprietario" && <> <span className="etiqueta azul">proprietário</span></>}</td>
                      <td data-rotulo="Imóvel" className="c-largo">{d.endereco || "—"}</td>
                      <td data-rotulo="Situação">
                        <span className={`etiqueta ${cor}`}>{rotulo}</span>
                        {d.erro && <div className="pequeno texto-alerta erro-envio" title={d.erro}>{erroLegivel(d.erro)}</div>}
                      </td>
                      <td data-rotulo="WhatsApp">{telefoneLegivel(d.telefone)}</td>
                      <td data-rotulo="Respostas" className="c-acoes">
                        {d.status === "respondeu" || novas
                          ? <button type="button" className="botao secundario pequeno" onClick={() => setAberto(d)}>Ver conversa{novas ? ` (${novas} nova${novas === 1 ? "" : "s"})` : ""}</button>
                          : <span className="mudo">—</span>}
                      </td>
                    </tr>
                  );
                })}
                {lista.length === 0 && <tr><td colSpan={5} className="mudo pequeno">Ninguém nesta situação.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {aberto && <Conversa destinatario={aberto} aoFechar={() => setAberto(null)} aoMudar={() => setRodada((n) => n + 1)} />}
    </Janela>
  );
}

export default function Comunicados() {
  const { versao, recarregar } = useSessao();
  const [editando, setEditando] = useState(null);
  const [enviando, setEnviando] = useState(null);
  const [conferindo, setConferindo] = useState(false);
  const [vendo, setVendo] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [erroAcao, setErroAcao] = useState(null);
  const [ocupado, setOcupado] = useState(null);

  const dados = useCarregar(async () => {
    const [comunicados, destinatarios, respostas, inquilinos, proprietarios, config] = await Promise.all([
      supabase.from("comunicados").select("*").order("criado_em", { ascending: false }).limit(30),
      supabase.from("comunicado_destinatarios").select("comunicado_id, status").limit(20000),
      supabase.from("comunicado_respostas").select("comunicado_id").eq("autor", "inquilino").eq("lida", false),
      supabase.rpc("inquilinos_para_comunicado"),
      supabase.rpc("proprietarios_para_comunicado"),
      supabase.from("configuracoes").select("valor").eq("chave", "disparos").maybeSingle(),
    ]);
    const contagem = new Map();
    for (const d of exigir(destinatarios)) {
      const c = contagem.get(d.comunicado_id) ?? {};
      c[d.status] = (c[d.status] ?? 0) + 1;
      contagem.set(d.comunicado_id, c);
    }
    const novas = new Map();
    for (const r of exigir(respostas)) novas.set(r.comunicado_id, (novas.get(r.comunicado_id) ?? 0) + 1);
    return { comunicados: exigir(comunicados), contagem, novas, inquilinos: exigir(inquilinos) ?? [], proprietarios: exigir(proprietarios) ?? [], config: exigir(config)?.valor ?? {} };
  }, [versao]);
  const numero = useCarregar(() => chamarComunicados("situacao_do_numero"), [versao]);

  // Quem está em análise na Meta: confere sozinho ao abrir a tela.
  const emAnalise = useMemo(() => (dados.dados?.comunicados ?? []).filter((c) => c.situacao === "em_aprovacao").map((c) => c.id).join(","), [dados.dados]);
  useEffect(() => {
    if (!emAnalise) return;
    Promise.all(emAnalise.split(",").map((id) => chamarComunicados("conferir_aprovacao", { id }).catch(() => null)))
      .then((r) => { if (r.some((x) => x && x.situacao !== "em_aprovacao")) recarregar(); });
  }, [emAnalise]); // eslint-disable-line react-hooks/exhaustive-deps

  async function agir(c, acao, rotulo, confirmacao) {
    if (confirmacao && !confirm(confirmacao)) return;
    setOcupado(`${c.id}-${acao}`);
    setErroAcao(null);
    setAviso(null);
    try {
      if (["pausar", "retomar", "cancelar", "reenviar_falhas", "excluir"].includes(acao)) {
        exigir(await supabase.rpc("mudar_comunicado", { p_id: c.id, p_acao: acao }));
      } else {
        const r = await chamarComunicados(acao, { id: c.id });
        if (acao === "enviar_teste") setAviso(`Teste enviado para o seu WhatsApp ${r.enviado_para ?? ""}. Confira como ficou.`);
        if (acao === "pedir_aprovacao") setAviso("Enviado para a aprovação da Meta. Costuma levar de alguns minutos a algumas horas; toque em Conferir aprovação depois.");
        if (acao === "conferir_aprovacao" && r.situacao === "em_aprovacao") setAviso("A Meta ainda está analisando. Tente de novo em alguns minutos.");
      }
      recarregar();
    } catch (e) {
      setErroAcao(`${rotulo}: ${mensagemDeErro(e)}`);
    } finally {
      setOcupado(null);
    }
  }

  async function trocarDestino(c, destino) {
    setErroAcao(null);
    try {
      await mudarDestino(c.id, destino);
      recarregar();
    } catch (e) {
      setErroAcao(`Para quem vai: ${mensagemDeErro(e)}`);
    }
  }

  if (!dados.dados) return <section className="vista"><Erro mensagem={dados.erro} /><Carregando /></section>;
  const { comunicados, contagem, novas, inquilinos, proprietarios, config } = dados.dados;
  const comWhatsapp = inquilinos.filter((i) => i.telefone).length;
  const proprietariosComWhatsapp = proprietarios.filter((i) => i.telefone).length;
  const [qualidade, corQualidade] = QUALIDADE[numero.dados?.qualidade] ?? ["—", "pendente"];
  const limiteDia = Math.min(config.limite_dia ?? 200, numero.dados?.limite_do_nivel ?? Infinity);
  const exemplo = inquilinos.find((i) => i.telefone);
  const botao = (c, acao, rotulo, classe = "botao pequeno", confirmacao = null) => (
    <button type="button" className={classe} disabled={!!ocupado} onClick={() => agir(c, acao, rotulo, confirmacao)}>
      {ocupado === `${c.id}-${acao}` ? "Aguarde…" : rotulo}
    </button>
  );

  return (
    <section className="vista" aria-labelledby="t-comunicados">
      <div className="cabeca-vista">
        <div>
          <h2 id="t-comunicados">Comunicados de locação</h2>
          <p>Avisos pelo WhatsApp para inquilinos e proprietários com contrato de locação ativo. As respostas ficam aqui e não viram lead.</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <span className="seletor" title={`${comWhatsapp} com WhatsApp`}><span className="rotulo">Inquilinos</span>{inquilinos.length}<span className="mudo pequeno"> · {comWhatsapp} com WhatsApp</span></span>
          <span className="seletor" title={`${proprietariosComWhatsapp} com WhatsApp`}><span className="rotulo">Proprietários</span>{proprietarios.length}<span className="mudo pequeno"> · {proprietariosComWhatsapp} com WhatsApp</span></span>
          <button type="button" className="botao pequeno" onClick={() => setConferindo(true)}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2.5" /><path d="M11 18h2" /><path d="m9.5 10 2 2 3.5-4" /></svg>
            Conferir números
          </button>
          <span className="seletor"><span className="rotulo">Qualidade do número</span><span className={`etiqueta ${corQualidade}`}>{qualidade}</span></span>
        </div>
      </div>

      <div className="painel regra-fixa" style={{ margin: 0 }}>
        <b>Como funciona:</b> 1) escreva e salve; 2) peça a aprovação da Meta (obrigatória para escrever a quem não falou com a LFG nas últimas 24 horas); 3) depois de aprovado, mande um teste para o seu WhatsApp; 4) confira a lista e envie. As mensagens saem aos poucos (até {config.por_minuto ?? 20} por minuto e {Number.isFinite(limiteDia) ? limiteDia : "o limite"} por dia, somando os Disparos).
      </div>
      <Erro mensagem={erroAcao} />
      {aviso && <p className="aviso-ok" role="status" style={{ margin: 0 }}>{aviso}</p>}

      {editando === null && <Formulario key="novo" exemplo={exemplo} aoSalvar={() => { setAviso("Rascunho salvo. Agora peça a aprovação da Meta."); recarregar(); }} />}
      {editando && <Formulario key={editando.id} editando={editando} exemplo={exemplo} aoSalvar={() => { setEditando(null); recarregar(); }} aoCancelar={() => setEditando(null)} />}

      <div>
        <div className="titulo-secao"><h3>Comunicados</h3><span className="etiqueta pendente">{comunicados.length}</span></div>
        {comunicados.length === 0 ? <p className="mudo pequeno">Nenhum comunicado ainda.</p> : (
          <div className="lista-disparos">
            {comunicados.map((c) => {
              const n = contagem.get(c.id) ?? {};
              const total = Object.values(n).reduce((s, v) => s + v, 0);
              const feitos = total - (n.na_fila ?? 0);
              const [situacao, cor] = SITUACAO[c.situacao] ?? [c.situacao, "pendente"];
              const respostasNovas = novas.get(c.id) ?? 0;
              return (
                <div key={c.id} className="painel disparo cartao-comunicado">
                  <div className="linha-titulo">
                    <div className="info-comunicado">
                      <b>{c.titulo}</b> <span className={`etiqueta ${cor}`}>{situacao}</span>
                      {" "}{["rascunho", "recusado", "em_aprovacao", "aprovado"].includes(c.situacao) ? (
                        <select className="para-quem" aria-label={`Para quem vai "${c.titulo}"`} value={c.destino ?? "inquilino"} onChange={(e) => trocarDestino(c, e.target.value)}>
                          {QUEM_RECEBE.map(([id, rotulo]) => <option key={id} value={id}>Para: {rotulo.replace("Só i", "I").replace("Só p", "P")}</option>)}
                        </select>
                      ) : <span className="etiqueta">Para: {(PARA_QUEM[c.destino] ?? "Só inquilinos").replace("Só i", "i").replace("Só p", "p")}</span>}
                      {respostasNovas > 0 && <> <span className="etiqueta alerta">{respostasNovas} resposta{respostasNovas === 1 ? "" : "s"} nova{respostasNovas === 1 ? "" : "s"}</span></>}
                      <p className="mudo pequeno" style={{ margin: "2px 0 0" }}>
                        Criado em {dataHora(c.criado_em)}{c.iniciado_em ? ` · envio em ${dataHora(c.iniciado_em)}` : ""}{c.concluido_em ? ` · terminou em ${dataHora(c.concluido_em)}` : ""}{c.anexo_nome ? ` · anexo: ${c.anexo_nome}` : ""}
                      </p>
                    </div>
                    <div className="acoes-comunicado">
                      {["rascunho", "recusado"].includes(c.situacao) && botao(c, "pedir_aprovacao", "Pedir aprovação da Meta", "botao pequeno principal")}
                      {c.situacao === "aprovado" && <button type="button" className="botao pequeno principal" onClick={() => setEnviando(c)}>Conferir lista e enviar</button>}
                      {c.situacao === "pausado" && botao(c, "retomar", "Retomar o envio", "botao pequeno principal")}
                      {(n.falhou ?? 0) > 0 && ["concluido", "pausado", "enviando"].includes(c.situacao) && botao(c, "reenviar_falhas", `Reenviar para os ${n.falhou} que falharam`, `botao pequeno${c.situacao === "pausado" ? " secundario" : " principal"}`, `Reenviar o comunicado para os ${n.falhou} números em que o envio falhou?`)}
                      {c.situacao === "em_aprovacao" && botao(c, "conferir_aprovacao", "Conferir aprovação", "botao secundario pequeno")}
                      {total > 0 && <button type="button" className="botao secundario pequeno" onClick={() => setVendo(c)}>Ver quem recebeu</button>}
                      {["rascunho", "recusado"].includes(c.situacao) && <button type="button" className="botao secundario pequeno" onClick={() => { setEditando(c); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Editar</button>}
                      {["aprovado", "enviando", "pausado", "concluido"].includes(c.situacao) && botao(c, "enviar_teste", "Enviar teste", "botao secundario pequeno")}
                      {c.situacao === "enviando" && botao(c, "pausar", "Pausar", "botao secundario pequeno")}
                      {["enviando", "pausado"].includes(c.situacao) && botao(c, "cancelar", "Cancelar", "botao pequeno perigo", `Cancelar "${c.titulo}"? Quem ainda não recebeu não vai receber.`)}
                      {["rascunho", "recusado", "em_aprovacao", "aprovado"].includes(c.situacao) && total === 0 && botao(c, "excluir", "Excluir", "botao pequeno perigo", `Excluir o comunicado "${c.titulo}"?`)}
                    </div>
                  </div>
                  {c.motivo && <p className="pequeno texto-alerta" style={{ margin: 0 }}>{c.motivo}</p>}
                  <p className="pequeno citacao" style={{ margin: 0, whiteSpace: "pre-wrap" }}>{preencher(c.texto, exemplo)}</p>
                  {total > 0 && <>
                    <div className="barra-progresso" aria-label={`${feitos} de ${total} processados`}><span style={{ width: `${(feitos / total) * 100}%` }} /></div>
                    <dl className="numeros-disparo">
                      {RESULTADOS.filter(([k]) => n[k]).map(([k, rotulo]) => <div key={k}><dt>{rotulo}</dt><dd className="dado">{n[k]}</dd></div>)}
                    </dl>
                  </>}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {enviando && (
        <EscolherDestinatarios comunicado={enviando} inquilinos={inquilinos} proprietarios={proprietarios} aoFechar={() => { setEnviando(null); recarregar(); }}
          aoEnviar={(r) => {
            setEnviando(null);
            const pessoas = [r.inquilinos && plural(r.inquilinos, "inquilino"), r.proprietarios && plural(r.proprietarios, "proprietario")].filter(Boolean).join(" e ");
            setAviso(`Envio iniciado para ${pessoas}${r.na_fila !== (r.inquilinos ?? 0) + (r.proprietarios ?? 0) ? ` (${r.na_fila} números)` : ""}. Acompanhe abaixo.`);
            recarregar();
          }} />
      )}
      {conferindo && <EscolherDestinatarios comunicado={null} inquilinos={inquilinos} proprietarios={proprietarios} aoFechar={() => { setConferindo(false); recarregar(); }} />}
      {vendo && <Destinatarios comunicado={vendo} aoFechar={() => { setVendo(null); recarregar(); }} />}
    </section>
  );
}
