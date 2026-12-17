// Testes da classificação dos posts pela IA, sem chamar a IA nem o banco: o que
// vai no pedido, a conferência da resposta e o que acontece quando a capa não
// não baixa, a API não a aceita, a IA recusa ou responde fora do esquema.
// Rodar (Node 24 ou mais novo):
//   node --experimental-transform-types --test supabase/functions/_shared/instagram-classificar.test.ts
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { describe, it } from "node:test";

const PECA_VAZIA = "data:text/javascript," +
  encodeURIComponent("export default class {}; export function createClient() { return {}; }");
registerHooks({
  resolve(especificador, contexto, proximo) {
    if (especificador.startsWith("npm:")) return { url: PECA_VAZIA, shortCircuit: true };
    return proximo(especificador, contexto);
  },
});
Object.assign(globalThis, { Deno: { env: { get: () => undefined } } });
const ia = await import("./instagram-classificar.ts");
type Bloco = Parameters<typeof ia.classificarPost>[1] extends (c: infer C) => unknown ? C : never;

const POST = {
  id: "1",
  tipo: "CAROUSEL_ALBUM",
  produto: "FEED",
  publicado_em: "2026-12-14T15:00:00+0000",
  legenda: "Casa com piscina no Rita Vieira! 3 suítes. Cód. CA00742\n.\n#casa",
  miniatura_url: "https://scontent.exemplo/capa.jpg",
  filhos: 8,
};
const BOA = {
  formato: "imovel", gancho: "destaque", tipo_imovel: "casa", negocio: "venda", bairro: " Rita  Vieira ",
  cidade: "", preco: 0, pessoa_na_capa: false, texto_na_capa: true, resumo: "Casa com piscina e três suítes",
};
const CAPA = { media_type: "image/jpeg", data: "QUJD" };
const comCapa = async () => CAPA;
const semCapa = async () => null;
const resposta = (corpo: unknown, stop_reason = "end_turn") => ({
  stop_reason,
  content: [{ type: "thinking" }, { type: "text", text: typeof corpo === "string" ? corpo : JSON.stringify(corpo) }],
  usage: { input_tokens: 1000, output_tokens: 80 },
});

describe("pedido para a IA", () => {
  it("manda a capa em bytes e a legenda entre marcas", () => {
    const blocos = ia.montarConteudo(POST, CAPA);
    assert.deepEqual(blocos[0], { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "QUJD" } });
    assert.equal(blocos.length, 2);
    const texto = (blocos[1] as { text: string }).text;
    assert.match(texto, /Tipo do post: Carrossel com 8 fotos ou vídeos/);
    assert.match(texto, /Publicado em: 2026-12-14/);
    assert.match(texto, /<legenda>\nCasa com piscina/);
  });
  it("sem capa, avisa a IA e não manda imagem", () => {
    const blocos = ia.montarConteudo(POST, null);
    assert.equal(blocos.length, 1);
    assert.match((blocos[0] as { text: string }).text, /Sem capa/);
  });
  it("chama Reels de Reels", () => {
    assert.equal(ia.nomeDoFormatoDoPost({ tipo: "VIDEO", produto: "REELS", filhos: null }), "Reels");
    assert.equal(ia.nomeDoFormatoDoPost({ tipo: "IMAGE", produto: "FEED", filhos: null }), "Imagem");
  });
  it("legenda vazia vira marcação clara", () => {
    const blocos = ia.montarConteudo({ ...POST, legenda: null }, null);
    assert.match((blocos[0] as { text: string }).text, /\(sem legenda\)/);
  });
});

describe("conferência da resposta", () => {
  it("aceita a resposta boa e arruma os textos", () => {
    const c = ia.validarClassificacao(BOA, true);
    assert.equal(c.bairro, "Rita Vieira");
    assert.equal(c.cidade, null);
    assert.equal(c.preco, null);
    assert.equal(c.texto_na_capa, true);
    assert.equal(c.versao, ia.VERSAO_DA_CLASSIFICACAO);
    assert.equal(c.com_capa, true);
  });
  it("guarda o preço só quando faz sentido", () => {
    assert.equal(ia.validarClassificacao({ ...BOA, preco: 450000 }, true).preco, 450000);
    assert.equal(ia.validarClassificacao({ ...BOA, preco: 2500 }, true).preco, 2500);
    assert.equal(ia.validarClassificacao({ ...BOA, preco: 3 }, true).preco, null);
  });
  it("sem capa, nada é marcado na capa", () => {
    const c = ia.validarClassificacao({ ...BOA, pessoa_na_capa: true }, false);
    assert.equal(c.pessoa_na_capa, false);
    assert.equal(c.texto_na_capa, false);
  });
  it("post sem imóvel não fica com bairro", () => {
    assert.equal(ia.validarClassificacao({ ...BOA, tipo_imovel: "nenhum", bairro: "Centro" }, true).bairro, null);
  });
  it("recusa categoria fora da lista", () => {
    assert.throws(() => ia.validarClassificacao({ ...BOA, formato: "meme" }, true), /formato/);
    assert.throws(() => ia.validarClassificacao({ ...BOA, gancho: undefined }, true), /gancho/);
    assert.throws(() => ia.validarClassificacao(null, true), /objeto/);
  });
});

describe("capa baixada pela função", () => {
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const servidor = (corpo: BodyInit | null, init: ResponseInit, chamadas: string[] = []) =>
    (async (url: URL | RequestInfo) => {
      chamadas.push(String(url));
      return new Response(corpo, init);
    }) as typeof fetch;
  const CDN = "https://scontent-gru1-3.cdninstagram.com/v/capa.jpg?oe=1";

  it("baixa a imagem do CDN e devolve em base64", async () => {
    const capa = await ia.baixarCapa(CDN, servidor(JPEG, { headers: { "content-type": "image/jpeg" } }));
    assert.deepEqual(capa, { media_type: "image/jpeg", data: Buffer.from(JPEG).toString("base64") });
  });
  it("aceita o CDN do Facebook e o tipo com parâmetros", async () => {
    const capa = await ia.baixarCapa("https://x.fbcdn.net/a.png", servidor(JPEG, { headers: { "content-type": "image/PNG; charset=binary" } }));
    assert.equal(capa?.media_type, "image/png");
  });
  it("não busca endereço fora do CDN da Meta nem sem https", async () => {
    const chamadas: string[] = [];
    const buscar = servidor(JPEG, { headers: { "content-type": "image/jpeg" } }, chamadas);
    assert.equal(await ia.baixarCapa("https://exemplo.com/capa.jpg", buscar), null);
    assert.equal(await ia.baixarCapa("https://cdninstagram.com.exemplo.com/capa.jpg", buscar), null);
    assert.equal(await ia.baixarCapa("http://scontent.cdninstagram.com/capa.jpg", buscar), null);
    assert.equal(await ia.baixarCapa("não é endereço", buscar), null);
    assert.deepEqual(chamadas, []);
  });
  it("endereço vencido, página no lugar da imagem ou imagem grande demais: sem capa", async () => {
    assert.equal(await ia.baixarCapa(CDN, servidor("vencido", { status: 403, headers: { "content-type": "text/plain" } })), null);
    assert.equal(await ia.baixarCapa(CDN, servidor("<html>", { headers: { "content-type": "text/html" } })), null);
    assert.equal(await ia.baixarCapa(CDN, servidor(JPEG, { headers: { "content-type": "image/jpeg", "content-length": String(6 * 1024 * 1024) } })), null);
    assert.equal(await ia.baixarCapa(CDN, servidor(new Uint8Array(6 * 1024 * 1024), { headers: { "content-type": "image/jpeg" } })), null);
    assert.equal(await ia.baixarCapa(CDN, servidor(null, { headers: { "content-type": "image/jpeg" } })), null);
  });
  it("erro de rede vira sem capa, sem derrubar a classificação", async () => {
    const quebrado = (async () => { throw new TypeError("rede caiu"); }) as typeof fetch;
    assert.equal(await ia.baixarCapa(CDN, quebrado), null);
  });
});

describe("classificar um post", () => {
  it("classifica e soma o uso", async () => {
    const uso = { entrada: 0, saida: 0 };
    const c = await ia.classificarPost(POST, async () => resposta(BOA), uso, comCapa);
    assert.equal(c.formato, "imovel");
    assert.equal(c.com_capa, true);
    assert.deepEqual(uso, { entrada: 1000, saida: 80 });
  });
  it("se a API recusa a capa, tenta de novo só com a legenda", async () => {
    const pedidos: Bloco[] = [];
    const c = await ia.classificarPost(POST, async (blocos) => {
      pedidos.push(blocos);
      if (blocos.some((b) => b.type === "image")) throw new ia.ErroDaIA("pedido", "Could not process image");
      return resposta(BOA);
    }, undefined, comCapa);
    assert.equal(pedidos.length, 2);
    assert.equal(c.com_capa, false);
    assert.equal(c.texto_na_capa, false);
  });
  it("se a capa não baixa, classifica só pela legenda numa chamada", async () => {
    const pedidos: Bloco[] = [];
    const c = await ia.classificarPost(POST, async (blocos) => {
      pedidos.push(blocos);
      return resposta(BOA);
    }, undefined, semCapa);
    assert.equal(pedidos.length, 1);
    assert.ok(pedidos[0].every((b) => b.type === "text"));
    assert.equal(c.com_capa, false);
  });
  it("post sem endereço de capa nem tenta baixar", async () => {
    let baixou = false;
    await ia.classificarPost({ ...POST, miniatura_url: null }, async () => resposta(BOA), undefined, async () => { baixou = true; return CAPA; });
    assert.equal(baixou, false);
  });
  it("recusa da IA vira erro de recusa", async () => {
    await assert.rejects(ia.classificarPost(POST, async () => resposta("", "refusal"), undefined, comCapa), (e: unknown) => e instanceof ia.ErroDaIA && e.tipo === "recusa");
  });
  it("JSON quebrado ou cortado vira erro", async () => {
    await assert.rejects(ia.classificarPost(POST, async () => resposta("{formato:"), undefined, comCapa), (e: unknown) => e instanceof ia.ErroDaIA && e.tipo === "resposta");
    await assert.rejects(ia.classificarPost(POST, async () => resposta(BOA, "max_tokens"), undefined, comCapa), (e: unknown) => e instanceof ia.ErroDaIA && e.tipo === "falha");
  });
  it("erro de pedido sem capa não fica tentando", async () => {
    let chamadas = 0;
    await assert.rejects(ia.classificarPost({ ...POST, miniatura_url: null }, async () => {
      chamadas++;
      throw new ia.ErroDaIA("pedido", "schema");
    }, undefined, comCapa), /schema/);
    assert.equal(chamadas, 1);
  });
});
