// A vila no pé das telas: casas e prédios com janelas que se acendem. Ocupa o
// espaço que sobra. As cores vêm do CSS (.m-vila); o que é de Natal (.v-natal)
// só aparece com o tema ligado.
const casa = (x, y, l, a, t) => ({ x, y, l, a, t });
const CASAS = [casa(44, 112, 92, 70, 36), casa(206, 116, 88, 66, 34), casa(336, 108, 92, 74, 38), casa(452, 84, 66, 98, 30), casa(652, 110, 104, 72, 40), casa(790, 90, 64, 92, 30), casa(894, 114, 96, 68, 36), casa(1072, 110, 88, 72, 36)];
const PREDIOS = [casa(146, 82, 50, 100), casa(556, 54, 60, 128), casa(1006, 76, 50, 106)];
const PINHEIROS = [[314, 168, 1], [540, 170, 0.8], [634, 172, 1.15], [872, 168, 0.9], [26, 170, 0.9], [1180, 168, 1.1]];
const ARVORES = [[436, 150, 17], [772, 152, 18], [198, 154, 15], [1066, 152, 16]];

const JANELAS = [
  ...CASAS.flatMap((c, n) => {
    const fileiras = c.a > 85 ? [12, 44] : [16];
    return fileiras.flatMap((dy) => [0.2, 0.62].map((p) => [c.x + c.l * p, c.y + dy, 14, 16, (n * 5 + dy) % 9]));
  }),
  ...PREDIOS.flatMap((p, n) => [0, 1, 2, 3, 4].flatMap((f) => [0.16, 0.6].map((q, k) => [p.x + p.l * q, p.y + 12 + f * 20, 12, 10, (f * 3 + k * 2 + n) % 9]))).filter((_, i) => i % 3 !== 1),
];

const telhado = (c) => `${c.x - 8},${c.y + 2} ${c.x + c.l / 2},${c.y - c.t} ${c.x + c.l + 8},${c.y + 2}`;

export default function Vila({ className = "" }) {
  return (
    <svg className={`m-vila ${className}`} viewBox="0 0 1200 200" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <path className="v-morro" d="M0 132Q300 66 600 112T1200 92V200H0Z" />
      {ARVORES.map(([x, y, r]) => <circle key={x} className="v-arvore" cx={x} cy={y} r={r} />)}
      <g className="v-natal">
        {PINHEIROS.map(([x, y, e]) => (
          <path key={x} className="v-pinheiro" transform={`translate(${x} ${y}) scale(${e})`} d="M0-74 L14-48 H7 L21-24 H11 L27 4 H-27 L-11-24 H-21 L-7-48 H-14Z" />
        ))}
      </g>
      {PREDIOS.map((p) => <path key={p.x} className="v-casa" d={`M${p.x - 4} ${p.y - 6}h${p.l + 8}v6h-4v${p.a}h-${p.l}v-${p.a}h-4z`} />)}
      {CASAS.map((c) => <rect key={c.x} className="v-casa" x={c.x} y={c.y} width={c.l} height={c.a} />)}
      {CASAS.map((c) => <polygon key={c.x} className="v-telhado" points={telhado(c)} />)}
      {JANELAS.map(([x, y, l, a, d], n) => <rect key={n} className="v-janela" x={x} y={y} width={l} height={a} rx="1.5" style={{ animationDelay: `${300 + d * 130}ms` }} />)}
      <g className="v-natal v-neve">
        {CASAS.map((c) => <polyline key={c.x} points={telhado(c)} />)}
        {PREDIOS.map((p) => <path key={p.x} d={`M${p.x - 4} ${p.y - 7}h${p.l + 8}`} />)}
      </g>
      <path className="v-chao" d="M0 166Q300 140 620 162T1200 156V200H0Z" />
    </svg>
  );
}
