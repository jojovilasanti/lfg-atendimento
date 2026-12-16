// Testes da simulação financeira do Match LFG.
// Rodar (Node 24 ou mais novo): node --test supabase/functions/_shared/match/
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  arredondarCapacidade, capacidadeDeCompra, custoDoImovel, fatorDaParcela, type Parametros, parametrosQueFaltam, precoDoImovel, taxaMensal,
} from "./simulacao.ts";

// Taxas só de exemplo: os valores reais o gestor define em configuracoes.match.
const PARAMETROS: Parametros = {
  taxa_juros_anual: 0.11,
  sistema: "SAC",
  prazo_meses: 360,
  financiado_max: 0.8,
  comprometimento_renda: 0.3,
  itbi_aliquota: 0.03,
  cartorio_estimativa: 5_000,
  minutos_por_km: 2.5,
  pesos: { bolso: 30, localizacao: 20, formato: 20, tamanho: 15, gosto: 15 },
};

const perto = (valor: number, esperado: number, folga: number) =>
  assert.ok(Math.abs(valor - esperado) <= folga, `${valor} deveria estar a no máximo ${folga} de ${esperado}`);

describe("parâmetros", () => {
  it("aponta os valores que o gestor ainda não definiu", () => {
    const comoNoBanco = { ...PARAMETROS, taxa_juros_anual: null, financiado_max: null, itbi_aliquota: null, cartorio_estimativa: null, minutos_por_km: null };
    assert.deepEqual(parametrosQueFaltam(comoNoBanco).sort(), ["cartorio_estimativa", "financiado_max", "itbi_aliquota", "minutos_por_km", "taxa_juros_anual"]);
    assert.deepEqual(parametrosQueFaltam(PARAMETROS), []);
    assert.deepEqual(parametrosQueFaltam(null), ["match"]);
  });

  it("recusa percentuais fora de 0 a 1 e sistema desconhecido", () => {
    assert.ok(parametrosQueFaltam({ ...PARAMETROS, financiado_max: 80 }).includes("financiado_max"));
    assert.ok(parametrosQueFaltam({ ...PARAMETROS, comprometimento_renda: 30 }).includes("comprometimento_renda"));
    assert.ok(parametrosQueFaltam({ ...PARAMETROS, sistema: "XYZ" as "SAC" }).includes("sistema"));
  });
});

describe("taxa e parcela", () => {
  it("converte a taxa anual em mensal composta", () => {
    perto(taxaMensal(0.11), 0.008735, 0.000001);
    perto((1 + taxaMensal(0.11)) ** 12 - 1, 0.11, 1e-12);
  });

  it("SAC: 1ª parcela = amortização + juros", () => {
    perto(fatorDaParcela(PARAMETROS), 1 / 360 + taxaMensal(0.11), 1e-12);
  });

  it("Price: parcela fixa, menor que a 1ª do SAC", () => {
    const i = taxaMensal(0.11);
    const price = fatorDaParcela({ ...PARAMETROS, sistema: "PRICE" });
    perto(price, i / (1 - (1 + i) ** -360), 1e-12);
    assert.ok(price < fatorDaParcela(PARAMETROS));
  });
});

describe("capacidade de compra", () => {
  it("caso de conferência: renda R$ 15.300, entrada R$ 100 mil, 360 meses e 11% ao ano", () => {
    const c = capacidadeDeCompra({ renda: 15_300, entrada: 100_000, permuta: 0, aVista: false }, PARAMETROS);
    perto(c.parcela_max as number, 4_600, 15);
    perto(c.capacidade, 500_000, 5_000);
    assert.equal(c.capacidade_tela % 10_000, 0);
    assert.ok(c.capacidade_tela <= c.capacidade);
    assert.equal(c.composicao.entrada + c.composicao.permuta + c.composicao.financiamento, c.capacidade);
  });

  it("limita pela entrada quando a renda permitiria mais", () => {
    const c = capacidadeDeCompra({ renda: 100_000, entrada: 50_000, permuta: 0, aVista: false }, PARAMETROS);
    assert.equal(c.limitada_por, "entrada");
    perto(c.capacidade, 250_000, 0.01);
  });

  it("a troca conta como entrada no limite do banco", () => {
    const c = capacidadeDeCompra({ renda: 100_000, entrada: 0, permuta: 300_000, aVista: false }, PARAMETROS);
    perto(c.capacidade, 1_500_000, 0.01);
    assert.equal(c.composicao.permuta, 300_000);
  });

  it("à vista: entrada + troca, sem parcela", () => {
    const c = capacidadeDeCompra({ renda: null, entrada: 300_000, permuta: 75_000, aVista: true }, PARAMETROS);
    assert.equal(c.capacidade, 375_000);
    assert.equal(c.parcela_max, null);
    assert.equal(c.limitada_por, "a_vista");
  });

  it("parcela confortável no lugar da renda", () => {
    const c = capacidadeDeCompra({ parcelaConfortavel: 3_000, entrada: 200_000, permuta: 0, aVista: false }, PARAMETROS);
    assert.equal(c.parcela_max, 3_000);
    perto(c.capacidade, 200_000 + 3_000 / fatorDaParcela(PARAMETROS), 0.01);
  });

  it("arredonda para baixo em múltiplos de R$ 10 mil", () => {
    assert.equal(arredondarCapacidade(498_765), 490_000);
    assert.equal(arredondarCapacidade(500_000), 500_000);
    assert.equal(arredondarCapacidade(-5), 0);
  });
});

describe("custo do imóvel", () => {
  const dinheiro = { renda: 15_300, entrada: 100_000, permuta: 0, aVista: false };

  it("usa o preço promocional só quando é menor", () => {
    assert.equal(precoDoImovel({ tipo: "CASA", valor_venda: 400_000, valor_promocional: 380_000 }), 380_000);
    assert.equal(precoDoImovel({ tipo: "CASA", valor_venda: 400_000, valor_promocional: 420_000 }), 400_000);
    assert.equal(precoDoImovel({ tipo: "CASA", valor_venda: 400_000, valor_promocional: 0 }), 400_000);
  });

  it("parcela, condomínio, IPTU anual dividido por 12 e dinheiro na mão", () => {
    const c = custoDoImovel({ tipo: "APARTAMENTO", valor_venda: 400_000, valor_condominio: 500, valor_iptu: 1_200 }, dinheiro, PARAMETROS, true);
    assert.equal(c.financiado, 300_000);
    perto(c.parcela, 300_000 * (1 / 360 + taxaMensal(0.11)), 0.01);
    assert.equal(c.condominio, 500);
    assert.equal(c.iptu_mensal, 100);
    perto(c.custo_mensal, c.parcela + 500 + 100, 0.02);
    assert.equal(c.itbi, 12_000);
    assert.equal(c.dinheiro_na_mao, 100_000 + 12_000 + 5_000);
  });

  it("IPTU -1 ou 0 é não informado", () => {
    assert.equal(custoDoImovel({ tipo: "CASA", valor_venda: 400_000, valor_iptu: -1 }, dinheiro, PARAMETROS, false).iptu_mensal, null);
    assert.equal(custoDoImovel({ tipo: "CASA", valor_venda: 400_000, valor_iptu: 0 }, dinheiro, PARAMETROS, false).iptu_mensal, null);
  });

  it("condomínio zero: não informado em apartamento e casa de condomínio; zero na casa de rua", () => {
    assert.equal(custoDoImovel({ tipo: "APARTAMENTO", valor_venda: 400_000, valor_condominio: 0 }, dinheiro, PARAMETROS, true).condominio, null);
    assert.equal(custoDoImovel({ tipo: "CASA", valor_venda: 400_000, valor_condominio: 0 }, dinheiro, PARAMETROS, true).condominio, null);
    assert.equal(custoDoImovel({ tipo: "CASA", valor_venda: 400_000, valor_condominio: 0 }, dinheiro, PARAMETROS, false).condominio, 0);
  });

  it("entrada maior que o preço: usa só o necessário e não financia", () => {
    const c = custoDoImovel({ tipo: "CASA", valor_venda: 300_000 }, { ...dinheiro, entrada: 400_000 }, PARAMETROS, false);
    assert.equal(c.entrada_usada, 300_000);
    assert.equal(c.financiado, 0);
    assert.equal(c.parcela, 0);
  });

  it("a troca abate do valor financiado", () => {
    const c = custoDoImovel({ tipo: "CASA", valor_venda: 500_000 }, { ...dinheiro, permuta: 150_000 }, PARAMETROS, false);
    assert.equal(c.financiado, 250_000);
  });

  it("à vista: sem financiamento; o dinheiro na mão é o preço menos a troca, mais ITBI e cartório", () => {
    const c = custoDoImovel({ tipo: "CASA", valor_venda: 350_000 }, { entrada: 400_000, permuta: 50_000, aVista: true }, PARAMETROS, false);
    assert.equal(c.financiado, 0);
    assert.equal(c.dinheiro_na_mao, 300_000 + 10_500 + 5_000);
  });
});
