// Janela com tudo de um post: métricas, classificação da IA, imóvel ligado e a
// legenda inteira (lida só quando a janela abre).
import { useCarregar } from "../comum.jsx";
import { Janela } from "../crm.jsx";
import { envios, metrica, NOME_DO_FORMATO, NOMES, numero, vezes } from "./analise.js";
import { carregarLegenda } from "./dados.js";
import { EtiquetaDesempenho, Miniatura } from "./VisaoGeral.jsx";

const dataHoraCurta = (iso) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const segundos = (ms) => (ms == null ? "—" : `${(ms / 1000).toFixed(1).replace(".", ",")} s`);

export default function DetalheDoPost({ post, imoveis, aoFechar }) {
  const { dados: extra } = useCarregar(() => carregarLegenda(post.id), [post.id]);
  const imovel = imoveis.get(post.imovel_referencia);
  const c = post.classificacao;
  const reels = post.produto === "REELS";
  const linhas = [
    ["Visualizações", numero(metrica(post, "views"))],
    ["Visualizadores", numero(metrica(post, "viewers"))],
    ["Curtidas", numero(metrica(post, "likes") ?? post.curtidas)],
    ["Comentários", numero(metrica(post, "comments") ?? post.comentarios)],
    ["Salvamentos", numero(metrica(post, "saved"))],
    ["Compartilhamentos", numero(metrica(post, "shares"))],
    ["Repostagens", numero(metrica(post, "reposts"))],
    ["Envios e salvamentos", numero(envios(post))],
    ["Interações", numero(metrica(post, "total_interactions"))],
    ...(reels
      ? [["Tempo médio assistido", segundos(metrica(post, "ig_reels_avg_watch_time"))]]
      : [["Seguidores ganhos", numero(metrica(post, "follows"))], ["Visitas ao perfil", numero(metrica(post, "profile_visits"))]]),
  ];

  return (
    <Janela titulo="Post do Instagram" aoFechar={aoFechar} larga>
      <div className="ig-detalhe">
        <div className="ig-detalhe-topo">
          <Miniatura post={post} tamanho={96} />
          <div>
            <p style={{ margin: 0 }}><b>{NOME_DO_FORMATO[post.formato]}</b> · {dataHoraCurta(post.publicado_em)}</p>
            <p className="mudo pequeno" style={{ margin: "4px 0 8px" }}>{c?.resumo || post.abertura || ""}</p>
            <EtiquetaDesempenho post={post} />
            {post.link && <p style={{ margin: "8px 0 0" }}><a href={post.link} target="_blank" rel="noreferrer noopener">Abrir no Instagram</a></p>}
          </div>
        </div>
        <dl className="pares ig-detalhe-metricas">
          {linhas.map(([r, v]) => <div key={r} style={{ display: "contents" }}><dt>{r}</dt><dd>{v}</dd></div>)}
        </dl>
        <p className="mudo pequeno" style={{ margin: 0 }}>
          {post.indice != null ? `Desempenho: ${vezes(post.indice)} a mediana dos posts do mesmo tipo no período escolhido.` : ""}
          {post.metricas_em ? ` Métricas lidas em ${dataHoraCurta(post.metricas_em)}.` : " Este post ainda não tem métricas (posts com mais de 2 anos não têm)."}
        </p>
        {c ? (
          <div className="ig-detalhe-classe">
            <h4>Como a IA classificou</h4>
            <ul className="etiquetas-emp">
              <li className="etiqueta pendente">{NOMES.formato[c.formato] ?? c.formato}</li>
              <li className="etiqueta pendente">Gancho: {NOMES.gancho[c.gancho] ?? c.gancho}</li>
              {c.tipo_imovel !== "nenhum" && <li className="etiqueta pendente">{NOMES.tipo_imovel[c.tipo_imovel]}</li>}
              {c.negocio !== "nenhum" && <li className="etiqueta pendente">{NOMES.negocio[c.negocio]}</li>}
              {c.bairro && <li className="etiqueta pendente">{c.bairro}</li>}
              {c.pessoa_na_capa && <li className="etiqueta pendente">Pessoa na capa</li>}
              {c.texto_na_capa && <li className="etiqueta pendente">Texto na capa</li>}
            </ul>
          </div>
        ) : (
          <p className="mudo pequeno" style={{ margin: 0 }}>{extra?.classificacao_erro ? `Sem classificação: ${extra.classificacao_erro}` : "A IA ainda não classificou este post."}</p>
        )}
        {post.imovel_referencia && (
          <p className="pequeno" style={{ margin: 0 }}>
            Imóvel {post.imovel_referencia}
            {imovel ? <> · <a href={`#imoveis/${imovel.codigo}`} onClick={aoFechar}>{imovel.titulo || "abrir a ficha"}</a>{imovel.bairro ? ` · ${imovel.bairro}` : ""}</>
              : " (não está mais no estoque)"}
          </p>
        )}
        <details className="ig-legenda-inteira">
          <summary>Legenda inteira</summary>
          <p className="pequeno">{extra === undefined ? "Carregando…" : extra?.legenda || "(sem legenda)"}</p>
        </details>
      </div>
    </Janela>
  );
}
