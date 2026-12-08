// Match LFG: simulação financeira (docs/match/ESPECIFICACAO.md, "Simulação
// financeira"). Funções puras: recebem números e os parâmetros de
// configuracoes.match e devolvem números. Nenhuma taxa fica fixa aqui.
//
// Decisões de 08/12/2026: valor_iptu é anual (divide por 12); IPTU -1 ou 0 e
// condomínio 0 em apartamento ou casa em condomínio contam como "não informado".

export type Pesos = { bolso: number; localizacao: number; formato: number; tamanho: number; gosto: number };

export type Parametros = {
  taxa_juros_anual: number | null;
  sistema: "SAC" | "PRICE";
  prazo_meses: number;
  financiado_max: number | null;
  comprometimento_renda: number;
  itbi_aliquota: number | null;
  cartorio_estimativa: number | null;
  minutos_por_km: number | null;
  pesos: Pesos;
};

// Sem estes o motor não calcula (o gestor preenche na etapa 8).
const OBRIGATORIOS = ["taxa_juros_anual", "financiado_max", "itbi_aliquota", "cartorio_estimativa", "minutos_por_km"] as const;

export function parametrosQueFaltam(p: Partial<Parametros> | null | undefined): string[] {
  if (!p) return ["match"];
  const faltam: string[] = OBRIGATORIOS.filter((k) => typeof p[k] !== "number" || !Number.isFinite(p[k] as number));
  if (!(p.prazo_meses && p.prazo_meses > 0)) faltam.push("prazo_meses");
  if (!(p.comprometimento_renda && p.comprometimento_renda > 0 && p.comprometimento_renda < 1)) faltam.push("comprometimento_renda");
  if (p.sistema !== "SAC" && p.sistema !== "PRICE") faltam.push("sistema");
  if (typeof p.financiado_max === "number" && !(p.financiado_max > 0 && p.financiado_max < 1)) faltam.push("financiado_max");
  return faltam;
}

export const arredondar = (valor: number, casas = 2): number => Math.round(valor * 10 ** casas) / 10 ** casas;

export const taxaMensal = (taxaAnual: number): number => (1 + taxaAnual) ** (1 / 12) - 1;

// Quanto da dívida a 1ª parcela representa: SAC = amortização (1/n) + juros (i);
// Price = parcela fixa.
export function fatorDaParcela(p: Parametros): number {
  const i = taxaMensal(p.taxa_juros_anual as number);
  const n = p.prazo_meses;
  if (p.sistema === "PRICE") return i === 0 ? 1 / n : i / (1 - (1 + i) ** -n);
  return 1 / n + i;
}

export type Dinheiro = {
  entrada: number;
  permuta: number;
  aVista: boolean;
  renda?: number | null; // da faixa de renda (ponto médio)
  parcelaConfortavel?: number | null; // se a pergunta 4 for "qual parcela fica confortável"
};

export type Capacidade = {
  capacidade: number; // valor exato, usado nas contas
  capacidade_tela: number; // arredondada para baixo em múltiplos de R$ 10 mil
  parcela_max: number | null; // null na compra à vista
  limitada_por: "renda" | "entrada" | "a_vista";
  composicao: { entrada: number; permuta: number; financiamento: number };
};

export const arredondarCapacidade = (valor: number): number => Math.max(0, Math.floor(valor / 10_000) * 10_000);

// capacidade = min(entrada + troca + F_renda, V_entrada), com
// F_renda = parcela máxima / fator da parcela e V_entrada = (entrada + troca) / (1 − financiado_max).
// A troca entra junto com a entrada no limite do banco: ela também paga a parte
// que o banco não financia.
export function capacidadeDeCompra(d: Dinheiro, p: Parametros): Capacidade {
  const proprios = d.entrada + d.permuta;
  if (d.aVista) {
    return {
      capacidade: proprios, capacidade_tela: arredondarCapacidade(proprios), parcela_max: null, limitada_por: "a_vista",
      composicao: { entrada: d.entrada, permuta: d.permuta, financiamento: 0 },
    };
  }
  const parcelaMax = d.parcelaConfortavel ?? p.comprometimento_renda * (d.renda ?? 0);
  const financiamentoPelaRenda = parcelaMax / fatorDaParcela(p);
  const pelaRenda = proprios + financiamentoPelaRenda;
  const pelaEntrada = proprios / (1 - (p.financiado_max as number));
  const capacidade = Math.min(pelaRenda, pelaEntrada);
  return {
    capacidade: arredondar(capacidade),
    capacidade_tela: arredondarCapacidade(capacidade),
    parcela_max: arredondar(parcelaMax),
    limitada_por: pelaRenda <= pelaEntrada ? "renda" : "entrada",
    composicao: { entrada: d.entrada, permuta: d.permuta, financiamento: arredondar(capacidade - proprios) },
  };
}

export type ImovelComValores = {
  tipo: string | null;
  valor_venda: number | null;
  valor_promocional?: number | null;
  valor_condominio?: number | null;
  valor_iptu?: number | null;
};

// Promoção só vale quando existe e é menor que o preço.
export function precoDoImovel(i: ImovelComValores): number {
  const venda = Number(i.valor_venda) || 0;
  const promo = Number(i.valor_promocional) || 0;
  return promo > 0 && promo < venda ? promo : venda;
}

export type Custo = {
  preco: number;
  entrada_usada: number;
  financiado: number;
  parcela: number; // 1ª parcela (0 na compra à vista)
  condominio: number | null; // null = não informado
  iptu_mensal: number | null; // null = não informado
  custo_mensal: number; // parcela + condomínio + IPTU que se conhece
  itbi: number;
  cartorio: number;
  dinheiro_na_mao: number;
};

// emCondominio: o condomínio zero só é "não informado" em apartamento ou casa
// em condomínio; numa casa de rua, zero é zero mesmo.
export function custoDoImovel(i: ImovelComValores, d: Dinheiro, p: Parametros, emCondominio: boolean): Custo {
  const preco = precoDoImovel(i);
  const entradaUsada = Math.min(d.entrada, Math.max(preco - d.permuta, 0));
  const financiado = d.aVista ? 0 : Math.max(preco - d.permuta - entradaUsada, 0);
  const parcela = financiado * fatorDaParcela(p);
  const valorCondominio = Number(i.valor_condominio) || 0;
  const condominio = valorCondominio > 0 ? valorCondominio : (i.tipo === "APARTAMENTO" || emCondominio ? null : 0);
  const valorIptu = Number(i.valor_iptu) || 0;
  const iptuMensal = valorIptu > 0 ? valorIptu / 12 : null;
  const itbi = (p.itbi_aliquota as number) * preco;
  const cartorio = p.cartorio_estimativa as number;
  return {
    preco,
    entrada_usada: arredondar(entradaUsada),
    financiado: arredondar(financiado),
    parcela: arredondar(parcela),
    condominio: condominio === null ? null : arredondar(condominio),
    iptu_mensal: iptuMensal === null ? null : arredondar(iptuMensal),
    custo_mensal: arredondar(parcela + (condominio ?? 0) + (iptuMensal ?? 0)),
    itbi: arredondar(itbi),
    cartorio: arredondar(cartorio),
    dinheiro_na_mao: arredondar(entradaUsada + itbi + cartorio),
  };
}

export const AVISO_DE_SIMULACAO = "Simulação estimada. Os valores finais dependem da análise de crédito do banco.";
