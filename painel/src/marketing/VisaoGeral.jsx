// Aba "Visão geral": seguidores, visualizações e interações dos últimos 30 dias
// e os posts que mais e menos renderam nos últimos 90.
import Contador from "../base/Contador.jsx";
import { compacto, mediana, nivel, NOME_DO_FORMATO, numero, prepararPosts, vezes } from "./analise.js";
import { ColunasOpostas, ColunasPorDia, TabelaDoGrafico } from "./graficos.jsx";

const dataCurta = (iso) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });
const diaCurto = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

export function EtiquetaDesempenho({ post }) {
  if (post.novo) return <span className="etiqueta pendente" title="Post com menos de 3 dias: ainda está crescendo">Novo</span>;
  const n = nivel(post.indice);
  if (!n) return <span className="mudo">—</span>;
  const classe = { acima: "pronto", media: "pendente", abaixo: "azul" }[n];
  const texto = { acima: "acima", media: "na média", abaixo: "abaixo" }[n];
  return <span className={`etiqueta ${classe} ig-indice`} title={`${vezes(post.indice)} a mediana dos posts do mesmo tipo`}>{vezes(post.indice)} <small>{texto}</small></span>;
}

export function Miniatura({ post, tamanho = 56 }) {
  return post.miniatura_url
    ? <img className="ig-miniatura" src={post.miniatura_url} alt="" width={tamanho} height={tamanho} loading="lazy" referrerPolicy="no-referrer" />
    : <span className="ig-miniatura vazia" style={{ width: tamanho, height: tamanho }} aria-hidden="true">IG</span>;
}

function CartaoDoPost({ post, aoAbrir }) {
  return (
    <li>
      <button type="button" className="ig-post-cartao" onClick={() => aoAbrir(post)}>
        <Miniatura post={post} tamanho={64} />
        <span className="ig-post-texto">
          <span className="ig-abertura">{post.abertura || "(sem legenda)"}</span>
          <span className="mudo pequeno">{NOME_DO_FORMATO[post.formato]} · {dataCurta(post.publicado_em)} · {numero(post.views)} visualizações</span>
        </span>
        <EtiquetaDesempenho post={post} />
      </button>
    </li>
  );
}

export default function VisaoGeral({ dados, config, aoAbrirPost }) {
  const comMetricas = dados.dias.filter((d) => d.metricas && Object.keys(d.metricas).length > 1).slice(-30);
  const soma = (chave) => comMetricas.reduce((s, d) => s + (d.metricas?.[chave] ?? 0), 0);
  const seguiram = comMetricas.reduce((s, d) => s + (d.metricas?.follows_and_unfollows?.FOLLOWER ?? 0), 0);
  const deixaram = comMetricas.reduce((s, d) => s + (d.metricas?.follows_and_unfollows?.NON_FOLLOWER ?? 0), 0);
  const saldo = seguiram - deixaram;
  const alcanceTipico = mediana(comMetricas.map((d) => d.metricas?.reach));
  const primeiro = comMetricas[0]?.dia;
  const ultimo = comMetricas.at(-1)?.dia;

  const { comparaveis } = prepararPosts(dados.posts, 90);
  const ordenados = [...comparaveis].sort((a, b) => b.indice - a.indice);
  const melhores = ordenados.slice(0, 3);
  const piores = ordenados.length >= 6 ? ordenados.slice(-3).reverse() : [];

  const porDia = comMetricas.map((d) => ({
    dia: d.dia,
    valor: d.metricas?.views ?? 0,
    detalhes: [["contas alcançadas", numero(d.metricas?.reach)], ["interações", numero(d.metricas?.total_interactions)]],
  }));
  const seguidoresPorDia = comMetricas.map((d) => ({
    dia: d.dia, mais: d.metricas?.follows_and_unfollows?.FOLLOWER ?? 0, menos: d.metricas?.follows_and_unfollows?.NON_FOLLOWER ?? 0,
  }));

  return (
    <>
      <div className="indicadores ig-indicadores">
        <div className="indicador destaque">
          <small>Seguidores agora</small>
          <b><Contador valor={config.seguidores ?? 0} /></b>
          <small>{saldo === 0 ? `sem mudança em ${comMetricas.length} dias` : saldo > 0 ? `+${numero(saldo)} em ${comMetricas.length} dias` : `${numero(-saldo)} a menos em ${comMetricas.length} dias`}</small>
        </div>
        <div className="indicador">
          <small>Visualizações em {comMetricas.length} dias</small>
          <b><Contador valor={soma("views")} formatar={compacto} /></b>
          <small>só no Instagram, sem anúncios</small>
        </div>
        <div className="indicador">
          <small>Contas alcançadas num dia típico</small>
          <b><Contador valor={alcanceTipico ?? 0} /></b>
          <small>mediana dos dias</small>
        </div>
        <div className="indicador">
          <small>Interações em {comMetricas.length} dias</small>
          <b><Contador valor={soma("total_interactions")} /></b>
          <small>curtidas, comentários, salvos e envios</small>
        </div>
      </div>

      <div className="ig-grade-2">
        <section className="painel" aria-labelledby="t-ig-vis">
          <h3 id="t-ig-vis">Visualizações por dia</h3>
          <p className="mudo pequeno ig-subtitulo">{primeiro ? `De ${diaCurto(primeiro)} a ${diaCurto(ultimo)}. Passe o dedo ou o mouse para ver o dia.` : "Ainda sem dias coletados."}</p>
          {porDia.length > 0 && <ColunasPorDia titulo="Visualizações por dia" nomeDaSerie="visualizações" dados={porDia} />}
          <TabelaDoGrafico titulo="Visualizações por dia" colunas={["Dia", "Visualizações", "Contas alcançadas", "Interações"]}
            linhas={comMetricas.map((d) => [diaCurto(d.dia), numero(d.metricas?.views), numero(d.metricas?.reach), numero(d.metricas?.total_interactions)])} />
        </section>
        <section className="painel" aria-labelledby="t-ig-seg">
          <h3 id="t-ig-seg">Quem seguiu e quem deixou de seguir</h3>
          <p className="mudo pequeno ig-subtitulo">
            {numero(seguiram)} seguiram e {numero(deixaram)} deixaram de seguir em {comMetricas.length} dias.
          </p>
          {seguidoresPorDia.length > 0 && <ColunasOpostas titulo="Seguiram e deixaram de seguir por dia" nomes={["Seguiram", "Deixaram de seguir"]} dados={seguidoresPorDia} />}
          <TabelaDoGrafico titulo="Seguiram e deixaram de seguir" colunas={["Dia", "Seguiram", "Deixaram de seguir"]}
            linhas={seguidoresPorDia.map((d) => [diaCurto(d.dia), numero(d.mais), numero(d.menos)])} />
        </section>
      </div>

      <div className="ig-grade-2">
        <section className="painel" aria-labelledby="t-ig-melhores">
          <h3 id="t-ig-melhores">Os que mais renderam</h3>
          <p className="mudo pequeno ig-subtitulo">Últimos 90 dias, comparando cada post com a mediana do mesmo tipo (Reels com Reels, feed com feed).</p>
          {melhores.length ? <ul className="ig-lista-posts">{melhores.map((p) => <CartaoDoPost key={p.id} post={p} aoAbrir={aoAbrirPost} />)}</ul>
            : <p className="mudo pequeno">Ainda sem posts com métricas.</p>}
        </section>
        <section className="painel" aria-labelledby="t-ig-piores">
          <h3 id="t-ig-piores">Os que menos renderam</h3>
          <p className="mudo pequeno ig-subtitulo">Mesmo período. Vale olhar o gancho e a capa destes.</p>
          {piores.length ? <ul className="ig-lista-posts">{piores.map((p) => <CartaoDoPost key={p.id} post={p} aoAbrir={aoAbrirPost} />)}</ul>
            : <p className="mudo pequeno">Ainda sem posts suficientes.</p>}
        </section>
      </div>

      <p className="mudo pequeno ig-nota">
        Os números vêm da API oficial da Meta e contam só o orgânico: anúncios e posts impulsionados ficam de fora. As visualizações são só as do
        Instagram (o app soma as do Facebook quando o post é publicado nos dois). A Meta pode ajustar os números até 48 horas depois.
      </p>
    </>
  );
}
