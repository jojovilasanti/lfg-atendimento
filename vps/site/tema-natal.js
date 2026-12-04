// Tema Natalino do site. O site.js só carrega este arquivo quando o gestor liga o
// tema no painel, e só depois que a página terminou de abrir. Nada aqui recebe
// toque ou clique; tudo para com a aba escondida e respeita "reduzir movimento".
(() => {
  const semMovimento = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const economia = navigator.connection?.saveData === true;
  const celular = () => innerWidth < 768;
  const naInicial = location.pathname === "/" || location.pathname === "/index.html";
  const CORES = [["#94bf0b", ""], ["#e0b04a", ""], ["#ffffff", "branca"], ["#7cc8f0", ""]];

  // ---------- Luzinhas no cabeçalho ----------
  const topo = document.querySelector("[data-topo]");
  if (topo) {
    const fio = document.createElement("div");
    fio.className = "natal-luzes";
    fio.setAttribute("aria-hidden", "true");
    topo.appendChild(fio);
    let total = 0;
    const montar = () => {
      const n = celular() ? Math.max(8, Math.round(innerWidth / 32)) : Math.min(34, Math.max(14, Math.round(innerWidth / 48)));
      if (n === total) return;
      total = n;
      let caminho = "M0 2";
      for (let i = 0; i < n; i++) caminho += ` Q${i * 10 + 5} 14 ${(i + 1) * 10} 2`;
      const luzes = Array.from({ length: n }, (_, i) => {
        const [cor, classe] = CORES[i % CORES.length];
        return `<i class="${classe}" style="left:${((i + 0.5) / n) * 100}%;--cor-luz:${cor};animation-delay:${((i * 7) % 4) * 0.65}s"></i>`;
      }).join("");
      fio.innerHTML = `<svg viewBox="0 0 ${n * 10} 12" preserveAspectRatio="none"><path d="${caminho}" fill="none" stroke="currentColor" stroke-width="1.2" vector-effect="non-scaling-stroke"/></svg>${luzes}`;
    };
    montar();
    let espera;
    addEventListener("resize", () => { clearTimeout(espera); espera = setTimeout(montar, 200); });
  }

  // ---------- Gorrinho no WhatsApp flutuante e na logo ----------
  const GORRO = '<svg class="natal-gorro" viewBox="0 0 100 94" aria-hidden="true"><path d="M19 37 C22 16 42 6 61 8 C81 10 93 28 90 52 C89 62 87 71 84 80 C81 68 78 56 73 46 C71 42 69 40 66 38 Z" fill="#e3262d" stroke="#1d1d1f" stroke-width="3.2" stroke-linejoin="round"/><path d="M31 21 C40 13 54 11 65 15" fill="none" stroke="#ff6a5c" stroke-width="5" stroke-linecap="round"/><path d="M77 30 C82 40 85 52 84 66" fill="none" stroke="#1d1d1f" stroke-width="2" stroke-linecap="round"/><path d="M10 41 C30 27 58 29 77 41 C80 47 80 55 77 61 C58 49 33 47 14 59 C9 53 8 47 10 41 Z" fill="#f5f7fa" stroke="#1d1d1f" stroke-width="3.2" stroke-linejoin="round"/><path d="M20 45 C34 38 52 38 64 44" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/><path d="M15 55 C33 45 56 46 74 55" fill="none" stroke="#d9dfe8" stroke-width="3" stroke-linecap="round"/><circle cx="84" cy="82" r="9.5" fill="#f5f7fa" stroke="#1d1d1f" stroke-width="3.2"/><path d="M80 79 C82 77 85 77 87 78" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>';
  const zap = document.querySelector(".zap-flutuante");
  if (zap) zap.insertAdjacentHTML("beforeend", GORRO);
  const marca = document.querySelector("[data-topo] .marca");
  if (marca) marca.insertAdjacentHTML("beforeend", GORRO.replace('class="natal-gorro"', 'class="natal-gorro natal-gorro-logo"'));

  if (semMovimento) return;

  // ---------- Cards: entrada suave + brilho dourado, uma vez ----------
  const CARTOES = ".cartao, .cartao-emp";
  const brilhar = (cartao) => {
    const foto = cartao.querySelector(".cartao-foto, .emp-foto");
    if (!foto || foto.querySelector(".natal-reflexo")) return;
    const reflexo = document.createElement("span");
    reflexo.className = "natal-reflexo";
    reflexo.setAttribute("aria-hidden", "true");
    reflexo.innerHTML = "<i></i><i></i><i></i>";
    foto.appendChild(reflexo);
    setTimeout(() => reflexo.remove(), 1600);
  };
  if ("IntersectionObserver" in window) {
    const altura = innerHeight;
    const observador = new IntersectionObserver((itens) => {
      for (const item of itens) {
        if (!item.isIntersecting) continue;
        const cartao = item.target;
        observador.unobserve(cartao);
        if (cartao.classList.contains("natal-esconde")) {
          cartao.classList.remove("natal-esconde");
          cartao.animate([{ opacity: 0, transform: "translateY(18px)" }, { opacity: 1, transform: "none" }],
            { duration: celular() ? 340 : 420, easing: "cubic-bezier(.2,.7,.2,1)" });
        }
        // Os da página inicial que já sobem sozinhos (site.js) brilham quando terminam de subir.
        setTimeout(() => brilhar(cartao), cartao.classList.contains("sobe") ? 450 : 180);
      }
    }, { threshold: 0.12, rootMargin: "0px 0px -20px 0px" });
    document.querySelectorAll(CARTOES).forEach((cartao) => {
      // Só esconde o que ainda está abaixo da tela: o que já se vê não pisca.
      const caixa = cartao.getBoundingClientRect();
      if (!cartao.classList.contains("sobe") && caixa.height > 0 && caixa.top > altura) cartao.classList.add("natal-esconde");
      observador.observe(cartao);
    });
  }

  if (economia) return;

  // ---------- Neve (só na página inicial) ----------
  if (naInicial) {
    const tela = document.createElement("canvas");
    tela.className = "natal-neve";
    tela.setAttribute("aria-hidden", "true");
    document.body.appendChild(tela);
    const ctx = tela.getContext("2d");
    const ehCelular = celular();
    const tablet = !ehCelular && innerWidth < 1100;
    const INICIO = ehCelular ? 35 : tablet ? 60 : 90;
    const FIM = ehCelular ? 8 : tablet ? 12 : 15;
    const QUADRO = ehCelular ? 1000 / 30 : 0; // celular: 30 quadros por segundo bastam
    let largura = 0, alturaTela = 0;
    const medir = () => {
      const escala = Math.min(devicePixelRatio || 1, 1.5);
      largura = innerWidth; alturaTela = innerHeight;
      tela.width = Math.round(largura * escala); tela.height = Math.round(alturaTela * escala);
      ctx.setTransform(escala, 0, 0, escala, 0, 0);
    };
    medir();
    addEventListener("resize", medir);
    const novo = (topoDaTela) => {
      const r = ehCelular ? 1 + Math.random() * 1.6 : 1 + Math.random() * 2.2;
      return {
        x: Math.random() * largura, y: topoDaTela ? -10 - Math.random() * 40 : -Math.random() * alturaTela,
        r, v: 22 + r * 16 + Math.random() * 18, a: 0.55 + Math.random() * 0.4,
        amp: 8 + Math.random() * 18, freq: 0.6 + Math.random() * 0.9, fase: Math.random() * 6.3,
      };
    };
    const flocos = Array.from({ length: INICIO }, () => novo(false));
    const comeco = performance.now();
    let anterior = comeco, ultimoDesenho = 0, pedido = 0;
    const passo = (agora) => {
      pedido = requestAnimationFrame(passo);
      if (QUADRO && agora - ultimoDesenho < QUADRO) return;
      ultimoDesenho = agora;
      const dt = Math.min((agora - anterior) / 1000, 0.1);
      anterior = agora;
      const segundos = (agora - comeco) / 1000;
      // Até 9 s a neve cheia; depois vai rareando até ficar só uma neve discreta.
      const alvo = segundos < 9 ? INICIO : Math.max(FIM, Math.round(INICIO - (INICIO - FIM) * Math.min(1, (segundos - 9) / 4)));
      ctx.clearRect(0, 0, largura, alturaTela);
      ctx.lineWidth = 0.6;
      ctx.strokeStyle = "rgba(0, 54, 84, 0.18)";
      for (let i = flocos.length - 1; i >= 0; i--) {
        const f = flocos[i];
        f.y += f.v * dt;
        const x = f.x + Math.sin(segundos * f.freq + f.fase) * f.amp;
        if (f.y - f.r > alturaTela) {
          if (flocos.length > alvo) { flocos.splice(i, 1); continue; }
          flocos[i] = novo(true);
          continue;
        }
        ctx.beginPath();
        ctx.arc(x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${f.a})`;
        ctx.fill();
        ctx.stroke();
      }
    };
    const tocar = () => {
      cancelAnimationFrame(pedido);
      if (document.hidden) return;
      anterior = performance.now();
      pedido = requestAnimationFrame(passo);
    };
    document.addEventListener("visibilitychange", tocar);
    tocar();
  }

  // ---------- Papai Noel no trenó: uma vez por visita, na seção do meio da inicial ----------
  const alvo = naInicial && (document.querySelector(".grade-emp") || document.querySelector(".grade-imoveis.destaques"));
  let jaPassou = false;
  try { jaPassou = sessionStorage.getItem("lfg-natal-treno") === "1"; } catch { /* sem armazenamento: passa uma vez nesta página */ }
  if (alvo && !jaPassou && "IntersectionObserver" in window) {
    const vigia = new IntersectionObserver((itens) => {
      if (!itens.some((i) => i.isIntersecting) || document.hidden) return;
      vigia.disconnect();
      try { sessionStorage.setItem("lfg-natal-treno", "1"); } catch { /* tudo bem */ }
      const treno = document.createElement("div");
      treno.className = "natal-treno";
      treno.setAttribute("aria-hidden", "true");
      treno.innerHTML = desenhoDoTreno();
      document.body.appendChild(treno);
      const largura = treno.offsetWidth;
      const voo = treno.animate(
        [{ transform: `translate(${innerWidth + 20}px, 0)` }, { transform: `translate(${-largura - 40}px, -30px)` }],
        { duration: celular() ? 5200 : 7500, easing: "linear" }
      );
      const pausar = () => (document.hidden ? voo.pause() : voo.play());
      document.addEventListener("visibilitychange", pausar);
      voo.onfinish = () => { treno.remove(); document.removeEventListener("visibilitychange", pausar); };
    }, { threshold: 0.25 });
    vigia.observe(alvo);
  }

  // Desenho do trenó (renas marinho, trenó dourado, pouco vermelho).
  function desenhoDoTreno() {
    return `<svg viewBox="0 0 244 92" xmlns="http://www.w3.org/2000/svg">
<defs><g id="natal-rena">
<ellipse cx="38" cy="52" rx="19" ry="8.5" fill="#0b4a6e"/>
<path d="M22 49 L15 34 L8 33 Q4 32 5 29 L12 27 L19 30 L26 45 Z" fill="#0b4a6e"/>
<path d="M24 57 L18 70 M30 59 L28 72 M48 58 L54 70 M54 55 L60 66 M57 50 L63 46" stroke="#0b4a6e" stroke-width="3" stroke-linecap="round" fill="none"/>
<path d="M12 28 L9 18 L5 14 M9 18 L13 13 M16 28 L18 19 L22 15" stroke="#e0b04a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
<circle cx="5" cy="30.5" r="1.9" fill="#e0b04a"/>
</g></defs>
<use href="#natal-rena"/><use href="#natal-rena" x="58" y="-5"/>
<path d="M24 46 Q80 40 140 50 M82 41 Q112 38 140 50" stroke="#e0b04a" stroke-width="1.4" fill="none"/>
<path d="M182 50 Q177 30 193 27 Q208 30 204 50 Z" fill="#0b4a6e"/><path d="M189 29 L197 29" stroke="#e0b04a" stroke-width="2.5" stroke-linecap="round"/>
<path d="M151 54 Q151 32 166 30 Q181 32 181 54 Z" fill="#b51f35"/>
<circle cx="165" cy="26" r="7" fill="#f6d2b8"/>
<path d="M158 27 Q165 41 172 27 Q165 31 158 27 Z" fill="#fff"/>
<path d="M157 22 Q165 8 177 16 L181 24 L172 20 Z" fill="#b51f35"/><rect x="155.5" y="19" width="17" height="4.6" rx="2.3" fill="#fff"/><circle cx="181" cy="25" r="3" fill="#fff"/>
<path d="M138 48 L214 48 Q222 48 221 38 L227 36 Q232 58 210 64 L151 64 Q140 64 138 48 Z" fill="#e0b04a"/>
<path d="M146 54 L212 54" stroke="#fff" stroke-opacity="0.6" stroke-width="1.5"/>
<path d="M153 64 L151 74 M197 64 L199 74 M136 74 L212 74 Q227 74 229 64" stroke="#a8822c" stroke-width="3" stroke-linecap="round" fill="none"/>
<circle cx="234" cy="60" r="2" fill="#e0b04a"/><circle cx="240" cy="54" r="1.4" fill="#fff"/><circle cx="238" cy="68" r="1.2" fill="#e0b04a"/>
</svg>`;
  }
})();
