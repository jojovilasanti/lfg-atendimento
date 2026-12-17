// Contas da Análise do Instagram (abas Visão geral, Posts e O que funciona).
//
// Desempenho de um post = visualizações ÷ mediana das visualizações dos posts
// do mesmo grupo (Reels ou feed) no período. "2,0×" quer dizer o dobro de um
// post típico da conta. Posts com menos de 3 dias ainda estão crescendo: entram
// na lista, mas não nas comparações.
import { fusoAtual } from "../comum.jsx";

export const DIA = 86_400_000;
export const DIAS_PARA_COMPARAR = 3;
export const AMOSTRA_MINIMA = 5;

// As chaves vêm da classificação pela IA (_shared/instagram-classificar.ts).
export const NOMES = {
  formato: {
    imovel: "Imóvel à venda ou para alugar", lancamento: "Lançamento", vendido: "Vendido ou alugado", dica: "Dica ou explicação",
    mercado: "Mercado e notícias", equipe: "Equipe e bastidores", institucional: "Institucional", data: "Data comemorativa",
    depoimento: "Depoimento", outro: "Outro assunto",
  },
  gancho: {
    pergunta: "Pergunta", preco: "Preço ou condição", lugar: "Bairro ou lugar", destaque: "Destaque do imóvel",
    oportunidade: "Oportunidade", novidade: "Novidade", curiosidade: "Curiosidade", emocao: "Emoção",
    codigo: "Código ou tipo seco", nenhum: "Sem frase de abertura",
  },
  tipo_imovel: {
    casa: "Casa", apartamento: "Apartamento", terreno: "Terreno", chacara: "Chácara ou rural", comercial: "Comercial",
    galpao: "Galpão", varios: "Vários tipos", nenhum: "Sem imóvel",
  },
  negocio: { venda: "Venda", aluguel: "Aluguel", ambos: "Venda e aluguel", nenhum: "Sem imóvel" },
};

export const NOME_DO_FORMATO = { reels: "Reels", carrossel: "Carrossel", imagem: "Imagem", video: "Vídeo de feed" };
export function formatoDoPost(p) {
  if (p.produto === "REELS") return "reels";
  if (p.tipo === "CAROUSEL_ALBUM") return "carrossel";
  if (p.tipo === "IMAGE") return "imagem";
  return "video";
}
const grupo = (p) => (p.produto === "REELS" ? "reels" : "feed");

export const metrica = (p, chave) => {
  const v = p.metricas?.[chave];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};

// Compartilhamentos, salvamentos e repostagens: o que mais faz o post rodar.
export function envios(p) {
  const partes = ["shares", "saved", "reposts"].map((c) => metrica(p, c)).filter((v) => v != null);
  return partes.length ? partes.reduce((a, b) => a + b, 0) : null;
}

export function mediana(valores) {
  const v = valores.filter((x) => typeof x === "number" && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const meio = Math.floor(v.length / 2);
  return v.length % 2 ? v[meio] : (v[meio - 1] + v[meio]) / 2;
}

export const PERIODOS = [
  { id: "30", rotulo: "30 dias", dias: 30 },
  { id: "90", rotulo: "90 dias", dias: 90 },
  { id: "365", rotulo: "12 meses", dias: 365 },
  { id: "730", rotulo: "2 anos", dias: 730 },
];

// Os posts do período, cada um com idade, formato e desempenho.
export function prepararPosts(posts, dias, agora = Date.now()) {
  const desde = agora - dias * DIA;
  const lista = posts
    .filter((p) => !p.removido_em && Date.parse(p.publicado_em) >= desde)
    .map((p) => {
      const idadeDias = (agora - Date.parse(p.publicado_em)) / DIA;
      return { ...p, formato: formatoDoPost(p), idadeDias, novo: idadeDias < DIAS_PARA_COMPARAR, views: metrica(p, "views") };
    });
  const comparaveis = lista.filter((p) => !p.novo && p.views != null);
  const medianas = {
    reels: mediana(comparaveis.filter((p) => grupo(p) === "reels").map((p) => p.views)),
    feed: mediana(comparaveis.filter((p) => grupo(p) === "feed").map((p) => p.views)),
  };
  for (const p of lista) {
    const base = medianas[grupo(p)];
    p.indice = !p.novo && p.views != null && base ? p.views / base : null;
  }
  return { lista, comparaveis: lista.filter((p) => p.indice != null), medianas };
}

// Agrupa os posts comparáveis por uma chave e devolve a mediana do desempenho
// de cada grupo, do melhor para o pior. Grupos pequenos ficam marcados.
export function agrupar(posts, chaveDe, nomes = {}) {
  const grupos = new Map();
  for (const p of posts) {
    const chave = chaveDe(p);
    if (chave == null || chave === "") continue;
    if (!grupos.has(chave)) grupos.set(chave, []);
    grupos.get(chave).push(p);
  }
  return [...grupos.entries()]
    .map(([chave, lista]) => ({
      chave,
      nome: nomes[chave] ?? chave,
      n: lista.length,
      indice: mediana(lista.map((p) => p.indice)),
      views: mediana(lista.map((p) => p.views)),
      pouca: lista.length < AMOSTRA_MINIMA,
    }))
    .sort((a, b) => (b.pouca === a.pouca ? (b.indice ?? 0) - (a.indice ?? 0) : a.pouca ? 1 : -1));
}

// Bairro: o do imóvel ligado pelo código; senão, o que a IA leu na legenda.
const semAcento = (t) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
export function bairroDoPost(p, imoveis) {
  const nome = imoveis.get(p.imovel_referencia)?.bairro || p.classificacao?.bairro;
  if (!nome) return null;
  return nome.trim().replace(/\s+/g, " ");
}
export function agruparBairros(posts, imoveis) {
  const nomes = {};
  const chave = (p) => {
    const b = bairroDoPost(p, imoveis);
    if (!b) return null;
    const k = semAcento(b);
    nomes[k] ??= b;
    return k;
  };
  const grupos = agrupar(posts, chave);
  return grupos.map((g) => ({ ...g, nome: nomes[g.chave] ?? g.chave }));
}

// Faixa de preço: o valor do imóvel ligado; senão, o preço que a IA leu.
const FAIXAS_VENDA = [[300_000, "Venda até R$ 300 mil"], [500_000, "Venda de R$ 300 a 500 mil"], [1_000_000, "Venda de R$ 500 mil a 1 mi"], [2_000_000, "Venda de R$ 1 a 2 mi"], [Infinity, "Venda acima de R$ 2 mi"]];
const FAIXAS_ALUGUEL = [[2_000, "Aluguel até R$ 2 mil"], [4_000, "Aluguel de R$ 2 a 4 mil"], [8_000, "Aluguel de R$ 4 a 8 mil"], [Infinity, "Aluguel acima de R$ 8 mil"]];
export const ORDEM_DAS_FAIXAS = [...FAIXAS_VENDA, ...FAIXAS_ALUGUEL].map(([, nome]) => nome);
export function faixaDePreco(p, imoveis) {
  const imovel = imoveis.get(p.imovel_referencia);
  const negocio = p.classificacao?.negocio;
  let venda = imovel?.valor_venda || null;
  let aluguel = imovel?.valor_locacao || null;
  if (!venda && !aluguel && p.classificacao?.preco) {
    const preco = p.classificacao.preco;
    if (negocio === "aluguel" || preco < 30_000) aluguel = preco;
    else venda = preco;
  }
  const usarAluguel = aluguel && (negocio === "aluguel" || !venda);
  const [valor, faixas] = usarAluguel ? [aluguel, FAIXAS_ALUGUEL] : [venda, FAIXAS_VENDA];
  if (!valor) return null;
  return faixas.find(([teto]) => valor <= teto)[1];
}

// Dia da semana e faixa do horário da publicação, no fuso da empresa.
export const DIAS_DA_SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
export const FAIXAS_DO_DIA = [
  { id: 0, rotulo: "Madrugada", de: 0, ate: 6 },
  { id: 1, rotulo: "Manhã", de: 6, ate: 12 },
  { id: 2, rotulo: "Tarde", de: 12, ate: 18 },
  { id: 3, rotulo: "Noite", de: 18, ate: 24 },
];
const NUMERO_DO_DIA = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
export function quandoFoiPublicado(iso) {
  const partes = new Intl.DateTimeFormat("en-US", { timeZone: fusoAtual(), weekday: "short", hour: "numeric", hourCycle: "h23" }).formatToParts(new Date(iso));
  const dia = NUMERO_DO_DIA[partes.find((x) => x.type === "weekday")?.value] ?? 0;
  const horaDoDia = Number(partes.find((x) => x.type === "hour")?.value ?? 0) % 24;
  return { dia, hora: horaDoDia, faixa: FAIXAS_DO_DIA.find((f) => horaDoDia >= f.de && horaDoDia < f.ate).id };
}

// Mapa de dias × faixas: mediana do desempenho em cada casa.
export function mapaDeHorarios(posts) {
  const casas = DIAS_DA_SEMANA.map(() => FAIXAS_DO_DIA.map(() => []));
  for (const p of posts) {
    const q = quandoFoiPublicado(p.publicado_em);
    casas[q.dia][q.faixa].push(p.indice);
  }
  return casas.map((linha) => linha.map((v) => ({ n: v.length, indice: mediana(v) })));
}

// Frases para o topo de "O que funciona": o que mais sobe e o que mais desce,
// só entre grupos com amostra suficiente.
export function destaques(secoes) {
  const todos = [];
  for (const s of secoes) {
    for (const g of s.grupos) {
      if (!g.pouca && g.indice != null && s.grupos.length > 1) todos.push({ ...g, secao: s.titulo });
    }
  }
  const sobe = todos.filter((g) => g.indice >= 1.15).sort((a, b) => b.indice - a.indice).slice(0, 3);
  const desce = todos.filter((g) => g.indice <= 0.85).sort((a, b) => a.indice - b.indice).slice(0, 2);
  return { sobe, desce };
}

// Números para a tela.
const NUM = new Intl.NumberFormat("pt-BR");
const COMPACTO = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });
export const numero = (n) => (n == null ? "—" : NUM.format(Math.round(n)));
export const compacto = (n) => (n == null ? "—" : Math.abs(n) < 10_000 ? NUM.format(Math.round(n)) : COMPACTO.format(n));
// Eixos e rótulos dos gráficos: tudo no mesmo formato ("850", "5 mil", "10,5 mil").
export const curto = (n) => (n == null ? "—" : Math.abs(n) < 1_000 ? NUM.format(Math.round(n)) : COMPACTO.format(n));
// "Venda de R$ 300 a 500 mil" → "venda de R$ 300 a 500 mil" (só a primeira letra).
export const minuscula = (t) => (t ? t.charAt(0).toLowerCase() + t.slice(1) : t);
export const vezes = (x) => (x == null ? "—" : `${x.toFixed(1).replace(".", ",")}×`);
export const porcento = (x) => (x == null ? "—" : `${(x * 100).toFixed(x < 0.1 ? 1 : 0).replace(".", ",")}%`);

// Nível do desempenho para a etiqueta: acima (≥ 1,3×), na média ou abaixo (≤ 0,7×).
export function nivel(indice) {
  if (indice == null) return null;
  if (indice >= 1.3) return "acima";
  if (indice <= 0.7) return "abaixo";
  return "media";
}
