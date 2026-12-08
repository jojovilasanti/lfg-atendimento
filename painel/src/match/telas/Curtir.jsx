// Swipe: cartão com a foto inteira, sem preço; passar, amei (vale o dobro) e
// curtir (docs/match-design/Swipe.dc.html). Cada gesto vai para o servidor, que
// guarda o gosto da pessoa e usa no resultado.
import { useEffect, useRef, useState } from "react";
import { chamar, registrar } from "../api.js";
import { AvisoDeErro, Carregando, Foto, Link, nomeDoImovel, useTitulo } from "../comum.jsx";
import { lerEstado, mudarEstado, useEstado } from "../estado.js";
import { tratarErroDeSessao } from "../fluxo.js";
import { caminho, ir } from "../rotas.js";

const LIMITE_DO_ARRASTO = 90;
const TEMPO_DE_SAIDA = 260;
const semMovimento = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const comMaiuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);

function Cartao({ cartao, topo, deslocamento, saindo, arrastando, eventos }) {
  const quartos = cartao.dormitorios ? `, ${cartao.dormitorios} quarto${cartao.dormitorios === 1 ? "" : "s"}` : "";
  let transform;
  if (saindo) transform = saindo === "amei" ? "translateY(-120%) scale(0.9)" : `translateX(${saindo === "curtir" ? 130 : -130}%) rotate(${saindo === "curtir" ? 14 : -14}deg)`;
  else if (topo && deslocamento) transform = `translateX(${deslocamento}px) rotate(${deslocamento / 18}deg)`;
  const marca = saindo ?? (deslocamento > 40 ? "curtir" : deslocamento < -40 ? "passar" : null);
  return (
    <article
      className={`m-cartao${topo ? " m-cartao--topo" : " m-cartao--atras"}${arrastando ? " m-cartao--arrastando" : ""}`}
      style={transform ? { transform } : undefined} aria-hidden={!topo} {...(topo ? eventos : {})}
    >
      <Foto src={cartao.foto} alt={`Foto de ${nomeDoImovel(cartao).toLowerCase()} no ${cartao.bairro ?? "imóvel"}`} largura={358} altura={560} prioridade={topo} className="m-cartao__foto" />
      {topo && marca && <span className={`m-cartao__marca m-cartao__marca--${marca}`}>{marca === "passar" ? "Passo" : marca === "amei" ? "Amei" : "Curti"}</span>}
      <div className="m-cartao__info">
        <div>
          <span className="m-cartao__titulo">
            {nomeDoImovel(cartao)}
            {quartos}
          </span>
          {cartao.bairro && <span className="m-cartao__bairro">{cartao.bairro}</span>}
        </div>
        {cartao.etiquetas?.length > 0 && (
          <div className="m-cartao__etiquetas">
            {cartao.etiquetas.slice(0, 4).map((e) => (
              <span key={e.id}>{comMaiuscula(e.nome)}</span>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}

export default function Curtir() {
  const { token, swipe, previa } = useEstado();
  const [erro, setErro] = useState(null);
  const [carregando, setCarregando] = useState(!swipe);
  const [deslocamento, setDeslocamento] = useState(0);
  const [arrastando, setArrastando] = useState(false);
  const [saindo, setSaindo] = useState(null);
  const inicio = useRef(null);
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
  const seguinte = cartoes[feitos + 1];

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
        setDeslocamento(0);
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
      if (inicio.current !== null) setDeslocamento(e.clientX - inicio.current);
    },
    onPointerUp: () => {
      if (inicio.current === null) return;
      inicio.current = null;
      setArrastando(false);
      if (deslocamento > LIMITE_DO_ARRASTO) decidir("curtir");
      else if (deslocamento < -LIMITE_DO_ARRASTO) decidir("passar");
      else setDeslocamento(0);
    },
    onPointerCancel: () => {
      inicio.current = null;
      setArrastando(false);
      setDeslocamento(0);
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
    <div className="m-tela m-tela--escura m-curtir">
      <header className="m-curtir__topo">
        <div className="m-curtir__titulos">
          <span className="m-curtir__titulo">Curtiu?</span>
          <span className="m-curtir__contagem" aria-live="polite">
            {cartoes.length ? `${Math.min(feitos + 1, cartoes.length)} de ${cartoes.length}. ` : ""}O preço aparece no resultado.
          </span>
        </div>
        <Link para={caminho("resultado")} className="m-link-discreto m-link-discreto--escuro" onClick={() => registrar("swipe_pulado", { gestos: feitos }, token)}>
          Pular
        </Link>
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
        <>
          <div className="m-pilha">
            {seguinte && <Cartao cartao={seguinte} topo={false} />}
            <Cartao key={atual.codigo} cartao={atual} topo deslocamento={deslocamento} saindo={saindo} arrastando={arrastando} eventos={eventos} />
          </div>
          <div className="m-gestos">
            <button type="button" className="m-gesto m-gesto--passar" aria-label="Passar" onClick={() => decidir("passar")}>
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
            <button type="button" className="m-gesto m-gesto--amei" aria-label="Amei, vale o dobro" onClick={() => decidir("amei")}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="#005d92" stroke="#005d92" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" />
              </svg>
            </button>
            <button type="button" className="m-gesto m-gesto--curtir" aria-label="Curtir" onClick={() => decidir("curtir")}>
              <svg width="30" height="30" viewBox="0 0 24 24" fill="#003654" stroke="#003654" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 20s-7.5-4.4-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.6-7.5 10-7.5 10z" />
              </svg>
            </button>
          </div>
          <p className="m-curtir__dica">Arraste para o lado ou toque. A estrela vale o dobro.</p>
        </>
      )}
    </div>
  );
}
