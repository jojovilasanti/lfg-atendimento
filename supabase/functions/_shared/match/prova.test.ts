// Testes da prova do Match LFG: faixas, validação e perfis prontos.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  FAIXAS_ENTRADA, FAIXAS_RENDA, financeiroCompleto, PERFIS, PERGUNTAS, primeiraPerguntaEmBranco, temperaturaDoLead, validarRespostas, valorDaFaixa,
} from "./prova.ts";

const COMPLETAS = {
  objetivo: "morar",
  pagamento: "financiamento",
  entrada_faixa: "100_200",
  usa_fgts: true,
  renda_faixa: "12_18",
  permuta: { tipo: "carro", valor_faixa: "ate_50", so_com_troca: false },
  formato: { tipo: ["casa"], andares: ["terrea"], local: ["condominio", "rua"] },
  familia: { pessoas: 4, pet: true, escada: false },
  troca_espaco: "perto",
  troca_lazer: "valor",
  rotina: { bairro: "Centro", mudar: "6_meses" },
  bairros_preferidos: ["Carandá Bosque"],
};

describe("faixas", () => {
  it("usa o ponto médio, e a última faixa usa o limite de baixo", () => {
    assert.equal(valorDaFaixa(FAIXAS_ENTRADA, "100_200"), 150_000);
    assert.equal(valorDaFaixa(FAIXAS_ENTRADA, "ate_50"), 25_000);
    assert.equal(valorDaFaixa(FAIXAS_ENTRADA, "mais_400"), 400_000);
    assert.equal(valorDaFaixa(FAIXAS_RENDA, "mais_25"), 25_000);
    assert.equal(valorDaFaixa(FAIXAS_RENDA, "inexistente"), null);
  });

  it("tem 10 perguntas, na ordem", () => {
    assert.deepEqual(PERGUNTAS.map((p) => p.numero), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
});

describe("validação das respostas", () => {
  it("aceita respostas completas e válidas", () => {
    const v = validarRespostas(COMPLETAS);
    assert.equal(v.ok, true);
    if (v.ok) assert.deepEqual(v.respostas, COMPLETAS);
  });

  it("aceita respostas parciais", () => {
    assert.equal(validarRespostas({ objetivo: "investir" }).ok, true);
    assert.equal(validarRespostas({}).ok, true);
  });

  it("recusa opção fora da prova", () => {
    const v = validarRespostas({ renda_faixa: "15300" });
    assert.equal(v.ok, false);
    if (!v.ok) assert.deepEqual(v.erros, ["renda_faixa: opção inválida"]);
  });

  it("recusa campo desconhecido, inclusive valor exato de renda", () => {
    const v = validarRespostas({ renda: 15_300 });
    assert.equal(v.ok, false);
  });

  it("recusa número de pessoas fora de 1 a 10", () => {
    assert.equal(validarRespostas({ familia: { pessoas: 0 } }).ok, false);
    assert.equal(validarRespostas({ familia: { pessoas: 11 } }).ok, false);
    assert.equal(validarRespostas({ familia: { pessoas: 2.5 } }).ok, false);
  });

  it("recusa formato, bairro e tipos errados", () => {
    assert.equal(validarRespostas({ formato: { tipo: ["chacara"] } }).ok, false);
    assert.equal(validarRespostas({ rotina: { bairro: "x".repeat(81) } }).ok, false);
    assert.equal(validarRespostas({ usa_fgts: "sim" }).ok, false);
    assert.equal(validarRespostas([1, 2]).ok, false);
    assert.equal(validarRespostas(null).ok, false);
  });

  it("sem troca, descarta valor e 'só com troca'", () => {
    const v = validarRespostas({ permuta: { tipo: "nao", valor_faixa: "ate_50", so_com_troca: true } });
    assert.equal(v.ok, true);
    if (v.ok) assert.deepEqual(v.respostas.permuta, { tipo: "nao" });
  });
});

describe("perfis prontos e andamento", () => {
  it("cada perfil leva à primeira pergunta em branco", () => {
    assert.equal(primeiraPerguntaEmBranco(PERFIS.primeiro.respostas), 3);
    assert.equal(primeiraPerguntaEmBranco(PERFIS.familia.respostas), 2);
    assert.equal(primeiraPerguntaEmBranco(PERFIS.troca.respostas), 2);
    assert.equal(primeiraPerguntaEmBranco(PERFIS.investir.respostas), 3);
    assert.equal(primeiraPerguntaEmBranco(COMPLETAS), null);
  });

  it("à vista não precisa da renda para a prévia", () => {
    assert.equal(financeiroCompleto({ objetivo: "investir", pagamento: "a_vista", entrada_faixa: "mais_400", permuta: { tipo: "nao" } }), true);
    assert.equal(financeiroCompleto({ objetivo: "morar", pagamento: "financiamento", entrada_faixa: "ate_50", permuta: { tipo: "nao" } }), false);
  });

  it("troca sem valor ainda não está respondida", () => {
    assert.equal(financeiroCompleto({ objetivo: "morar", pagamento: "a_vista", entrada_faixa: "ate_50", permuta: { tipo: "imovel" } }), false);
  });

  it("temperatura do lead pela data de mudança", () => {
    assert.equal(temperaturaDoLead("ja"), "quente");
    assert.equal(temperaturaDoLead("6_meses"), "morno");
    assert.equal(temperaturaDoLead("1_ano"), "frio");
    assert.equal(temperaturaDoLead(undefined), null);
  });
});
