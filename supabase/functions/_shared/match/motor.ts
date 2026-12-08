// Match LFG: motor de compatibilidade (docs/match/ESPECIFICACAO.md, "Motor de
// compatibilidade" e "Swipe e etiquetas"). Função pura: respostas + imóvel +
// parâmetros → nota de 0 a 100, nota de cada bloco e motivos. Os textos dos
// motivos saem só dos números calculados aqui, nunca de dado inventado.
import { type Faixa, FAIXAS_ENTRADA, FAIXAS_PARCELA, FAIXAS_PERMUTA, FAIXAS_RENDA, type Respostas, valorDaFaixa } from "./prova.ts";
import {
  arredondar, type Capacidade, capacidadeDeCompra, type Custo, custoDoImovel, type Dinheiro, type ImovelComValores, type Parametros,
  type Pesos, precoDoImovel,
} from "./simulacao.ts";

export type ImovelDoMatch = ImovelComValores & {
  codigo: string;
  titulo?: string | null;
  cidade: string | null;
  bairro: string | null;
  dormitorios: number | null;
  suites: number | null;
  vagas: number | null;
  latitude: number | null;
  longitude: number | null;
  foto_principal?: string | null;
  fotos?: string[] | null;
  // true quando a coordenada veio do centro do bairro (completarCoordenadas)
  coordenada_aproximada?: boolean;
  // de match_imovel_perfil
  etiquetas: string[];
  aceita_permuta: boolean;
  tipos_permuta: string[];
  ativo_no_match: boolean;
};

export type Ponto = { lat: number; lng: number };

export const RESIDENCIAIS = new Set(["CASA", "APARTAMENTO", "TWO STORY HOUSE"]);
// Decisão de 08/12/2026: o match mostra só imóveis de Campo Grande.
export const CIDADE_DO_MATCH = "campo-grande";
export const BLOCOS = ["bolso", "localizacao", "formato", "tamanho", "gosto"] as const;
export type Bloco = (typeof BLOCOS)[number];

// Tolerância do "Quase dentro do orçamento": até 110% da capacidade.
export const LIMITE_QUASE = 1.1;
export const NOTA_MINIMA = 70;

export const NOME_DA_ETIQUETA: Record<string, string> = {
  piscina: "piscina",
  area_gourmet: "área gourmet",
  quintal: "quintal",
  condominio: "condomínio",
  terrea: "casa térrea",
  sobrado: "sobrado",
  mobiliado: "mobília",
  suite_master: "suíte master",
  ar_condicionado: "ar-condicionado",
  aceita_pet: "aceita pet",
  lazer_completo: "lazer completo",
};

// Etiquetas que dizem o formato do imóvel (casa térrea, sobrado, condomínio).
export const ETIQUETAS_DE_FORMATO = new Set(["terrea", "sobrado", "condominio"]);

// --- Perfil da pessoa ---------------------------------------------------------

export type Perfil = {
  dinheiro: Dinheiro;
  capacidade: Capacidade;
  minQuartos: number;
  escada: boolean;
  soComTroca: boolean;
  tipoTroca: string | null;
  formato: NonNullable<Respostas["formato"]>;
  lugar: Ponto | null;
  bairrosPreferidos: string[]; // chaves (slugDoBairro)
  preferencias: Record<string, number>; // etiquetas com saldo acima de 0,5 no swipe
  pesos: Pesos; // já com as perguntas de troca; sem a redistribuição
};

// Casal conta como 1 quarto: pessoas − 1, no mínimo 1.
export const minimoDeQuartos = (pessoas: number | undefined): number => Math.max(1, (pessoas ?? 1) - 1);

// "2 quartos perto do trabalho" passa 5 pontos de Tamanho para Localização;
// "valor mais baixo" passa 5 de Gosto para Cabe no bolso. A soma continua 100.
export function pesosDaProva(base: Pesos, r: Respostas): Pesos {
  const p = { ...base };
  const passar = (de: Bloco, para: Bloco, pontos: number) => {
    const n = Math.min(pontos, p[de]);
    p[de] -= n;
    p[para] += n;
  };
  if (r.troca_espaco === "perto") passar("tamanho", "localizacao", 5);
  if (r.troca_lazer === "valor") passar("gosto", "bolso", 5);
  return p;
}

const faixa = (faixas: Faixa[], id: string | undefined) => valorDaFaixa(faixas, id) ?? 0;

export function dinheiroDasRespostas(r: Respostas): Dinheiro {
  const temTroca = Boolean(r.permuta && r.permuta.tipo !== "nao");
  return {
    entrada: faixa(FAIXAS_ENTRADA, r.entrada_faixa),
    permuta: temTroca ? faixa(FAIXAS_PERMUTA, r.permuta?.valor_faixa) : 0,
    // "Ainda não sei" segue como financiamento, que é o caso mais comum.
    aVista: r.pagamento === "a_vista",
    renda: valorDaFaixa(FAIXAS_RENDA, r.renda_faixa),
    parcelaConfortavel: valorDaFaixa(FAIXAS_PARCELA, r.parcela_faixa),
  };
}

export function montarPerfil(
  r: Respostas, p: Parametros,
  extras: { lugar?: Ponto | null; preferencias?: Record<string, number> } = {},
): Perfil {
  const dinheiro = dinheiroDasRespostas(r);
  const temTroca = Boolean(r.permuta && r.permuta.tipo !== "nao");
  return {
    dinheiro,
    capacidade: capacidadeDeCompra(dinheiro, p),
    minQuartos: minimoDeQuartos(r.familia?.pessoas),
    escada: Boolean(r.familia?.escada),
    soComTroca: temTroca && Boolean(r.permuta?.so_com_troca),
    tipoTroca: temTroca ? (r.permuta?.tipo ?? null) : null,
    formato: r.formato ?? {},
    lugar: extras.lugar ?? null,
    bairrosPreferidos: (r.bairros_preferidos ?? []).map(slugDoBairro),
    preferencias: extras.preferencias ?? {},
    pesos: pesosDaProva(p.pesos, r),
  };
}

// --- Passo 1: eliminatórios ---------------------------------------------------

export type MotivoDeFora =
  | "tipo_fora" | "outra_cidade" | "fora_do_match" | "sem_preco" | "acima_do_orcamento" | "parcela_alta"
  | "poucos_quartos" | "escada" | "nao_aceita_troca";

export type Triagem = { fora: MotivoDeFora } | { fora: null; grupo: "match" | "quase"; custo: Custo };

export const emCondominio = (i: ImovelDoMatch) => i.tipo === "APARTAMENTO" || i.etiquetas.includes("condominio");

export function triar(i: ImovelDoMatch, perfil: Perfil, p: Parametros): Triagem {
  if (!RESIDENCIAIS.has(i.tipo ?? "")) return { fora: "tipo_fora" };
  if (slugDoBairro(i.cidade) !== CIDADE_DO_MATCH) return { fora: "outra_cidade" };
  if (!i.ativo_no_match) return { fora: "fora_do_match" };
  const preco = precoDoImovel(i);
  if (!(preco > 0)) return { fora: "sem_preco" };
  const capacidade = perfil.capacidade.capacidade;
  if (preco > capacidade * LIMITE_QUASE) return { fora: "acima_do_orcamento" };
  const grupo = preco > capacidade ? "quase" : "match";
  const custo = custoDoImovel(i, perfil.dinheiro, p, emCondominio(i));
  // A parcela segue a mesma tolerância do preço no grupo "quase".
  const parcelaMax = perfil.capacidade.parcela_max;
  if (parcelaMax !== null && custo.parcela > parcelaMax * (grupo === "quase" ? LIMITE_QUASE : 1) + 0.5) return { fora: "parcela_alta" };
  if ((i.dormitorios ?? 0) < perfil.minQuartos) return { fora: "poucos_quartos" };
  if (perfil.escada && i.etiquetas.includes("sobrado")) return { fora: "escada" };
  if (perfil.soComTroca) {
    const aceitaEsteTipo = i.tipos_permuta.length === 0 || (perfil.tipoTroca !== null && i.tipos_permuta.includes(perfil.tipoTroca));
    if (!i.aceita_permuta || !aceitaEsteTipo) return { fora: "nao_aceita_troca" };
  }
  return { fora: null, grupo, custo };
}

// --- Passo 2: encaixe de cada bloco (0 a 1) ------------------------------------

const entre0e1 = (n: number) => Math.min(1, Math.max(0, n));

// 1 até 85% da capacidade; cai em linha reta até 0 em 100%.
export const encaixeBolso = (preco: number, capacidade: number): number =>
  capacidade > 0 ? entre0e1((1 - preco / capacidade) / 0.15) : 0;

// 1 até 15 min; 0 a partir de 40 min; +0,2 se o bairro é um dos preferidos.
export const encaixeLocalizacao = (minutos: number | null, bairroPreferido: boolean): number =>
  minutos === null ? 0 : entre0e1((40 - minutos) / 25 + (bairroPreferido ? 0.2 : 0));

// Fração das escolhas de formato que o imóvel atende. Quem marcou as duas
// opções (ou nenhuma) de um item não tem preferência nele.
export function itensDeFormato(i: ImovelDoMatch, formato: Perfil["formato"]): { item: string; quer: string; tem: string }[] {
  const apartamento = i.tipo === "APARTAMENTO";
  const doImovel: Record<string, string | null> = {
    tipo: apartamento ? "apartamento" : "casa",
    andares: apartamento ? null : i.etiquetas.includes("sobrado") ? "sobrado" : "terrea",
    local: apartamento || i.etiquetas.includes("condominio") ? "condominio" : "rua",
  };
  const itens: { item: string; quer: string; tem: string }[] = [];
  for (const item of ["tipo", "andares", "local"] as const) {
    const escolhas = formato[item] ?? [];
    const tem = doImovel[item];
    if (escolhas.length !== 1 || tem === null) continue;
    itens.push({ item, quer: escolhas[0], tem });
  }
  return itens;
}

export function encaixeFormato(i: ImovelDoMatch, formato: Perfil["formato"]): number {
  const itens = itensDeFormato(i, formato);
  return itens.length === 0 ? 1 : itens.filter((x) => x.quer === x.tem).length / itens.length;
}

// 0,6 no mínimo de quartos; +0,2 por quarto a mais; +0,2 com suíte; +0,2 com 2 vagas ou mais.
export const encaixeTamanho = (i: ImovelDoMatch, minQuartos: number): number =>
  entre0e1(0.6 + 0.2 * Math.max(0, (i.dormitorios ?? 0) - minQuartos) + ((i.suites ?? 0) >= 1 ? 0.2 : 0) + ((i.vagas ?? 0) >= 2 ? 0.2 : 0));

// Média do saldo (−1 a 2) das etiquetas preferidas que o imóvel tem, levada
// para 0–1 (saldo ÷ 2). Sem nenhuma delas, 0.
export function encaixeGosto(etiquetas: string[], preferencias: Record<string, number>): number {
  const saldos = etiquetas.filter((e) => e in preferencias).map((e) => preferencias[e]);
  return saldos.length === 0 ? 0 : entre0e1(saldos.reduce((a, b) => a + b, 0) / saldos.length / 2);
}

// Bloco sem informação (sem swipe, sem lugar informado) sai, e o peso dele é
// dividido entre os outros na mesma proporção. A soma continua 100.
export function pesosFinais(pesos: Pesos, ativos: Record<Bloco, boolean>): Pesos {
  const soma = BLOCOS.reduce((t, b) => t + (ativos[b] ? pesos[b] : 0), 0);
  const final = { ...pesos };
  for (const b of BLOCOS) final[b] = ativos[b] && soma > 0 ? (pesos[b] * 100) / soma : 0;
  return final;
}

// --- Distância (sem API de rotas no MVP) --------------------------------------

export function distanciaKm(a: Ponto, b: Ponto): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

// Mesma chave do painel (painel/src/bairros.js) e do site: sem acento, minúsculas, hífens.
export function slugDoBairro(nome: string | null | undefined): string {
  return String(nome ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}

export function chaveDoBairro(nome: string | null | undefined, equivalentes: { de_chave: string; para_nome: string }[] = []): string {
  const troca = new Map(equivalentes.map((e) => [slugDoBairro(e.de_chave), slugDoBairro(e.para_nome)]));
  let chave = slugDoBairro(nome);
  for (let n = 0; n < 3 && troca.has(chave) && troca.get(chave) !== chave; n += 1) chave = troca.get(chave) as string;
  return chave;
}

// O lugar informado vira a média das coordenadas dos imóveis do mesmo bairro.
export function centroDoBairro(
  bairro: string | null | undefined,
  imoveis: { bairro: string | null; latitude: number | null; longitude: number | null }[],
  equivalentes: { de_chave: string; para_nome: string }[] = [],
): Ponto | null {
  const chave = chaveDoBairro(bairro, equivalentes);
  if (!chave) return null;
  const pontos = imoveis.filter((i) => i.latitude && i.longitude && chaveDoBairro(i.bairro, equivalentes) === chave);
  if (pontos.length === 0) return null;
  return {
    lat: pontos.reduce((t, i) => t + (i.latitude as number), 0) / pontos.length,
    lng: pontos.reduce((t, i) => t + (i.longitude as number), 0) / pontos.length,
  };
}

const temCoordenada = (i: { latitude: number | null; longitude: number | null }) => Boolean(i.latitude && i.longitude);

// Decisão de 08/12/2026: imóvel sem coordenada (vazia ou 0,0) usa o centro do
// bairro dele, calculado com os outros imóveis da mesma cidade.
export function completarCoordenadas<T extends ImovelDoMatch>(imoveis: T[], equivalentes: { de_chave: string; para_nome: string }[] = []): T[] {
  return imoveis.map((i) => {
    if (temCoordenada(i)) return i;
    const vizinhos = imoveis.filter((v) => v !== i && temCoordenada(v) && slugDoBairro(v.cidade) === slugDoBairro(i.cidade));
    const centro = centroDoBairro(i.bairro, vizinhos, equivalentes);
    return centro ? { ...i, latitude: centro.lat, longitude: centro.lng, coordenada_aproximada: true } : { ...i, latitude: null, longitude: null };
  });
}

export const minutosAte = (i: ImovelDoMatch, lugar: Ponto | null, minutosPorKm: number): number | null =>
  lugar && i.latitude && i.longitude ? Math.round(distanciaKm({ lat: i.latitude, lng: i.longitude }, lugar) * minutosPorKm) : null;

// --- Passo 3: nota e motivos ---------------------------------------------------

export type NotaDoBloco = { peso: number; encaixe: number; pontos: number };
export type Motivo = { bloco: Bloco; texto: string };

export type Avaliacao = {
  codigo: string;
  grupo: "match" | "quase";
  nota: number;
  rotulo: string | null;
  notas_bloco: Record<Bloco, NotaDoBloco>;
  motivos: { a_favor: Motivo[]; contra: Motivo | null };
  custo: Custo;
  minutos: number | null;
};

export const rotuloDaNota = (nota: number): string | null =>
  nota >= 90 ? "Encaixe excelente" : nota >= 80 ? "Encaixe muito bom" : nota >= NOTA_MINIMA ? "Encaixe bom" : null;

const reais = (n: number) => `R$ ${Math.round(n).toLocaleString("pt-BR")}`;
const lista = (itens: string[], conjuncao = "e") => (itens.length <= 1 ? itens.join("") : `${itens.slice(0, -1).join(", ")} ${conjuncao} ${itens[itens.length - 1]}`);
const comMaiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const NOME_DO_FORMATO: Record<string, string> = { casa: "casa", apartamento: "apartamento", terrea: "térrea", sobrado: "sobrado", condominio: "em condomínio", rua: "de rua" };

function textoAFavor(b: Bloco, i: ImovelDoMatch, perfil: Perfil, a: Omit<Avaliacao, "motivos">): string | null {
  const { custo } = a;
  switch (b) {
    case "bolso": {
      const max = perfil.capacidade.parcela_max;
      if (max === null) return `Custa ${reais(perfil.capacidade.capacidade - custo.preco)} a menos que o seu limite.`;
      return max - custo.parcela >= 1 ? `Parcela ${reais(max - custo.parcela)} abaixo do seu limite.` : null;
    }
    case "localizacao":
      return a.minutos === null ? null : `Cerca de ${a.minutos} min do lugar que você informou.`;
    case "formato": {
      const certos = itensDeFormato(i, perfil.formato).filter((x) => x.quer === x.tem).map((x) => NOME_DO_FORMATO[x.tem]);
      return certos.length ? `${comMaiuscula(lista(certos))}, como você pediu.` : null;
    }
    case "tamanho": {
      const partes = [`${i.dormitorios} quarto${i.dormitorios === 1 ? "" : "s"}`];
      if ((i.suites ?? 0) > 0) partes.push(`${i.suites} suíte${i.suites === 1 ? "" : "s"}`);
      if ((i.vagas ?? 0) > 0) partes.push(`${i.vagas} vaga${i.vagas === 1 ? "" : "s"}`);
      return `${lista(partes)}.`.replace(/^./, (c) => c.toUpperCase());
    }
    case "gosto": {
      const curtidas = i.etiquetas.filter((e) => e in perfil.preferencias).map((e) => NOME_DA_ETIQUETA[e] ?? e);
      return curtidas.length ? `Tem ${lista(curtidas)}, que você curtiu.` : null;
    }
  }
}

function textoContra(b: Bloco, i: ImovelDoMatch, perfil: Perfil, a: Omit<Avaliacao, "motivos">): string | null {
  const { custo } = a;
  switch (b) {
    case "bolso": {
      const cap = perfil.capacidade.capacidade;
      if (custo.preco > cap) return `Fica ${reais(custo.preco - cap)} acima do seu limite.`;
      return `Usa ${Math.round((custo.preco / cap) * 100)}% do valor que você pode buscar.`;
    }
    case "localizacao":
      return a.minutos === null ? null : `Cerca de ${a.minutos} min do lugar que você informou.`;
    case "formato": {
      const errados = itensDeFormato(i, perfil.formato).filter((x) => x.quer !== x.tem);
      return errados.length ? `É ${lista(errados.map((x) => NOME_DO_FORMATO[x.tem]))}, e você preferiu ${lista(errados.map((x) => NOME_DO_FORMATO[x.quer]))}.` : null;
    }
    case "tamanho":
      if ((i.dormitorios ?? 0) <= perfil.minQuartos && !((i.suites ?? 0) > 0)) return "Tem só os quartos que você precisa, sem suíte.";
      if ((i.dormitorios ?? 0) <= perfil.minQuartos) return "Tem só os quartos que você precisa.";
      return (i.vagas ?? 0) < 2 ? "Tem menos de 2 vagas de garagem." : null;
    case "gosto": {
      // Térrea, sobrado e condomínio já entram no bloco Formato (pergunta 6):
      // "Não tem sobrado" numa casa térrea seria um defeito que não é defeito.
      const faltam = Object.keys(perfil.preferencias).filter((e) => !i.etiquetas.includes(e) && !ETIQUETAS_DE_FORMATO.has(e)).map((e) => NOME_DA_ETIQUETA[e] ?? e);
      return faltam.length ? `Não tem ${lista(faltam.slice(0, 2), "nem")}.` : null;
    }
  }
}

export function avaliar(i: ImovelDoMatch, perfil: Perfil, p: Parametros): Avaliacao | { codigo: string; fora: MotivoDeFora } {
  const triagem = triar(i, perfil, p);
  if (triagem.fora !== null) return { codigo: i.codigo, fora: triagem.fora };
  const { custo, grupo } = triagem;
  const minutos = minutosAte(i, perfil.lugar, p.minutos_por_km as number);
  const pesos = pesosFinais(perfil.pesos, {
    bolso: true, formato: true, tamanho: true,
    localizacao: perfil.lugar !== null,
    gosto: Object.keys(perfil.preferencias).length > 0,
  });
  const encaixes: Record<Bloco, number> = {
    bolso: encaixeBolso(custo.preco, perfil.capacidade.capacidade),
    localizacao: encaixeLocalizacao(minutos, perfil.bairrosPreferidos.includes(slugDoBairro(i.bairro))),
    formato: encaixeFormato(i, perfil.formato),
    tamanho: encaixeTamanho(i, perfil.minQuartos),
    gosto: encaixeGosto(i.etiquetas, perfil.preferencias),
  };
  const notas_bloco = Object.fromEntries(BLOCOS.map((b) => [b, {
    peso: arredondar(pesos[b], 1), encaixe: arredondar(encaixes[b], 3), pontos: arredondar(pesos[b] * encaixes[b], 1),
  }])) as Record<Bloco, NotaDoBloco>;
  const nota = Math.round(BLOCOS.reduce((t, b) => t + pesos[b] * encaixes[b], 0));
  const base = { codigo: i.codigo, grupo, nota, rotulo: rotuloDaNota(nota), notas_bloco, custo, minutos };

  // Os 2 blocos que mais somaram e o que mais tirou (com pelo menos 3 pontos perdidos).
  const ativos = BLOCOS.filter((b) => pesos[b] > 0);
  const aFavor = [...ativos].sort((x, y) => pesos[y] * encaixes[y] - pesos[x] * encaixes[x])
    .filter((b) => encaixes[b] > 0)
    .map((b) => ({ bloco: b, texto: textoAFavor(b, i, perfil, base) }))
    .filter((m): m is Motivo => m.texto !== null)
    .slice(0, 2);
  const pior = [...ativos].sort((x, y) => pesos[y] * (1 - encaixes[y]) - pesos[x] * (1 - encaixes[x]))[0];
  const textoPior = pior && pesos[pior] * (1 - encaixes[pior]) >= 3 ? textoContra(pior, i, perfil, base) : null;
  return { ...base, motivos: { a_favor: aFavor, contra: textoPior ? { bloco: pior, texto: textoPior } : null } };
}

// --- Resultado -----------------------------------------------------------------

export type Resultado = {
  matches: Avaliacao[]; // até 5, nota a partir de 70
  quase: Avaliacao[]; // até 2, entre 100% e 110% da capacidade
  fora: Partial<Record<MotivoDeFora | "nota_baixa", number>>;
};

export function recomendar(imoveis: ImovelDoMatch[], perfil: Perfil, p: Parametros, limites = { matches: 5, quase: 2 }): Resultado {
  const fora: Resultado["fora"] = {};
  const dentro: Avaliacao[] = [];
  const quase: Avaliacao[] = [];
  for (const i of imoveis) {
    const a = avaliar(i, perfil, p);
    if ("fora" in a) fora[a.fora] = (fora[a.fora] ?? 0) + 1;
    else if (a.grupo === "quase") quase.push(a);
    else if (a.nota >= NOTA_MINIMA) dentro.push(a);
    else fora.nota_baixa = (fora.nota_baixa ?? 0) + 1;
  }
  const ordem = (x: Avaliacao, y: Avaliacao) => y.nota - x.nota || x.custo.preco - y.custo.preco || x.codigo.localeCompare(y.codigo);
  return { matches: dentro.sort(ordem).slice(0, limites.matches), quase: quase.sort(ordem).slice(0, limites.quase), fora };
}

// --- Swipe ---------------------------------------------------------------------

export type Gesto = { codigo: string; acao: "passar" | "curtir" | "amei" };
const VALOR_DO_GESTO = { passar: -1, curtir: 1, amei: 2 } as const;

// Saldo de cada etiqueta = soma dos gestos ÷ cartões em que ela apareceu
// (fica entre −1 e 2). Acima de 0,5 vira preferência oculta.
export function preferenciasDoSwipe(gestos: Gesto[], etiquetasDe: Record<string, string[]>): { saldos: Record<string, number>; preferidas: Record<string, number> } {
  const soma: Record<string, number> = {};
  const vezes: Record<string, number> = {};
  for (const g of gestos) {
    for (const e of etiquetasDe[g.codigo] ?? []) {
      soma[e] = (soma[e] ?? 0) + VALOR_DO_GESTO[g.acao];
      vezes[e] = (vezes[e] ?? 0) + 1;
    }
  }
  const saldos = Object.fromEntries(Object.keys(soma).map((e) => [e, arredondar(soma[e] / vezes[e], 3)]));
  const preferidas = Object.fromEntries(Object.entries(saldos).filter(([, s]) => s > 0.5));
  return { saldos, preferidas };
}

export type Cartao = { codigo: string; foto: string; tipo: string | null; dormitorios: number | null; bairro: string | null; etiquetas: string[] };

// Candidatos: passam nos eliminatórios (até 110% da capacidade) e têm foto.
export function candidatosDoSwipe(imoveis: ImovelDoMatch[], perfil: Perfil, p: Parametros): ImovelDoMatch[] {
  return imoveis.filter((i) => (i.foto_principal || (i.fotos ?? []).length > 0) && triar(i, perfil, p).fora === null);
}

// Escolha gulosa: a cada cartão, o candidato que traz mais etiquetas ainda não
// mostradas; no empate, outro tipo e outro bairro que o cartão anterior. Para em
// 20 cartões; com menos de 8 candidatos não há swipe (lista vazia).
export function escolherCartoes(candidatos: ImovelDoMatch[], maximo = 20, minimo = 8): Cartao[] {
  if (candidatos.length < minimo) return [];
  const restantes = [...candidatos].sort((x, y) => x.codigo.localeCompare(y.codigo));
  const vistas = new Set<string>();
  const escolhidos: ImovelDoMatch[] = [];
  while (escolhidos.length < maximo && restantes.length > 0) {
    const anterior = escolhidos[escolhidos.length - 1];
    let melhor = 0;
    let melhorPontos = -Infinity;
    restantes.forEach((c, n) => {
      const novas = c.etiquetas.filter((e) => !vistas.has(e)).length;
      const variedade = anterior ? (c.tipo !== anterior.tipo ? 0.5 : 0) + (slugDoBairro(c.bairro) !== slugDoBairro(anterior.bairro) ? 0.25 : 0) : 0;
      const pontos = novas + variedade;
      if (pontos > melhorPontos) {
        melhor = n;
        melhorPontos = pontos;
      }
    });
    const [c] = restantes.splice(melhor, 1);
    c.etiquetas.forEach((e) => vistas.add(e));
    escolhidos.push(c);
  }
  return escolhidos.map((c) => ({
    codigo: c.codigo, foto: c.foto_principal || (c.fotos ?? [])[0], tipo: c.tipo, dormitorios: c.dormitorios, bairro: c.bairro, etiquetas: c.etiquetas,
  }));
}
