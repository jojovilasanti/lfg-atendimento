// Site da imobiliária: a busca da página inicial e os filtros das listas.
// Sem JavaScript o site continua funcionando, com todos os imóveis à vista.
(() => {
  const POR_PAGINA = 24;

  // Página inicial: "Comprar" e "Alugar" mudam para onde a busca leva.
  document.documentElement.classList.add("js");
  const semMovimento = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Menu do celular: abre por cima da página e fecha com Esc, toque num link ou fora.
  const topo = document.querySelector("[data-topo]");
  const botaoMenu = document.querySelector("[data-menu]");
  if (topo && botaoMenu) {
    // O menu aberto tem fundo escuro: a logo colorida dá lugar à branca.
    const logo = topo.querySelector("[data-logo-branca]");
    const logoOriginal = logo?.getAttribute("src");
    const trocarLogo = () => {
      if (!logo) return;
      const escuro = topo.classList.contains("menu-aberto") || topo.classList.contains("sobre-capa");
      logo.src = escuro ? logo.dataset.logoBranca : logoOriginal;
    };
    const abrir = (aberto) => {
      topo.classList.toggle("menu-aberto", aberto);
      trocarLogo();
      document.body.classList.toggle("sem-rolagem", aberto);
      botaoMenu.setAttribute("aria-expanded", String(aberto));
      botaoMenu.querySelector(".invisivel").textContent = aberto ? "Fechar o menu" : "Abrir o menu";
    };
    botaoMenu.addEventListener("click", () => abrir(!topo.classList.contains("menu-aberto")));
    topo.querySelector(".menu-principal")?.addEventListener("click", (evento) => {
      if (evento.target.closest("a")) abrir(false);
    });
    document.addEventListener("keydown", (evento) => {
      if (evento.key === "Escape" && topo.classList.contains("menu-aberto")) {
        abrir(false);
        botaoMenu.focus();
      }
    });
    matchMedia("(min-width: 901px)").addEventListener?.("change", (m) => m.matches && abrir(false));
  }

  // Topo da página inicial: fica transparente sobre a foto e ganha fundo ao rolar.
  if (topo?.classList.contains("sobre-capa")) {
    const marcar = () => topo.classList.toggle("rolou", scrollY > 40);
    addEventListener("scroll", marcar, { passive: true });
    marcar();
  }

  // Título da capa surgindo palavra por palavra.
  const revelar = document.querySelector("[data-revelar]");
  if (revelar && !semMovimento) {
    const palavras = revelar.textContent.trim().split(/\s+/);
    revelar.textContent = "";
    palavras.forEach((palavra, n) => {
      const span = document.createElement("span");
      span.className = "palavra";
      span.style.animationDelay = `${120 + n * 80}ms`;
      span.textContent = palavra;
      revelar.append(span, n < palavras.length - 1 ? " " : "");
    });
  }

  // Blocos que sobem ao aparecer na tela e números que contam até o valor.
  const contar = (el) => {
    const alvo = Number(el.dataset.contar) || 0;
    if (semMovimento || alvo < 2) return;
    const inicio = performance.now();
    const passo = (agora) => {
      const p = Math.min((agora - inicio) / 1200, 1);
      el.textContent = Math.round(alvo * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(passo);
    };
    el.textContent = "0";
    requestAnimationFrame(passo);
  };
  if ("IntersectionObserver" in window) {
    const observador = new IntersectionObserver((itens) => {
      for (const item of itens) {
        if (!item.isIntersecting) continue;
        observador.unobserve(item.target);
        if (item.target.dataset.contar) contar(item.target);
        else item.target.classList.add("visivel");
      }
    }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    document.querySelectorAll(".grade-imoveis .sobe").forEach((el, n) => (el.style.transitionDelay = `${(n % 3) * 90}ms`));
    document.querySelectorAll(".sobe, [data-contar]").forEach((el) => observador.observe(el));
  } else {
    document.querySelectorAll(".sobe").forEach((el) => el.classList.add("visivel"));
  }

  // Seletor de vários bairros (busca da inicial e listas). O valor fica em
  // name="bairros": as chaves dos bairros separadas por vírgula.
  const semAcento = (texto) => String(texto ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const chaveDoTexto = (texto) => semAcento(texto).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  const ehCelular = () => matchMedia("(max-width: 640px)").matches;
  function seletorDeBairros(raiz, { contar, aoMudar } = {}) {
    const campo = raiz.querySelector('input[name="bairros"]');
    const painel = raiz.querySelector("[data-painel-bairros]");
    const abrir = raiz.querySelector("[data-abrir-bairros]");
    const resumo = raiz.querySelector("[data-resumo]");
    const etiquetas = raiz.querySelector("[data-etiquetas]");
    const escolhidos = raiz.querySelector("[data-escolhidos]");
    const pesquisa = raiz.querySelector("[data-pesquisa-bairros]");
    const nada = raiz.querySelector("[data-nada]");
    const aplicarBotao = raiz.querySelector("[data-aplicar-bairros]");
    const itens = [...raiz.querySelectorAll("[data-lista-bairros] li")];
    const caixas = new Map(itens.map((li) => { const c = li.querySelector("input"); return [c.value, c]; }));
    const nomeDe = (chave) => caixas.get(chave)?.nextElementSibling.textContent ?? chave;
    const apelidos = JSON.parse(raiz.dataset.apelidos || "{}");
    const vazio = raiz.dataset.rotuloVazio || "Todos os bairros";
    let fundo = null;

    const marcados = () => [...caixas.values()].filter((c) => c.checked).map((c) => c.value);
    const etiqueta = (chave) => `<span class="seletor-etiqueta"><span>${nomeDe(chave).replace(/[&<>"]/g, (x) => `&#${x.charCodeAt(0)};`)}</span><button type="button" aria-label="Tirar ${nomeDe(chave).replace(/"/g, "")}" data-tirar="${chave}">×</button></span>`;
    function mostrar() {
      const lista = marcados();
      campo.value = lista.join(",");
      // No campo: o primeiro bairro e "+N" para não quebrar o layout.
      etiquetas.innerHTML = lista.length ? etiqueta(lista[0]) + (lista.length > 1 ? `<span class="seletor-mais">+${lista.length - 1}</span>` : "") : "";
      resumo.textContent = lista.length ? "" : vazio;
      raiz.classList.toggle("com-bairros", lista.length > 0);
      escolhidos.innerHTML = lista.map(etiqueta).join("") + (lista.length ? '<button type="button" class="seletor-limpar" data-limpar-bairros>Limpar</button>' : "");
      const quantos = contar ? contar(new Set(lista)) : null;
      aplicarBotao.textContent = quantos == null ? "Aplicar" : `Aplicar (${quantos} ${quantos === 1 ? "imóvel" : "imóveis"})`;
    }
    function mudou() {
      mostrar();
      aoMudar?.();
    }
    function fechar(voltarFoco = true) {
      if (painel.hidden) return;
      painel.hidden = true;
      abrir.setAttribute("aria-expanded", "false");
      raiz.classList.remove("aberto");
      fundo?.remove();
      fundo = null;
      document.body.classList.remove("sem-rolagem");
      if (voltarFoco) abrir.focus();
    }
    function abrirPainel() {
      painel.hidden = false;
      abrir.setAttribute("aria-expanded", "true");
      raiz.classList.add("aberto");
      pesquisa.value = "";
      filtrar();
      mostrar();
      if (ehCelular()) {
        // Celular: gaveta de baixo para cima, com fundo escuro por trás.
        fundo = document.createElement("div");
        fundo.className = "seletor-fundo";
        fundo.addEventListener("click", () => fechar());
        raiz.insertBefore(fundo, painel); // no mesmo nível da gaveta (o banner cria uma camada própria)
        document.body.classList.add("sem-rolagem");
      } else {
        pesquisa.focus();
      }
    }
    function filtrar() {
      const termo = semAcento(pesquisa.value);
      let visiveis = 0;
      for (const li of itens) {
        const passa = !termo || li.dataset.busca.includes(termo);
        li.hidden = !passa;
        if (passa) visiveis += 1;
      }
      nada.hidden = visiveis > 0;
    }
    abrir.addEventListener("click", () => (painel.hidden ? abrirPainel() : fechar()));
    raiz.querySelector("[data-fechar-bairros]").addEventListener("click", () => fechar());
    aplicarBotao.addEventListener("click", () => fechar());
    pesquisa.addEventListener("input", (evento) => { evento.stopPropagation(); filtrar(); });
    pesquisa.addEventListener("keydown", (evento) => { if (evento.key === "Enter") evento.preventDefault(); });
    raiz.addEventListener("change", (evento) => {
      if (evento.target.type !== "checkbox") return;
      evento.stopPropagation();
      mudou();
    });
    raiz.addEventListener("click", (evento) => {
      const tirar = evento.target.closest("[data-tirar]");
      if (tirar) {
        const caixa = caixas.get(tirar.dataset.tirar);
        if (caixa) caixa.checked = false;
        mudou();
        return;
      }
      if (evento.target.closest("[data-limpar-bairros]")) {
        for (const c of caixas.values()) c.checked = false;
        mudou();
      }
    });
    raiz.addEventListener("keydown", (evento) => { if (evento.key === "Escape") fechar(); });
    document.addEventListener("click", (evento) => {
      if (!painel.hidden && !ehCelular() && !raiz.contains(evento.target)) fechar(false);
    });
    const api = {
      valores: () => new Set(marcados()),
      definir(lista) {
        const quero = new Set(lista.map((c) => apelidos[c] || c));
        for (const [chave, caixa] of caixas) caixa.checked = quero.has(chave);
        mostrar();
      },
      contagem: () => mostrar(),
    };
    mostrar();
    return api;
  }
  // Bairros vindos do endereço: ?bairros=a,b (novo) ou ?bairro=Nome (links antigos).
  const bairrosDoEndereco = (parametros) => {
    const lista = (parametros.get("bairros") || "").split(",").map((b) => chaveDoTexto(b)).filter(Boolean);
    if (parametros.get("bairro")) lista.push(chaveDoTexto(parametros.get("bairro")));
    return lista;
  };

  const busca = document.querySelector("[data-busca]");
  if (busca) {
    const raizBairros = busca.querySelector("[data-bairros]");
    const contagens = raizBairros ? JSON.parse(raizBairros.dataset.contagens || "{}") : {};
    const finalidadeAtual = () => busca.querySelector("[name=finalidade]:checked")?.dataset.tipoValor || "venda";
    const seletor = raizBairros && seletorDeBairros(raizBairros, {
      contar: (lista) => Object.entries(contagens).reduce((soma, [chave, conta]) => soma + (!lista.size || lista.has(chave) ? conta[finalidadeAtual()] || 0 : 0), 0),
    });
    busca.addEventListener("change", (evento) => { if (evento.target.name === "finalidade") seletor?.contagem(); });
    const valores = busca.dataset.valores ? JSON.parse(busca.dataset.valores) : null;
    busca.addEventListener("change", (evento) => {
      if (evento.target.name !== "finalidade") return;
      busca.action = evento.target.value;
      // Valores de compra e de aluguel são bem diferentes: troca a lista do "Até".
      const tipoValor = evento.target.dataset.tipoValor;
      if (valores && busca.elements.valor && valores[tipoValor]) busca.elements.valor.innerHTML = valores[tipoValor];
    });
    busca.addEventListener("submit", () => {
      for (const campo of busca.querySelectorAll("[name=finalidade]")) campo.disabled = true;
      for (const campo of [busca.elements.tipo, busca.elements.bairros, busca.elements.valor]) if (campo && !campo.value) campo.disabled = true;
      setTimeout(() => {
        for (const campo of busca.querySelectorAll("[disabled]")) campo.disabled = false;
      });
    });
  }

  // Clique no WhatsApp de um imóvel: avisa o corretor responsável. O código do
  // navegador é anônimo e só serve para não avisar duas vezes a mesma pessoa.
  // A chave é a pública do projeto (a mesma do gerador): só registra o clique.
  const API = "https://nlbonjxmzmwsyuirxnzu.supabase.co/rest/v1/rpc/registrar_clique_whatsapp";
  const CHAVE_PUBLICA = "sb_publishable_oKbJ2oePBC6Lc916feMfSQ_qlsizS69";
  const visitante = () => {
    try {
      let codigo = localStorage.getItem("lfg-visitante");
      if (!codigo) {
        codigo = crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
        localStorage.setItem("lfg-visitante", codigo);
      }
      return codigo;
    } catch {
      return null;
    }
  };
  document.addEventListener("click", (evento) => {
    const link = evento.target.closest?.("[data-clique]");
    if (!link) return;
    try {
      fetch(API, {
        method: "POST",
        keepalive: true,
        headers: { "Content-Type": "application/json", apikey: CHAVE_PUBLICA },
        body: JSON.stringify({ p_referencia: link.dataset.clique, p_visitante: visitante() }),
      }).catch(() => {});
    } catch {
      // o WhatsApp abre do mesmo jeito
    }
  });

  // Fotos do imóvel: as setas só aparecem com JavaScript; no celular, é só deslizar.
  const galeria = document.querySelector("[data-galeria]");
  if (galeria && galeria.children.length > 1) {
    for (const seta of document.querySelectorAll("[data-seta]")) {
      seta.hidden = false;
      seta.addEventListener("click", () => {
        const foto = galeria.firstElementChild;
        galeria.scrollBy({ left: Number(seta.dataset.seta) * (foto.clientWidth + 8), behavior: "smooth" });
      });
    }
  }

  // Descrição longa começa recolhida; o botão abre e fecha.
  const descricao = document.querySelector("[data-descricao]");
  const lerMais = document.querySelector("[data-ler-mais]");
  if (descricao && lerMais) {
    lerMais.hidden = false;
    lerMais.addEventListener("click", () => {
      const aberta = descricao.classList.toggle("fechada") === false;
      lerMais.setAttribute("aria-expanded", String(aberta));
      lerMais.textContent = aberta ? "Mostrar menos" : "Ler a descrição completa";
    });
  }

  // Foto em tela cheia: abre por cima da página, inteira, com setas, teclado e deslizar.
  if (galeria && typeof HTMLDialogElement === "function") {
    const quadros = [...galeria.querySelectorAll(".foto-galeria")];
    const caixa = document.createElement("dialog");
    caixa.className = "tela-cheia";
    caixa.setAttribute("aria-label", "Fotos do imóvel em tela cheia");
    caixa.innerHTML = `
      <div class="tela-cheia-palco"><span class="tela-cheia-foto"></span></div>
      <p class="tela-cheia-contagem" aria-live="polite"></p>
      <button class="tela-cheia-fechar" type="button" aria-label="Fechar">✕</button>
      <button class="seta anterior" type="button" aria-label="Foto anterior">‹</button>
      <button class="seta proxima" type="button" aria-label="Próxima foto">›</button>`;
    document.body.append(caixa);
    const lugar = caixa.querySelector(".tela-cheia-foto");
    const contagem = caixa.querySelector(".tela-cheia-contagem");
    const [anterior, proxima] = caixa.querySelectorAll(".seta");
    let atual = 0;

    const mostrar = (n) => {
      atual = (n + quadros.length) % quadros.length;
      const original = quadros[atual];
      const foto = original.querySelector("img:not(.marca-dagua)");
      const marca = original.querySelector(".marca-dagua");
      lugar.replaceChildren();
      const grande = document.createElement("img");
      grande.src = foto.currentSrc || foto.src;
      grande.alt = foto.alt;
      lugar.append(grande);
      if (marca) lugar.append(marca.cloneNode());
      contagem.textContent = `${atual + 1} de ${quadros.length}`;
      // Deixa a próxima já carregada.
      const seguinte = quadros[(atual + 1) % quadros.length]?.querySelector("img:not(.marca-dagua)");
      if (seguinte) new Image().src = seguinte.currentSrc || seguinte.src;
    };
    const abrir = (n) => {
      mostrar(n);
      caixa.showModal();
      document.documentElement.classList.add("sem-rolagem");
    };
    caixa.addEventListener("close", () => {
      document.documentElement.classList.remove("sem-rolagem");
      quadros[atual]?.scrollIntoView({ block: "nearest", inline: "start" });
    });

    anterior.hidden = proxima.hidden = quadros.length < 2;
    anterior.addEventListener("click", () => mostrar(atual - 1));
    proxima.addEventListener("click", () => mostrar(atual + 1));
    caixa.querySelector(".tela-cheia-fechar").addEventListener("click", () => caixa.close());
    // Clique fora da foto fecha.
    caixa.addEventListener("click", (evento) => {
      if (evento.target === caixa || evento.target.classList.contains("tela-cheia-palco")) caixa.close();
    });
    caixa.addEventListener("keydown", (evento) => {
      if (evento.key === "ArrowLeft") mostrar(atual - 1);
      if (evento.key === "ArrowRight") mostrar(atual + 1);
    });
    let inicioX = null;
    caixa.addEventListener("touchstart", (evento) => { inicioX = evento.touches[0].clientX; }, { passive: true });
    caixa.addEventListener("touchend", (evento) => {
      if (inicioX === null) return;
      const distancia = evento.changedTouches[0].clientX - inicioX;
      inicioX = null;
      if (Math.abs(distancia) > 40) mostrar(atual + (distancia < 0 ? 1 : -1));
    });

    quadros.forEach((quadro, n) => {
      quadro.tabIndex = 0;
      quadro.setAttribute("role", "button");
      quadro.setAttribute("aria-label", `Ampliar foto ${n + 1} de ${quadros.length}`);
      quadro.addEventListener("click", () => abrir(n));
      quadro.addEventListener("keydown", (evento) => {
        if (evento.key === "Enter" || evento.key === " ") {
          evento.preventDefault();
          abrir(n);
        }
      });
    });
    const botaoAmpliar = document.querySelector("[data-ampliar]");
    if (botaoAmpliar && quadros.length) {
      botaoAmpliar.hidden = false;
      // Abre na foto que está à vista na galeria.
      botaoAmpliar.addEventListener("click", () => {
        const largura = quadros[0].clientWidth + 8;
        abrir(Math.round(galeria.scrollLeft / largura));
      });
    }
  }

  // Equipe em carrossel: 4 por vez (2 no celular), anda 2 a cada 5 s, em loop.
  // O loop usa três cópias da fileira: quando passa do meio, volta uma volta inteira
  // sem animação, e o salto não aparece.
  for (const carrossel of document.querySelectorAll("[data-carrossel]")) {
    const janela = carrossel.querySelector(".carrossel-janela");
    const trilho = carrossel.querySelector(".carrossel-trilho");
    const originais = [...trilho.children];
    const total = originais.length;
    const PASSO = 2;
    const INTERVALO_MS = 5000;
    const celular = window.matchMedia("(max-width: 640px)");
    const semAnimacao = window.matchMedia("(prefers-reduced-motion: reduce)");
    const copiar = () => originais.map((item) => {
      const copia = item.cloneNode(true);
      copia.setAttribute("aria-hidden", "true");
      copia.classList.add("copia");
      return copia;
    });
    trilho.prepend(...copiar());
    trilho.append(...copiar());
    carrossel.classList.add("ativo");
    for (const seta of carrossel.querySelectorAll("[data-carrossel-seta]")) seta.hidden = false;

    let posicao = total;
    let relogio = null;
    let parado = false;

    const deslocamento = () => {
      const primeiro = trilho.children[0];
      const vao = parseFloat(getComputedStyle(trilho).columnGap) || 0;
      return primeiro.getBoundingClientRect().width + vao;
    };
    const mostrar = (animar) => {
      trilho.style.transition = animar && !semAnimacao.matches ? "" : "none";
      trilho.style.transform = `translateX(${-posicao * deslocamento()}px)`;
    };
    const acertarVolta = () => {
      if (posicao >= total * 2) posicao -= total;
      else if (posicao < total) posicao += total;
      else return;
      mostrar(false);
    };
    const andar = (sentido) => {
      acertarVolta();
      // Força o navegador a aplicar a posição sem animação antes de animar de novo.
      void trilho.offsetWidth;
      posicao += sentido * PASSO;
      mostrar(true);
    };
    trilho.addEventListener("transitionend", acertarVolta);

    const parar = () => {
      clearInterval(relogio);
      relogio = null;
    };
    const tocar = () => {
      parar();
      if (!parado && !document.hidden && !semAnimacao.matches) relogio = setInterval(() => andar(1), INTERVALO_MS);
    };

    for (const seta of carrossel.querySelectorAll("[data-carrossel-seta]")) {
      seta.addEventListener("click", () => {
        andar(Number(seta.dataset.carrosselSeta));
        tocar();
      });
    }
    // Mouse em cima ou teclado nas setas: pausa.
    carrossel.addEventListener("mouseenter", () => { parado = true; parar(); });
    carrossel.addEventListener("mouseleave", () => { parado = false; tocar(); });
    carrossel.addEventListener("focusin", () => { parado = true; parar(); });
    carrossel.addEventListener("focusout", (evento) => {
      if (!carrossel.contains(evento.relatedTarget)) { parado = false; tocar(); }
    });
    document.addEventListener("visibilitychange", tocar);

    // Arrastar com o dedo: a fileira acompanha e, ao soltar, anda 2 para o lado.
    let inicioX = null;
    let arrasto = 0;
    janela.addEventListener("touchstart", (evento) => {
      acertarVolta();
      inicioX = evento.touches[0].clientX;
      arrasto = 0;
      parar();
      trilho.style.transition = "none";
    }, { passive: true });
    janela.addEventListener("touchmove", (evento) => {
      if (inicioX === null) return;
      arrasto = evento.touches[0].clientX - inicioX;
      trilho.style.transform = `translateX(${-posicao * deslocamento() + arrasto}px)`;
    }, { passive: true });
    janela.addEventListener("touchend", () => {
      if (inicioX === null) return;
      inicioX = null;
      if (Math.abs(arrasto) > 40) {
        posicao += arrasto < 0 ? PASSO : -PASSO;
        mostrar(true);
      } else {
        mostrar(true);
      }
      tocar();
    });

    const reposicionar = () => mostrar(false);
    window.addEventListener("resize", reposicionar);
    celular.addEventListener?.("change", reposicionar);
    mostrar(false);
    tocar();
  }

  // Banners da página inicial: sem JavaScript é uma faixa que desliza de lado.
  // Com ele, passa sozinho a cada 6 s (para com o mouse em cima, com o teclado
  // nos controles e quando a pessoa prefere menos animação) e ganha setas e pontos.
  const banners = document.querySelector("[data-banners]");
  if (banners) {
    const trilho = banners.querySelector(".banners-trilho");
    const slides = [...trilho.children];
    const pontos = [...banners.querySelectorAll("[data-banner-ponto]")];
    const semAnimacao = window.matchMedia("(prefers-reduced-motion: reduce)");
    let atual = 0;
    let relogio = null;
    let parado = false;
    const ir = (n, suave = true) => {
      atual = (n + slides.length) % slides.length;
      trilho.scrollTo({ left: slides[atual].offsetLeft, behavior: suave && !semAnimacao.matches ? "smooth" : "auto" });
    };
    const marcar = () => {
      atual = Math.round(trilho.scrollLeft / (trilho.clientWidth || 1));
      pontos.forEach((ponto, n) => ponto.setAttribute("aria-current", n === atual ? "true" : "false"));
    };
    const parar = () => { clearInterval(relogio); relogio = null; };
    const tocar = () => {
      parar();
      if (slides.length > 1 && !parado && !document.hidden && !semAnimacao.matches) relogio = setInterval(() => ir(atual + 1), 6000);
    };
    if (slides.length > 1) {
      for (const seta of banners.querySelectorAll("[data-banner-seta]")) {
        seta.hidden = false;
        seta.addEventListener("click", () => { ir(atual + Number(seta.dataset.bannerSeta)); tocar(); });
      }
      banners.querySelector(".banners-pontos").hidden = false;
      pontos.forEach((ponto, n) => ponto.addEventListener("click", () => { ir(n); tocar(); }));
      let espera = null;
      trilho.addEventListener("scroll", () => { clearTimeout(espera); espera = setTimeout(marcar, 80); }, { passive: true });
      trilho.addEventListener("keydown", (evento) => {
        if (evento.key === "ArrowLeft") { evento.preventDefault(); ir(atual - 1); }
        if (evento.key === "ArrowRight") { evento.preventDefault(); ir(atual + 1); }
      });
      banners.addEventListener("mouseenter", () => { parado = true; parar(); });
      banners.addEventListener("mouseleave", () => { parado = false; tocar(); });
      banners.addEventListener("focusin", () => { parado = true; parar(); });
      banners.addEventListener("focusout", (evento) => { if (!banners.contains(evento.relatedTarget)) { parado = false; tocar(); } });
      trilho.addEventListener("touchstart", parar, { passive: true });
      trilho.addEventListener("touchend", () => setTimeout(tocar, 4000), { passive: true });
      document.addEventListener("visibilitychange", tocar);
      window.addEventListener("resize", () => ir(atual, false));
      marcar();
      tocar();
    }
  }

  // Coração dos cards: favoritos guardados só neste aparelho (o site não tem login).
  const coracoes = [...document.querySelectorAll("[data-favorito]")];
  if (coracoes.length) {
    const CHAVE = "lfg-favoritos";
    const ler = () => {
      try { return new Set(JSON.parse(localStorage.getItem(CHAVE) || "[]")); } catch { return new Set(); }
    };
    const marcar = (botao, ligado) => {
      const nome = botao.getAttribute("aria-label").replace(/^(Favoritar|Tirar dos favoritos) o /, "");
      botao.setAttribute("aria-pressed", String(ligado));
      botao.setAttribute("aria-label", `${ligado ? "Tirar dos favoritos" : "Favoritar"} o ${nome}`);
    };
    const favoritos = ler();
    for (const botao of coracoes) {
      marcar(botao, favoritos.has(botao.dataset.favorito));
      botao.addEventListener("click", (evento) => {
        evento.preventDefault();
        const atuais = ler();
        const ligado = !atuais.has(botao.dataset.favorito);
        if (ligado) atuais.add(botao.dataset.favorito); else atuais.delete(botao.dataset.favorito);
        try { localStorage.setItem(CHAVE, JSON.stringify([...atuais])); } catch { /* navegação privada: vale só nesta visita */ }
        // O mesmo empreendimento pode aparecer mais de uma vez na página.
        for (const outro of coracoes) if (outro.dataset.favorito === botao.dataset.favorito) marcar(outro, ligado);
      });
    }
  }

  // Lista de empreendimentos: filtros por tipo, bairro e status.
  const listaEmp = document.querySelector("[data-lista-emp]");
  if (listaEmp) {
    const filtrosEmp = listaEmp.querySelector("[data-filtros-emp]");
    const cartoesEmp = [...listaEmp.querySelectorAll("[data-grade] > [data-status]")];
    const contagemEmp = listaEmp.querySelector("[data-contagem]");
    const vazioEmp = listaEmp.querySelector("[data-vazio]");
    const nomes = ["tipo", "bairro", "status"];
    const parametrosEmp = new URLSearchParams(location.search);
    for (const nome of nomes) {
      const valor = parametrosEmp.get(nome);
      if (valor && filtrosEmp.elements[nome]) filtrosEmp.elements[nome].value = valor;
    }
    const aplicarEmp = () => {
      let achados = 0;
      for (const cartao of cartoesEmp) {
        const passa = nomes.every((nome) => !filtrosEmp.elements[nome].value || cartao.dataset[nome] === filtrosEmp.elements[nome].value);
        cartao.hidden = !passa;
        if (passa) achados += 1;
      }
      contagemEmp.textContent = `${achados} ${achados === 1 ? "empreendimento" : "empreendimentos"}`;
      vazioEmp.hidden = achados > 0;
    };
    filtrosEmp.addEventListener("input", () => {
      aplicarEmp();
      const novos = new URLSearchParams();
      for (const nome of nomes) if (filtrosEmp.elements[nome].value) novos.set(nome, filtrosEmp.elements[nome].value);
      history.replaceState(null, "", novos.toString() ? `?${novos}` : location.pathname);
    });
    filtrosEmp.addEventListener("submit", (evento) => evento.preventDefault());
    aplicarEmp();
  }

  // Formulário "Quero receber mais informações": vira lead no sistema e segue
  // a distribuição normal. O campo "empresa" é invisível: só robôs preenchem.
  const pedido = document.querySelector("[data-pedido]");
  if (pedido) {
    const situacao = pedido.querySelector("[data-pedido-status]");
    const enviarPedido = pedido.querySelector("button[type=submit]");
    pedido.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      const campos = pedido.elements;
      const nome = campos.nome.value.trim();
      const telefone = campos.telefone.value.replace(/\D/g, "");
      situacao.className = "pedido-status";
      if (nome.length < 2) { situacao.textContent = "Informe seu nome."; situacao.classList.add("erro"); campos.nome.focus(); return; }
      if (telefone.length < 10 || telefone.length > 13) { situacao.textContent = "Informe o WhatsApp com DDD, por exemplo (67) 99999-0000."; situacao.classList.add("erro"); campos.telefone.focus(); return; }
      if (campos.empresa.value) { situacao.textContent = "Recebemos seu pedido."; return; }
      enviarPedido.disabled = true;
      situacao.textContent = "Enviando…";
      try {
        const resposta = await fetch("https://nlbonjxmzmwsyuirxnzu.supabase.co/rest/v1/rpc/pedir_informacoes_site", {
          method: "POST",
          headers: { "Content-Type": "application/json", apikey: CHAVE_PUBLICA },
          body: JSON.stringify({
            p_empreendimento: pedido.dataset.pedido, p_nome: nome, p_telefone: telefone,
            p_email: campos.email.value.trim() || null, p_mensagem: campos.mensagem.value.trim() || null, p_visitante: visitante(),
          }),
        });
        const corpo = await resposta.json().catch(() => ({}));
        if (!resposta.ok) throw new Error(corpo.message || "Não foi possível enviar agora.");
        pedido.reset();
        document.dispatchEvent(new Event("lfg:pedido")); // o Pixel conta o lead
        situacao.textContent = "Pronto! Recebemos seu pedido. Um corretor vai falar com você pelo WhatsApp.";
        situacao.classList.add("ok");
      } catch (erro) {
        situacao.textContent = /WhatsApp/.test(erro.message) ? erro.message : `${erro.message} Se preferir, fale com a gente pelo WhatsApp.`;
        situacao.classList.add("erro");
      } finally {
        enviarPedido.disabled = false;
      }
    });
  }

  const lista = document.querySelector("[data-lista]");
  if (!lista) return;
  const filtros = lista.querySelector("[data-filtros]");
  const cartoes = [...lista.querySelectorAll("[data-grade] .cartao")];
  const contagem = lista.querySelector("[data-contagem]");
  const vazio = lista.querySelector("[data-vazio]");
  const mais = lista.querySelector("[data-mais]");
  const grade = lista.querySelector("[data-grade]");
  const ordenar = lista.querySelector("[data-ordenar]");
  const abrirFiltros = lista.querySelector("[data-abrir-filtros]");
  const quantosFiltros = lista.querySelector("[data-quantos-filtros]");
  let limite = POR_PAGINA;

  // Ordem: mais recentes (a do banco), menor ou maior valor. "Consulte" vai para o fim.
  function reordenar() {
    const modo = ordenar?.value || "recentes";
    const valor = (c) => Number(c.dataset.valor) || (modo === "maior" ? -1 : Infinity);
    const ordem = [...cartoes].sort((a, b) =>
      modo === "menor" ? valor(a) - valor(b) : modo === "maior" ? valor(b) - valor(a) : Number(a.dataset.ordem) - Number(b.dataset.ordem));
    grade.append(...ordem);
    cartoes.splice(0, cartoes.length, ...ordem);
  }

  // No celular os filtros ficam recolhidos atrás de um botão, para os imóveis aparecerem logo.
  if (abrirFiltros) {
    abrirFiltros.hidden = false;
    abrirFiltros.addEventListener("click", () => {
      const aberto = filtros.classList.toggle("aberto");
      abrirFiltros.setAttribute("aria-expanded", String(aberto));
    });
  }
  const marcarFiltros = () => {
    if (!quantosFiltros) return;
    const n = ["tipo", "bairros", "valor", "quartos"].filter((nome) => filtros.elements[nome]?.value).length;
    quantosFiltros.textContent = n ? ` (${n})` : "";
  };

  const parametros = new URLSearchParams(location.search);
  for (const nome of ["tipo", "valor", "quartos"]) {
    const valor = parametros.get(nome);
    if (valor && filtros.elements[nome]) filtros.elements[nome].value = valor;
  }
  // Passa nos filtros, menos o de bairro (usado também para contar no "Aplicar").
  const passaSemBairro = (cartao) => {
    const tipo = filtros.elements.tipo.value;
    const valor = Number(filtros.elements.valor.value.replace(/\D/g, "")) || 0;
    const quartos = Number(filtros.elements.quartos.value) || 0;
    return (!tipo || cartao.dataset.tipo === tipo) &&
      (!valor || (Number(cartao.dataset.valor) > 0 && Number(cartao.dataset.valor) <= valor)) &&
      (!quartos || Number(cartao.dataset.quartos) >= quartos);
  };
  const raizBairros = filtros.querySelector("[data-bairros]");
  const seletor = raizBairros && seletorDeBairros(raizBairros, {
    contar: (lista) => cartoes.filter((c) => passaSemBairro(c) && (!lista.size || lista.has(c.dataset.bairro))).length,
    aoMudar: () => filtros.dispatchEvent(new Event("input")),
  });
  seletor?.definir(bairrosDoEndereco(parametros));
  if (ordenar && parametros.get("ordem")) ordenar.value = parametros.get("ordem");

  function aplicar() {
    const bairros = seletor ? seletor.valores() : new Set();
    let achados = 0;
    for (const cartao of cartoes) {
      const passa = passaSemBairro(cartao) && (!bairros.size || bairros.has(cartao.dataset.bairro));
      if (passa) achados += 1;
      cartao.hidden = !passa || achados > limite;
    }
    contagem.textContent = `${achados} ${achados === 1 ? "imóvel" : "imóveis"}`;
    vazio.hidden = achados > 0;
    mais.hidden = achados <= limite;
  }

  // Filtro na barra de endereço: dá para compartilhar a busca.
  function guardarNoEndereco() {
    const novos = new URLSearchParams();
    for (const nome of ["tipo", "valor", "quartos"]) {
      if (filtros.elements[nome].value) novos.set(nome, filtros.elements[nome].value);
    }
    if (ordenar && ordenar.value !== "recentes") novos.set("ordem", ordenar.value);
    // Bairros com vírgula à vista (?bairros=jardim-dos-estados,royal-park): link fácil de mandar.
    const bairros = filtros.elements.bairros?.value;
    const texto = [bairros ? `bairros=${bairros}` : "", novos.toString()].filter(Boolean).join("&");
    history.replaceState(null, "", texto ? `?${texto}` : location.pathname);
  }

  filtros.addEventListener("input", () => {
    seletor?.contagem();
    limite = POR_PAGINA;
    aplicar();
    marcarFiltros();
    guardarNoEndereco();
  });
  ordenar?.addEventListener("change", () => {
    limite = POR_PAGINA;
    reordenar();
    aplicar();
    guardarNoEndereco();
  });
  filtros.addEventListener("submit", (evento) => evento.preventDefault());
  mais.addEventListener("click", () => {
    limite += POR_PAGINA;
    aplicar();
  });
  reordenar();
  aplicar();
  marcarFiltros();
})();

// Tema sazonal (ex.: Natal), ligado no painel. Só carrega depois que a página
// abriu por completo e o navegador está livre, para não atrasar o conteúdo.
(() => {
  const raiz = document.documentElement;
  const tema = raiz.dataset.tema;
  if (!tema || !/^[a-z]+$/.test(tema)) return;
  const ate = raiz.dataset.temaAte;
  const agora = new Date();
  const hoje = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, "0")}-${String(agora.getDate()).padStart(2, "0")}`;
  if (ate && hoje > ate) return;
  const versao = new URL(document.currentScript?.src || location.href).searchParams.get("v") || "";
  const carregar = () => {
    const estilo = document.createElement("link");
    estilo.rel = "stylesheet";
    estilo.href = `/tema-${tema}.css?v=${versao}`;
    estilo.onload = () => {
      const script = document.createElement("script");
      script.src = `/tema-${tema}.js?v=${versao}`;
      document.body.appendChild(script);
    };
    document.head.appendChild(estilo);
  };
  const quandoLivre = () => ("requestIdleCallback" in window ? requestIdleCallback(carregar, { timeout: 2000 }) : setTimeout(carregar, 300));
  if (document.readyState === "complete") quandoLivre();
  else addEventListener("load", quandoLivre, { once: true });
})();

// Compartilhar o imóvel: janela com WhatsApp, Instagram, Facebook e outras redes.
// Os dados vêm prontos do gerador ([data-partilha]). Para o Instagram, que não
// aceita link direto, monta aqui mesmo uma imagem no formato do Stories.
(() => {
  const fonte = document.querySelector("[data-partilha]");
  const botoes = [...document.querySelectorAll("[data-partilhar]")];
  if (!fonte || !botoes.length || typeof HTMLDialogElement !== "function") return;
  const imovel = JSON.parse(fonte.textContent);
  const link = imovel.link || location.origin + location.pathname;
  const resumo = [imovel.precos.map(([rotulo, valor]) => `${rotulo}: ${valor}`).join(" · "), imovel.itens.join(" · ")].filter(Boolean);
  const texto = (negrito) => [negrito ? `*${imovel.titulo}*` : imovel.titulo, ...resumo].join("\n");
  const comLink = (negrito) => `${texto(negrito)}\n\nVeja as fotos e os detalhes: ${link}`;
  const q = encodeURIComponent;

  const traco = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const cheio = (d) => `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${d}"/></svg>`;
  const REDES = [
    ["WhatsApp", "#1fa855", `https://wa.me/?text=${q(comLink(true))}`, cheio("M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7a2.8 2.8 0 0 0 1.8-1.3 2.3 2.3 0 0 0 .2-1.3c-.1-.1-.2-.2-.5-.3Z")],
    ["Instagram", "#e1306c", null, traco('<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.3" cy="6.7" r=".6" fill="currentColor"/>')],
    ["Facebook", "#1877f2", `https://www.facebook.com/sharer/sharer.php?u=${q(link)}`, cheio("M13.5 21v-7.5h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.5-1.5h1.6V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.2H7.8v3h2.6V21z")],
    ["Telegram", "#1c93d1", `https://t.me/share/url?url=${q(link)}&text=${q(texto(false))}`, cheio("M21.4 4.1 2.9 11.3c-.9.3-.9 1.5 0 1.8l4.5 1.5 1.8 5.5c.2.7 1.1.9 1.6.4l2.5-2.4 4.6 3.4c.6.4 1.4.1 1.6-.6l3.2-15.4c.2-.9-.6-1.7-1.3-1.4ZM9.6 14.9l-.4 3.2-1.2-3.9 9.6-6.3z")],
    ["X", "#14171a", `https://x.com/intent/post?text=${q(imovel.titulo)}&url=${q(link)}`, cheio("M17.6 3.5h3l-6.6 7.6 7.8 9.4h-6.1l-4.8-5.8-5.5 5.8h-3l7.1-8.1L2 3.5h6.2l4.3 5.3zm-1.1 15.2h1.7L7.4 5.2H5.6z")],
    ["E-mail", "#47606f", `mailto:?subject=${q(imovel.titulo)}&body=${q(comLink(false))}`, traco('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>')],
  ];

  let caixa = null;
  let arquivo = null; // a imagem do Stories, montada uma vez só
  let montagem = null;
  const prepararImagem = () => (montagem ??= montarImagem().catch((erro) => {
    montagem = null;
    throw erro;
  }));
  const $ = (seletor) => caixa.querySelector(seletor);

  async function copiar(valor) {
    try {
      await navigator.clipboard.writeText(valor);
      return true;
    } catch {
      const campo = $("[data-link]");
      campo.focus();
      campo.select();
      try { return document.execCommand("copy"); } catch { return false; }
    }
  }
  let relogio = null;
  function avisar(mensagem) {
    const aviso = $("[data-aviso]");
    aviso.textContent = mensagem;
    clearTimeout(relogio);
    relogio = setTimeout(() => (aviso.textContent = ""), 6000);
  }

  function montar() {
    caixa = document.createElement("dialog");
    caixa.className = "partilha";
    caixa.setAttribute("aria-labelledby", "partilha-titulo");
    caixa.innerHTML = `
      <div class="partilha-cabeca">
        <button class="partilha-voltar" type="button" data-voltar aria-label="Voltar às opções" hidden>${traco('<path d="m15 5-7 7 7 7"/>')}</button>
        <h2 id="partilha-titulo">Compartilhar imóvel</h2>
        <button class="partilha-fechar" type="button" data-fechar aria-label="Fechar">${traco('<path d="M6 6l12 12M18 6 6 18"/>')}</button>
      </div>
      <div data-passo="redes">
        <div class="partilha-imovel"><img alt="" data-foto><span><b data-nome></b><small data-preco></small></span></div>
        <div class="partilha-redes" data-redes></div>
        <label class="partilha-link"><span>Link do imóvel</span><span><input type="text" readonly data-link><button class="botao" type="button" data-copiar>Copiar</button></span></label>
      </div>
      <div data-passo="instagram" hidden>
        <div class="partilha-insta">
          <div class="partilha-story" data-story><span>Montando a imagem…</span></div>
          <div>
            <ol class="partilha-passos" data-como></ol>
            <button class="botao largo" type="button" data-imagem disabled>Preparando…</button>
            <button class="botao largo secundario" type="button" data-copiar>Copiar o link</button>
          </div>
        </div>
      </div>
      <p class="partilha-aviso" role="status" data-aviso></p>`;
    document.body.append(caixa);

    $("[data-nome]").textContent = imovel.titulo;
    $("[data-preco]").textContent = imovel.precos.map(([, valor]) => valor).join(" · ");
    if (imovel.foto) $("[data-foto]").src = imovel.foto;
    else $("[data-foto]").remove();
    $("[data-link]").value = link;
    $("[data-link]").addEventListener("focus", (evento) => evento.target.select());

    const lista = $("[data-redes]");
    for (const [nome, cor, destino, desenho] of REDES) {
      const item = document.createElement(destino ? "a" : "button");
      item.className = "partilha-rede";
      item.innerHTML = `<span style="background:${cor}">${desenho}</span>${nome}`;
      if (destino) {
        item.href = destino;
        if (!destino.startsWith("mailto:")) Object.assign(item, { target: "_blank", rel: "noopener" });
      } else {
        item.type = "button";
        item.addEventListener("click", abrirInstagram);
      }
      lista.append(item);
    }
    // No celular, a lista de aplicativos da própria pessoa (Messenger, SMS...).
    if (navigator.share) {
      const mais = document.createElement("button");
      mais.type = "button";
      mais.className = "partilha-rede";
      mais.innerHTML = `<span style="background:var(--marinho)">${traco('<circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>')}</span>Mais`;
      mais.addEventListener("click", () => navigator.share({ title: imovel.titulo, text: texto(false), url: link }).catch(() => {}));
      lista.append(mais);
    }

    for (const botao of caixa.querySelectorAll("[data-copiar]")) {
      const original = botao.textContent;
      botao.addEventListener("click", async () => {
        const deu = await copiar(link);
        botao.textContent = deu ? "Copiado" : original;
        if (!deu) avisar("Não deu para copiar sozinho. Selecione o link e copie.");
        setTimeout(() => (botao.textContent = original), 2000);
      });
    }
    $("[data-imagem]").addEventListener("click", usarImagem);
    $("[data-voltar]").addEventListener("click", () => passo("redes"));
    $("[data-fechar]").addEventListener("click", () => caixa.close());
    caixa.addEventListener("click", (evento) => evento.target === caixa && caixa.close());
    caixa.addEventListener("close", () => document.documentElement.classList.remove("sem-rolagem"));
  }

  function passo(nome) {
    for (const parte of caixa.querySelectorAll("[data-passo]")) parte.hidden = parte.dataset.passo !== nome;
    $("[data-voltar]").hidden = nome === "redes";
    $("#partilha-titulo").textContent = nome === "redes" ? "Compartilhar imóvel" : "Instagram";
    $("[data-aviso]").textContent = "";
  }

  // --- Instagram --------------------------------------------------------------
  const podeEnviarArquivo = () => {
    try { return !!arquivo && matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [arquivo] }) === true; } catch { return false; }
  };
  async function abrirInstagram() {
    passo("instagram");
    const copiado = await copiar(link);
    const como = $("[data-como]");
    const botao = $("[data-imagem]");
    botao.hidden = $("[data-story]").hidden = false;
    const explicar = (passos) => como.replaceChildren(...passos.map((t) => Object.assign(document.createElement("li"), { textContent: t })));
    const doLink = copiado ? "O link já está copiado: no Stories, toque em Figurinhas, escolha Link e cole." : "Copie o link abaixo. No Stories, toque em Figurinhas, escolha Link e cole.";
    const direct = "Para mandar por Direct, é só colar o link na conversa.";
    explicar(["Aguarde a imagem ficar pronta.", doLink, direct]);
    try {
      if (!arquivo) {
        arquivo = await prepararImagem();
        const previa = new Image();
        previa.alt = "Imagem do imóvel para o Stories";
        previa.src = URL.createObjectURL(arquivo);
        $("[data-story]").replaceChildren(previa);
      }
      const envia = podeEnviarArquivo();
      explicar([envia ? "Toque em Enviar imagem e escolha o Instagram." : "Baixe a imagem e publique no Instagram.", doLink, direct]);
      botao.textContent = envia ? "Enviar imagem" : "Baixar imagem";
      botao.disabled = false;
    } catch {
      botao.hidden = $("[data-story]").hidden = true;
      explicar([copiado ? "O link do imóvel já está copiado." : "Copie o link do imóvel abaixo.", "Abra o Instagram e cole o link no Direct ou na figurinha Link do Stories."]);
    }
  }
  async function usarImagem() {
    if (podeEnviarArquivo()) {
      try {
        await navigator.share({ files: [arquivo] });
        return;
      } catch (erro) {
        if (erro.name === "AbortError") return; // a pessoa desistiu
      }
    }
    const baixar = document.createElement("a");
    baixar.href = URL.createObjectURL(arquivo);
    baixar.download = arquivo.name;
    baixar.click();
    setTimeout(() => URL.revokeObjectURL(baixar.href), 60000);
    avisar("Imagem baixada.");
  }

  // "reload": a cópia que a galeria deixou no navegador não serve para desenhar (CORS).
  const buscarImagem = async (endereco) => {
    const resposta = await fetch(endereco, { cache: "reload", signal: AbortSignal.timeout?.(15000) });
    if (!resposta.ok) throw new Error("foto");
    return createImageBitmap(await resposta.blob());
  };
  async function montarImagem() {
    const L = 1080, A = 1920, MARGEM = 72, FIM = 1540; // abaixo disso ficam os botões do Instagram
    const estilo = getComputedStyle(document.documentElement);
    const cor = (nome, padrao) => estilo.getPropertyValue(nome).trim() || padrao;
    const titulo = cor("--fonte-titulo", "sans-serif"), corrido = cor("--fonte-texto", "sans-serif");
    const fundo = cor("--marinho-fundo", "#001b2b"), destaque = cor("--limao", "#94bf0b"), tinta = cor("--limao-tinta", "#1c2600");
    const [foto, logo] = await Promise.all([
      buscarImagem(imovel.foto),
      imovel.logo ? buscarImagem(imovel.logo).catch(() => null) : null,
      ...[`800 56px ${titulo}`, `800 30px ${corrido}`, `600 36px ${corrido}`].map((f) => document.fonts.load(f).catch(() => {})),
    ]);
    const tela = document.createElement("canvas");
    tela.width = L;
    tela.height = A;
    const t = tela.getContext("2d");
    t.textBaseline = "alphabetic";

    // Quebra o título em até 3 linhas.
    t.font = `800 56px ${titulo}`;
    const linhas = [];
    for (const palavra of imovel.titulo.split(" ")) {
      const tentativa = linhas.length ? `${linhas[linhas.length - 1]} ${palavra}` : palavra;
      if (linhas.length && t.measureText(tentativa).width <= L - MARGEM * 2) linhas[linhas.length - 1] = tentativa;
      else linhas.push(palavra);
    }
    if (linhas.length > 3) {
      linhas.length = 3;
      linhas[2] += "…";
    }
    const itens = imovel.itens.join("  ·  ");
    const alturaTexto = 64 + 30 + linhas.length * 70 + 66 + imovel.precos.length * 96 + (itens ? 66 : 0) + 70;
    const inicio = FIM - alturaTexto;

    t.fillStyle = fundo;
    t.fillRect(0, 0, L, A);
    const alturaFoto = inicio + 34;
    const escala = Math.max(L / foto.width, alturaFoto / foto.height);
    const lf = L / escala, af = alturaFoto / escala;
    t.drawImage(foto, (foto.width - lf) / 2, (foto.height - af) / 2, lf, af, 0, 0, L, alturaFoto);
    const sombra = (y0, y1, a, b) => {
      const g = t.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, a);
      g.addColorStop(1, b);
      t.fillStyle = g;
      t.fillRect(0, Math.min(y0, y1), L, Math.abs(y1 - y0));
    };
    sombra(0, 480, "rgba(0, 18, 30, 0.72)", "rgba(0, 18, 30, 0)");
    sombra(alturaFoto - 260, alturaFoto, /^#[0-9a-f]{6}$/i.test(fundo) ? `${fundo}00` : "rgba(0, 18, 30, 0)", fundo);
    if (logo) t.drawImage(logo, MARGEM, 258, 300, (300 * logo.height) / logo.width);

    let y = inicio;
    t.font = `800 30px ${corrido}`;
    const selo = imovel.operacao.toUpperCase();
    const larguraSelo = t.measureText(selo).width + 56;
    t.fillStyle = destaque;
    t.beginPath();
    if (t.roundRect) t.roundRect(MARGEM, y, larguraSelo, 64, 32);
    else t.rect(MARGEM, y, larguraSelo, 64);
    t.fill();
    t.fillStyle = tinta;
    t.fillText(selo, MARGEM + 28, y + 43);
    y += 64 + 30;

    t.fillStyle = "#ffffff";
    t.font = `800 56px ${titulo}`;
    for (const linha of linhas) t.fillText(linha, MARGEM, (y += 70) - 14, L - MARGEM * 2);
    t.font = `600 36px ${corrido}`;
    t.fillStyle = "rgba(255, 255, 255, 0.82)";
    t.fillText(imovel.local, MARGEM, (y += 66) - 12, L - MARGEM * 2);
    for (const [rotulo, valor] of imovel.precos) {
      y += 96;
      t.fillStyle = destaque;
      t.font = `800 58px ${titulo}`;
      const frase = imovel.precos.length > 1 ? `${rotulo} ${valor}` : valor;
      t.fillText(frase, MARGEM, y - 12, L - MARGEM * 2);
    }
    if (itens) {
      t.fillStyle = "#ffffff";
      t.font = `600 36px ${corrido}`;
      t.fillText(itens, MARGEM, (y += 66) - 8, L - MARGEM * 2);
    }
    t.fillStyle = "rgba(255, 255, 255, 0.7)";
    t.font = `600 30px ${corrido}`;
    t.fillText(`${new URL(link).hostname}  ·  Ref. ${imovel.referencia}`, MARGEM, (y += 70) - 8, L - MARGEM * 2);

    const blob = await new Promise((pronto) => tela.toBlob(pronto, "image/jpeg", 0.9));
    if (!blob) throw new Error("imagem");
    return new File([blob], `${imovel.arquivo}.jpg`, { type: "image/jpeg" });
  }

  for (const botao of botoes) {
    botao.hidden = false;
    botao.addEventListener("click", () => {
      if (!caixa) montar();
      passo("redes");
      caixa.showModal();
      document.documentElement.classList.add("sem-rolagem");
      prepararImagem().catch(() => {}); // já adianta a imagem do Instagram
    });
  }
})();

// Pixel da Meta (anúncios do Facebook e do Instagram). Só liga no endereço oficial
// do site e depois que a pessoa aceita os cookies; a escolha fica no navegador.
(() => {
  const raiz = document.documentElement;
  const id = raiz.dataset.pixel;
  if (!/^\d{10,20}$/.test(id || "") || location.hostname !== raiz.dataset.pixelEm) return;

  const CHAVE = "lfg-cookies";
  const ler = () => { try { return localStorage.getItem(CHAVE); } catch { return null; } };
  const guardar = (valor) => { try { localStorage.setItem(CHAVE, valor); } catch { /* pergunta de novo na próxima página */ } };
  const bloco = document.querySelector("[data-medir]");
  const conteudo = bloco ? JSON.parse(bloco.textContent) : null;
  let ligado = false;
  const medir = (evento, dados) => ligado && window.fbq("track", evento, dados || {});

  function ligar() {
    if (ligado) return;
    ligado = true;
    if (window.fbq) return window.fbq("consent", "grant");
    const fbq = (window.fbq = window._fbq = (...dados) => (fbq.callMethod ? fbq.callMethod(...dados) : fbq.queue.push(dados)));
    Object.assign(fbq, { push: fbq, loaded: true, version: "2.0", queue: [] });
    const script = document.createElement("script");
    script.async = true;
    script.src = "https://connect.facebook.net/en_US/fbevents.js";
    document.head.append(script);
    fbq("set", "autoConfig", false, id); // envia só os eventos daqui, sem ler botões nem formulários
    fbq("init", id);
    medir("PageView");
    if (conteudo) medir("ViewContent", conteudo);
    // Lista aberta já com filtros: é uma busca.
    const filtros = [...new URLSearchParams(location.search)].filter(([nome, valor]) => valor && !/^(utm_|fbclid|gclid)/.test(nome));
    const lista = /^\/(comprar|alugar)\/$/.exec(location.pathname);
    if (lista && filtros.length) medir("Search", { search_string: filtros.map(([nome, valor]) => `${nome}: ${valor}`).join(", "), content_category: lista[1] });
  }
  function desligar() {
    ligado = false;
    window.fbq?.("consent", "revoke");
    const raizDoSite = location.hostname.replace(/^www\./, "");
    for (const nome of ["_fbp", "_fbc"]) {
      for (const dominio of ["", `; domain=.${raizDoSite}`]) document.cookie = `${nome}=; path=/; max-age=0${dominio}`;
    }
  }

  // Chamou no WhatsApp ou ligou: conta uma vez por página. O wa.me sem número é o de compartilhar.
  let contou = false;
  document.addEventListener("click", (evento) => {
    const link = evento.target.closest?.("a[href]");
    if (!link || contou || !ligado || !/^(https:\/\/wa\.me\/\d|tel:)/.test(link.href)) return;
    contou = true;
    const referencia = link.dataset.clique;
    medir("Contact", conteudo || (referencia ? { content_ids: [referencia] } : {}));
  });
  document.addEventListener("lfg:pedido", () => medir("Lead", conteudo));

  function perguntar() {
    if (document.querySelector(".aviso-cookies")) return;
    const aviso = document.createElement("section");
    aviso.className = "aviso-cookies";
    aviso.setAttribute("aria-label", "Aviso de cookies");
    aviso.innerHTML = `
      <p>Podemos usar cookies para medir nossos anúncios e mostrar imóveis do seu interesse? <a href="/privacidade/">Saiba mais</a></p>
      <div><button class="botao secundario" type="button" data-escolha="nao">Recusar</button><button class="botao" type="button" data-escolha="sim">Aceitar</button></div>`;
    for (const botao of aviso.querySelectorAll("[data-escolha]")) {
      botao.addEventListener("click", () => {
        guardar(botao.dataset.escolha);
        aviso.remove();
        if (botao.dataset.escolha === "sim") ligar();
        else desligar();
      });
    }
    document.body.append(aviso);
  }
  const mudar = document.querySelector("[data-mudar-cookies]");
  if (mudar) {
    mudar.hidden = false;
    mudar.addEventListener("click", perguntar);
  }
  const escolha = ler();
  if (escolha === "sim") ligar();
  else if (escolha !== "nao") perguntar();
})();
