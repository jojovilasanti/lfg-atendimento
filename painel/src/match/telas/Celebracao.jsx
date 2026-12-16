// Comemoração do match: a nota do melhor imóvel sobe até o valor final, antes da
// lista. É só apresentação: a nota já veio pronta do servidor.
import { useEffect, useRef } from "react";
import { emMil, FotoInteira, nomeDoImovel, reais } from "../comum.jsx";
import { Enfeite } from "../tema.jsx";
import Vila from "../Vila.jsx";

const ESPERA = 450;
const SUBIDA = 1500;
const BRILHOS = Array.from({ length: 12 }, (_, n) => n);

export default function Celebracao({ imovel, total, aoContinuar }) {
  const numero = useRef(null);
  const anel = useRef(null);
  const titulo = useRef(null);

  useEffect(() => {
    const nota = imovel.nota;
    const mostrar = (v) => {
      const graus = (v / 100) * 360;
      numero.current.textContent = String(Math.round(v));
      anel.current.style.setProperty("--direita", `${Math.min(graus, 180)}deg`);
      anel.current.style.setProperty("--esquerda", `${Math.max(graus - 180, 0)}deg`);
      anel.current.style.setProperty("--ponta", `${graus}deg`);
    };
    titulo.current.focus({ preventScroll: true });
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      mostrar(nota);
      anel.current.classList.add("m-nota-grande--pronta");
      return undefined;
    }
    mostrar(0);
    let pedido = 0;
    const comeco = performance.now() + ESPERA;
    const passo = (agora) => {
      const p = Math.min(1, Math.max(0, (agora - comeco) / SUBIDA));
      mostrar(nota * (1 - (1 - p) ** 3));
      if (p < 1) pedido = requestAnimationFrame(passo);
      else anel.current.classList.add("m-nota-grande--pronta");
    };
    pedido = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(pedido);
  }, [imovel.nota]);

  return (
    <div className="m-tela m-noite m-celebra">
      <Enfeite nome="Neve" />
      <Vila />
      <div className="m-faixa m-faixa--fina">
        <Enfeite nome="Luzes" />
      </div>
      <div className="m-celebra__grade">
        <div className="m-celebra__placar">
          <h1 className="m-celebra__titulo" ref={titulo} tabIndex={-1}>Deu match!</h1>
          <p className="m-celebra__apoio">{total === 1 ? "1 imóvel combina com você" : `${total} imóveis combinam com você`}</p>
          <div className="m-nota-grande" ref={anel} role="img" aria-label={`Nota ${imovel.nota} de 100`}>
            <span className="m-nota-grande__meia m-nota-grande__meia--direita"><i /></span>
            <span className="m-nota-grande__meia m-nota-grande__meia--esquerda"><i /></span>
            <span className="m-nota-grande__ponta"><i /></span>
            <span className="m-nota-grande__numero" aria-hidden="true">
              <b ref={numero}>{imovel.nota}</b>
              <span>de 100</span>
            </span>
            <span className="m-brilhos" aria-hidden="true">
              {BRILHOS.map((n) => <i key={n} style={{ "--angulo": `${n * 30 + (n % 2) * 9}deg`, "--longe": `${14 + (n % 3) * 9}px`, "--tamanho": `${8 + (n % 4) * 3}px` }} />)}
            </span>
          </div>
        </div>
        <div className="m-celebra__melhor">
          <div className="m-celebra__cartao">
            <FotoInteira src={imovel.foto} alt={`${nomeDoImovel(imovel)} no ${imovel.bairro ?? "Campo Grande"}`} largura={560} altura={350} prioridade className="m-celebra__foto" />
            <div className="m-celebra__texto">
              <span className="m-celebra__selo">Seu melhor match</span>
              <b>{nomeDoImovel(imovel)}</b>
              <span>{[imovel.bairro, emMil(imovel.preco)].filter(Boolean).join(", ")}</span>
              <span className="m-celebra__mes">{reais(imovel.custo.custo_mensal)} por mês para morar</span>
            </div>
          </div>
          <button type="button" className="m-botao" onClick={aoContinuar}>{total === 1 ? "Ver meu match" : "Ver meus matches"}</button>
        </div>
      </div>
    </div>
  );
}
