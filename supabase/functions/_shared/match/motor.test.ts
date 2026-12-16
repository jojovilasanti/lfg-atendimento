// Testes do motor do Match LFG: eliminatórios, blocos, pesos, nota, motivos e swipe.
// Rodar (Node 24 ou mais novo): node --test supabase/functions/_shared/match/
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  avaliar, candidatosDoSwipe, centroDoBairro, completarCoordenadas, chaveDoBairro, dinheiroDasRespostas, distanciaKm, encaixeBolso, encaixeFormato, encaixeGosto,
  encaixeLocalizacao, encaixeTamanho, escolherCartoes, type ImovelDoMatch, minimoDeQuartos, minutosAte, montarPerfil, pesosDaProva, pesosFinais,
  preferenciasDoSwipe, recomendar, rotuloDaNota, slugDoBairro, triar,
} from "./motor.ts";
import type { Respostas } from "./prova.ts";
import type { Parametros } from "./simulacao.ts";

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

// Entrada R$ 150 mil (faixa 100–200), renda R$ 15 mil (faixa 12–18): parcela
// máxima R$ 4.500 e capacidade perto de R$ 540 mil, limitada pela renda.
const RESPOSTAS: Respostas = {
  objetivo: "morar",
  pagamento: "financiamento",
  entrada_faixa: "100_200",
  renda_faixa: "12_18",
  permuta: { tipo: "nao" },
  familia: { pessoas: 3 },
};

const imovel = (mudancas: Partial<ImovelDoMatch> = {}): ImovelDoMatch => ({
  codigo: "T1",
  tipo: "CASA",
  valor_venda: 400_000,
  valor_promocional: null,
  valor_condominio: null,
  valor_iptu: 1_200,
  cidade: "Campo Grande",
  bairro: "Centro",
  dormitorios: 3,
  suites: 1,
  vagas: 2,
  latitude: -20.4697,
  longitude: -54.6201,
  foto_principal: "foto.jpg",
  etiquetas: [],
  aceita_permuta: false,
  tipos_permuta: [],
  ativo_no_match: true,
  ...mudancas,
});

const perfil = (r: Partial<Respostas> = {}, extras = {}) => montarPerfil({ ...RESPOSTAS, ...r }, PARAMETROS, extras);
const motivoDeFora = (i: ImovelDoMatch, r: Partial<Respostas> = {}) => {
  const t = triar(i, perfil(r), PARAMETROS);
  return t.fora;
};

describe("perfil", () => {
  it("casal conta como 1 quarto: pessoas − 1, no mínimo 1", () => {
    assert.equal(minimoDeQuartos(1), 1);
    assert.equal(minimoDeQuartos(2), 1);
    assert.equal(minimoDeQuartos(3), 2);
    assert.equal(minimoDeQuartos(5), 4);
    assert.equal(minimoDeQuartos(undefined), 1);
  });

  it("'ainda não sei' segue como financiamento", () => {
    assert.equal(dinheiroDasRespostas({ ...RESPOSTAS, pagamento: "nao_sei" }).aVista, false);
    assert.equal(dinheiroDasRespostas({ ...RESPOSTAS, pagamento: "a_vista" }).aVista, true);
  });

  it("a troca só conta quando existe", () => {
    assert.equal(dinheiroDasRespostas({ ...RESPOSTAS, permuta: { tipo: "carro", valor_faixa: "ate_50" } }).permuta, 25_000);
    assert.equal(dinheiroDasRespostas({ ...RESPOSTAS, permuta: { tipo: "nao" } }).permuta, 0);
  });

  it("capacidade do perfil de teste", () => {
    const p = perfil();
    assert.equal(p.capacidade.parcela_max, 4_500);
    assert.equal(p.capacidade.limitada_por, "renda");
    assert.ok(p.capacidade.capacidade > 540_000 && p.capacidade.capacidade < 542_000);
  });
});

describe("eliminatórios", () => {
  it("passa quando atende tudo", () => {
    const t = triar(imovel(), perfil(), PARAMETROS);
    assert.equal(t.fora, null);
    if (t.fora === null) assert.equal(t.grupo, "match");
  });

  it("tipo que não é residencial sai", () => {
    assert.equal(motivoDeFora(imovel({ tipo: "TERRENO" })), "tipo_fora");
    assert.equal(motivoDeFora(imovel({ tipo: null })), "tipo_fora");
  });

  it("imóvel de outra cidade sai (só Campo Grande)", () => {
    assert.equal(motivoDeFora(imovel({ cidade: "Coxim" })), "outra_cidade");
    assert.equal(motivoDeFora(imovel({ cidade: null })), "outra_cidade");
    assert.equal(motivoDeFora(imovel({ cidade: "CAMPO GRANDE" })), null);
  });

  it("imóvel tirado do match sai", () => {
    assert.equal(motivoDeFora(imovel({ ativo_no_match: false })), "fora_do_match");
  });

  it("imóvel sem preço sai", () => {
    assert.equal(motivoDeFora(imovel({ valor_venda: 0 })), "sem_preco");
    assert.equal(motivoDeFora(imovel({ valor_venda: null })), "sem_preco");
  });

  it("acima de 110% da capacidade sai", () => {
    assert.equal(motivoDeFora(imovel({ valor_venda: 650_000 })), "acima_do_orcamento");
  });

  it("entre 100% e 110% da capacidade fica no grupo 'quase'", () => {
    const t = triar(imovel({ valor_venda: 570_000 }), perfil(), PARAMETROS);
    assert.equal(t.fora, null);
    if (t.fora === null) assert.equal(t.grupo, "quase");
  });

  it("o preço promocional é o que vale para o orçamento", () => {
    assert.equal(motivoDeFora(imovel({ valor_venda: 650_000, valor_promocional: 500_000 })), null);
  });

  it("no 'quase', parcela acima de 110% da parcela máxima sai", () => {
    assert.equal(motivoDeFora(imovel({ valor_venda: 590_000 })), "parcela_alta");
  });

  it("menos quartos que o mínimo sai", () => {
    assert.equal(motivoDeFora(imovel({ dormitorios: 1 })), "poucos_quartos");
    assert.equal(motivoDeFora(imovel({ dormitorios: null })), "poucos_quartos");
    assert.equal(motivoDeFora(imovel({ dormitorios: 2 })), null);
  });

  it("quem não pode escada não vê sobrado", () => {
    assert.equal(motivoDeFora(imovel({ etiquetas: ["sobrado"] }), { familia: { pessoas: 3, escada: true } }), "escada");
    assert.equal(motivoDeFora(imovel({ etiquetas: ["sobrado"] }), { familia: { pessoas: 3, escada: false } }), null);
  });

  it("só com troca: o imóvel precisa aceitar a troca e o tipo dela", () => {
    const soComCarro = { permuta: { tipo: "carro", valor_faixa: "ate_50", so_com_troca: true } };
    assert.equal(motivoDeFora(imovel({ aceita_permuta: false }), soComCarro), "nao_aceita_troca");
    assert.equal(motivoDeFora(imovel({ aceita_permuta: true, tipos_permuta: ["imovel"] }), soComCarro), "nao_aceita_troca");
    assert.equal(motivoDeFora(imovel({ aceita_permuta: true, tipos_permuta: ["carro", "imovel"] }), soComCarro), null);
    assert.equal(motivoDeFora(imovel({ aceita_permuta: true, tipos_permuta: [] }), soComCarro), null);
  });

  it("troca sem 'só com troca' não elimina", () => {
    assert.equal(motivoDeFora(imovel({ aceita_permuta: false }), { permuta: { tipo: "carro", valor_faixa: "ate_50", so_com_troca: false } }), null);
  });
});

describe("encaixe de cada bloco", () => {
  it("cabe no bolso: 1 até 85% da capacidade, 0 em 100%", () => {
    assert.equal(encaixeBolso(85_000, 100_000), 1);
    assert.equal(encaixeBolso(50_000, 100_000), 1);
    assert.ok(Math.abs(encaixeBolso(92_500, 100_000) - 0.5) < 1e-9);
    assert.equal(encaixeBolso(100_000, 100_000), 0);
    assert.equal(encaixeBolso(105_000, 100_000), 0);
    assert.equal(encaixeBolso(10, 0), 0);
  });

  it("localização: 1 até 15 min, 0 a partir de 40, +0,2 no bairro preferido", () => {
    assert.equal(encaixeLocalizacao(10, false), 1);
    assert.equal(encaixeLocalizacao(15, false), 1);
    assert.ok(Math.abs(encaixeLocalizacao(27.5, false) - 0.5) < 1e-9);
    assert.equal(encaixeLocalizacao(40, false), 0);
    assert.ok(Math.abs(encaixeLocalizacao(35, true) - 0.4) < 1e-9);
    assert.equal(encaixeLocalizacao(null, true), 0);
  });

  it("formato: fração das escolhas atendidas; marcar as duas opções é não ter preferência", () => {
    const casaTerreaDeCondominio = imovel({ etiquetas: ["condominio", "terrea"] });
    assert.equal(encaixeFormato(casaTerreaDeCondominio, {}), 1);
    assert.equal(encaixeFormato(casaTerreaDeCondominio, { tipo: ["casa"], andares: ["terrea"], local: ["condominio"] }), 1);
    assert.ok(Math.abs(encaixeFormato(casaTerreaDeCondominio, { tipo: ["casa"], andares: ["terrea"], local: ["rua"] }) - 2 / 3) < 1e-9);
    assert.equal(encaixeFormato(casaTerreaDeCondominio, { tipo: ["apartamento"] }), 0);
    assert.equal(encaixeFormato(casaTerreaDeCondominio, { tipo: ["casa", "apartamento"], local: ["rua", "condominio"] }), 1);
  });

  it("formato: apartamento não tem térrea nem sobrado e é sempre de condomínio", () => {
    const apartamento = imovel({ tipo: "APARTAMENTO" });
    assert.equal(encaixeFormato(apartamento, { andares: ["sobrado"] }), 1);
    assert.equal(encaixeFormato(apartamento, { local: ["condominio"] }), 1);
    assert.equal(encaixeFormato(apartamento, { local: ["rua"] }), 0);
  });

  it("tamanho: 0,6 no mínimo; +0,2 por quarto a mais, com suíte e com 2 vagas; teto 1", () => {
    assert.ok(Math.abs(encaixeTamanho(imovel({ dormitorios: 2, suites: 0, vagas: 1 }), 2) - 0.6) < 1e-9);
    assert.ok(Math.abs(encaixeTamanho(imovel({ dormitorios: 3, suites: 0, vagas: 1 }), 2) - 0.8) < 1e-9);
    assert.ok(Math.abs(encaixeTamanho(imovel({ dormitorios: 2, suites: 1, vagas: 2 }), 2) - 1) < 1e-9);
    assert.equal(encaixeTamanho(imovel({ dormitorios: 5, suites: 2, vagas: 4 }), 2), 1);
  });

  it("gosto: média do saldo das etiquetas preferidas que o imóvel tem, ÷ 2", () => {
    assert.equal(encaixeGosto(["piscina", "quintal"], { piscina: 2, quintal: 1 }), 0.75);
    assert.equal(encaixeGosto(["piscina"], { piscina: 2 }), 1);
    assert.equal(encaixeGosto(["sobrado"], { piscina: 2 }), 0);
    assert.equal(encaixeGosto([], {}), 0);
  });
});

describe("pesos", () => {
  const soma = (p: Record<string, number>) => Object.values(p).reduce((a, b) => a + b, 0);

  it("as perguntas de troca mudam 5 pontos e a soma continua 100", () => {
    const p = pesosDaProva(PARAMETROS.pesos, { troca_espaco: "perto", troca_lazer: "valor" });
    assert.deepEqual(p, { bolso: 35, localizacao: 25, formato: 20, tamanho: 10, gosto: 10 });
    assert.deepEqual(pesosDaProva(PARAMETROS.pesos, { troca_espaco: "espaco", troca_lazer: "lazer" }), PARAMETROS.pesos);
    assert.equal(soma(p), 100);
  });

  it("bloco sem informação sai e o peso dele vai para os outros na mesma proporção", () => {
    const p = pesosFinais(PARAMETROS.pesos, { bolso: true, localizacao: false, formato: true, tamanho: true, gosto: false });
    assert.equal(p.localizacao, 0);
    assert.equal(p.gosto, 0);
    assert.ok(Math.abs(p.bolso - 3000 / 65) < 1e-9);
    assert.ok(Math.abs(p.bolso / p.formato - 30 / 20) < 1e-9);
    assert.ok(Math.abs(soma(p) - 100) < 1e-9);
  });

  it("com tudo informado, os pesos ficam como estão", () => {
    assert.deepEqual(pesosFinais(PARAMETROS.pesos, { bolso: true, localizacao: true, formato: true, tamanho: true, gosto: true }), PARAMETROS.pesos);
  });
});

describe("nota e motivos", () => {
  it("rótulos da nota", () => {
    assert.equal(rotuloDaNota(100), "Encaixe excelente");
    assert.equal(rotuloDaNota(90), "Encaixe excelente");
    assert.equal(rotuloDaNota(89), "Encaixe muito bom");
    assert.equal(rotuloDaNota(80), "Encaixe muito bom");
    assert.equal(rotuloDaNota(79), "Encaixe bom");
    assert.equal(rotuloDaNota(70), "Encaixe bom");
    assert.equal(rotuloDaNota(69), null);
  });

  it("imóvel que atende tudo tira 100, com os motivos tirados dos números", () => {
    const a = avaliar(imovel(), perfil(), PARAMETROS);
    assert.ok(!("fora" in a));
    if ("fora" in a) return;
    assert.equal(a.nota, 100);
    assert.equal(a.rotulo, "Encaixe excelente");
    assert.equal(a.notas_bloco.localizacao.peso, 0);
    assert.equal(a.notas_bloco.gosto.peso, 0);
    assert.deepEqual(a.motivos.a_favor.map((m) => m.bloco), ["bolso", "tamanho"]);
    const folga = Math.round(4_500 - a.custo.parcela).toLocaleString("pt-BR");
    assert.equal(a.motivos.a_favor[0].texto, `Parcela R$ ${folga} abaixo do seu limite.`);
    assert.equal(a.motivos.a_favor[1].texto, "3 quartos, 1 suíte e 2 vagas.");
    assert.equal(a.motivos.contra, null);
  });

  it("a nota é a soma de peso × encaixe de cada bloco", () => {
    const lugar = { lat: -20.4697, lng: -54.6201 };
    const p = perfil({ formato: { tipo: ["apartamento"] } }, { lugar, preferencias: { piscina: 2 } });
    const a = avaliar(imovel({ etiquetas: ["piscina"], dormitorios: 2, suites: 0, vagas: 1 }), p, PARAMETROS);
    if ("fora" in a) throw new Error("não deveria sair");
    const soma = Object.values(a.notas_bloco).reduce((t, b) => t + b.peso * b.encaixe, 0);
    assert.ok(Math.abs(a.nota - soma) <= 0.5);
    assert.equal(a.notas_bloco.formato.encaixe, 0);
    assert.equal(a.notas_bloco.gosto.encaixe, 1);
    assert.equal(a.minutos, 0);
  });

  it("o motivo contra é o bloco que mais tirou pontos", () => {
    const a = avaliar(imovel(), perfil({ formato: { tipo: ["apartamento"] } }), PARAMETROS);
    if ("fora" in a) throw new Error("não deveria sair");
    assert.deepEqual(a.motivos.contra, { bloco: "formato", texto: "É casa, e você preferiu apartamento." });
  });

  it("o que falta do gosto sai com 'nem'", () => {
    const p = perfil({}, { preferencias: { piscina: 2, area_gourmet: 1 } });
    const a = avaliar(imovel({ dormitorios: 2, suites: 0, vagas: 1 }), p, PARAMETROS);
    if ("fora" in a) throw new Error("não deveria sair");
    assert.deepEqual(a.motivos.contra, { bloco: "gosto", texto: "Não tem piscina nem área gourmet." });
  });

  it("o que falta do gosto não cita formato (térrea, sobrado, condomínio)", () => {
    const p = perfil({}, { preferencias: { sobrado: 2, condominio: 2, quintal: 2 } });
    const a = avaliar(imovel({ dormitorios: 2, suites: 0, vagas: 1, etiquetas: ["terrea"] }), p, PARAMETROS);
    if ("fora" in a) throw new Error("não deveria sair");
    assert.deepEqual(a.motivos.contra, { bloco: "gosto", texto: "Não tem quintal." });
  });

  it("à vista: o motivo do bolso fala da folga no valor", () => {
    const p = perfil({ pagamento: "a_vista", entrada_faixa: "mais_400" });
    const a = avaliar(imovel({ valor_venda: 300_000 }), p, PARAMETROS);
    if ("fora" in a) throw new Error("não deveria sair");
    assert.equal(a.motivos.a_favor[0].texto, `Custa R$ ${(100_000).toLocaleString("pt-BR")} a menos que o seu limite.`);
  });

  it("mesma entrada, mesmo resultado", () => {
    assert.deepEqual(avaliar(imovel(), perfil(), PARAMETROS), avaliar(imovel(), perfil(), PARAMETROS));
  });
});

describe("recomendação", () => {
  it("até 5 matches com nota a partir de 70, até 2 'quase' e a contagem do que saiu", () => {
    const bons = Array.from({ length: 7 }, (_, n) => imovel({ codigo: `B${n}`, valor_venda: 300_000 + n * 10_000 }));
    const quase = Array.from({ length: 3 }, (_, n) => imovel({ codigo: `Q${n}`, valor_venda: 560_000 + n * 5_000 }));
    // Apartamento caro e pequeno para quem pediu casa: passa nos eliminatórios, mas a nota fica baixa.
    const fracos = [imovel({ codigo: "F1", tipo: "APARTAMENTO", valor_venda: 520_000, dormitorios: 2, suites: 0, vagas: 1 })];
    const foraDoOrcamento = [imovel({ codigo: "X1", valor_venda: 900_000 }), imovel({ codigo: "X2", tipo: "TERRENO" })];
    const r = recomendar([...bons, ...quase, ...fracos, ...foraDoOrcamento], perfil({ formato: { tipo: ["casa"] } }), PARAMETROS);
    assert.equal(r.matches.length, 5);
    assert.ok(r.matches.every((m) => m.nota >= 70));
    assert.deepEqual(r.matches.map((m) => m.codigo), ["B0", "B1", "B2", "B3", "B4"]);
    assert.equal(r.quase.length, 2);
    assert.ok(r.quase.every((m) => m.grupo === "quase"));
    assert.equal(r.fora.acima_do_orcamento, 1);
    assert.equal(r.fora.tipo_fora, 1);
    assert.equal(r.fora.nota_baixa, 1);
  });

  it("sem imóvel, lista vazia", () => {
    assert.deepEqual(recomendar([], perfil(), PARAMETROS), { matches: [], quase: [], fora: {} });
  });
});

describe("distância e bairro", () => {
  it("1 grau de latitude dá cerca de 111 km", () => {
    assert.ok(Math.abs(distanciaKm({ lat: 0, lng: 0 }, { lat: 1, lng: 0 }) - 111.19) < 0.1);
  });

  it("minutos = km × minutos por km; sem coordenada, sem minutos", () => {
    const lugar = { lat: -20.4697 + 0.09, lng: -54.6201 };
    const minutos = minutosAte(imovel(), lugar, 2.5);
    assert.equal(minutos, Math.round(distanciaKm({ lat: -20.4697, lng: -54.6201 }, lugar) * 2.5));
    assert.equal(minutosAte(imovel({ latitude: null }), lugar, 2.5), null);
    assert.equal(minutosAte(imovel(), null, 2.5), null);
  });

  it("chave do bairro sem acento e com equivalentes", () => {
    assert.equal(slugDoBairro("Carandá Bosque"), "caranda-bosque");
    assert.equal(slugDoBairro("  Jardim dos Estados "), "jardim-dos-estados");
    assert.equal(chaveDoBairro("Jd. dos Estados", [{ de_chave: "jd-dos-estados", para_nome: "Jardim dos Estados" }]), "jardim-dos-estados");
  });

  it("o lugar informado é a média das coordenadas dos imóveis do bairro", () => {
    const imoveis = [
      { bairro: "Centro", latitude: -20.0, longitude: -54.0 },
      { bairro: "centro", latitude: -20.2, longitude: -54.2 },
      { bairro: "Coronel Antonino", latitude: -19.0, longitude: -53.0 },
      { bairro: "Centro", latitude: null, longitude: null },
    ];
    const c = centroDoBairro("Centro", imoveis);
    assert.ok(c && Math.abs(c.lat + 20.1) < 1e-9 && Math.abs(c.lng + 54.1) < 1e-9);
    assert.equal(centroDoBairro("Inexistente", imoveis), null);
    assert.equal(centroDoBairro("", imoveis), null);
  });
});

describe("coordenada que falta", () => {
  const lista = [
    imovel({ codigo: "A", bairro: "Centro", latitude: -20.0, longitude: -54.0 }),
    imovel({ codigo: "B", bairro: "Centro", latitude: -20.2, longitude: -54.2 }),
    imovel({ codigo: "C", bairro: "Centro", latitude: 0, longitude: 0 }),
    imovel({ codigo: "D", bairro: "Bairro Sem Vizinho", latitude: null, longitude: null }),
    imovel({ codigo: "E", cidade: "Coxim", bairro: "Centro", latitude: -18.5, longitude: -54.7 }),
  ];

  it("usa o centro do bairro, só com imóveis da mesma cidade", () => {
    const [a, , c, d] = completarCoordenadas(lista);
    assert.equal(a, lista[0]);
    assert.ok(Math.abs((c.latitude as number) + 20.1) < 1e-9 && Math.abs((c.longitude as number) + 54.1) < 1e-9);
    assert.equal(c.coordenada_aproximada, true);
    assert.equal(d.latitude, null);
    assert.equal(minutosAte(d, { lat: -20, lng: -54 }, 2.5), null);
  });
});

describe("swipe", () => {
  it("saldo = soma dos gestos ÷ vezes que a etiqueta apareceu; preferida acima de 0,5", () => {
    const { saldos, preferidas } = preferenciasDoSwipe(
      [{ codigo: "A", acao: "amei" }, { codigo: "B", acao: "passar" }, { codigo: "C", acao: "curtir" }],
      { A: ["piscina", "quintal"], B: ["piscina"], C: ["quintal"] },
    );
    assert.deepEqual(saldos, { piscina: 0.5, quintal: 1.5 });
    assert.deepEqual(preferidas, { quintal: 1.5 });
  });

  it("candidatos: passam nos eliminatórios e têm foto", () => {
    const lista = [
      imovel({ codigo: "C1" }),
      imovel({ codigo: "C2", foto_principal: null, fotos: [] }),
      imovel({ codigo: "C3", foto_principal: null, fotos: ["f.jpg"] }),
      imovel({ codigo: "C4", valor_venda: 900_000 }),
      imovel({ codigo: "C5", valor_venda: 570_000 }),
    ];
    assert.deepEqual(candidatosDoSwipe(lista, perfil(), PARAMETROS).map((i) => i.codigo), ["C1", "C3", "C5"]);
  });

  it("com menos de 8 candidatos não há swipe", () => {
    assert.deepEqual(escolherCartoes(Array.from({ length: 7 }, (_, n) => imovel({ codigo: `S${n}` }))), []);
  });

  it("no máximo 20 cartões, sem repetir, começando pelo que traz mais etiquetas", () => {
    const etiquetas = ["piscina", "quintal", "area_gourmet", "terrea", "ar_condicionado", "suite_master"];
    const lista = Array.from({ length: 25 }, (_, n) => imovel({
      codigo: `S${String(n).padStart(2, "0")}`,
      etiquetas: etiquetas.filter((_, k) => (n + k) % 3 === 0),
      tipo: n % 2 ? "CASA" : "APARTAMENTO",
      bairro: `Bairro ${n % 4}`,
    }));
    lista[13].etiquetas = [...etiquetas];
    const cartoes = escolherCartoes(lista);
    assert.equal(cartoes.length, 20);
    assert.equal(new Set(cartoes.map((c) => c.codigo)).size, 20);
    assert.equal(cartoes[0].codigo, "S13");
    assert.ok(cartoes.every((c) => c.foto));
    assert.deepEqual(escolherCartoes(lista), cartoes);
  });
});
