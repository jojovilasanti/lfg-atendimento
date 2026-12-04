// Assistente em passos (ideia do Stepper do React Bits, feito com CSS, sem
// dependências): bolinhas numeradas ligadas por uma linha que se enche, e o
// conteúdo do passo entra deslizando para o lado em que se andou.
// passos: ["Selecionar", "Forma de cálculo", ...]; o conteúdo vem em children.
import { useEffect, useRef } from "react";

export default function Etapas({ passos, atual, aoIr, children, rodape }) {
  const anterior = useRef(atual);
  const direcao = atual >= anterior.current ? "frente" : "tras";
  useEffect(() => { anterior.current = atual; }, [atual]);
  return (
    <div className="etapas">
      <ol className="etapas-trilha" aria-label="Passos">
        {passos.map((nome, i) => {
          const estado = i < atual ? "feito" : i === atual ? "atual" : "depois";
          return (
            <li key={nome} className={`etapas-passo ${estado}`} aria-current={i === atual ? "step" : undefined}>
              <button type="button" className="etapas-bolinha" disabled={i > atual} onClick={() => aoIr(i)} aria-label={`Passo ${i + 1}: ${nome}`}>
                {i < atual ? "✓" : i + 1}
              </button>
              <span className="etapas-nome">{nome}</span>
              {i < passos.length - 1 && <span className="etapas-linha" aria-hidden="true"><span style={{ transform: `scaleX(${i < atual ? 1 : 0})` }} /></span>}
            </li>
          );
        })}
      </ol>
      <div key={atual} className={`etapas-conteudo entra-${direcao}`}>{children}</div>
      {rodape && <div className="etapas-rodape">{rodape}</div>}
    </div>
  );
}
