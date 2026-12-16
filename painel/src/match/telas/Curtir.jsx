// Swipe: cartão com a foto livre e os dados embaixo, sem preço; passar, amei (vale o dobro) e
// curtir (docs/match-design/Swipe.dc.html). Cada gesto vai para o servidor, que
// guarda o gosto da pessoa e usa no resultado.
import { useEffect, useRef, useState } from "react";
import { chamar, registrar } from "../api.js";
import { AvisoDeErro, Carregando, FotoInteira, Link, nomeDoImovel, useTitulo } from "../comum.jsx";
import { lerEstado, mudarEstado, useEstado } from "../estado.js";
import { tratarErroDeSessao } from "../fluxo.js";
import { caminho, ir } from "../rotas.js";
import { Enfeite } from "../tema.jsx";
import Vila from "../Vila.jsx";

const LIMITE_DO_ARRASTO = 90;
const TEMPO_DE_SAIDA = 260;
const semMovimento = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const comMaiuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);

// Cada cartão da pilha: o de cima acompanha o dedo (as variáveis --dx e --giro
// vêm do arrasto, sem redesenhar a tela) e os de trás mostram que tem mais.
function Cartao({ cartao, lugar, saindo, arrastando, eventos }) {
  const quartos = cartao.dormitorios ? `, ${cartao.dormitorios} quarto${cartao.dormitorios === 1 ? "" : "s"}` : "";
  const topo = lugar === 0;
  const classes = ["m-cartao", topo ? "m-cartao--topo" : `m-cartao--atras m-cartao--atras-${lugar}`, arrastando ? "m-cartao--arrastando" : "", saindo ? `m-cartao--sai m-cartao--sai-${saindo}` : ""];
  return (
    <article className={classes.filter(Boolean).join(" ")} aria-hidden={!topo} {...(topo ? eventos : {})}>
      <FotoInteira src={cartao.foto} alt={`Foto de ${nomeDoImovel(cartao).toLowerCase()} no ${cartao.bairro ?? "imóvel"}`} largura={420} altura={420} prioridade className="m-cartao__foto" />
      <div className="m-cartao__info">
        <div className="m-cartao__linha">
          <div>
            <span className="m-cartao__titulo">
              {nomeDoImovel(cartao)}
              {quartos}
            </span>
            {cartao.bairro && <span className="m-cartao__bairro">{cartao.bairro}</span>}
          </div>
          {topo && (
            <span className="m-cartao__marcas" aria-hidden="true">
              <span className="m-cartao__marca m-cartao__marca--passar">Passo</span>
              <span className="m-cartao__marca m-cartao__marca--curtir">Curti</span>
              <span className="m-cartao__marca m-cartao__marca--amei">Amei</span>
            </span>
          )}
        </div>
        {cartao.etiquetas?.length > 0 && (
          <div className="m-cartao__etiquetas">
            {cartao.etiquetas.slice(0, 4).map((e) => (
              <span key={e.id}>{comMaiuscula(e.nome)}</span>
            ))}
          </div>
        )}
      </div>
      {topo && <span className="m-cartao__borda m-cartao__borda--curtir" aria-hidden="true" />}
      {topo && <span className="m-cartao__borda m-cartao__borda--passar" aria-hidden="true" />}
    </article>
  );
}

export default function Curtir() {
  const { token, swipe, previa } = useEstado();
  const [erro, setErro] = useState(null);
  const [carregando, setCarregando] = useState(!swipe);
  const [arrastando, setArrastando] = useState(false);
  const [saindo, setSaindo] = useState(null);
  const inicio = useRef(null);
  const deslocamento = useRef(0);
  const palco = useRef(null);
  useTitulo("Curtiu?");

  async function carregar() {
    setCarregando(true);
    setErro(null);
    try {
      const r = await chamar("swipe_cartoes", {}, token);
      if (r.pular || r.cartoes.length === 0) {
        ir(caminho("resultado"), { substituir: true });
        return;
      }
      mudarEstado({ swipe: { cartoes: r.cartoes, feitos: 0 } });
    } catch (e) {
      if (!tratarErroDeSessao(e)) setErro(e);
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    if (!token) ir(caminho(), { substituir: true });
    else if (!previa) ir(caminho("prova", 1), { substituir: true });
    else if (!swipe) carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cartoes = swipe?.cartoes ?? [];
  const feitos = swipe?.feitos ?? 0;
  const atual = cartoes[feitos];
  const pilha = cartoes.slice(feitos, feitos + 3);

  // O arrasto só mexe em variáveis do CSS: o cartão, a borda e os botões respondem.
  function mover(px) {
    deslocamento.current = px;
    const estilo = palco.current?.style;
    if (!estilo) return;
    const forca = Math.min(1, Math.abs(px) / LIMITE_DO_ARRASTO);
    estilo.setProperty("--dx", `${px}px`);
    estilo.setProperty("--giro", `${Math.max(-14, Math.min(14, px / 18))}deg`);
    estilo.setProperty("--curtir", px > 0 ? forca : 0);
    estilo.setProperty("--passar", px < 0 ? forca : 0);
    estilo.setProperty("--avanco", forca);
  }

  function terminar() {
    registrar("swipe_concluido", { gestos: lerEstado().swipe?.feitos ?? 0 }, token);
    ir(caminho("resultado"));
  }

  function decidir(gesto) {
    if (!atual || saindo) return;
    const ordem = feitos + 1;
    chamar("swipe_registrar", { codigo: atual.codigo, gesto, ordem }, token).catch((e) => {
      if (!tratarErroDeSessao(e)) setErro(e);
    });
    setSaindo(gesto);
    window.setTimeout(
      () => {
        setSaindo(null);
        mover(0);
        mudarEstado((e) => ({ swipe: { ...e.swipe, feitos: ordem }, resultado: null }));
        if (ordem >= cartoes.length) terminar();
      },
      semMovimento() ? 0 : TEMPO_DE_SAIDA,
    );
  }

  // Arrastar com o dedo ou o mouse: direita curte, esquerda passa.
  const eventos = {
    onPointerDown: (e) => {
      if (saindo) return;
      inicio.current = e.clientX;
      setArrastando(true);
      e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    onPointerMove: (e) => {
      if (inicio.current !== null) mover(e.clientX - inicio.current);
    },
    onPointerUp: () => {
      if (inicio.current === null) return;
      inicio.current = null;
      setArrastando(false);
      if (deslocamento.current > LIMITE_DO_ARRASTO) decidir("curtir");
      else if (deslocamento.current < -LIMITE_DO_ARRASTO) decidir("passar");
      else mover(0);
    },
    onPointerCancel: () => {
      inicio.current = null;
      setArrastando(false);
      mover(0);
    },
  };

  useEffect(() => {
    const teclas = (e) => {
      if (e.key === "ArrowLeft") decidir("passar");
      else if (e.key === "ArrowRight") decidir("curtir");
      else if (e.key === "ArrowUp") decidir("amei");
    };
    window.addEventListener("keydown", teclas);
    return () => window.removeEventListener("keydown", teclas);
  });

  return (
    <div className="m-tela m-noite m-curtir" ref={palco}>
      <Enfeite nome="Neve" />
      <Vila />
      <header className="m-faixa m-curtir__topo">
        <div className="m-curtir__titulos">
          <span className="m-curtir__titulo">Curtiu?</span>
          <span className="m-curtir__contagem" aria-live="polite">
            {cartoes.length ? `${Math.min(feitos + 1, cartoes.length)} de ${cartoes.length}. ` : ""}O preço aparece no resultado.
          </span>
        </div>
        <Link para={caminho("resultado")} className="m-link-discreto m-link-discreto--escuro" onClick={() => registrar("swipe_pulado", { gestos: feitos }, token)}>
          Pular
        </Link>
        <Enfeite nome="Luzes" />
      </header>

      {carregando && <Carregando texto="Separando imóveis para você" escuro />}
      <AvisoDeErro erro={erro} aoTentar={swipe ? () => setErro(null) : carregar} escuro />

      {swipe && !atual && (
        <div className="m-curtir__fim">
          <p>Você já passou por todos os imóveis.</p>
          <Link para={caminho("resultado")} className="m-botao">Ver meus matches</Link>
        </div>
      )}

      {atual && (
        <div className="m-curtir__palco">
          <div className="m-pilha">
            {pilha.map((c, lugar) => (
              <Cartao key={c.codigo} cartao={c} lugar={lugar} saindo={lugar === 0 ? saindo : null} arrastando={lugar === 0 && arrastando} eventos={eventos} />
            )).reverse()}
          </div>
          <div className="m-gestos">
            <button type="button" className={`m-gesto m-gesto--passar${saindo === "passar" ? " m-gesto--feito" : ""}`} aria-label="Passar" onClick={() => decidir("passar")}>
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#003654" strokeWidth="2.8" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
            <button type="button" className={`m-gesto m-gesto--amei${saindo === "amei" ? " m-gesto--feito" : ""}`} aria-label="Amei, vale o dobro" onClick={() => decidir("amei")}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="#003654" stroke="#003654" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" />
              </svg>
            </button>
            <button type="button" className={`m-gesto m-gesto--curtir${saindo === "curtir" ? " m-gesto--feito" : ""}`} aria-label="Curtir" onClick={() => decidir("curtir")}>
              <svg width="30" height="30" viewBox="0 0 24 24" fill="#003654" stroke="#003654" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 20s-7.5-4.4-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.6-7.5 10-7.5 10z" />
              </svg>
            </button>
          </div>
          <p className="m-curtir__dica">
            Arraste para o lado ou toque. A estrela vale o dobro.
            <span className="m-curtir__teclas">No teclado: <kbd>←</kbd> passa, <kbd>↑</kbd> amei, <kbd>→</kbd> curte.</span>
          </p>
        </div>
      )}
    </div>
  );
}
