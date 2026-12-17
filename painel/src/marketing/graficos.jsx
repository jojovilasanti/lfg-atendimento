// Gráficos da Análise do Instagram, sem bibliotecas: SVG e CSS com as cores
// da marca (variáveis --graf-* em estilo.css, conferidas no validador de
// contraste e daltonismo nos temas claro e escuro). Cada gráfico tem dica ao
// passar o mouse ou ao focar pelo teclado, e uma tabela com os mesmos números.
import { useLayoutEffect, useRef, useState } from "react";
import { curto, numero, vezes } from "./analise.js";

// Largura do elemento, acompanhando a tela.
function useLargura() {
  const ref = useRef(null);
  const [largura, setLargura] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const medir = () => setLargura(el.clientWidth);
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(el);
    return () => observador.disconnect();
  }, []);
  return [ref, largura];
}

// Escala com números redondos: 0, 2.500, 5.000, 7.500…
function escala(maximo, partes = 4) {
  const bruto = Math.max(maximo, 1) / partes;
  const potencia = 10 ** Math.floor(Math.log10(bruto));
  const passo = [1, 2, 2.5, 5, 10].map((m) => m * potencia).find((p) => p >= bruto);
  const topo = passo * Math.ceil(maximo / passo || 1);
  return { topo, marcas: Array.from({ length: Math.round(topo / passo) + 1 }, (_, i) => i * passo) };
}

// Coluna com a ponta arredondada (4 px) e a base reta.
function coluna(x, y, largura, altura, paraCima = true) {
  const r = Math.min(4, largura / 2, Math.abs(altura));
  if (altura <= 0) return "";
  if (paraCima) {
    const base = y + altura;
    return `M${x},${base}L${x},${y + r}Q${x},${y} ${x + r},${y}L${x + largura - r},${y}Q${x + largura},${y} ${x + largura},${y + r}L${x + largura},${base}Z`;
  }
  const fim = y + altura;
  return `M${x},${y}L${x},${fim - r}Q${x},${fim} ${x + r},${fim}L${x + largura - r},${fim}Q${x + largura},${fim} ${x + largura},${fim - r}L${x + largura},${y}Z`;
}

const diaCurto = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
// Uma data a cada 7 dias e a do último dia, sem uma encostar na outra.
const mostrarData = (i, total) => i === total - 1 || (i % 7 === 0 && total - 1 - i >= 4);

function Dica({ x, y, largura, children }) {
  const esquerda = Math.min(Math.max(x, 70), Math.max(largura - 70, 70));
  return (
    <div className="ig-dica" style={{ left: esquerda, top: y }} role="status">
      {children}
    </div>
  );
}

export function TabelaDoGrafico({ titulo, colunas, linhas }) {
  return (
    <details className="ig-tabela-grafico pequeno">
      <summary>Ver em tabela</summary>
      <div className="tabela-caixa">
        <table>
          <caption className="invisivel">{titulo}</caption>
          <thead><tr>{colunas.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
          <tbody>{linhas.map((l, i) => <tr key={i}>{l.map((v, j) => <td key={j}>{v}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </details>
  );
}

// Teclado nos gráficos de colunas: setas andam pelos dias.
function useNavegacao(total, setAtivo) {
  return {
    tabIndex: 0,
    onFocus: () => setAtivo((a) => a ?? total - 1),
    onBlur: () => setAtivo(null),
    onKeyDown: (e) => {
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        const passo = e.key === "ArrowRight" ? 1 : -1;
        setAtivo((a) => Math.min(Math.max((a ?? total - 1) + passo, 0), total - 1));
      }
    },
  };
}

// Uma série por dia (ex.: visualizações). dados: [{ dia: "AAAA-MM-DD", valor, detalhes?: [[rótulo, valor]] }]
export function ColunasPorDia({ titulo, dados, nomeDaSerie, altura = 190 }) {
  const [ref, largura] = useLargura();
  const [ativo, setAtivo] = useState(null);
  const teclado = useNavegacao(dados.length, setAtivo);
  const m = { topo: 22, dir: 6, base: 24, esq: 42 };
  const w = Math.max(largura - m.esq - m.dir, 10);
  const h = altura - m.topo - m.base;
  const { topo, marcas } = escala(Math.max(0, ...dados.map((d) => d.valor ?? 0)));
  const faixa = w / Math.max(dados.length, 1);
  const larg = Math.max(Math.min(24, faixa - 2), 2);
  const y = (v) => m.topo + h - (v / topo) * h;
  const iMax = dados.reduce((melhor, d, i) => ((d.valor ?? -1) > (dados[melhor]?.valor ?? -1) ? i : melhor), 0);
  const d = ativo != null ? dados[ativo] : null;
  // O número do último dia só aparece se não encostar no do pico.
  const ultimo = dados.length - 1;
  const comRotulo = (i) => i === iMax || (i === ultimo && (ultimo - iMax) * faixa >= 60);

  return (
    <div className="ig-grafico" ref={ref}>
      {largura > 0 && (
        <svg width={largura} height={altura} role="img" aria-label={`${titulo}. Use as setas para ver cada dia.`} {...teclado}
          onPointerLeave={() => setAtivo(null)}>
          {marcas.map((v) => (
            <g key={v}>
              <line x1={m.esq} x2={m.esq + w} y1={y(v)} y2={y(v)} className="ig-grade" />
              <text x={m.esq - 6} y={y(v)} dy="0.32em" textAnchor="end" className="ig-eixo">{curto(v)}</text>
            </g>
          ))}
          {dados.map((p, i) => {
            const x = m.esq + i * faixa + (faixa - larg) / 2;
            const valor = p.valor ?? 0;
            return (
              <g key={p.dia}>
                <path d={coluna(x, y(valor), larg, m.topo + h - y(valor))} className={`ig-coluna${ativo === i ? " ativa" : ""}`} />
                {comRotulo(i) && valor > 0 && (
                  <text x={x + larg / 2} y={y(valor) - 6} textAnchor="middle" className="ig-rotulo">{curto(valor)}</text>
                )}
                {mostrarData(i, dados.length) && (
                  <text x={x + larg / 2} y={altura - 6} textAnchor="middle" className="ig-eixo">{diaCurto(p.dia)}</text>
                )}
                <rect x={m.esq + i * faixa} y={m.topo} width={faixa} height={h} className="ig-alvo" onPointerEnter={() => setAtivo(i)} />
              </g>
            );
          })}
        </svg>
      )}
      {d && (
        <Dica x={m.esq + ativo * faixa + faixa / 2} y={Math.max(y(d.valor ?? 0) - 10, 0)} largura={largura}>
          <b>{numero(d.valor)}</b> <span>{nomeDaSerie}</span>
          {(d.detalhes ?? []).map(([rotulo, valor]) => <span key={rotulo} className="ig-dica-linha"><b>{valor}</b> {rotulo}</span>)}
          <small>{diaCurto(d.dia)}</small>
        </Dica>
      )}
    </div>
  );
}

// Duas séries opostas por dia: para cima (seguiram) e para baixo (deixaram de seguir).
export function ColunasOpostas({ titulo, dados, nomes }) {
  const [ref, largura] = useLargura();
  const [ativo, setAtivo] = useState(null);
  const teclado = useNavegacao(dados.length, setAtivo);
  const altura = 200;
  const m = { topo: 14, dir: 6, base: 24, esq: 36 };
  const w = Math.max(largura - m.esq - m.dir, 10);
  const h = altura - m.topo - m.base;
  const maior = Math.max(1, ...dados.map((d) => Math.max(d.mais ?? 0, d.menos ?? 0)));
  const { topo, marcas } = escala(maior, 2);
  const meio = m.topo + h / 2;
  const fator = h / 2 / topo;
  const faixa = w / Math.max(dados.length, 1);
  const larg = Math.max(Math.min(24, faixa - 2), 2);
  const d = ativo != null ? dados[ativo] : null;

  return (
    <div className="ig-grafico" ref={ref}>
      <div className="ig-legenda" aria-hidden="true">
        <span><i className="ig-chave serie-2" />{nomes[0]}</span>
        <span><i className="ig-chave serie-1" />{nomes[1]}</span>
      </div>
      {largura > 0 && (
        <svg width={largura} height={altura} role="img" aria-label={`${titulo}. Use as setas para ver cada dia.`} {...teclado}
          onPointerLeave={() => setAtivo(null)}>
          {marcas.flatMap((v) => (v === 0 ? [0] : [v, -v])).map((v) => (
            <g key={v}>
              <line x1={m.esq} x2={m.esq + w} y1={meio - v * fator} y2={meio - v * fator} className={v === 0 ? "ig-base" : "ig-grade"} />
              <text x={m.esq - 6} y={meio - v * fator} dy="0.32em" textAnchor="end" className="ig-eixo">{curto(Math.abs(v))}</text>
            </g>
          ))}
          {dados.map((p, i) => {
            const x = m.esq + i * faixa + (faixa - larg) / 2;
            return (
              <g key={p.dia}>
                <path d={coluna(x, meio - (p.mais ?? 0) * fator - 1, larg, (p.mais ?? 0) * fator)} className={`ig-coluna serie-2${ativo === i ? " ativa" : ""}`} />
                <path d={coluna(x, meio + 1, larg, (p.menos ?? 0) * fator, false)} className={`ig-coluna serie-1${ativo === i ? " ativa" : ""}`} />
                {mostrarData(i, dados.length) && (
                  <text x={x + larg / 2} y={altura - 6} textAnchor="middle" className="ig-eixo">{diaCurto(p.dia)}</text>
                )}
                <rect x={m.esq + i * faixa} y={m.topo} width={faixa} height={h} className="ig-alvo" onPointerEnter={() => setAtivo(i)} />
              </g>
            );
          })}
        </svg>
      )}
      {d && (
        <Dica x={m.esq + ativo * faixa + faixa / 2} y={m.topo} largura={largura}>
          <span className="ig-dica-linha"><i className="ig-chave-linha serie-2" /><b>{numero(d.mais)}</b> {nomes[0].toLowerCase()}</span>
          <span className="ig-dica-linha"><i className="ig-chave-linha serie-1" /><b>{numero(d.menos)}</b> {nomes[1].toLowerCase()}</span>
          <small>{diaCurto(d.dia)}</small>
        </Dica>
      )}
    </div>
  );
}

// Barras de desempenho por grupo, com a linha da mediana da conta (1×).
// grupos: [{ chave, nome, n, indice, views, pouca }]
export function BarrasDeDesempenho({ titulo, grupos }) {
  const [ativo, setAtivo] = useState(null);
  if (!grupos.length) return <p className="mudo pequeno">Ainda sem posts suficientes.</p>;
  const maximo = Math.max(1.5, ...grupos.map((g) => g.indice ?? 0)) * 1.12;
  const pos = (v) => `${Math.min((v / maximo) * 100, 100)}%`;
  return (
    <div className="ig-barras" style={{ "--ref": pos(1) }}>
      <div className="ig-barras-ref" aria-hidden="true"><span /><span className="ig-barras-trilho"><em>post típico (1×)</em></span></div>
      <ul aria-label={titulo}>
        {grupos.map((g) => (
          <li key={g.chave} className={`${g.pouca ? "pouca" : ""}${ativo === g.chave ? " ativa" : ""}`} tabIndex={0}
            onPointerEnter={() => setAtivo(g.chave)} onPointerLeave={() => setAtivo(null)} onFocus={() => setAtivo(g.chave)} onBlur={() => setAtivo(null)}
            aria-label={`${g.nome}: ${vezes(g.indice)} a mediana, ${g.n} posts${g.pouca ? ", pouca amostra" : ""}, ${numero(g.views)} visualizações no post típico`}>
            <span className="ig-barras-nome">
              {g.nome}
              <small>{g.n === 1 ? "1 post" : `${g.n} posts`}{g.pouca ? " · pouca amostra" : ""}</small>
            </span>
            <span className="ig-barras-trilho">
              <span className="ig-barras-barra" style={{ width: pos(g.indice ?? 0) }} />
              <b style={{ left: pos(g.indice ?? 0) }}>{vezes(g.indice)}</b>
            </span>
            {ativo === g.chave && (
              <span className="ig-dica ig-dica-barra" aria-hidden="true">
                <b>{numero(g.views)}</b> visualizações no post típico
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// Mapa de calor: dias da semana × faixas do dia, pela mediana do desempenho.
// casas[dia][faixa] = { n, indice }
export function MapaDeCalor({ titulo, casas, dias, faixas, minimo = 3 }) {
  const valores = casas.flat().filter((c) => c.n >= minimo && c.indice != null).map((c) => c.indice).sort((a, b) => a - b);
  const quantil = (v) => {
    if (!valores.length) return 0;
    const pos = valores.filter((x) => x <= v).length / valores.length;
    return Math.min(4, Math.floor(pos * 5 - 1e-9));
  };
  return (
    <div className="ig-calor-caixa">
      <table className="ig-calor" aria-label={titulo}>
        <thead>
          <tr><td />{faixas.map((f) => <th key={f.id} scope="col">{f.rotulo}<small>{f.de}h–{f.ate}h</small></th>)}</tr>
        </thead>
        <tbody>
          {casas.map((linha, i) => (
            <tr key={dias[i]}>
              <th scope="row">{dias[i]}</th>
              {linha.map((c, j) => {
                const vale = c.n >= minimo && c.indice != null;
                return (
                  <td key={j} className={vale ? `q${quantil(c.indice)}` : c.n ? "pouca" : "vazia"}
                    title={`${dias[i]}, ${faixas[j].rotulo.toLowerCase()}: ${c.n ? `${vezes(c.indice)} (${c.n} posts)` : "nenhum post"}`}>
                    {vale ? vezes(c.indice) : c.n ? <small>{c.n}</small> : ""}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="ig-calor-legenda pequeno mudo" aria-hidden="true">
        <span>pior</span>{[0, 1, 2, 3, 4].map((q) => <i key={q} className={`q${q}`} />)}<span>melhor</span>
        <span className="ig-calor-pouca"><i className="pouca" /> menos de {minimo} posts</span>
      </div>
    </div>
  );
}

// Barras simples de uma lista (público): valor e parte do total na ponta.
export function BarrasDoPublico({ titulo, itens, total, limite = 10 }) {
  const lista = itens.slice(0, limite);
  const maior = Math.max(1, ...lista.map((i) => i.valor));
  return (
    <ul className="ig-publico" aria-label={titulo}>
      {lista.map((i) => (
        <li key={i.chave}>
          <span className="ig-publico-nome">{i.nome}</span>
          <span className="ig-publico-trilho"><span style={{ width: `${(i.valor / maior) * 100}%` }} /></span>
          <b>{total ? `${((i.valor / total) * 100).toFixed(1).replace(".", ",")}%` : numero(i.valor)}</b>
        </li>
      ))}
    </ul>
  );
}

// Barra dividida (um todo em partes), com a parte de cada um escrita dentro.
export function BarraDividida({ titulo, partes }) {
  const total = partes.reduce((s, p) => s + p.valor, 0) || 1;
  return (
    <div>
      <div className="ig-dividida" role="img" aria-label={`${titulo}: ${partes.map((p) => `${p.nome} ${Math.round((p.valor / total) * 100)}%`).join(", ")}`}>
        {partes.filter((p) => p.valor > 0).map((p, i) => {
          const parte = p.valor / total;
          return (
            <span key={p.chave} className={`serie-${i + 1}`} style={{ flexGrow: parte }}>
              {parte >= 0.12 ? `${Math.round(parte * 100)}%` : ""}
            </span>
          );
        })}
      </div>
      <div className="ig-legenda" aria-hidden="true">
        {partes.filter((p) => p.valor > 0).map((p, i) => <span key={p.chave}><i className={`ig-chave serie-${i + 1}`} />{p.nome}</span>)}
      </div>
    </div>
  );
}
