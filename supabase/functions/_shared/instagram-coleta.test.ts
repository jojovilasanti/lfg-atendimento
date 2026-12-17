// Testes das peças da coleta do Instagram que não dependem da Meta nem do
// banco: datas no fuso, prazos das métricas, leitura das respostas da Meta e a
// separação das métricas que a Meta recusa.
// Rodar (Node 24 ou mais novo):
//   node --experimental-transform-types --test supabase/functions/_shared/instagram-coleta.test.ts
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { describe, it } from "node:test";

// O banco.ts importa pacotes do Deno ("npm:...") e lê segredos com Deno.env.
// Aqui esses pacotes viram uma peça vazia e o Deno.env não devolve nada.
const PECA_VAZIA = "data:text/javascript," +
  encodeURIComponent("export default class {}; export function createClient() { return {}; }");
registerHooks({
  resolve(especificador, contexto, proximo) {
    if (especificador.startsWith("npm:")) return { url: PECA_VAZIA, shortCircuit: true };
    return proximo(especificador, contexto);
  },
});
Object.assign(globalThis, { Deno: { env: { get: () => undefined } } });
const coleta = await import("./instagram-coleta.ts");
const { ErroDaMeta } = await import("./instagram.ts");

const HORA = 3_600_000;
const DIA = 24 * HORA;

describe("referência do imóvel na legenda", () => {
  it("acha o código e põe em maiúsculas", () => {
    assert.equal(coleta.referenciaDoImovel("Casa no Rita Vieira. Cód. CA00742"), "CA00742");
    assert.equal(coleta.referenciaDoImovel("cód: ap01234 — 3 quartos"), "AP01234");
    assert.equal(coleta.referenciaDoImovel("Ref.TE00010."), "TE00010");
  });
  it("pega o primeiro quando há dois", () => {
    assert.equal(coleta.referenciaDoImovel("AP12345 ou CA00001"), "AP12345");
  });
  it("não confunde com outras coisas", () => {
    assert.equal(coleta.referenciaDoImovel("CEP 79032-295, CRECI 11683 J"), null);
    assert.equal(coleta.referenciaDoImovel("XCA00742 ou CA007421"), null);
    assert.equal(coleta.referenciaDoImovel(null), null);
    assert.equal(coleta.referenciaDoImovel(""), null);
  });
});

describe("prazo das métricas de cada post", () => {
  it("post novo é lido mais vezes que o antigo", () => {
    assert.equal(coleta.intervaloDasMetricas(HORA), 3 * HORA);
    assert.equal(coleta.intervaloDasMetricas(5 * DIA), 6 * HORA);
    assert.equal(coleta.intervaloDasMetricas(30 * DIA), DIA);
    assert.equal(coleta.intervaloDasMetricas(400 * DIA), 7 * DIA);
  });
  it("post com mais de 2 anos não tem métricas", () => {
    assert.equal(coleta.intervaloDasMetricas(731 * DIA), null);
  });

  const agora = Date.parse("2026-12-14T15:00:00Z");
  const post = (publicadoHa: number, lidoHa: number | null, semMetricasAte: string | null = null) => ({
    id: "1", produto: "FEED",
    publicado_em: new Date(agora - publicadoHa).toISOString(),
    metricas_em: lidoHa === null ? null : new Date(agora - lidoHa).toISOString(),
    sem_metricas_ate: semMetricasAte,
  });
  it("nunca lido: vencido", () => assert.equal(coleta.postVencido(post(DIA, null), agora), true));
  it("lido há 1 h, post de 1 dia: ainda não", () => assert.equal(coleta.postVencido(post(DIA, HORA), agora), false));
  it("lido há 4 h, post de 1 dia: vencido", () => assert.equal(coleta.postVencido(post(DIA, 4 * HORA), agora), true));
  it("lido há 2 dias, post de 1 ano: ainda não (7 dias)", () => assert.equal(coleta.postVencido(post(365 * DIA, 2 * DIA), agora), false));
  it("post de 3 anos: nunca", () => assert.equal(coleta.postVencido(post(3 * 365 * DIA, null), agora), false));
  it("sem métricas até amanhã: espera", () => {
    assert.equal(coleta.postVencido(post(DIA, null, new Date(agora + DIA).toISOString()), agora), false);
    assert.equal(coleta.postVencido(post(DIA, null, new Date(agora - HORA).toISOString()), agora), true);
  });
});

describe("leitura das respostas da Meta", () => {
  it("valores de post (values) e de conta (total_value)", () => {
    assert.deepEqual(coleta.lerValores({ data: [
      { name: "reach", period: "lifetime", values: [{ value: 1200 }] },
      { name: "saved", values: [{ value: 0 }] },
      { name: "views", total_value: { value: 3400 } },
      { name: "estranha", values: [{ value: "x" }] },
      { name: "vazia", values: [] },
    ] }), { reach: 1200, saved: 0, views: 3400 });
    assert.deepEqual(coleta.lerValores({}), {});
    assert.deepEqual(coleta.lerValores(null), {});
  });
  it("recortes do maior para o menor", () => {
    const resposta = { data: [{ name: "follower_demographics", total_value: { breakdowns: [{ dimension_keys: ["age"], results: [
      { dimension_values: ["18-24"], value: 10 },
      { dimension_values: ["25-34"], value: 50 },
      { dimension_values: ["35-44"], value: 30 },
    ] }] } }] };
    assert.deepEqual(coleta.lerRecortes(resposta), [
      { chave: "25-34", valor: 50 }, { chave: "35-44", valor: 30 }, { chave: "18-24", valor: 10 },
    ]);
    assert.deepEqual(coleta.lerRecortes({ data: [] }), []);
  });
});

describe("dias no fuso", () => {
  it("dia de um instante", () => {
    assert.equal(coleta.diaNoFuso(Date.parse("2026-12-15T02:30:00Z"), "America/Campo_Grande"), "2026-12-14");
    assert.equal(coleta.diaNoFuso(Date.parse("2026-12-15T04:30:00Z"), "America/Campo_Grande"), "2026-12-15");
  });
  it("meia-noite em segundos", () => {
    assert.equal(coleta.inicioDoDia("2026-12-14", "America/Campo_Grande"), Date.UTC(2026, 11, 14, 4) / 1000);
    assert.equal(coleta.inicioDoDia("2026-12-14", "UTC"), Date.UTC(2026, 11, 14) / 1000);
    // horário de verão do Pacífico (julho, UTC-7) e inverno (dezembro, UTC-8)
    assert.equal(coleta.inicioDoDia("2026-07-01", "America/Los_Angeles"), Date.UTC(2026, 6, 1, 7) / 1000);
    assert.equal(coleta.inicioDoDia("2026-12-01", "America/Los_Angeles"), Date.UTC(2026, 11, 1, 8) / 1000);
  });
  it("dias para trás e dia seguinte, virando mês e ano", () => {
    assert.deepEqual(coleta.diasAntes("2026-03-02", 3), ["2026-03-01", "2026-02-28", "2026-02-27"]);
    assert.equal(coleta.diaSeguinte("2026-12-31"), "2027-01-01");
    assert.equal(coleta.diaSeguinte("2028-02-28"), "2028-02-29");
  });
});

describe("tipo do erro da Meta", () => {
  it("separa token, limite, recusa e falha", () => {
    assert.equal(coleta.tipoDoErro(new ErroDaMeta("x", 400, 190)), "token");
    assert.equal(coleta.tipoDoErro(new ErroDaMeta("sem token", 0)), "token");
    assert.equal(coleta.tipoDoErro(new ErroDaMeta("x", 400, 4)), "limite");
    assert.equal(coleta.tipoDoErro(new ErroDaMeta("x", 429)), "limite");
    assert.equal(coleta.tipoDoErro(new ErroDaMeta("x", 400, 80002)), "limite");
    assert.equal(coleta.tipoDoErro(new ErroDaMeta("métrica", 400, 100)), "recusa");
    assert.equal(coleta.tipoDoErro(new ErroDaMeta("x", 500, 2)), "falha");
    assert.equal(coleta.tipoDoErro(new Error("rede")), "falha");
  });
});

describe("métricas que a Meta recusa", () => {
  const resposta = (metricas: string[]) => ({ data: metricas.map((name, i) => ({ name, values: [{ value: i + 1 }] })) });
  // Meta de mentira: recusa (código 100) qualquer pedido com uma métrica ruim.
  const metaQueRecusa = (ruins: string[], erro = () => new ErroDaMeta("A Meta recusou: metric", 400, 100)) => {
    const pedidos: string[][] = [];
    const chamar = async (metricas: string[]) => {
      pedidos.push(metricas);
      if (metricas.some((m) => ruins.includes(m))) throw erro();
      return resposta(metricas);
    };
    return { chamar, pedidos };
  };

  it("tudo aceito: um pedido só", async () => {
    const { chamar, pedidos } = metaQueRecusa([]);
    const recusadas = new Set<string>();
    const valores = await coleta.lerMetricasTolerante(chamar, ["reach", "likes"], recusadas);
    assert.deepEqual(valores, { reach: 1, likes: 2 });
    assert.equal(pedidos.length, 1);
    assert.equal(recusadas.size, 0);
  });

  it("uma métrica ruim: separa, guarda as boas e anota a ruim", async () => {
    const { chamar, pedidos } = metaQueRecusa(["views"]);
    const recusadas = new Set<string>();
    const valores = await coleta.lerMetricasTolerante(chamar, ["reach", "views", "likes"], recusadas);
    assert.deepEqual(Object.keys(valores).sort(), ["likes", "reach"]);
    assert.deepEqual([...recusadas], ["views"]);
    assert.equal(pedidos.length, 4); // o pedido junto + um por métrica

    // Na chamada seguinte da rodada, a ruim nem é pedida.
    const outra = metaQueRecusa(["views"]);
    await coleta.lerMetricasTolerante(outra.chamar, ["reach", "views", "likes"], recusadas);
    assert.deepEqual(outra.pedidos, [["reach", "likes"]]);
  });

  it("post sem métricas (tudo recusado): erro do post, nenhuma métrica anotada", async () => {
    const { chamar } = metaQueRecusa(["reach", "likes"]);
    const recusadas = new Set<string>();
    await assert.rejects(coleta.lerMetricasTolerante(chamar, ["reach", "likes"], recusadas), /metric/);
    assert.equal(recusadas.size, 0);
  });

  it("limite de uso: não separa, para na hora", async () => {
    const { chamar, pedidos } = metaQueRecusa(["views"], () => new ErroDaMeta("limite", 400, 4));
    await assert.rejects(coleta.lerMetricasTolerante(chamar, ["reach", "views"], new Set()), /limite/);
    assert.equal(pedidos.length, 1);
  });

  it("erro desconhecido (código 1): também separa", async () => {
    const { chamar } = metaQueRecusa(["profile_visits"], () => new ErroDaMeta("An unknown error has occurred.", 500, 1));
    const recusadas = new Set<string>();
    const valores = await coleta.lerMetricasTolerante(chamar, ["reach", "profile_visits"], recusadas);
    assert.deepEqual(Object.keys(valores), ["reach"]);
    assert.deepEqual([...recusadas], ["profile_visits"]);
  });

  it("todas já recusadas: avisa sem chamar a Meta", async () => {
    const { chamar, pedidos } = metaQueRecusa([]);
    await assert.rejects(coleta.lerMetricasTolerante(chamar, ["reach"], new Set(["reach"])));
    assert.equal(pedidos.length, 0);
  });
});

describe("linha do post", () => {
  const agora = "2026-12-14T15:00:00.000Z";
  const foto = coleta.linhaDoPost({ id: "1", media_type: "IMAGE", media_product_type: "FEED", timestamp: "2026-12-01T12:00:00+0000", media_url: "https://cdn/foto.jpg", caption: "Cód. CA00742", like_count: 10, comments_count: 2 }, agora);
  const reel = coleta.linhaDoPost({ id: "2", media_type: "VIDEO", media_product_type: "REELS", timestamp: "2026-12-02T12:00:00+0000", media_url: "https://cdn/video.mp4", thumbnail_url: "https://cdn/capa.jpg", is_shared_to_feed: true, total_views_count: 900 }, agora);
  const carrossel = coleta.linhaDoPost({ id: "3", media_type: "CAROUSEL_ALBUM", timestamp: "2026-12-03T12:00:00+0000", children: { data: [{}, {}, {}] } }, agora);

  it("miniatura: capa do vídeo, nunca o arquivo do vídeo", () => {
    assert.equal(foto.miniatura_url, "https://cdn/foto.jpg");
    assert.equal(reel.miniatura_url, "https://cdn/capa.jpg");
    assert.equal(coleta.linhaDoPost({ id: "4", media_type: "VIDEO", timestamp: agora, media_url: "https://cdn/v.mp4" }, agora).miniatura_url, null);
  });
  it("campos e imóvel", () => {
    assert.equal(foto.imovel_referencia, "CA00742");
    assert.equal(foto.curtidas, 10);
    assert.equal(reel.visualizacoes, 900);
    assert.equal(reel.no_feed, true);
    assert.equal(carrossel.filhos, 3);
    assert.equal(carrossel.produto, null);
  });
  it("todas as linhas têm as mesmas colunas (o upsert em lote não apaga nada)", () => {
    const colunas = (l: object) => Object.keys(l).sort().join(",");
    assert.equal(colunas(foto), colunas(reel));
    assert.equal(colunas(foto), colunas(carrossel));
  });
});
