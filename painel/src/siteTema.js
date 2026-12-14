// Aparência do site da imobiliária: a mesma conta do gerador (vps/site/gerar.py),
// para a prévia do painel sair igual ao site publicado.
import { nomeTipo } from "./comum.jsx";

export const CORES_PADRAO = { principal: "#003654", secundaria: "#005d92", destaque: "#94bf0b", fundo: "#f5f8fa" };

export const PAPEIS_DAS_CORES = [
  ["principal", "Principal", "Títulos, preços, menu e rodapé"],
  ["destaque", "Destaque", "Botões e números em destaque"],
  ["secundaria", "Links", "Links e quadros ao passar o mouse"],
  ["fundo", "Fundo", "Fundo das páginas"],
];

export const FONTES = {
  moderna: { nome: "Moderna", descricao: "Títulos largos e marcantes", familias: ["Unbounded:wght@500;700", "Manrope:wght@400;500;600;700;800"], titulo: '"Unbounded"', texto: '"Manrope"' },
  classica: { nome: "Clássica", descricao: "Títulos com serifa, mais tradicionais", familias: ["Playfair+Display:wght@500;700", "Manrope:wght@400;500;600;700;800"], titulo: '"Playfair Display", Georgia', texto: '"Manrope"' },
  simples: { nome: "Simples", descricao: "A mesma letra em tudo, mais discreta", familias: ["Manrope:wght@400;500;600;700;800"], titulo: '"Manrope"', texto: '"Manrope"' },
};

export const BOTOES_PADRAO = {
  topo: "WhatsApp",
  busca: "Buscar imóveis",
  interesse: "Quero saber mais",
  sobre: "Conheça a imobiliária",
  contato: "Conversar no WhatsApp",
};

export const SECOES_PADRAO = [
  { id: "destaques", visivel: true, titulo: "Imóveis em destaque" },
  { id: "empreendimentos", visivel: true, titulo: "Lançamentos e empreendimentos" },
  { id: "numeros", visivel: true },
  { id: "bairros", visivel: true, titulo: "Bairros para começar" },
  { id: "chamadas", visivel: true },
  { id: "sobre", visivel: true, titulo: "" },
  { id: "equipe", visivel: true, titulo: "Nossa equipe" },
];

export const NOME_DA_SECAO = {
  destaques: ["Imóveis em destaque", "Os imóveis escolhidos abaixo, completados com os mais recentes com boas fotos"],
  empreendimentos: ["Empreendimentos", "Até 6 empreendimentos ativos em cards, 3 por linha no computador e 1 no celular (cadastro em Empreendimentos)"],
  numeros: ["Números do estoque", "Faixa escura com quantos imóveis há para comprar e alugar, lançamentos e bairros"],
  bairros: ["Bairros para começar", "Os 4 bairros com mais imóveis, com foto; cada um abre a lista daquele bairro"],
  chamadas: ["Vender ou alugar · Não achou?", "Dois blocos que abrem o WhatsApp: um para quem quer anunciar, outro para quem não achou o imóvel"],
  sobre: ["Sobre a imobiliária", "O primeiro parágrafo do texto Sobre e a lista de serviços"],
  equipe: ["Nossa equipe", "Foto, nome e CRECI de quem tem o Destaque no site ligado (Configurações → Equipe), em carrossel"],
};

export const TEXTO_CONTATO_PADRAO = "Pelo WhatsApp a gente responde a qualquer hora. O escritório atende em horário comercial.";

const COR_VALIDA = /^#[0-9a-f]{6}$/i;
export const corValida = (valor) => COR_VALIDA.test(String(valor ?? "").trim());

export function cor(config, chave) {
  const valor = String(config.cores?.[chave] ?? "").trim();
  return corValida(valor) ? valor.toLowerCase() : CORES_PADRAO[chave];
}

const rgb = (hexa) => [1, 3, 5].map((i) => parseInt(hexa.slice(i, i + 2), 16));

export function misturar(hexa, outra, peso) {
  const b = rgb(outra);
  return `#${rgb(hexa).map((a, i) => Math.round(a * (1 - peso) + b[i] * peso).toString(16).padStart(2, "0")).join("")}`;
}

function luminancia(hexa) {
  const [r, g, b] = rgb(hexa).map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contraste(uma, outra) {
  const [clara, escura] = [luminancia(uma), luminancia(outra)].sort((a, b) => b - a);
  return (clara + 0.05) / (escura + 0.05);
}

export function tintaSobre(fundo) {
  const escura = misturar(fundo, "#000000", 0.8);
  return contraste(fundo, escura) >= contraste(fundo, "#ffffff") ? escura : "#ffffff";
}

export function opcoesDaAbertura(config) {
  const escurecer = Number(config.abertura?.escurecer);
  return {
    escurecer: Number.isFinite(escurecer) ? Math.min(95, Math.max(0, Math.round(escurecer))) : 92,
    centro: config.abertura?.alinhamento === "centro",
    busca: config.abertura?.mostrar_busca !== false,
  };
}

export function secoesDaInicial(config) {
  const conhecidas = Object.fromEntries(SECOES_PADRAO.map((s) => [s.id, s]));
  const escolhidas = (config.secoes ?? []).filter((s) => conhecidas[s?.id]).map((s) => ({ ...conhecidas[s.id], ...s }));
  const vistas = new Set(escolhidas.map((s) => s.id));
  // Seção nova entra logo depois dos destaques (igual ao gerador do site).
  if (escolhidas.length && !vistas.has("empreendimentos")) {
    const depois = escolhidas.findIndex((s) => s.id === "destaques") + 1;
    escolhidas.splice(depois, 0, { ...conhecidas.empreendimentos });
    vistas.add("empreendimentos");
  }
  // Bairros logo depois dos números; os dois blocos de WhatsApp antes do Sobre.
  if (escolhidas.length) {
    for (const [nova, vizinha, depois] of [["bairros", "numeros", true], ["chamadas", "sobre", false]]) {
      if (vistas.has(nova)) continue;
      const n = escolhidas.findIndex((s) => s.id === vizinha);
      escolhidas.splice(n < 0 ? escolhidas.length : n + (depois ? 1 : 0), 0, { ...conhecidas[nova] });
      vistas.add(nova);
    }
  }
  return [...escolhidas, ...SECOES_PADRAO.filter((s) => !vistas.has(s.id))];
}

export function temaDoSite(config) {
  const [principal, secundaria, destaque, fundo] = ["principal", "secundaria", "destaque", "fundo"].map((c) => cor(config, c));
  const fonte = FONTES[config.fonte] ?? FONTES.moderna;
  const [r, g, b] = rgb(principal);
  const variaveis = {
    "--marinho": principal,
    "--marinho-fundo": misturar(principal, "#000000", 0.5),
    "--azul": secundaria,
    "--limao": destaque,
    "--limao-tinta": tintaSobre(destaque),
    "--fundo": fundo,
    "--linha": `rgba(${r}, ${g}, ${b}, 0.13)`,
    "--fonte-titulo": `${fonte.titulo}, "Segoe UI", system-ui, sans-serif`,
    "--fonte-texto": `${fonte.texto}, "Segoe UI", system-ui, sans-serif`,
  };
  return {
    css: `:root { ${Object.entries(variaveis).map(([k, v]) => `${k}: ${v};`).join(" ")} }`,
    fontes: `https://fonts.googleapis.com/css2?${fonte.familias.map((f) => `family=${f}`).join("&")}&display=swap`,
  };
}

export function fundoDaAbertura(config, imagem) {
  if (!imagem) return "";
  const forca = opcoesDaAbertura(config).escurecer / 100;
  const escura = rgb(misturar(cor(config, "principal"), "#000000", 0.5));
  const principal = rgb(cor(config, "principal"));
  return `background-image: linear-gradient(100deg, rgba(${escura.join(",")},${forca.toFixed(2)}) 20%, rgba(${principal.join(",")},${(forca * 0.6).toFixed(2)})), url('${imagem}')`;
}

// O que pode ficar difícil de ler com as cores escolhidas.
export function avisosDeCor(config) {
  const [principal, secundaria, destaque, fundo] = ["principal", "secundaria", "destaque", "fundo"].map((c) => cor(config, c));
  const avisos = [];
  if (contraste(principal, "#ffffff") < 4.5) avisos.push("A cor principal está clara demais: títulos, preços e o menu ficam difíceis de ler no fundo branco.");
  if (contraste(secundaria, "#ffffff") < 4.5) avisos.push("A cor dos links está clara demais para ler no fundo branco.");
  if (contraste(destaque, principal) < 2.5) avisos.push("A cor de destaque some em cima da cor principal (nos números do estoque).");
  if (contraste(fundo, "#0b2233") < 7) avisos.push("O fundo está escuro demais para o texto das páginas.");
  if (contraste(destaque, tintaSobre(destaque)) < 4.5) avisos.push("O texto dos botões fica com pouco contraste nessa cor de destaque.");
  return avisos;
}

// ----- Prévia: as mesmas classes do gerador, com o estilo publicado do site -----

// Uma vez por abertura do painel: pega o estilo mais novo sem baixar de novo a cada letra.
const MARCA_DA_PREVIA = Date.now();
const esc = (texto) => String(texto ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const dinheiro = (valor) => `R$ ${Math.round(Number(valor)).toLocaleString("pt-BR")}`;
const positivo = (n) => (Number(n) > 0 ? Number(n) : null);

function cartao(i) {
  const foto = i.foto_mini || i.foto_principal;
  const aluguel = !i.venda || !positivo(i.valor_venda);
  const preco = !aluguel ? dinheiro(i.valor_venda) : positivo(i.valor_locacao) ? `${dinheiro(i.valor_locacao)}/mês` : "Consulte";
  const area = positivo(i.area_construida) ?? positivo(i.area_util) ?? positivo(i.area_terreno);
  const quartos = Number(i.dormitorios) || 0;
  const titulo = quartos ? `${nomeTipo(i.tipo)} com ${quartos} quarto${quartos === 1 ? "" : "s"}` : nomeTipo(i.tipo);
  const dados = [
    quartos && `${quartos} quarto${quartos === 1 ? "" : "s"}`,
    i.vagas && `${i.vagas} vaga${i.vagas === 1 ? "" : "s"}`,
    area && `${Math.round(area).toLocaleString("pt-BR")} m²`,
  ].filter(Boolean).map((d) => `<span>${esc(d)}</span>`).join("");
  return `<a class="cartao" href="#"><span class="cartao-foto">${foto ? `<img src="${esc(foto)}" alt="">` : '<span class="sem-foto">Sem foto</span>'}</span>
<span class="cartao-corpo"><span class="cartao-bairro">${esc(i.bairro)}</span><span class="cartao-titulo">${esc(titulo)}</span><b class="cartao-preco">${esc(preco)}</b><span class="cartao-dados">${dados}</span><span class="cartao-ref">${esc(i.referencia)}</span></span></a>`;
}

// Igual a bairros_em_destaque do gerador: bairros com 3 ou mais imóveis, com foto de casa primeiro.
function bairrosEmDestaque(imoveis, limite = 4) {
  const grupos = new Map();
  for (const i of imoveis) if (i.bairro) grupos.set(i.bairro, [...(grupos.get(i.bairro) ?? []), i]);
  const ordemDoTipo = { CASA: 0, SOBRADO: 0, "TWO STORY HOUSE": 0, APARTAMENTO: 1 };
  const escolhidos = [];
  for (const [bairro, lista] of [...grupos].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))) {
    const comFoto = lista.filter((i) => i.foto_principal).sort((a, b) => (ordemDoTipo[a.tipo] ?? 2) - (ordemDoTipo[b.tipo] ?? 2) || (b.fotos?.length ?? 0) - (a.fotos?.length ?? 0));
    if (lista.length < 3 || !comFoto.length) continue;
    escolhidos.push({ bairro, total: lista.length, foto: comFoto[0].foto_mini || comFoto[0].foto_principal });
    if (escolhidos.length >= limite) break;
  }
  return escolhidos;
}

// ----- Bairros abaixo do banner e cards de empreendimento (igual a faixa_de_bairros e cartao_do_empreendimento do gerador) -----

export const FRASE_DOS_BAIRROS = "OS MELHORES BAIRROS DE CAMPO GRANDE - MS";
export const ETIQUETA_DO_STATUS = {
  lancamento: "LANÇAMENTO", breve_lancamento: "BREVE LANÇAMENTO", em_obras: "EM CONSTRUÇÃO",
  pronto: "PRONTO", ultimas_unidades: "ÚLTIMAS UNIDADES",
};
const MESES_CURTOS = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];

export function textoDaConclusao(emp) {
  const achado = /^(\d{4})-(\d{2})/.exec(String(emp.conclusao ?? ""));
  if (achado && Number(achado[2]) >= 1 && Number(achado[2]) <= 12) return `CONCLUSÃO: ${MESES_CURTOS[Number(achado[2]) - 1]}/${achado[1]}`;
  const previsao = String(emp.previsao_entrega ?? "").trim();
  return previsao && emp.status !== "pronto" ? `CONCLUSÃO: ${previsao.toUpperCase()}` : "";
}

function faixaDeNumeros(minimo, maximo, formatar) {
  const [a, b] = [positivo(minimo), positivo(maximo)];
  if (a && b) return a === b ? formatar(a) : `entre ${formatar(a)} e ${formatar(b)}`;
  if (a) return `a partir de ${formatar(a)}`;
  if (b) return `até ${formatar(b)}`;
  return "";
}

export function textoDaArea(emp) {
  const texto = faixaDeNumeros(emp.area_min, emp.area_max, (v) => String(v).replace(".", ","));
  return texto ? `${texto} m²` : String(emp.metragens ?? "").trim();
}

function contagem(minimo, maximo, singular, plural) {
  const [a, b] = [positivo(minimo), positivo(maximo)];
  if (a === null && b === null) return "";
  if (a !== null && b !== null && a !== b) return `${a} a ${b} ${plural}`;
  const n = b ?? a;
  return `${n} ${n === 1 ? singular : plural}`;
}

export function textoDosQuartos(emp) {
  return [contagem(emp.dormitorios_min, emp.dormitorios_max, "dormitório", "dormitórios"), contagem(emp.suites_min, emp.suites_max, "suíte", "suítes")]
    .filter(Boolean).join(" · ");
}

const ICONE_AREA = '<svg class="icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 4h16v16H4zM4 9h5M15 20v-5"/></svg>';
const ICONE_QUARTOS = '<svg class="icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 18v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6M3 18h18M5 10V6h14v4"/></svg>';
const ICONE_CORACAO = '<svg class="icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 7.5 2.4C19.5 15.4 12 20 12 20z"/></svg>';
const ICONE_ZAP = '<svg class="icone" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Z"/></svg>';

function cartaoDoEmpreendimento(emp) {
  const foto = (emp.fotos ?? []).find((f) => typeof f === "string" && f.startsWith("https://"));
  const status = ETIQUETA_DO_STATUS[emp.status] ?? ETIQUETA_DO_STATUS.lancamento;
  const conclusao = textoDaConclusao(emp);
  const area = textoDaArea(emp);
  const quartos = textoDosQuartos(emp);
  const local = [emp.cidade || "Campo Grande", emp.bairro].filter(Boolean).join(" | ");
  return `<article class="cartao-emp"><div class="emp-foto">${foto ? `<img src="${esc(foto)}" alt="">` : '<span class="sem-foto">Fotos em breve</span>'}<p class="emp-status"><span>${esc(status)}</span>${conclusao ? `<span class="emp-conclusao">${esc(conclusao)}</span>` : ""}</p><div class="emp-acoes"><a class="emp-acao" href="#">${ICONE_ZAP}</a><button class="emp-acao" type="button">${ICONE_CORACAO}</button></div></div>
<div class="emp-corpo"><h3 class="emp-nome"><a href="#">${esc(emp.nome)}</a></h3><p class="emp-local">${esc(local)}</p>${area ? `<p class="emp-dado">${ICONE_AREA}<span>${esc(area)}</span></p>` : ""}${quartos ? `<p class="emp-dado">${ICONE_QUARTOS}<span>${esc(quartos)}</span></p>` : ""}<span class="emp-ver-mais">VER MAIS</span></div></article>`;
}

// Barrinha de comunicado abaixo do banner, igual à do site (faixa_de_aviso no gerar.py).
function faixaDeAviso(config) {
  const aviso = config.aviso ?? {};
  const texto = String(aviso.texto ?? "").replace(/\s+/g, " ").trim().slice(0, 220);
  if (!texto) return "";
  const ate = String(aviso.ate ?? "");
  const hoje = new Date().toLocaleDateString("sv-SE");
  if (/^\d{4}-\d{2}-\d{2}$/.test(ate) && ate < hoje) return "";
  const titulo = String(aviso.titulo ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  return `<section class="faixa-aviso" role="note" aria-label="Comunicado"><div class="largura faixa-aviso-linha"><svg class="icone faixa-aviso-icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/></svg><p>${titulo ? `<strong class="faixa-aviso-titulo">${esc(titulo)}</strong>` : ""}<span>${esc(texto)}</span></p></div></section>`;
}

function faixaDeBairros(config) {
  const bairros = (config.bairros_destaque ?? []).filter((b) => String(b).trim()).slice(0, 12);
  if (!bairros.length) return "";
  const frase = String(config.frase_bairros ?? "").trim() || FRASE_DOS_BAIRROS;
  return `<section class="faixa-bairros"><div class="largura"><h2 class="faixa-bairros-frase">${esc(frase)}</h2><ul class="faixa-bairros-lista">${bairros.map((b) => `<li><a class="bairro-etiqueta" href="#">${esc(b)}</a></li>`).join("")}</ul></div></section>`;
}

const paragrafos = (texto) =>
  String(texto ?? "").trim().split(/\n\s*\n/).filter((p) => p.trim()).map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("");

function pessoaDaEquipe(p) {
  const partes = String(p.nome ?? "").trim().split(/\s+/).filter(Boolean);
  const letras = (partes[0]?.[0] ?? "") + (partes.length > 1 ? partes.at(-1)[0] : "");
  const creci = String(p.creci ?? "").trim();
  // No site, só nome e CRECI: o cargo fica no sistema.
  const linha = creci ? (/^creci/i.test(creci) ? creci : `CRECI ${creci}`) : "";
  const foto = p.foto_url ? `<img class="pessoa-foto" src="${esc(p.foto_url)}" alt="">` : `<span class="pessoa-foto sem-retrato">${esc(letras.toUpperCase() || "?")}</span>`;
  return `<li class="pessoa">${foto}<b>${esc(p.nome)}</b>${linha ? `<span>${esc(linha)}</span>` : ""}</li>`;
}

// Tema Natalino na prévia: luzinhas e gorrinho iguais aos do site (vps/site/tema-natal.js).
// Neve, brilho dos cards e Papai Noel só aparecem no site publicado.
const GORRO_DE_NATAL = '<svg class="natal-gorro" viewBox="0 0 100 94" aria-hidden="true"><path d="M19 37 C22 16 42 6 61 8 C81 10 93 28 90 52 C89 62 87 71 84 80 C81 68 78 56 73 46 C71 42 69 40 66 38 Z" fill="#e3262d" stroke="#1d1d1f" stroke-width="3.2" stroke-linejoin="round"/><path d="M31 21 C40 13 54 11 65 15" fill="none" stroke="#ff6a5c" stroke-width="5" stroke-linecap="round"/><path d="M77 30 C82 40 85 52 84 66" fill="none" stroke="#1d1d1f" stroke-width="2" stroke-linecap="round"/><path d="M10 41 C30 27 58 29 77 41 C80 47 80 55 77 61 C58 49 33 47 14 59 C9 53 8 47 10 41 Z" fill="#f5f7fa" stroke="#1d1d1f" stroke-width="3.2" stroke-linejoin="round"/><path d="M20 45 C34 38 52 38 64 44" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/><path d="M15 55 C33 45 56 46 74 55" fill="none" stroke="#d9dfe8" stroke-width="3" stroke-linecap="round"/><circle cx="84" cy="82" r="9.5" fill="#f5f7fa" stroke="#1d1d1f" stroke-width="3.2"/><path d="M80 79 C82 77 85 77 87 78" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>';
const CORES_DAS_LUZES = [["#94bf0b", ""], ["#e0b04a", ""], ["#ffffff", "branca"], ["#7cc8f0", ""]];
function luzesDeNatal(n) {
  let caminho = "M0 2";
  for (let i = 0; i < n; i++) caminho += ` Q${i * 10 + 5} 14 ${(i + 1) * 10} 2`;
  const luzes = Array.from({ length: n }, (_, i) => {
    const [corDaLuz, classe] = CORES_DAS_LUZES[i % CORES_DAS_LUZES.length];
    return `<i class="${classe}" style="left:${((i + 0.5) / n) * 100}%;--cor-luz:${corDaLuz};animation-delay:${((i * 7) % 4) * 0.65}s"></i>`;
  }).join("");
  return `<div class="natal-luzes" aria-hidden="true"><svg viewBox="0 0 ${n * 10} 12" preserveAspectRatio="none"><path d="${caminho}" fill="none" stroke="currentColor" stroke-width="1.2" vector-effect="non-scaling-stroke"/></svg>${luzes}</div>`;
}

export function montarPrevia(config, imoveis, enderecoDoEstilo, equipe = [], empreendimentos = []) {
  const { css, fontes } = temaDoSite(config);
  const abertura = opcoesDaAbertura(config);
  const botao = (chave) => config.botoes?.[chave]?.trim() || BOTOES_PADRAO[chave];
  const quantidade = Math.min(12, Math.max(3, Number(config.quantidade_destaques) || 6));
  const pedidos = (config.destaques ?? []).map((r) => String(r).toUpperCase());
  const porReferencia = new Map(imoveis.map((i) => [String(i.referencia).toUpperCase(), i]));
  const escolhidos = pedidos.map((r) => porReferencia.get(r)).filter(Boolean);
  for (const i of imoveis) {
    if (escolhidos.length >= quantidade) break;
    if (!escolhidos.includes(i) && (i.fotos?.length ?? 0) >= 5) escolhidos.push(i);
  }
  const destaques = escolhidos.slice(0, quantidade);
  const fundo = config.banner_url || destaques.find((i) => i.foto_principal)?.foto_principal || "";
  const venda = imoveis.filter((i) => i.venda).length;
  const locacao = imoveis.filter((i) => i.locacao).length;
  const totalBairros = new Set(imoveis.map((i) => i.bairro).filter(Boolean)).size;
  const [cr, cg, cb] = rgb(misturar(cor(config, "principal"), "#000000", 0.5));
  const selo = ["Campo Grande (MS)", config.creci].filter(Boolean).join(" · ");

  const chamada = abertura.busca
    ? `<form class="procura" onsubmit="return false"><fieldset class="procura-abas"><label><input type="radio" name="f" checked><span class="procura-aba">Comprar</span></label><label><input type="radio" name="f"><span class="procura-aba">Alugar</span></label><a class="procura-aba" href="#">Lançamentos</a></fieldset>
<div class="procura-campos"><div class="procura-campo procura-bairros"><span>Bairros</span><div class="seletor-bairros"><div class="seletor-campo"><span class="seletor-etiquetas"></span><button class="seletor-abrir" type="button"><span>Todos os bairros</span><svg class="seletor-seta" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div></div></div><label class="procura-campo"><span>Tipo</span><select><option>Todos os tipos</option></select></label><label class="procura-campo"><span>Até</span><select><option>Qualquer valor</option></select></label><button class="botao procura-botao" type="button">${esc(botao("busca"))}</button></div></form>`
    : '<p class="abertura-botoes"><a class="botao" href="#">Imóveis para comprar</a> <a class="botao claro" href="#">Imóveis para alugar</a></p>';

  const secoes = secoesDaInicial(config).filter((s) => s.visivel !== false).map((s) => {
    if (s.id === "destaques") {
      return `<section class="largura secao"><div class="secao-cabeca"><div><h2>${esc(s.titulo || "Imóveis em destaque")}</h2><p class="secao-sub">Escolhidos pela equipe, com fotos e dados conferidos.</p></div><a href="#">Ver os ${venda} imóveis</a></div><div class="grade-imoveis destaques">${destaques.map(cartao).join("")}</div></section>`;
    }
    if (s.id === "equipe") {
      return equipe.length ? `<section class="largura secao equipe"><h2>${esc(s.titulo || "Nossa equipe")}</h2>${equipe.length > 4 ? `<div class="carrossel"><div class="carrossel-janela"><ul class="carrossel-trilho">${equipe.map(pessoaDaEquipe).join("")}</ul></div></div>` : `<ul class="grade-equipe">${equipe.map(pessoaDaEquipe).join("")}</ul>`}</section>` : "";
    }
    if (s.id === "empreendimentos") {
      if (!empreendimentos.length) return "";
      return `<section class="largura secao"><div class="secao-cabeca"><h2>${esc(s.titulo || "Lançamentos e empreendimentos")}</h2><a href="#">Ver todos</a></div><div class="grade-emp">${empreendimentos.slice(0, 6).map(cartaoDoEmpreendimento).join("")}</div></section>`;
    }
    if (s.id === "numeros") {
      const itens = [[venda, "imóveis para comprar"], [locacao, "imóveis para alugar"], [totalBairros, "bairros com imóveis"]];
      return `<section class="faixa-numeros"><div class="largura numeros-grade">${itens.map(([n, t]) => `<div class="numero-item"><b>${n}</b><small>${t}</small></div>`).join("")}</div></section>`;
    }
    if (s.id === "bairros") {
      const bairros = bairrosEmDestaque(imoveis);
      if (bairros.length < 3) return "";
      return `<section class="largura secao"><div class="secao-cabeca"><div><h2>${esc(s.titulo || "Bairros para começar")}</h2><p class="secao-sub">Os bairros com mais opções hoje. Toque para ver o que está disponível.</p></div><a href="#">Ver todos</a></div><div class="bairros-sanfona">${bairros.map((b) => `<a class="bairro-item" href="#"><img src="${esc(b.foto)}" alt=""><span class="bairro-texto"><b>${esc(b.bairro)}</b><small>${b.total} imóve${b.total === 1 ? "l" : "is"}</small></span></a>`).join("")}</div></section>`;
    }
    if (s.id === "chamadas") {
      return `<section class="largura secao chamadas"><div class="chamada-bloco claro"><h2>Quer vender ou alugar o seu imóvel?</h2><p>Conte para a gente como ele é. A equipe avalia, anuncia e acompanha as visitas com você.</p><a class="botao" href="#">Anunciar meu imóvel</a></div><div class="chamada-bloco escuro"><h2>Não achou o que procura?</h2><p>Diga o que você precisa e um corretor procura por você e avisa pelo WhatsApp.</p><a class="botao zap" href="#">Falar com um corretor</a></div></section>`;
    }
    return `<section class="faixa-marca"><div class="largura faixa-grade"><div><h2>${esc(s.titulo || `Sobre a ${config.nome ?? ""}`)}</h2>${paragrafos(String(config.sobre ?? "").split("\n\n")[0])}<a class="botao secundario" href="#">${esc(botao("sobre"))}</a></div><ul class="servicos">${(config.servicos ?? []).map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div></section>`;
  });
  const rodapeNovo = ondeEstamos(config);
  const natal = config.tema_sazonal === "natal";
  let flutuantes = botoesFlutuantes(config);
  if (natal) flutuantes = flutuantes.replace('<span class="zap-balao">', `${GORRO_DE_NATAL}<span class="zap-balao">`);
  // Topo transparente sobre a foto: com a logo da LFG, a versão branca.
  const logo = config.logo_url || `${enderecoDoEstilo}/logo-lfg-branca.png`;
  const capa = `<section class="capa${abertura.centro ? " centro" : ""}" style="--capa-cor: ${cr}, ${cg}, ${cb}; --capa-forca: ${(abertura.escurecer / 100).toFixed(2)}">${fundo ? `<div class="capa-fundo"><img class="capa-foto" src="${esc(fundo)}" alt=""></div>` : ""}<div class="largura capa-miolo"><p class="capa-selo">${esc(selo)}</p><h1>${esc(config.titulo)}</h1>${config.subtitulo ? `<p class="capa-sub">${esc(config.subtitulo)}</p>` : ""}${chamada}</div></section>`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${esc(fontes)}"><link rel="stylesheet" href="${esc(enderecoDoEstilo)}/estilo.css?previa=${MARCA_DA_PREVIA}">${natal ? `<link rel="stylesheet" href="${esc(enderecoDoEstilo)}/tema-natal.css?previa=${MARCA_DA_PREVIA}">` : ""}<style>${css} html { scroll-behavior: auto; } .topo.sobre-capa { position: absolute; } .capa-foto { animation: none; }</style></head>
<body><header class="topo${config.logo_url ? "" : " sobre-capa"}"><div class="largura topo-linha"><a class="marca" href="#"><img src="${esc(logo)}" alt="${esc(config.nome)}" height="40">${natal ? GORRO_DE_NATAL.replace('class="natal-gorro"', 'class="natal-gorro natal-gorro-logo"') : ""}</a>
<nav class="menu-principal"><a href="#">Comprar</a><a href="#">Alugar</a><a href="#">Sobre</a><a href="#">Contato</a></nav><a class="botao topo-botao" href="#">${esc(botao("topo"))}</a><button class="menu-botao" type="button"><span class="menu-risco" aria-hidden="true"></span></button></div>${natal ? luzesDeNatal(20) : ""}</header>
<main>${capa}${faixaDeAviso(config)}${faixaDeBairros(config)}
${secoes.join("\n")}</main>
${rodapeNovo}${flutuantes}</body></html>`;
}

// ----- Rodapé "Onde estamos" e botões flutuantes (igual a onde_estamos e botoes_flutuantes do gerador) -----

const REDES_SOCIAIS = [
  ["facebook", "Facebook", "#1877F2", '<path fill="currentColor" d="M13.5 21v-7.5h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.5-1.5h1.6V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.2H7.8v3h2.6V21z"/>'],
  ["instagram", "Instagram", "#E4405F", '<rect x="3.5" y="3.5" width="17" height="17" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.3" cy="6.7" r="1.2" fill="currentColor"/>'],
  ["youtube", "YouTube", "#FF0000", '<path fill="currentColor" d="M21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4A2.5 2.5 0 0 0 2.4 7.2 26 26 0 0 0 2 12a26 26 0 0 0 .4 4.8 2.5 2.5 0 0 0 1.8 1.8C5.8 19 12 19 12 19s6.2 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8A26 26 0 0 0 22 12a26 26 0 0 0-.4-4.8zM10 15V9l5.2 3z"/>'],
  ["tiktok", "TikTok", "#111111", '<path fill="currentColor" d="M16.6 3c.3 2.1 1.6 3.6 3.9 3.8v3a7 7 0 0 1-3.9-1.2v6.2A5.8 5.8 0 1 1 10.8 9v3.1a2.8 2.8 0 1 0 2 2.7V3z"/>'],
];
const ehHttps = (url) => typeof url === "string" && url.trim().startsWith("https://");
const redesAtivas = (config) => REDES_SOCIAIS.filter(([id]) => ehHttps(config[id]) && config.redes_ligadas?.[id] !== false);
const svgDaRede = (desenho) => `<svg viewBox="0 0 24 24" aria-hidden="true">${desenho}</svg>`;
const ehCelular = (telefone) => {
  let d = String(telefone).replace(/\D/g, "");
  if (d.startsWith("55") && d.length > 11) d = d.slice(2);
  return d.length === 11 && d[2] === "9";
};

const ICONES_DO_RODAPE = {
  local: '<path d="M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  telefone: '<path d="M5 4h3l2 5-2.5 1.5a11 11 0 0 0 6 6L15 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
  email: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  creci: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2.2"/><path d="M5.8 16c.6-1.6 1.8-2.4 3.2-2.4s2.6.8 3.2 2.4M14 10h4M14 13h3"/>',
  relogio: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
};
const iconeDoRodape = (nome) => `<svg class="icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES_DO_RODAPE[nome]}</svg>`;

function ondeEstamos(config) {
  const endereco = String(config.endereco ?? "").trim();
  const mapa = endereco && config.mostrar_mapa !== false
    ? `<div class="onde-mapa"><iframe title="Mapa" src="https://www.google.com/maps?q=${encodeURIComponent(endereco)}&amp;output=embed" loading="lazy"></iframe></div>`
    : "";
  const itens = [
    endereco && `<li>${iconeDoRodape("local")}<span>${esc(endereco)}</span></li>`,
    config.creci && `<li>${iconeDoRodape("creci")}<span>${esc(config.creci)}</span></li>`,
    (config.telefones ?? []).length && `<li>${iconeDoRodape("telefone")}<span class="onde-telefones">${config.telefones.map((t) => `<a href="#">${esc(t)}${ehCelular(t) ? " <small>WhatsApp</small>" : ""}</a>`).join("")}</span></li>`,
    config.email && `<li>${iconeDoRodape("email")}<span><a href="#">${esc(config.email)}</a></span></li>`,
    config.horario && `<li>${iconeDoRodape("relogio")}<span>${esc(config.horario)}</span></li>`,
  ].filter(Boolean).join("");
  const redes = redesAtivas(config);
  const siga = redes.length ? `<div class="onde-redes"><span>Siga-nos:</span>${redes.map(([, nome, , desenho]) => `<a href="#" aria-label="${nome}">${svgDaRede(desenho)}</a>`).join("")}</div>` : "";
  const botoes = endereco ? '<div class="onde-botoes"><a class="botao" href="#">Como chegar</a><a class="botao claro" href="#">Abrir no Waze</a></div>' : "";
  const rodape = config.textos?.rodape?.trim() ? `<p class="rodape-texto">${esc(config.textos.rodape)}</p>` : "";
  const cnpj = String(config.cnpj ?? "").trim();
  const final = [cnpj && `CNPJ ${esc(cnpj)}`, `© ${new Date().getFullYear()} ${esc(config.nome)} – Todos os direitos reservados`].filter(Boolean).join(" · ");
  return `<footer class="rodape onde-estamos"><div class="largura onde-grade${mapa ? "" : " sem-mapa"}">${mapa}<div class="onde-info"><h2>Onde estamos?</h2><ul class="onde-lista">${itens}</ul>${botoes}${siga}${rodape}</div></div><div class="onde-base"><div class="largura">${final}</div></div></footer>`;
}

function botoesFlutuantes(config) {
  const partes = [];
  const redes = redesAtivas(config);
  if (config.flutuantes?.redes !== false && redes.length) {
    partes.push(`<nav class="redes-flutuantes">${redes.map(([, nome, corDaRede, desenho]) => `<a href="#" aria-label="${nome}" style="--cor-rede: ${corDaRede}">${svgDaRede(desenho)}</a>`).join("")}</nav>`);
  }
  if (config.flutuantes?.whatsapp !== false && String(config.whatsapp ?? "").replace(/\D/g, "")) {
    partes.push('<a class="zap-flutuante" href="#" aria-label="WhatsApp"><svg class="icone" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Z"/></svg><span class="zap-balao">Fale conosco</span></a>');
  }
  return partes.join("");
}
