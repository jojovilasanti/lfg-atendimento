// Aba "O que funciona": o desempenho dos posts agrupado por formato, assunto,
// gancho, tipo de imóvel, bairro, faixa de preço, capa, dia e horário. Grupos
// com menos de 5 posts aparecem, mas marcados como pouca amostra.
import { useMemo, useState } from "react";
import Segmento from "../base/Segmento.jsx";
import {
  agrupar, agruparBairros, AMOSTRA_MINIMA, DIAS_DA_SEMANA, destaques, envios, FAIXAS_DO_DIA, faixaDePreco, mapaDeHorarios, mediana,
  metrica, minuscula, NOME_DO_FORMATO, NOMES, numero, ORDEM_DAS_FAIXAS, PERIODOS, prepararPosts, quandoFoiPublicado, vezes,
} from "./analise.js";
import { BarrasDeDesempenho, MapaDeCalor, TabelaDoGrafico } from "./graficos.jsx";

function Secao({ titulo, explicacao, grupos, children }) {
  return (
    <section className="painel">
      <h3>{titulo}</h3>
      {explicacao && <p className="mudo pequeno ig-subtitulo">{explicacao}</p>}
      {children ?? <BarrasDeDesempenho titulo={titulo} grupos={grupos} />}
      {grupos?.length > 0 && (
        <TabelaDoGrafico titulo={titulo} colunas={["Grupo", "Posts", "Desempenho", "Visualizações no post típico"]}
          linhas={grupos.map((g) => [g.nome, g.n, vezes(g.indice), numero(g.views)])} />
      )}
    </section>
  );
}

// Comparação entre formatos: em números absolutos, porque Reels e feed têm
// medianas diferentes.
function TabelaDeFormatos({ posts }) {
  const linhas = ["reels", "carrossel", "imagem", "video"].map((f) => {
    const lista = posts.filter((p) => p.formato === f);
    const enviosPorMil = mediana(lista.map((p) => (p.views ? ((envios(p) ?? 0) / p.views) * 1000 : null)));
    return {
      f, n: lista.length,
      views: mediana(lista.map((p) => p.views)),
      viewers: mediana(lista.map((p) => metrica(p, "viewers"))),
      envios: enviosPorMil,
      seguidores: f === "reels" ? null : lista.reduce((s, p) => s + (metrica(p, "follows") ?? 0), 0),
    };
  }).filter((l) => l.n > 0);
  return (
    <div className="tabela-caixa">
      <table className="tabela-cartoes ig-tabela-formatos">
        <thead><tr><th>Formato</th><th>Posts</th><th>Visualizações</th><th>Visualizadores</th><th>Envios e salvos a cada mil</th><th>Seguidores ganhos</th></tr></thead>
        <tbody>
          {linhas.map((l) => (
            <tr key={l.f}>
              <td className="ig-formato-nome"><b>{NOME_DO_FORMATO[l.f]}</b>{l.n < AMOSTRA_MINIMA && <small className="mudo"> · pouca amostra</small>}</td>
              <td data-rotulo="Posts" className="ig-num">{l.n}</td>
              <td data-rotulo="Visualizações" className="ig-num">{numero(l.views)}</td>
              <td data-rotulo="Visualizadores" className="ig-num">{numero(l.viewers)}</td>
              <td data-rotulo="Envios por mil" className="ig-num">{l.envios == null ? "—" : l.envios.toFixed(1).replace(".", ",")}</td>
              <td data-rotulo="Seguidores" className="ig-num">{l.seguidores == null ? <span className="mudo" title="A Meta não informa seguidores ganhos por Reels">—</span> : numero(l.seguidores)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function OQueFunciona({ dados }) {
  const [periodo, setPeriodo] = useState("365");
  const calculo = useMemo(() => {
    const { comparaveis } = prepararPosts(dados.posts, PERIODOS.find((p) => p.id === periodo).dias);
    const classificados = comparaveis.filter((p) => p.classificacao);
    const c = (campo) => (p) => p.classificacao?.[campo];
    const secoes = [
      { titulo: "Assunto do post", grupos: agrupar(classificados, c("formato"), NOMES.formato) },
      { titulo: "Gancho (como o post abre)", grupos: agrupar(classificados, c("gancho"), NOMES.gancho) },
      { titulo: "Tipo de imóvel", grupos: agrupar(classificados.filter((p) => p.classificacao.tipo_imovel !== "nenhum"), c("tipo_imovel"), NOMES.tipo_imovel) },
      { titulo: "Venda ou aluguel", grupos: agrupar(classificados.filter((p) => p.classificacao.negocio !== "nenhum"), c("negocio"), NOMES.negocio) },
      { titulo: "Bairro", grupos: agruparBairros(comparaveis, dados.imoveis).slice(0, 12) },
      {
        titulo: "Faixa de preço",
        grupos: agrupar(comparaveis, (p) => faixaDePreco(p, dados.imoveis))
          .sort((a, b) => ORDEM_DAS_FAIXAS.indexOf(a.chave) - ORDEM_DAS_FAIXAS.indexOf(b.chave)),
      },
      {
        titulo: "Capa",
        grupos: [
          ...agrupar(classificados.filter((p) => p.classificacao.com_capa), (p) => (p.classificacao.pessoa_na_capa ? "Com pessoa na capa" : "Sem pessoa na capa")),
          ...agrupar(classificados.filter((p) => p.classificacao.com_capa), (p) => (p.classificacao.texto_na_capa ? "Com texto na capa" : "Sem texto na capa")),
        ],
      },
    ];
    // Melhores horas para publicar (com amostra suficiente), no fuso da empresa.
    const horas = agrupar(comparaveis, (p) => String(quandoFoiPublicado(p.publicado_em).hora).padStart(2, "0"))
      .filter((g) => !g.pouca).slice(0, 3);
    return {
      comparaveis, classificados, secoes, horas,
      mapa: mapaDeHorarios(comparaveis),
      destaques: destaques(secoes),
    };
  }, [dados, periodo]);

  const { comparaveis, classificados, secoes, horas, mapa } = calculo;
  const semClassificacao = comparaveis.length - classificados.length;
  const porTitulo = Object.fromEntries(secoes.map((s) => [s.titulo, s]));
  const frase = (g) => `${g.secao.split(" (")[0]}: ${minuscula(g.nome)} — ${vezes(g.indice)} o post típico (${g.n} posts)`;

  return (
    <>
      <div className="ig-filtros">
        <Segmento rotulo="Período" opcoes={PERIODOS.map((p) => ({ id: p.id, rotulo: p.rotulo }))} valor={periodo} aoMudar={setPeriodo} />
      </div>
      <p className="mudo pequeno" style={{ margin: 0 }}>
        {numero(comparaveis.length)} posts com métricas no período. Desempenho é a mediana do grupo comparada ao post típico do mesmo tipo
        (1× = típico; 2× = o dobro). Grupos com menos de {AMOSTRA_MINIMA} posts ficam claros: pouca amostra, não tire conclusão deles.
      </p>
      {semClassificacao > 0 && (
        <p className="aviso-ok" role="status" style={{ margin: 0 }}>
          A IA ainda está classificando os posts: faltam {numero(semClassificacao)} de {numero(comparaveis.length)} neste período.
          Assunto, gancho, imóvel e capa se completam a cada coleta, de hora em hora.
        </p>
      )}

      <section className="painel ig-destaques" aria-labelledby="t-ig-dest">
        <h3 id="t-ig-dest">Em resumo</h3>
        {calculo.destaques.sobe.length === 0 && calculo.destaques.desce.length === 0 ? (
          <p className="mudo pequeno">Ainda não há grupos com amostra suficiente para tirar conclusões.</p>
        ) : (
          <div className="ig-grade-2 sem-margem">
            <div>
              <h4>Rende mais</h4>
              <ul>{calculo.destaques.sobe.map((g) => <li key={g.secao + g.chave}>{frase(g)}</li>)}</ul>
            </div>
            <div>
              <h4>Rende menos</h4>
              {calculo.destaques.desce.length
                ? <ul>{calculo.destaques.desce.map((g) => <li key={g.secao + g.chave}>{frase(g)}</li>)}</ul>
                : <p className="mudo pequeno">Nenhum grupo bem abaixo do típico.</p>}
            </div>
          </div>
        )}
        {horas.length > 0 && (
          <p className="pequeno" style={{ margin: "8px 0 0" }}>
            Horários que mais renderam: {horas.map((h) => `${h.chave}h (${vezes(h.indice)})`).join(", ")}.
          </p>
        )}
      </section>

      <section className="painel" aria-labelledby="t-ig-form">
        <h3 id="t-ig-form">Formato</h3>
        <p className="mudo pequeno ig-subtitulo">Números do post típico de cada formato. Envios e salvos a cada mil visualizações mostram o que as pessoas guardam e mandam para alguém.</p>
        <TabelaDeFormatos posts={comparaveis} />
      </section>

      <div className="ig-grade-2">
        <Secao {...porTitulo["Assunto do post"]} />
        <Secao {...porTitulo["Gancho (como o post abre)"]} explicacao="A primeira frase da legenda e o texto da capa." />
        <Secao {...porTitulo["Tipo de imóvel"]} />
        <Secao {...porTitulo["Venda ou aluguel"]} />
        <Secao {...porTitulo.Bairro} explicacao="O bairro do imóvel ligado pelo código; sem código, o que a IA leu na legenda. Os 12 com mais posts." />
        <Secao {...porTitulo["Faixa de preço"]} explicacao="O valor do imóvel ligado pelo código; sem código, o preço da legenda." />
        <Secao {...porTitulo.Capa} explicacao="O que a IA viu na capa do post." />
        <section className="painel" aria-labelledby="t-ig-dias">
          <h3 id="t-ig-dias">Dia e horário da publicação</h3>
          <p className="mudo pequeno ig-subtitulo">Desempenho típico de cada dia e faixa do dia (horário de Campo Grande).</p>
          <MapaDeCalor titulo="Desempenho por dia da semana e faixa do dia" casas={mapa} dias={DIAS_DA_SEMANA} faixas={FAIXAS_DO_DIA} />
          <TabelaDoGrafico titulo="Dia e horário" colunas={["Dia", ...FAIXAS_DO_DIA.map((f) => f.rotulo)]}
            linhas={mapa.map((linha, i) => [DIAS_DA_SEMANA[i], ...linha.map((c) => (c.n ? `${vezes(c.indice)} (${c.n})` : "—"))])} />
        </section>
      </div>
    </>
  );
}
