// Aba "Posts": cada post do período com as métricas, o desempenho comparado à
// mediana do mesmo tipo e o imóvel ligado pelo código da legenda.
import { useMemo, useState } from "react";
import Segmento from "../base/Segmento.jsx";
import { envios, metrica, NOME_DO_FORMATO, numero, PERIODOS, prepararPosts } from "./analise.js";
import { EtiquetaDesempenho, Miniatura } from "./VisaoGeral.jsx";

const FORMATOS = [
  { id: "todos", rotulo: "Todos" },
  { id: "reels", rotulo: "Reels" },
  { id: "carrossel", rotulo: "Carrossel" },
  { id: "imagem", rotulo: "Imagem" },
];
const ORDENS = {
  recentes: ["Mais recentes", (a, b) => Date.parse(b.publicado_em) - Date.parse(a.publicado_em)],
  desempenho: ["Melhor desempenho", (a, b) => (b.indice ?? -1) - (a.indice ?? -1)],
  visualizacoes: ["Mais visualizações", (a, b) => (b.views ?? -1) - (a.views ?? -1)],
  envios: ["Mais envios e salvamentos", (a, b) => (envios(b) ?? -1) - (envios(a) ?? -1)],
  seguidores: ["Mais seguidores ganhos", (a, b) => (metrica(b, "follows") ?? -1) - (metrica(a, "follows") ?? -1)],
};
const POR_PAGINA = 30;
const dataCurta = (iso) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });
const semAcento = (t) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export default function PostsDoInstagram({ dados, aoAbrirPost }) {
  const [periodo, setPeriodo] = useState("90");
  const [formato, setFormato] = useState("todos");
  const [ordem, setOrdem] = useState("recentes");
  const [busca, setBusca] = useState("");
  const [mostrar, setMostrar] = useState(POR_PAGINA);

  const { lista, medianas } = useMemo(
    () => prepararPosts(dados.posts, PERIODOS.find((p) => p.id === periodo).dias),
    [dados.posts, periodo],
  );
  const filtrados = useMemo(() => {
    const termo = semAcento(busca.trim());
    return lista
      .filter((p) => formato === "todos" || p.formato === formato)
      .filter((p) => !termo || semAcento(`${p.abertura ?? ""} ${p.imovel_referencia ?? ""} ${p.classificacao?.bairro ?? ""} ${dados.imoveis.get(p.imovel_referencia)?.bairro ?? ""}`).includes(termo))
      .sort(ORDENS[ordem][1]);
  }, [lista, formato, ordem, busca, dados.imoveis]);
  const visiveis = filtrados.slice(0, mostrar);
  const contagem = (id) => (id === "todos" ? lista.length : lista.filter((p) => p.formato === id).length);

  return (
    <>
      <div className="ig-filtros">
        <Segmento rotulo="Período" opcoes={PERIODOS.map((p) => ({ id: p.id, rotulo: p.rotulo }))} valor={periodo} aoMudar={(v) => { setPeriodo(v); setMostrar(POR_PAGINA); }} />
        <Segmento rotulo="Formato" opcoes={FORMATOS.map((f) => ({ ...f, conta: contagem(f.id) }))} valor={formato} aoMudar={(v) => { setFormato(v); setMostrar(POR_PAGINA); }} />
        <label className="ig-campo">
          <span className="invisivel">Ordenar</span>
          <select value={ordem} onChange={(e) => setOrdem(e.target.value)}>
            {Object.entries(ORDENS).map(([id, [rotulo]]) => <option key={id} value={id}>{rotulo}</option>)}
          </select>
        </label>
        <label className="ig-campo ig-busca">
          <span className="invisivel">Buscar</span>
          <input type="search" placeholder="Buscar por texto, código ou bairro" value={busca} onChange={(e) => { setBusca(e.target.value); setMostrar(POR_PAGINA); }} />
        </label>
      </div>
      <p className="mudo pequeno" style={{ margin: 0 }}>
        {filtrados.length === 1 ? "1 post" : `${numero(filtrados.length)} posts`}. Post típico do período: {numero(medianas.reels)} visualizações nos Reels e {numero(medianas.feed)} no feed.
        Desempenho é quanto o post fez em relação a esse típico.
      </p>

      {filtrados.length === 0 ? <p className="mudo">Nenhum post com esses filtros.</p> : (
        <div className="tabela-caixa">
          <table className="tabela-cartoes ig-tabela-posts">
            <thead>
              <tr>
                <th>Post</th><th>Visualizações</th><th>Visualizadores</th><th>Interações</th><th>Envios e salvos</th><th>Seguidores</th><th>Desempenho</th>
              </tr>
            </thead>
            <tbody>
              {visiveis.map((p, i) => (
                <tr key={p.id} className="clicavel entra-lista" style={{ animationDelay: `${Math.min(i, 15) * 20}ms` }} tabIndex={0}
                  onClick={() => aoAbrirPost(p)} onKeyDown={(e) => { if (e.key === "Enter") aoAbrirPost(p); }}>
                  <td>
                    <span className="ig-post-linha">
                      <Miniatura post={p} />
                      <span className="ig-post-texto">
                        <span className="ig-abertura">{p.abertura || "(sem legenda)"}</span>
                        <span className="mudo pequeno">
                          {NOME_DO_FORMATO[p.formato]} · {dataCurta(p.publicado_em)}{p.imovel_referencia ? ` · ${p.imovel_referencia}` : ""}
                        </span>
                      </span>
                    </span>
                  </td>
                  <td data-rotulo="Visualizações" className="ig-num">{numero(p.views)}</td>
                  <td data-rotulo="Visualizadores" className="ig-num">{numero(metrica(p, "viewers"))}</td>
                  <td data-rotulo="Interações" className="ig-num">{numero(metrica(p, "total_interactions") ?? (p.metricas ? null : (p.curtidas ?? 0) + (p.comentarios ?? 0)))}</td>
                  <td data-rotulo="Envios e salvos" className="ig-num">{numero(envios(p))}</td>
                  <td data-rotulo="Seguidores" className="ig-num">{p.produto === "REELS" ? <span className="mudo" title="A Meta não informa seguidores ganhos por Reels">—</span> : numero(metrica(p, "follows"))}</td>
                  <td data-rotulo="Desempenho"><EtiquetaDesempenho post={p} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {filtrados.length > mostrar && (
        <div><button type="button" className="botao secundario" onClick={() => setMostrar((n) => n + POR_PAGINA)}>Mostrar mais {Math.min(POR_PAGINA, filtrados.length - mostrar)}</button></div>
      )}
    </>
  );
}
