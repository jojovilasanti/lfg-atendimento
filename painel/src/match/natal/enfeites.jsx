// Enfeites de Natal do Match, com os desenhos do tema natalino do site
// (vps/site/tema-natal.js). Nada aqui recebe toque nem passa por cima de fotos,
// preços ou botões. Quem liga e desliga é ../tema.jsx.
import { useEffect, useRef, useState } from "react";
import "./natal.css";

const semMovimento = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const CORES = ["#94bf0b", "#e0b04a", "#ffffff", "#7cc8f0"];

// --- Fio de luzinhas -----------------------------------------------------------

const quantas = () => (window.innerWidth < 768 ? Math.max(8, Math.round(window.innerWidth / 36)) : Math.min(34, Math.round(window.innerWidth / 48)));

export function Luzes() {
  const [n, setN] = useState(quantas);
  useEffect(() => {
    const medir = () => setN(quantas());
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, []);
  let fio = "M0 2";
  for (let i = 0; i < n; i++) fio += ` Q${i * 10 + 5} 14 ${(i + 1) * 10} 2`;
  return (
    <span className="n-luzes" aria-hidden="true">
      <svg viewBox={`0 0 ${n * 10} 12`} preserveAspectRatio="none">
        <path d={fio} fill="none" stroke="currentColor" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
      </svg>
      {CORES.map((cor, c) => (
        <span key={cor} style={{ "--luz": cor, animationDelay: `${1600 + c * 900}ms` }}>
          {Array.from({ length: n }, (_, i) => i % 4 === c && <i key={i} style={{ left: `${((i + 0.5) / n) * 100}%`, animationDelay: `${(i * 900) / n}ms` }} />)}
        </span>
      ))}
    </span>
  );
}

// --- Neve: atrás do conteúdo, só enquanto aparece na tela ---------------------

export function Neve() {
  const ref = useRef(null);
  useEffect(() => {
    if (semMovimento() || navigator.connection?.saveData === true) return undefined;
    const tela = ref.current;
    const ceu = tela.parentElement;
    const ctx = tela.getContext("2d");
    const celular = window.innerWidth < 768;
    const QUADRO = celular ? 1000 / 30 : 0;
    let largura = 0;
    let altura = 0;
    let textos = [];
    // Onde há texto, preço, botão ou foto: ali o floco some, para não encostar nas letras.
    const marcarTextos = () => {
      const base = tela.getBoundingClientRect();
      textos = [...ceu.querySelectorAll("h1, h2, p, a, button, dl, span, b, .m-pilha, .m-ficha-match, .m-nota-grande")]
        .filter((e) => !e.closest(".n-luzes, .m-progresso, .m-marca") && (e.childElementCount === 0 || /^(P|H1|H2|A|BUTTON|DIV)$/.test(e.tagName)))
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.width && r.height)
        .map((r) => ({ x1: r.left - base.left, y1: r.top - base.top, x2: r.right - base.left, y2: r.bottom - base.top }));
    };
    // 0 sobre o conteúdo, 1 a partir de 16 px dele.
    const folga = (x, y) => {
      let perto = 16;
      for (const t of textos) {
        const d = Math.max(t.x1 - x, x - t.x2, t.y1 - y, y - t.y2, 0);
        if (d < perto) perto = d;
      }
      return Math.max(0, perto - 4) / 12;
    };
    const medir = () => {
      const escala = Math.min(window.devicePixelRatio || 1, 1.5);
      largura = ceu.clientWidth;
      altura = Math.min(ceu.clientHeight, 1100);
      tela.width = Math.round(largura * escala);
      tela.height = Math.round(altura * escala);
      tela.style.height = `${altura}px`;
      ctx.setTransform(escala, 0, 0, escala, 0, 0);
      marcarTextos();
    };
    const novo = (doTopo) => {
      const r = 0.9 + Math.random() * (celular ? 1.4 : 2);
      return { x: Math.random() * largura, y: doTopo ? -6 : Math.random() * altura, r, v: 14 + r * 13 + Math.random() * 12, a: 0.35 + Math.random() * 0.5, amp: 6 + Math.random() * 16, freq: 0.5 + Math.random() * 0.7, fase: Math.random() * 6.3 };
    };
    medir();
    // Menos flocos em céu pequeno e no celular.
    const COMECO = Math.min(celular ? 28 : 70, Math.round((largura * altura) / 9000));
    const FIM = Math.round(COMECO * 0.4);
    const flocos = Array.from({ length: COMECO }, () => novo(false));
    const inicio = performance.now();
    let antes = inicio;
    let desenho = 0;
    let conferido = 0;
    let pedido = 0;
    let naTela = false;
    const passo = (agora) => {
      pedido = requestAnimationFrame(passo);
      if (QUADRO && agora - desenho < QUADRO) return;
      desenho = agora;
      const dt = Math.min((agora - antes) / 1000, 0.1);
      antes = agora;
      const s = (agora - inicio) / 1000;
      const alvo = s < 9 ? COMECO : FIM;
      ctx.clearRect(0, 0, largura + 2, altura + 2);
      ctx.fillStyle = "#ffffff";
      // A tela pode trocar de conteúdo (pergunta nova, foto que chegou): confere de vez em quando.
      if (agora - conferido > 1000) {
        conferido = agora;
        marcarTextos();
      }
      for (let i = flocos.length - 1; i >= 0; i--) {
        const f = flocos[i];
        f.y += f.v * dt;
        if (f.y - f.r > altura) {
          if (flocos.length > alvo) flocos.splice(i, 1);
          else flocos[i] = novo(true);
          continue;
        }
        const x = f.x + Math.sin(s * f.freq + f.fase) * f.amp;
        ctx.globalAlpha = f.a * folga(x, f.y);
        if (!ctx.globalAlpha) continue;
        ctx.beginPath();
        ctx.arc(x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    const tocar = () => {
      cancelAnimationFrame(pedido);
      pedido = 0;
      if (document.hidden || !naTela) return;
      antes = performance.now();
      pedido = requestAnimationFrame(passo);
    };
    const vigia = new IntersectionObserver((itens) => {
      naTela = itens[itens.length - 1].isIntersecting;
      tocar();
    });
    vigia.observe(tela);
    const regua = new ResizeObserver(medir);
    regua.observe(ceu);
    document.addEventListener("visibilitychange", tocar);
    return () => {
      cancelAnimationFrame(pedido);
      vigia.disconnect();
      regua.disconnect();
      document.removeEventListener("visibilitychange", tocar);
    };
  }, []);
  return <canvas ref={ref} className="n-neve" aria-hidden="true" />;
}

// --- Gorrinho na logo ------------------------------------------------------------

export function Gorro() {
  return (
    <svg className="n-gorro" viewBox="0 0 100 94" aria-hidden="true">
      <path d="M19 37 C22 16 42 6 61 8 C81 10 93 28 90 52 C89 62 87 71 84 80 C81 68 78 56 73 46 C71 42 69 40 66 38 Z" fill="#e3262d" stroke="#1d1d1f" strokeWidth="3.2" strokeLinejoin="round"/>
      <path d="M31 21 C40 13 54 11 65 15" fill="none" stroke="#ff6a5c" strokeWidth="5" strokeLinecap="round"/>
      <path d="M77 30 C82 40 85 52 84 66" fill="none" stroke="#1d1d1f" strokeWidth="2" strokeLinecap="round"/>
      <path d="M10 41 C30 27 58 29 77 41 C80 47 80 55 77 61 C58 49 33 47 14 59 C9 53 8 47 10 41 Z" fill="#f5f7fa" stroke="#1d1d1f" strokeWidth="3.2" strokeLinejoin="round"/>
      <path d="M20 45 C34 38 52 38 64 44" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round"/>
      <path d="M15 55 C33 45 56 46 74 55" fill="none" stroke="#d9dfe8" strokeWidth="3" strokeLinecap="round"/>
      <circle cx="84" cy="82" r="9.5" fill="#f5f7fa" stroke="#1d1d1f" strokeWidth="3.2"/>
      <path d="M80 79 C82 77 85 77 87 78" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round"/>
    </svg>
  );
}
