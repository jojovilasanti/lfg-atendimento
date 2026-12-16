// Etapa 14 da Locação: vistorias (laudos com fotos), como o "Sistema Vistoria"
// do Unilocweb. Ambientes → itens → estado, observação e fotos (tiradas pela
// câmera do celular). A saída copia a entrada para comparar e cada item pode ter
// custo de reparo; ao concluir, o total de danos entra sozinho na rescisão.
// Fotos num espaço privado (bucket "vistorias"), lidas por link temporário.
import { useEffect, useMemo, useRef, useState } from "react";
import Segmento from "../base/Segmento.jsx";
import { useAviso } from "../base/Avisos.jsx";
import { Carregando, dataHora, Erro, useCarregar } from "../comum.jsx";
import { Janela } from "../crm.jsx";
import { useSessao } from "../sessao.jsx";
import { chamarDocumentos, exigir, mensagemDeErro, supabase } from "../supabase.js";
import { logoDaEmpresa } from "../sessao.jsx";
import { laudoHtml, logoEmbutida } from "./laudoPdf.js";
import { reais } from "../locacao.js";
import { reduzirFoto } from "../imoveis.js";

const TIPOS = { entrada: "Entrada", saida: "Saída", inspecao: "Inspeção", manutencao: "Manutenção", captacao: "Captação", prevencao: "Prevenção" };
const SITUACOES = { agendada: ["Agendada", "azul"], em_andamento: ["Em andamento", "alerta"], para_aprovacao: ["Para aprovação", "pendente"], concluida: ["Concluída", "pronto"], cancelada: ["Cancelada", "critico"] };
const ESTADOS = [["novo", "Novo"], ["bom", "Bom"], ["regular", "Regular"], ["ruim", "Ruim"], ["danificado", "Danificado"], ["nao_se_aplica", "Não se aplica"]];
const NOME_ESTADO = Object.fromEntries(ESTADOS);
const FILTROS = [["agendada", "Agendadas"], ["em_andamento", "Em andamento"], ["para_aprovacao", "Para aprovação"], ["concluida", "Concluídas"], ["todas", "Todas"]];
const parametro = (chave) => new URLSearchParams(location.hash.split("?")[1] ?? "").get(chave);
const numeroBr = (texto) => Number(String(texto ?? "").replace(/\./g, "").replace(",", "."));

export default function Vistorias({ aberto }) {
  if (aberto) return <FichaVistoria id={aberto} />;
  return <ListaDeVistorias key={parametro("contrato") ?? "todas"} />;
}

function ListaDeVistorias() {
  const { versao } = useSessao();
  const contrato = parametro("contrato");
  const [filtro, setFiltro] = useState(contrato ? "todas" : "agendada");
  const [nova, setNova] = useState(false);
  const { dados, erro } = useCarregar(async () => {
    let q = supabase.from("vistorias").select("id, numero, tipo, situacao, agendada_para, realizada_em, total_danos, contrato_id, imovel_codigo, contratos(numero), imoveis(referencia, endereco, numero, bairro), vistoriador:corretores!vistorias_vistoriador_id_fkey(nome)").order("criado_em", { ascending: false }).limit(1000);
    if (contrato) q = q.eq("contrato_id", contrato);
    return exigir(await q);
  }, [versao, contrato]);
  const contas = useMemo(() => {
    const c = Object.fromEntries(FILTROS.map(([id]) => [id, 0]));
    for (const v of dados ?? []) { if (c[v.situacao] != null) c[v.situacao] += 1; c.todas += 1; }
    return c;
  }, [dados]);
  const lista = (dados ?? []).filter((v) => filtro === "todas" || v.situacao === filtro);
  return (
    <section className="vista">
      <div className="cabeca-vista">
        <div><h2>Vistorias</h2><p>Laudos de entrada, saída e inspeção, com fotos de cada item. A de saída compara com a de entrada e os danos vão para a rescisão.</p></div>
        <button type="button" className="botao" onClick={() => setNova(true)}>Nova vistoria</button>
      </div>
      {contrato && <p className="pequeno" style={{ margin: 0 }}>Vistorias de um contrato. <a href="#vistorias">Ver todas</a></p>}
      <Segmento rotulo="Filtrar vistorias" valor={filtro} aoMudar={setFiltro} opcoes={FILTROS.map(([id, rotulo]) => ({ id, rotulo, conta: contas[id] }))} />
      <Erro mensagem={erro} />
      {!dados ? <Carregando /> : lista.length === 0 ? <p className="mudo">Nenhuma vistoria neste filtro.</p> : (
        <div className="tabela-caixa">
          <table className="tabela-repasses tabela-cartoes">
            <thead><tr><th>Nº</th><th>Tipo</th><th>Imóvel</th><th>Contrato</th><th>Agendada</th><th>Vistoriador</th><th className="valor">Danos</th><th>Situação</th></tr></thead>
            <tbody>
              {lista.map((v, i) => {
                const [rotulo, cor] = SITUACOES[v.situacao];
                return (
                  <tr key={v.id} className="entra-lista clicavel" style={{ animationDelay: `${Math.min(i, 15) * 25}ms` }} onClick={(e) => { if (!e.target.closest("a")) location.hash = `#vistorias/${v.id}`; }}>
                    <td data-rotulo="Nº"><a href={`#vistorias/${v.id}`}>{v.numero}</a></td>
                    <td data-rotulo="Tipo">{TIPOS[v.tipo]}</td>
                    <td data-rotulo="Imóvel">{v.imoveis?.referencia ?? v.imovel_codigo}<span className="mudo pequeno">{[[v.imoveis?.endereco, v.imoveis?.numero].filter(Boolean).join(", "), v.imoveis?.bairro].filter(Boolean).join(" · ")}</span></td>
                    <td data-rotulo="Contrato">{v.contrato_id ? <a href={`#contratos/${v.contrato_id}`}>{v.contratos?.numero}</a> : "—"}</td>
                    <td data-rotulo="Agendada">{v.agendada_para ? dataHora(v.agendada_para) : "—"}</td>
                    <td data-rotulo="Vistoriador">{v.vistoriador?.nome ?? "—"}</td>
                    <td data-rotulo="Danos" className="valor">{Number(v.total_danos) ? reais(v.total_danos) : "—"}</td>
                    <td data-rotulo="Situação"><span className={`etiqueta ${cor}`}>{rotulo}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {nova && <NovaVistoria contratoInicial={contrato} aoFechar={() => setNova(false)} />}
    </section>
  );
}

function NovaVistoria({ contratoInicial, aoFechar }) {
  const avisar = useAviso();
  const { dados } = useCarregar(async () => {
    const [rc, re] = await Promise.all([
      supabase.from("contratos").select("id, numero, situacao, imoveis_locacao(imoveis(referencia)), contrato_partes(papel, pessoas!contrato_partes_pessoa_id_fkey(nome))").in("situacao", ["ativo", "rescindido"]).order("numero"),
      supabase.from("corretores").select("id, nome").eq("ativo", true).order("nome"),
    ]);
    return { contratos: exigir(rc), equipe: exigir(re) };
  }, []);
  const [campos, setCampos] = useState({ tipo: "entrada", contrato_id: contratoInicial ?? "", agendada_para: "", vistoriador_id: "", observacoes: "" });
  const [erro, setErro] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const mudar = (k) => (e) => setCampos((c) => ({ ...c, [k]: e.target.value }));
  async function criar(e) {
    e.preventDefault();
    setOcupado(true);
    setErro(null);
    try {
      const id = exigir(await supabase.rpc("criar_vistoria", { p: { ...campos, agendada_para: campos.agendada_para ? new Date(campos.agendada_para).toISOString() : "" } }));
      avisar("Vistoria criada com os ambientes do modelo.");
      location.hash = `#vistorias/${id}`;
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setOcupado(false);
    }
  }
  const locatario = (c) => (c.contrato_partes ?? []).filter((p) => p.papel === "locatario").map((p) => p.pessoas?.nome).join(", ");
  return (
    <Janela titulo="Nova vistoria" aoFechar={aoFechar}>
      {!dados ? <Carregando /> : (
        <form className="formulario" onSubmit={criar}>
          <label className="campo">Tipo<select value={campos.tipo} onChange={mudar("tipo")}>{Object.entries(TIPOS).map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
          <label className="campo">Contrato
            <select required value={campos.contrato_id} onChange={mudar("contrato_id")}>
              <option value="">Escolha…</option>
              {dados.contratos.map((c) => <option key={c.id} value={c.id}>{c.numero} · {c.imoveis_locacao?.imoveis?.referencia ?? ""} · {locatario(c)}{c.situacao === "rescindido" ? " (rescindido)" : ""}</option>)}
            </select>
          </label>
          <div className="grade-campos">
            <label className="campo">Agendada para<input type="datetime-local" value={campos.agendada_para} onChange={mudar("agendada_para")} /></label>
            <label className="campo">Vistoriador<select value={campos.vistoriador_id} onChange={mudar("vistoriador_id")}><option value="">Eu</option>{dados.equipe.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}</select></label>
          </div>
          {campos.tipo === "saida" && <p className="mudo pequeno" style={{ margin: 0 }}>A saída copia os ambientes e itens da última vistoria de entrada concluída do contrato, para comparar.</p>}
          <Erro mensagem={erro} />
          <button type="submit" className="botao" disabled={ocupado}>{ocupado ? "Criando…" : "Criar vistoria"}</button>
        </form>
      )}
    </Janela>
  );
}

function FichaVistoria({ id }) {
  const avisar = useAviso();
  const { versao, recarregar, empresa } = useSessao();
  const [gerandoPdf, setGerandoPdf] = useState(false);
  const [ambientes, setAmbientes] = useState(null);
  const [urls, setUrls] = useState({});
  const [erro, setErro] = useState(null);
  const { dados, erro: erroAoCarregar } = useCarregar(async () => {
    const v = exigir(await supabase.from("vistorias").select("*, contratos(numero, contrato_partes(papel, pessoas!contrato_partes_pessoa_id_fkey(nome))), imoveis(referencia, tipo, endereco, numero, complemento, bairro), vistoriador:corretores!vistorias_vistoriador_id_fkey(nome)").eq("id", id).maybeSingle());
    if (!v) throw new Error("Vistoria não encontrada.");
    const amb = exigir(await supabase.from("vistoria_ambientes").select("id, ordem, nome, observacoes, vistoria_itens(id, ordem, nome, estado, observacao, fotos, custo_reparo, responsavel)").eq("vistoria_id", id).order("ordem"));
    let entrada = {};
    if (v.vistoria_entrada_id) {
      const ea = exigir(await supabase.from("vistoria_ambientes").select("nome, vistoria_itens(nome, estado, observacao)").eq("vistoria_id", v.vistoria_entrada_id));
      for (const a of ea) for (const i of a.vistoria_itens) entrada[`${a.nome}|${i.nome}`] = i;
    }
    return { v, amb, entrada };
  }, [id, versao]);

  useEffect(() => {
    if (!dados) return;
    const ordenados = dados.amb.map((a) => ({ ...a, vistoria_itens: [...a.vistoria_itens].sort((x, y) => x.ordem - y.ordem) }));
    setAmbientes(ordenados);
    const caminhos = ordenados.flatMap((a) => a.vistoria_itens.flatMap((i) => i.fotos));
    if (caminhos.length) {
      supabase.storage.from("vistorias").createSignedUrls(caminhos, 3600).then(({ data }) => {
        setUrls(Object.fromEntries((data ?? []).filter((x) => x.signedUrl).map((x) => [x.path, x.signedUrl])));
      });
    }
  }, [dados]);

  if (erroAoCarregar) return <section className="vista"><a className="voltar" href="#vistorias">← Vistorias</a><Erro mensagem={erroAoCarregar} /></section>;
  if (!dados || !ambientes) return <section className="vista"><Carregando /></section>;
  const { v, entrada } = dados;
  const editavel = !["concluida", "cancelada"].includes(v.situacao);
  const saida = v.tipo === "saida";
  const [rotulo, cor] = SITUACOES[v.situacao];
  const semEstado = ambientes.reduce((s, a) => s + a.vistoria_itens.filter((i) => !i.estado).length, 0);
  const danos = ambientes.reduce((s, a) => s + a.vistoria_itens.reduce((t, i) => t + (i.responsavel === "locatario" ? Number(i.custo_reparo) : 0), 0), 0);
  const locatario = (v.contratos?.contrato_partes ?? []).filter((p) => p.papel === "locatario").map((p) => p.pessoas?.nome).join(", ");

  async function salvarItem(ambId, itemId, campos) {
    setErro(null);
    setAmbientes((l) => l.map((a) => (a.id !== ambId ? a : { ...a, vistoria_itens: a.vistoria_itens.map((i) => (i.id === itemId ? { ...i, ...campos } : i)) })));
    const { error } = await supabase.from("vistoria_itens").update(campos).eq("id", itemId);
    if (error) setErro(mensagemDeErro(error));
  }
  async function salvarVistoria(campos) {
    setErro(null);
    const { error } = await supabase.from("vistorias").update(campos).eq("id", id);
    if (error) setErro(mensagemDeErro(error));
  }
  async function situacao(nova, pedirMotivo) {
    let motivo = null;
    if (pedirMotivo) { motivo = window.prompt("Cancelar esta vistoria? Escreva o motivo:"); if (motivo == null) return; }
    if (nova === "concluida" && !window.confirm(`Concluir a vistoria? Depois ela não muda mais.${saida && danos ? ` Os danos (${reais(danos)}) entram na rescisão do contrato.` : ""}`)) return;
    setErro(null);
    try {
      exigir(await supabase.rpc("situacao_vistoria", { p_id: id, p_situacao: nova, p_motivo: motivo }));
      avisar({ em_andamento: "Vistoria iniciada.", para_aprovacao: "Enviada para aprovação.", concluida: "Vistoria concluída.", cancelada: "Vistoria cancelada.", agendada: "Voltou para agendada." }[nova]);
      recarregar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  }
  // Laudo em PDF (gerador da VPS), guardado na aba Documentos do contrato.
  async function guardarPdf() {
    setErro(null);
    setGerandoPdf(true);
    try {
      const html = laudoHtml({
        v, ambientes, urls, entrada, locatario, danos, empresa, reais,
        logo: await logoEmbutida(logoDaEmpresa(empresa)), tipoNome: TIPOS[v.tipo], nomeEstado: NOME_ESTADO,
      });
      await chamarDocumentos("gerar_pdf", {
        contrato_id: v.contrato_id, tipo: "laudo",
        nome: `Laudo de vistoria de ${TIPOS[v.tipo].toLowerCase()} nº ${v.numero}`,
        descricao: v.situacao === "concluida" ? "Vistoria concluída" : "Gerado antes de concluir a vistoria",
        html,
      });
      avisar("PDF guardado nos documentos do contrato.");
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setGerandoPdf(false);
    }
  }
  async function novoAmbiente() {
    const nome = window.prompt("Nome do ambiente (ex.: Quarto 3, Varanda):");
    if (!nome?.trim()) return;
    const { error } = await supabase.from("vistoria_ambientes").insert({ vistoria_id: id, nome: nome.trim(), ordem: ambientes.length + 1 });
    if (error) setErro(mensagemDeErro(error)); else recarregar();
  }
  async function novoItem(amb) {
    const nome = window.prompt(`Novo item em ${amb.nome}:`);
    if (!nome?.trim()) return;
    const { error } = await supabase.from("vistoria_itens").insert({ ambiente_id: amb.id, nome: nome.trim(), ordem: amb.vistoria_itens.length + 1 });
    if (error) setErro(mensagemDeErro(error)); else recarregar();
  }
  async function tirarAmbiente(amb) {
    if (!window.confirm(`Tirar o ambiente "${amb.nome}" e os itens dele?`)) return;
    const fotos = amb.vistoria_itens.flatMap((i) => i.fotos);
    const { error } = await supabase.from("vistoria_ambientes").delete().eq("id", amb.id);
    if (error) return setErro(mensagemDeErro(error));
    if (fotos.length) await supabase.storage.from("vistorias").remove(fotos);
    recarregar();
  }
  async function tirarItem(amb, item) {
    if (!window.confirm(`Tirar o item "${item.nome}"?`)) return;
    const { error } = await supabase.from("vistoria_itens").delete().eq("id", item.id);
    if (error) return setErro(mensagemDeErro(error));
    if (item.fotos.length) await supabase.storage.from("vistorias").remove(item.fotos);
    recarregar();
  }

  return (
    <section className="vista laudo-vistoria">
      <a className="voltar" href="#vistorias">← Vistorias</a>
      <div className="cabeca-vista">
        <div>
          <h2>Vistoria de {TIPOS[v.tipo].toLowerCase()} nº {v.numero}</h2>
          <p><span className={`etiqueta ${cor}`}>{rotulo}</span> · {v.imoveis?.referencia ?? v.imovel_codigo} · {[[v.imoveis?.endereco, v.imoveis?.numero].filter(Boolean).join(", "), v.imoveis?.complemento, v.imoveis?.bairro].filter(Boolean).join(" · ")}{v.contrato_id ? <> · contrato <a href={`#contratos/${v.contrato_id}`}>{v.contratos?.numero}</a></> : ""}</p>
        </div>
        <div className="acoes-contrato">
          {v.situacao === "agendada" && <button type="button" className="botao pequeno" onClick={() => situacao("em_andamento")}>Iniciar</button>}
          {v.situacao === "em_andamento" && <button type="button" className="botao secundario pequeno" onClick={() => situacao("para_aprovacao")}>Enviar para aprovação</button>}
          {(v.situacao === "em_andamento" || v.situacao === "para_aprovacao") && <button type="button" className="botao pequeno" disabled={semEstado > 0} title={semEstado ? `${semEstado} item(ns) sem estado` : ""} onClick={() => situacao("concluida")}>Concluir</button>}
          {v.situacao === "para_aprovacao" && <button type="button" className="botao secundario pequeno" onClick={() => situacao("em_andamento")}>Voltar para andamento</button>}
          <button type="button" className="botao secundario pequeno" onClick={() => window.print()}>Imprimir laudo</button>
          {v.contrato_id && <button type="button" className="botao secundario pequeno" disabled={gerandoPdf} onClick={guardarPdf}>{gerandoPdf ? "Gerando PDF…" : "Guardar PDF no contrato"}</button>}
          {editavel && <button type="button" className="botao secundario pequeno" onClick={() => situacao("cancelada", true)}>Cancelar</button>}
        </div>
      </div>
      <Erro mensagem={erro} />

      <div className="painel formulario">
        <div className="grade-campos">
          <div><span className="rotulo">Locatário</span><span>{locatario || "—"}</span></div>
          <div><span className="rotulo">Vistoriador</span><span>{v.vistoriador?.nome ?? "—"}</span></div>
          <div><span className="rotulo">Agendada / realizada</span><span>{v.agendada_para ? dataHora(v.agendada_para) : "—"}{v.realizada_em ? ` · feita em ${v.realizada_em.split("-").reverse().join("/")}` : ""}</span></div>
          {saida && <div><span className="rotulo">Danos por conta do locatário</span><b>{reais(danos)}</b></div>}
        </div>
        <div className="grade-campos">
          {["agua", "luz", "gas"].map((m) => (
            <label key={m} className="campo">Leitura {m === "agua" ? "da água" : m === "luz" ? "da luz" : "do gás"}
              <input defaultValue={v.medidores?.[m] ?? ""} disabled={!editavel} onBlur={(e) => salvarVistoria({ medidores: { ...v.medidores, [m]: e.target.value } })} />
            </label>
          ))}
          <label className="campo">Chaves entregues / recebidas<input defaultValue={v.chaves ?? ""} disabled={!editavel} placeholder="Ex.: 3 chaves da porta, 1 controle" onBlur={(e) => salvarVistoria({ chaves: e.target.value })} /></label>
        </div>
        <label className="campo">Observações gerais<textarea rows={2} defaultValue={v.observacoes ?? ""} disabled={!editavel} onBlur={(e) => salvarVistoria({ observacoes: e.target.value })} /></label>
        {editavel && semEstado > 0 && <p className="aviso-locacao">{semEstado} item(ns) sem estado. Para concluir, marque todos (ou "Não se aplica").</p>}
      </div>

      {ambientes.map((a) => (
        <div key={a.id} className="painel formulario ambiente-vistoria">
          <div className="barra-ferramentas">
            <h3 style={{ margin: 0 }}>{a.nome}</h3>
            {editavel && <div className="atalhos"><button type="button" className="link-botao pequeno" onClick={() => novoItem(a)}>+ Item</button><button type="button" className="link-botao pequeno" onClick={() => tirarAmbiente(a)}>Tirar ambiente</button></div>}
          </div>
          {a.vistoria_itens.map((i) => (
            <ItemVistoria key={i.id} vistoriaId={id} ambiente={a} item={i} editavel={editavel} saida={saida} entrada={entrada[`${a.nome}|${i.nome}`]} urls={urls}
              aoSalvar={(campos) => salvarItem(a.id, i.id, campos)} aoTirar={() => tirarItem(a, i)}
              aoNovaUrl={(caminho, url) => setUrls((u) => ({ ...u, [caminho]: url }))} aoErro={setErro} />
          ))}
        </div>
      ))}
      {editavel && <button type="button" className="botao secundario" onClick={novoAmbiente}>+ Ambiente</button>}
    </section>
  );
}

function ItemVistoria({ vistoriaId, item, editavel, saida, entrada, urls, aoSalvar, aoTirar, aoNovaUrl, aoErro }) {
  const [enviando, setEnviando] = useState(null);
  const entradaRef = useRef(null);
  const piorou = entrada && item.estado && ["regular", "ruim", "danificado"].includes(item.estado) && ["novo", "bom"].includes(entrada.estado);

  async function enviarFotos(e) {
    const arquivos = [...e.target.files];
    e.target.value = "";
    let fotos = [...item.fotos];
    for (const [n, arquivo] of arquivos.entries()) {
      setEnviando(`${n + 1}/${arquivos.length}`);
      try {
        const reduzida = await reduzirFoto(arquivo, 1600, 0.8);
        const caminho = `${vistoriaId}/${item.id}/${crypto.randomUUID()}.jpg`;
        exigir(await supabase.storage.from("vistorias").upload(caminho, reduzida, { contentType: "image/jpeg" }));
        fotos = [...fotos, caminho];
        await aoSalvar({ fotos });
        const { data } = await supabase.storage.from("vistorias").createSignedUrl(caminho, 3600);
        if (data?.signedUrl) aoNovaUrl(caminho, data.signedUrl);
      } catch (falha) {
        aoErro(`Não consegui enviar ${arquivo.name}: ${mensagemDeErro(falha)}`);
      }
    }
    setEnviando(null);
  }
  async function tirarFoto(caminho) {
    if (!window.confirm("Tirar esta foto?")) return;
    await aoSalvar({ fotos: item.fotos.filter((f) => f !== caminho) });
    await supabase.storage.from("vistorias").remove([caminho]);
  }

  return (
    <div className={`item-vistoria${piorou ? " piorou" : ""}`}>
      <div className="item-vistoria-topo">
        <b>{item.nome}</b>
        {entrada && <span className="mudo pequeno">Na entrada: {NOME_ESTADO[entrada.estado] ?? "—"}{entrada.observacao ? ` (${entrada.observacao})` : ""}</span>}
        {editavel && <button type="button" className="link-botao pequeno" onClick={aoTirar}>Tirar</button>}
      </div>
      <div className="estados-vistoria" role="group" aria-label={`Estado de ${item.nome}`}>
        {ESTADOS.map(([k, n]) => (
          <button key={k} type="button" className={`estado-${k}`} aria-pressed={item.estado === k} disabled={!editavel} onClick={() => aoSalvar({ estado: k })}>{n}</button>
        ))}
      </div>
      <input className="obs-vistoria" placeholder="Observação (ex.: risco na porta, mancha no teto)" defaultValue={item.observacao ?? ""} disabled={!editavel} onBlur={(e) => { if (e.target.value !== (item.observacao ?? "")) aoSalvar({ observacao: e.target.value }); }} />
      {saida && (
        <div className="atalhos">
          <label className="campo campo-linha">Custo do reparo (R$)<input inputMode="decimal" style={{ maxWidth: 120 }} defaultValue={Number(item.custo_reparo) ? String(item.custo_reparo).replace(".", ",") : ""} disabled={!editavel} onBlur={(e) => aoSalvar({ custo_reparo: numeroBr(e.target.value) || 0 })} /></label>
          <label className="campo campo-linha">Por conta do<select value={item.responsavel} disabled={!editavel} onChange={(e) => aoSalvar({ responsavel: e.target.value })}><option value="locatario">Locatário</option><option value="locador">Locador</option></select></label>
        </div>
      )}
      <div className="fotos-vistoria">
        {item.fotos.map((f) => (
          <figure key={f}>
            {urls[f] ? <a href={urls[f]} target="_blank" rel="noreferrer"><img src={urls[f]} alt={`Foto de ${item.nome}`} loading="lazy" /></a> : <span className="mudo pequeno">carregando…</span>}
            {editavel && <button type="button" className="link-botao pequeno" onClick={() => tirarFoto(f)}>Tirar</button>}
          </figure>
        ))}
        {editavel && (
          <>
            <button type="button" className="botao secundario pequeno" disabled={!!enviando} onClick={() => entradaRef.current?.click()}>{enviando ? `Enviando ${enviando}…` : "+ Foto"}</button>
            <input ref={entradaRef} type="file" accept="image/*" capture="environment" multiple hidden onChange={enviarFotos} />
          </>
        )}
      </div>
    </div>
  );
}
