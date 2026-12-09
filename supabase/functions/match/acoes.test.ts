// Testes das ações da função match, com um banco de mentira em memória.
// Rodar: node --test "supabase/functions/match/*.test.ts"
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { Gesto, ImovelDoMatch } from "../_shared/match/motor.ts";
import {
  type Banco, emReais, esquecerVitrine, LIMITE_DE_EVENTOS_SEM_SESSAO_POR_HORA, LIMITE_DE_SESSOES_POR_HORA, LIMITE_POR_IP, type LinhaDoResultado, type Pedido, type PedidoDeVisita, resumoDaVisita, sha256, type Sessao, tratar,
} from "./acoes.ts";

const PESOS = { bolso: 30, localizacao: 20, formato: 20, tamanho: 15, gosto: 15 };
const CONFIG_COMPLETA = {
  ativo: true, taxa_juros_anual: 0.11, sistema: "SAC", prazo_meses: 360, financiado_max: 0.8, comprometimento_renda: 0.3,
  itbi_aliquota: 0.03, cartorio_estimativa: 5_000, minutos_por_km: 2.5, pesos: PESOS,
};
// Como está no banco hoje: desligado e sem os parâmetros que o gestor ainda vai definir.
const CONFIG_DE_HOJE = { ...CONFIG_COMPLETA, ativo: false, taxa_juros_anual: null, financiado_max: null, itbi_aliquota: null, cartorio_estimativa: null, minutos_por_km: null };

const ETIQUETAS = ["piscina", "quintal", "area_gourmet", "terrea", "ar_condicionado", "suite_master"];
const imovel = (n: number, mudancas: Partial<ImovelDoMatch> = {}): ImovelDoMatch => ({
  codigo: `T${String(n).padStart(3, "0")}`,
  tipo: n % 3 === 0 ? "APARTAMENTO" : "CASA",
  titulo: `Imóvel de teste ${n}`,
  cidade: "Campo Grande",
  bairro: ["Centro", "Monte Castelo", "Nova Lima", "Tiradentes"][n % 4],
  valor_venda: 200_000 + n * 15_000,
  valor_promocional: null,
  valor_condominio: n % 3 === 0 ? 400 : null,
  valor_iptu: -1,
  dormitorios: 2 + (n % 3),
  suites: n % 2,
  vagas: 1 + (n % 2),
  latitude: -20.45 - (n % 4) * 0.01,
  longitude: -54.6 - (n % 5) * 0.01,
  foto_principal: `https://fotos.exemplo/${n}.jpg`,
  fotos: [],
  etiquetas: ETIQUETAS.filter((_, k) => (n + k) % 3 === 0),
  aceita_permuta: n % 4 === 0,
  tipos_permuta: [],
  ativo_no_match: true,
  ...mudancas,
});
const ESTOQUE = [
  ...Array.from({ length: 24 }, (_, n) => imovel(n + 1)),
  imovel(90, { cidade: "Coxim", valor_venda: 210_000 }),
  imovel(91, { latitude: 0, longitude: 0, bairro: "Centro" }),
];

class BancoDeTeste implements Banco {
  config: Record<string, unknown> | null = { ...CONFIG_COMPLETA };
  sessoes = new Map<string, Sessao & { token_hash: string; origem: string | null; [k: string]: unknown }>();
  gestos = new Map<string, Map<string, { acao: Gesto["acao"]; ordem: number }>>();
  resultados = new Map<string, (LinhaDoResultado & { clicou: boolean })[]>();
  eventos: { sessao_id: string | null; nome: string; dados: unknown }[] = [];
  contagem = new Map<string, number>();

  configuracao = async () => this.config;
  estoque = async () => structuredClone(ESTOQUE);
  equivalentes = async () => [];
  empresa = async () => ({ nome: "LFG Imóveis", creci: "CRECI 0000 J", endereco_site: "https://www.lfgimoveis.com.br" });
  async contar(chave: string, limite: number, janela = "minute") {
    const k = `${janela}|${chave}`;
    this.contagem.set(k, (this.contagem.get(k) ?? 0) + 1);
    return (this.contagem.get(k) as number) <= limite;
  }
  async sessaoPorToken(hash: string) {
    return [...this.sessoes.values()].find((s) => s.token_hash === hash) ?? null;
  }
  async criarSessao(s: { token_hash: string; perfil: string | null; origem: string | null; respostas: object }) {
    const id = `sessao-${this.sessoes.size + 1}`;
    this.sessoes.set(id, {
      id, ...s, respostas: s.respostas, preferencias: null, lead_id: null,
      expira_em: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    } as never);
    return { id };
  }
  async atualizarSessao(id: string, campos: Record<string, unknown>) {
    Object.assign(this.sessoes.get(id) as object, campos);
  }
  async swipes(id: string) {
    return [...(this.gestos.get(id) ?? new Map()).entries()].map(([codigo, g]) => ({ codigo, acao: g.acao }));
  }
  async gravarSwipe(id: string, codigo: string, acao: Gesto["acao"], ordem: number) {
    if (!this.gestos.has(id)) this.gestos.set(id, new Map());
    this.gestos.get(id)?.set(codigo, { acao, ordem });
  }
  async gravarResultados(id: string, linhas: LinhaDoResultado[]) {
    const antes = this.resultados.get(id) ?? [];
    this.resultados.set(id, linhas.map((l) => ({ ...l, clicou: antes.find((a) => a.imovel_codigo === l.imovel_codigo)?.clicou ?? false })));
  }
  async resultadoDaSessao(id: string) {
    return structuredClone(this.resultados.get(id) ?? []);
  }
  visitas: PedidoDeVisita[] = [];
  situacaoDoLead: { situacao: string; corretor_id: string | null } = { situacao: "oferecido", corretor_id: null };
  avisos: { corretor: string; lead: string; titulo: string; texto: string }[] = [];
  async pedirVisita(p: PedidoDeVisita) {
    this.visitas.push(structuredClone(p));
    return { lead_id: "lead-1", novo: this.visitas.length === 1, ...this.situacaoDoLead };
  }
  async avisarCorretor(corretor: string, lead: string, titulo: string, texto: string) {
    this.avisos.push({ corretor, lead, titulo, texto });
  }
  async marcarClique(id: string, codigo: string) {
    for (const l of this.resultados.get(id) ?? []) if (l.imovel_codigo === codigo) l.clicou = true;
  }
  async registrarEvento(sessao_id: string | null, nome: string, dados: unknown) {
    this.eventos.push({ sessao_id, nome, dados });
  }
}

let banco: BancoDeTeste;
let ip = 0;
beforeEach(() => {
  banco = new BancoDeTeste();
  esquecerVitrine();
  ip += 1;
});

const chamar = (acao: string, corpo: Record<string, unknown> = {}, extra: Partial<Pedido> = {}) =>
  // Como no index.ts: o corpo do pedido leva o nome da ação junto com os campos.
  tratar(banco, { acao, corpo: { ...corpo, acao }, token: null, ip: `10.0.0.${ip}`, testeInterno: false, ...extra });

const FINANCEIRO = { objetivo: "morar", pagamento: "financiamento", entrada_faixa: "100_200", renda_faixa: "12_18", permuta: { tipo: "nao" } };

async function sessaoPronta(respostas: Record<string, unknown> = FINANCEIRO): Promise<string> {
  const r = await chamar("sessao_criar", { origem: "menu" });
  const token = (r.corpo as { token: string }).token;
  const s = await chamar("respostas_salvar", { respostas }, { token });
  assert.equal(s.status, 200, JSON.stringify(s.corpo));
  return token;
}

describe("liga e desliga", () => {
  it("com o match desligado, o público recebe 503", async () => {
    banco.config = { ...CONFIG_COMPLETA, ativo: false };
    assert.equal((await chamar("sessao_criar")).status, 503);
    assert.equal((await chamar("vitrine")).status, 503);
  });

  it("desligado, o teste interno (chave do simulador) funciona", async () => {
    banco.config = { ...CONFIG_COMPLETA, ativo: false };
    assert.equal((await chamar("sessao_criar", {}, { testeInterno: true })).status, 201);
  });

  it("sem os parâmetros: o público recebe 'em configuração'; o teste interno usa os de exemplo e avisa", async () => {
    banco.config = { ...CONFIG_DE_HOJE, ativo: true };
    const publico = await chamar("sessao_criar");
    assert.equal(publico.status, 503);
    assert.match((publico.corpo as { erro: string }).erro, /configuração/);
    banco.config = CONFIG_DE_HOJE;
    const teste = await chamar("vitrine", {}, { testeInterno: true });
    assert.equal(teste.status, 200);
    assert.equal((teste.corpo as { parametros_de_teste: boolean }).parametros_de_teste, true);
    assert.equal(teste.cabecalhos?.["Cache-Control"], undefined);
  });

  it("ação desconhecida é recusada", async () => {
    assert.equal((await chamar("apagar_tudo")).status, 400);
  });
});

describe("sessão e token", () => {
  it("cria a sessão com token de 64 letras e guarda só o hash", async () => {
    const r = await chamar("sessao_criar", { perfil: "familia", origem: "imovel-13049498" });
    assert.equal(r.status, 201);
    const c = r.corpo as { token: string; respostas: object; proxima_pergunta: number };
    assert.match(c.token, /^[0-9a-f]{64}$/);
    assert.equal(c.proxima_pergunta, 2);
    const guardada = [...banco.sessoes.values()][0];
    assert.equal(guardada.token_hash, await sha256(c.token));
    assert.notEqual(guardada.token_hash, c.token);
    assert.equal(guardada.origem, "imovel-13049498");
  });

  it("recusa perfil e origem inválidos", async () => {
    assert.equal((await chamar("sessao_criar", { perfil: "rico" })).status, 400);
    assert.equal((await chamar("sessao_criar", { origem: "<script>" })).status, 400);
    assert.equal((await chamar("sessao_criar", { origem: "x".repeat(61) })).status, 400);
  });

  it("segura o total de sessões por hora", async () => {
    banco.contagem.set("hour|sessoes:todas", LIMITE_DE_SESSOES_POR_HORA);
    const r = await chamar("sessao_criar", {});
    assert.equal(r.status, 429);
    assert.equal(banco.sessoes.size, 0);
  });

  it("passado o teto, evento sem sessão responde ok e não grava", async () => {
    banco.contagem.set("hour|eventos:sem-sessao", LIMITE_DE_EVENTOS_SEM_SESSAO_POR_HORA);
    const r = await chamar("evento", { nome: "entrada_vista" });
    assert.equal(r.status, 200);
    assert.equal(banco.eventos.length, 0);
  });

  it("recusa token ausente, malformado, desconhecido ou vencido", async () => {
    const corpo = { respostas: { objetivo: "morar" } };
    assert.equal((await chamar("respostas_salvar", corpo)).status, 401);
    assert.equal((await chamar("respostas_salvar", corpo, { token: "abc" })).status, 401);
    assert.equal((await chamar("respostas_salvar", corpo, { token: "a".repeat(64) })).status, 401);
    const token = await sessaoPronta();
    [...banco.sessoes.values()][0].expira_em = new Date(Date.now() - 1000).toISOString();
    assert.equal((await chamar("respostas_salvar", corpo, { token })).status, 401);
  });
});

describe("respostas", () => {
  it("recusa opção fora das faixas e campo desconhecido", async () => {
    const token = (await chamar("sessao_criar")).corpo as { token: string };
    assert.equal((await chamar("respostas_salvar", { respostas: { renda_faixa: "15300" } }, { token: token.token })).status, 400);
    assert.equal((await chamar("respostas_salvar", { respostas: { renda: 15_300 } }, { token: token.token })).status, 400);
  });

  it("junta as respostas e só mostra a prévia com as 5 do dinheiro", async () => {
    const { token } = (await chamar("sessao_criar")).corpo as { token: string };
    const parcial = await chamar("respostas_salvar", { respostas: { objetivo: "morar", pagamento: "financiamento" } }, { token });
    assert.equal((parcial.corpo as { previa: unknown }).previa, null);
    assert.equal((parcial.corpo as { proxima_pergunta: number }).proxima_pergunta, 3);
    const completa = await chamar("respostas_salvar", { respostas: { entrada_faixa: "100_200", renda_faixa: "12_18", permuta: { tipo: "nao" } } }, { token });
    const c = completa.corpo as { respostas: Record<string, unknown>; previa: { capacidade: number; parcela_max: number; composicao: Record<string, number> } };
    assert.equal(c.respostas.objetivo, "morar");
    assert.equal(c.previa.capacidade, 540_000);
    assert.equal(c.previa.parcela_max, 4_500);
    assert.equal(c.previa.composicao.entrada + c.previa.composicao.permuta + c.previa.composicao.financiamento, c.previa.capacidade);
    const p = c.previa as unknown as Record<string, unknown>;
    assert.equal(p.prazo_meses, 360);
    assert.equal(p.sistema, "SAC");
    assert.equal(p.comprometimento_renda, 0.3);
    // ITBI 3% de R$ 540 mil + cartório R$ 5 mil
    assert.equal(p.custos_da_compra, 21_200);
    const s = [...banco.sessoes.values()][0];
    assert.ok((s.capacidade as number) > 540_000);
  });

  it("grava prova_iniciada na 1ª resposta e pergunta_respondida em todas", async () => {
    const { token } = (await chamar("sessao_criar")).corpo as { token: string };
    await chamar("respostas_salvar", { respostas: { objetivo: "morar" }, numero: 1 }, { token });
    await chamar("respostas_salvar", { respostas: { pagamento: "financiamento" }, numero: 2 }, { token });
    assert.deepEqual(banco.eventos.map((e) => [e.nome, (e.dados as { numero: number }).numero]), [
      ["prova_iniciada", 1], ["pergunta_respondida", 1], ["pergunta_respondida", 2],
    ]);
    assert.equal((await chamar("respostas_salvar", { respostas: {}, numero: 11 }, { token })).status, 400);
  });
});

describe("swipe", () => {
  it("só depois das perguntas do dinheiro", async () => {
    const { token } = (await chamar("sessao_criar")).corpo as { token: string };
    assert.equal((await chamar("swipe_cartoes", {}, { token })).status, 409);
  });

  it("cartões sem preço, só de Campo Grande", async () => {
    const token = await sessaoPronta();
    const r = await chamar("swipe_cartoes", {}, { token });
    const cartoes = (r.corpo as { cartoes: Record<string, unknown>[] }).cartoes;
    assert.ok(cartoes.length >= 8 && cartoes.length <= 20);
    assert.ok(cartoes.every((c) => !("preco" in c) && !("valor_venda" in c)));
    assert.ok(!cartoes.some((c) => c.codigo === "T090"));
  });

  it("recusa gesto, ordem e imóvel inválidos", async () => {
    const token = await sessaoPronta();
    assert.equal((await chamar("swipe_registrar", { codigo: "T001", gesto: "odiar", ordem: 1 }, { token })).status, 400);
    assert.equal((await chamar("swipe_registrar", { codigo: "T001", gesto: "curtir", ordem: 0 }, { token })).status, 400);
    assert.equal((await chamar("swipe_registrar", { codigo: "T001", gesto: "curtir", ordem: 31 }, { token })).status, 400);
    assert.equal((await chamar("swipe_registrar", { codigo: "T090", gesto: "curtir", ordem: 1 }, { token })).status, 400);
    assert.equal((await chamar("swipe_registrar", { codigo: "'; drop", gesto: "curtir", ordem: 1 }, { token })).status, 400);
  });

  it("grava o gesto e atualiza o gosto da sessão", async () => {
    const token = await sessaoPronta();
    const r = await chamar("swipe_registrar", { codigo: "T002", gesto: "amei", ordem: 1 }, { token });
    assert.equal(r.status, 200);
    const s = [...banco.sessoes.values()][0];
    assert.deepEqual(Object.keys(s.preferencias ?? {}).sort(), [...ESTOQUE[1].etiquetas].sort());
    // Repetir o mesmo imóvel troca o gesto, não soma.
    await chamar("swipe_registrar", { codigo: "T002", gesto: "passar", ordem: 1 }, { token });
    assert.equal((await banco.swipes(s.id)).length, 1);
  });
});

describe("resultado", () => {
  it("devolve matches com nota, motivos e custo, sem dado interno, e grava o resultado", async () => {
    const token = await sessaoPronta({ ...FINANCEIRO, familia: { pessoas: 3 }, rotina: { bairro: "Centro", mudar: "ja" } });
    const r = await chamar("resultado", {}, { token });
    assert.equal(r.status, 200);
    const c = r.corpo as { matches: Record<string, unknown>[]; quase: Record<string, unknown>[]; bairro_encontrado: boolean };
    assert.ok(c.matches.length >= 3 && c.matches.length <= 5);
    assert.ok(c.quase.length <= 2);
    assert.equal(c.bairro_encontrado, true);
    assert.ok(c.matches.every((m) => m.acima_do_limite === null));
    assert.ok(c.quase.every((m) => typeof m.acima_do_limite === "number" && (m.acima_do_limite as number) >= 1 && (m.acima_do_limite as number) <= 10));
    const texto = JSON.stringify(r.corpo);
    assert.ok(!/captador|endereco|telefone|numero/.test(texto));
    assert.ok(!texto.includes("T090"));
    for (const m of c.matches) {
      assert.ok((m.nota as number) >= 70);
      assert.ok(m.custo && m.motivos);
    }
    const sessao = [...banco.sessoes.values()][0];
    assert.equal(banco.resultados.get(sessao.id)?.length, c.matches.length + c.quase.length);
    assert.equal(banco.eventos.at(-1)?.nome, "resultado_visto");
  });

  it("sem nada no orçamento: lista vazia e evento resultado_vazio", async () => {
    const token = await sessaoPronta({ ...FINANCEIRO, entrada_faixa: "ate_50", renda_faixa: "ate_3" });
    const r = await chamar("resultado", {}, { token });
    assert.equal(r.status, 200);
    assert.deepEqual((r.corpo as { matches: unknown[] }).matches, []);
    assert.equal(banco.eventos.at(-1)?.nome, "resultado_vazio");
  });

  it("imóvel sem coordenada fica com a do centro do bairro", async () => {
    const token = await sessaoPronta({ ...FINANCEIRO, familia: { pessoas: 1 }, rotina: { bairro: "Centro" } });
    const r = await chamar("resultado", {}, { token });
    const todos = [...(r.corpo as { matches: Record<string, unknown>[] }).matches, ...(r.corpo as { quase: Record<string, unknown>[] }).quase];
    const semCoordenada = todos.find((m) => m.codigo === "T091");
    if (semCoordenada) assert.equal(semCoordenada.localizacao_aproximada, true);
  });
});

describe("pedido de visita", () => {
  async function pronto(respostas: Record<string, unknown>, origem: string | null = "menu") {
    const token = await sessaoPronta(respostas);
    for (const sessao of banco.sessoes.values()) sessao.origem = origem;
    const r = await chamar("resultado", {}, { token });
    const codigo = ((r.corpo as { matches: { codigo: string }[] }).matches[0]).codigo;
    return { token, codigo, certo: { codigo, nome: "Cliente Teste", whatsapp: "(67) 99999-0000", aceite_lgpd: true } };
  }

  it("confere aceite, nome, WhatsApp, assunto e imóvel antes de criar o lead", async () => {
    const { token, certo } = await pronto({ ...FINANCEIRO, familia: { pessoas: 2 } });
    assert.equal((await chamar("visita", { ...certo, aceite_lgpd: false }, { token })).status, 400);
    assert.equal((await chamar("visita", { ...certo, nome: "A" }, { token })).status, 400);
    assert.equal((await chamar("visita", { ...certo, whatsapp: "123" }, { token })).status, 400);
    assert.equal((await chamar("visita", { ...certo, codigo: "T090" }, { token })).status, 400);
    assert.equal((await chamar("visita", { ...certo, assunto: "outro" }, { token })).status, 400);
    assert.equal(banco.visitas.length, 0);
    const r = await chamar("visita", certo, { token });
    assert.equal(r.status, 200);
    assert.deepEqual(r.corpo, { ok: true });
    assert.equal(banco.visitas.length, 1);
  });

  it("manda ao banco o perfil, o resumo e a porta de entrada, com os valores do servidor", async () => {
    const { token, codigo, certo } = await pronto({
      ...FINANCEIRO, familia: { pessoas: 4 }, formato: { tipo: ["casa"], andares: ["terrea"], local: ["condominio"] }, rotina: { mudar: "ja" },
    });
    await chamar("visita", { ...certo, nome: "  Cliente \n  Teste " }, { token });
    const [v] = banco.visitas;
    assert.equal(v.nome, "Cliente Teste");
    assert.equal(v.whatsapp, "67999990000");
    assert.equal(v.codigo, codigo);
    assert.equal(v.assunto, "visita");
    assert.equal(v.temperatura, "quente");
    assert.equal(v.campanha, "Match LFG – menu");
    assert.equal(v.teste, false);
    assert.match(v.resumo, /^Match: 4 pessoas, até R\$ \d+ mil, parcela até R\$ [\d.]+, quer casa térrea em condomínio, quer mudar já\. Escolheu o imóvel /);
    assert.match(v.resumo, new RegExp(`${codigo} \\(casa no .+, nota \\d+\\)\\.$`));
    const ficha = v.ficha as Record<string, any>;
    assert.equal(ficha.respostas.renda_familiar, "De R$ 12 mil a R$ 18 mil");
    assert.equal(ficha.respostas.pessoas, 4);
    assert.equal(ficha.imovel_escolhido.codigo, codigo);
    assert.ok(ficha.capacidade > 0 && ficha.parcela_max > 0);
    assert.ok(ficha.resultado.length >= 1 && ficha.resultado.length <= 5);
    assert.equal(ficha.porta_de_entrada, "menu");
    // Nada de valor exato que a pessoa não informou: só as faixas.
    assert.equal(JSON.stringify(ficha).includes("renda_faixa"), false);
  });

  it("com a chave do simulador o pedido vai marcado como teste", async () => {
    const { token, certo } = await pronto({ ...FINANCEIRO, familia: { pessoas: 2 } });
    await chamar("visita", certo, { token, testeInterno: true });
    assert.equal(banco.visitas[0].teste, true);
  });

  it("simular com especialista vai com o assunto certo", async () => {
    const { token, certo } = await pronto({ ...FINANCEIRO, familia: { pessoas: 2 } }, null);
    await chamar("visita", { ...certo, assunto: "simular" }, { token });
    assert.equal(banco.visitas[0].assunto, "simular");
    assert.equal(banco.visitas[0].campanha, "Match LFG");
    assert.match(banco.visitas[0].resumo, /Quer simular o financiamento do imóvel T\d+ /);
  });

  it("cliente que já está com corretor: avisa o corretor e não conta nada ao visitante", async () => {
    banco.situacaoDoLead = { situacao: "com_corretor", corretor_id: "corretor-9" };
    const { token, certo } = await pronto({ ...FINANCEIRO, familia: { pessoas: 2 } });
    const r = await chamar("visita", certo, { token });
    assert.deepEqual(r.corpo, { ok: true });
    assert.equal(banco.avisos.length, 1);
    assert.equal(banco.avisos[0].corretor, "corretor-9");
    assert.match(banco.avisos[0].titulo, /pediu visita pelo Match/);
  });

  it("protege contra envio repetido", async () => {
    const { token, certo } = await pronto({ ...FINANCEIRO, familia: { pessoas: 2 } });
    for (let n = 0; n < 3; n += 1) assert.equal((await chamar("visita", certo, { token })).status, 200);
    assert.equal((await chamar("visita", certo, { token })).status, 429);
    assert.equal(banco.visitas.length, 3);
  });
});

describe("textos do pedido de visita", () => {
  it("escreve valores em reais como na tela", () => {
    assert.equal(emReais(500_000), "R$ 500 mil");
    assert.equal(emReais(1_250_000), "R$ 1,2 milhão");
    assert.equal(emReais(2_000_000), "R$ 2 milhões");
    assert.equal(emReais(4_600), "R$ 4.600");
  });
  it("monta o resumo da compra à vista sem parcela", () => {
    const resumo = resumoDaVisita({ objetivo: "investir", pagamento: "a_vista" }, { capacidade_tela: 300_000, parcela_max: null },
      { codigo: "T001", tipo: "APARTAMENTO", bairro: "Centro", nota: 80 }, "visita");
    assert.equal(resumo, "Match: até R$ 300 mil, compra à vista. Escolheu o imóvel T001 (apartamento no Centro, nota 80).");
  });
});

describe("eventos", () => {
  it("entrada_vista vai sem sessão; os outros precisam do token", async () => {
    assert.equal((await chamar("evento", { nome: "entrada_vista", dados: { origem: "menu" } })).status, 200);
    assert.equal((await chamar("evento", { nome: "prova_iniciada" })).status, 401);
    assert.equal((await chamar("evento", { nome: "visita_pedida" })).status, 400);
    assert.equal((await chamar("evento", { nome: "entrada_vista", dados: { x: "y".repeat(1_001) } })).status, 400);
  });

  it("imovel_aberto marca o clique no resultado", async () => {
    const token = await sessaoPronta({ ...FINANCEIRO, familia: { pessoas: 2 } });
    const r = await chamar("resultado", {}, { token });
    const codigo = ((r.corpo as { matches: { codigo: string }[] }).matches[0]).codigo;
    assert.equal((await chamar("evento", { nome: "imovel_aberto", dados: { codigo, posicao: 1 } }, { token })).status, 200);
    const sessao = [...banco.sessoes.values()][0];
    assert.equal(banco.resultados.get(sessao.id)?.find((l) => l.imovel_codigo === codigo)?.clicou, true);
    // Recalcular o resultado não perde o clique.
    await chamar("resultado", {}, { token });
    assert.equal(banco.resultados.get(sessao.id)?.find((l) => l.imovel_codigo === codigo)?.clicou, true);
  });
});

describe("limite de chamadas", () => {
  it(`depois de ${LIMITE_POR_IP} chamadas no minuto, o mesmo IP recebe 429`, async () => {
    for (let n = 0; n < LIMITE_POR_IP; n += 1) assert.equal((await chamar("evento", { nome: "entrada_vista" })).status, 200);
    assert.equal((await chamar("evento", { nome: "entrada_vista" })).status, 429);
    assert.equal((await chamar("evento", { nome: "entrada_vista" }, { ip: "10.9.9.9" })).status, 200);
  });
});

describe("vitrine", () => {
  it("faixa com foto, exemplos por perfil e cache de 1 hora", async () => {
    const r = await chamar("vitrine");
    assert.equal(r.status, 200);
    const c = r.corpo as { total: number; faixa: Record<string, unknown>[]; exemplos: Record<string, { imoveis: unknown[] }> };
    assert.equal(c.total, 25);
    assert.ok(c.faixa.length > 0 && c.faixa.length <= 12);
    assert.ok(c.faixa.every((i) => i.foto && i.cidade === "Campo Grande"));
    assert.deepEqual(Object.keys(c.exemplos).sort(), ["familia", "investir", "primeiro", "troca"]);
    assert.equal(r.cabecalhos?.["Cache-Control"], "public, max-age=3600");
    assert.equal((c as unknown as { empresa: { creci: string } }).empresa.creci, "CRECI 0000 J");
    const bairros = (c as unknown as { bairros: string[] }).bairros;
    assert.ok(bairros.length > 0 && new Set(bairros).size === bairros.length);
  });

  it("cada exemplo traz o custo por mês calculado no servidor e as etiquetas", async () => {
    const c = (await chamar("vitrine")).corpo as {
      faixa: { etiquetas: string[] }[];
      exemplos: Record<string, { imoveis: { custo: { parcela: number; custo_mensal: number }; etiquetas: string[] }[] }>;
    };
    assert.ok(c.faixa.every((i) => Array.isArray(i.etiquetas)));
    const imoveis = Object.values(c.exemplos).flatMap((e) => e.imoveis);
    assert.ok(imoveis.length > 0);
    for (const i of imoveis) {
      assert.ok(i.custo.custo_mensal >= i.custo.parcela);
      assert.ok(Array.isArray(i.etiquetas));
    }
    // Investir é à vista: sem parcela.
    assert.ok(c.exemplos.investir.imoveis.every((i) => i.custo.parcela === 0));
  });
});
