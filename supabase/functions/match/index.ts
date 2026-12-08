// Match LFG: função pública do quiz, do swipe e do resultado (as ações estão em
// acoes.ts; o motor e a simulação em _shared/match).
//
// POST /functions/v1/match   corpo { "acao": "...", ...campos }
//   cabeçalho x-match-token: o token devolvido por sessao_criar (menos em
//   sessao_criar, vitrine e nos eventos entrada_vista e exemplo_trocado)
// GET  /functions/v1/match?acao=vitrine   a vitrine também vem por GET, com cache de 1 hora
//
// Com o match desligado (configuracoes.match.ativo = false) tudo responde 503,
// menos para quem manda a chave do simulador (x-simulador-chave), para testar.
// A função não recebe sessão de login: publicar com verify_jwt = false.
import { chaveInternaValida } from "../_shared/acesso.ts";
import { banco, exigir } from "../_shared/banco.ts";
import type { ImovelDoMatch } from "../_shared/match/motor.ts";
import { notificar } from "../_shared/notificacoes.ts";
import { type Banco, type Empresa, type Equivalente, ErroMatch, type LinhaDoResultado, type Sessao, tratar, type VisitaPedida } from "./acoes.ts";

const ORIGENS = ["https://lfg.jojodigitals.com", "https://www.lfgimoveis.com.br", "https://lfgimoveis.com.br", "http://localhost:5173"];
const LIMITE_DO_CORPO = 20_000;

function cors(req: Request): Record<string, string> {
  const origem = req.headers.get("origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ORIGENS.includes(origem) ? origem : ORIGENS[0],
    "Access-Control-Allow-Headers": "content-type, x-match-token, apikey, authorization, x-client-info",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    Vary: "Origin",
  };
}

// Leituras que mudam pouco ficam guardadas alguns segundos em cada instância.
function guardado<T>(segundos: number, ler: () => Promise<T>): () => Promise<T> {
  let valor: { ate: number; dado: T } | null = null;
  return async () => {
    if (valor && valor.ate > Date.now()) return valor.dado;
    const dado = await ler();
    valor = { ate: Date.now() + segundos * 1000, dado };
    return dado;
  };
}

const lerConfiguracao = guardado(30, async () => {
  const linha = exigir(await banco.from("configuracoes").select("valor").eq("chave", "match").maybeSingle(), "ler configuracoes.match") as
    | { valor: Record<string, unknown> }
    | null;
  return linha?.valor ?? null;
});
const lerEstoque = guardado(60, async () => exigir(await banco.rpc("match_estoque"), "ler estoque do match") as ImovelDoMatch[]);
const lerEquivalentes = guardado(300, async () =>
  exigir(await banco.from("bairros_equivalentes").select("de_chave, para_nome"), "ler bairros equivalentes") as Equivalente[]
);

const lerEmpresa = guardado(300, async () => {
  const linha = exigir(await banco.from("configuracoes").select("valor").eq("chave", "site").maybeSingle(), "ler configuracoes.site") as
    | { valor: Record<string, unknown> }
    | null;
  const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return { nome: texto(linha?.valor?.nome), creci: texto(linha?.valor?.creci), endereco_site: texto(linha?.valor?.endereco_site) } as Empresa;
});

const bancoDoMatch: Banco = {
  configuracao: lerConfiguracao,
  estoque: lerEstoque,
  equivalentes: lerEquivalentes,
  empresa: lerEmpresa,
  async contar(chave, limite, janela = "minute") {
    return exigir(await banco.rpc("match_contar_chamada", { p_chave: chave, p_limite: limite, p_janela: janela }), "contar chamada") as boolean;
  },
  async sessaoPorToken(tokenHash) {
    return exigir(
      await banco.from("match_sessoes").select("id, perfil, respostas, preferencias, pesos, expira_em, lead_id, origem").eq("token_hash", tokenHash).maybeSingle(),
      "ler sessão do match",
    ) as Sessao | null;
  },
  async criarSessao(s) {
    return exigir(await banco.from("match_sessoes").insert(s).select("id").single(), "criar sessão do match") as { id: string };
  },
  async atualizarSessao(id, campos) {
    exigir(await banco.from("match_sessoes").update(campos).eq("id", id), "atualizar sessão do match");
  },
  async swipes(sessaoId) {
    const linhas = exigir(await banco.from("match_swipes").select("imovel_codigo, acao").eq("sessao_id", sessaoId), "ler swipes") as
      { imovel_codigo: string; acao: "passar" | "curtir" | "amei" }[];
    return linhas.map((l) => ({ codigo: l.imovel_codigo, acao: l.acao }));
  },
  async gravarSwipe(sessaoId, codigo, acao, ordem) {
    exigir(
      await banco.from("match_swipes").upsert({ sessao_id: sessaoId, imovel_codigo: codigo, acao, ordem }, { onConflict: "sessao_id,imovel_codigo" }),
      "gravar swipe",
    );
  },
  // Regrava o resultado da sessão sem perder o "clicou" de quem já estava nele.
  async gravarResultados(sessaoId, linhas: LinhaDoResultado[]) {
    if (linhas.length) {
      exigir(
        await banco.from("match_resultados").upsert(linhas.map((l) => ({ ...l, sessao_id: sessaoId })), { onConflict: "sessao_id,imovel_codigo" }),
        "gravar resultado",
      );
    }
    let apagar = banco.from("match_resultados").delete().eq("sessao_id", sessaoId);
    if (linhas.length) apagar = apagar.not("imovel_codigo", "in", `(${linhas.map((l) => l.imovel_codigo).join(",")})`);
    exigir(await apagar, "limpar resultado antigo");
  },
  async resultadoDaSessao(sessaoId) {
    return exigir(
      await banco.from("match_resultados")
        .select("imovel_codigo, nota, notas_bloco, motivos, custo_mensal, dinheiro_na_mao, posicao, grupo").eq("sessao_id", sessaoId),
      "ler resultado",
    ) as LinhaDoResultado[];
  },
  async pedirVisita(p) {
    const { data, error } = await banco.rpc("match_pedir_visita", {
      p_sessao: p.sessao, p_codigo: p.codigo, p_nome: p.nome, p_whatsapp: p.whatsapp, p_assunto: p.assunto,
      p_ficha: p.ficha, p_resumo: p.resumo, p_temperatura: p.temperatura, p_campanha: p.campanha, p_teste: p.teste,
    });
    if (error) {
      // As mensagens do banco que podem ir ao visitante; o resto vira erro 500.
      if (error.message.startsWith("Recebemos seu pedido")) throw new ErroMatch(429, error.message);
      if (error.message.startsWith("Informe")) throw new ErroMatch(400, `${error.message}.`);
      throw new Error(`pedir visita: ${error.message}`);
    }
    return data as VisitaPedida;
  },
  async avisarCorretor(corretorId, leadId, titulo, texto) {
    await notificar([corretorId], { titulo, texto: texto.slice(0, 180), url: `/#leads/${leadId}`, tag: `lead-${leadId}` });
  },
  async marcarClique(sessaoId, codigo) {
    exigir(await banco.from("match_resultados").update({ clicou: true }).eq("sessao_id", sessaoId).eq("imovel_codigo", codigo), "marcar clique");
  },
  async registrarEvento(sessaoId, nome, dados) {
    exigir(await banco.from("match_eventos").insert({ sessao_id: sessaoId, nome, dados }), "gravar evento");
  },
};

function responder(req: Request, status: number, corpo: unknown, extras: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: {
      ...cors(req),
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
      ...extras,
    },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });

  let acao: string;
  let corpo: Record<string, unknown> = {};
  if (req.method === "GET") {
    acao = new URL(req.url).searchParams.get("acao") ?? "";
    if (acao !== "vitrine") return responder(req, 405, { erro: "Use POST." });
  } else if (req.method === "POST") {
    const texto = await req.text();
    if (texto.length > LIMITE_DO_CORPO) return responder(req, 413, { erro: "Pedido grande demais." });
    try {
      const lido = JSON.parse(texto || "{}");
      if (typeof lido !== "object" || lido === null || Array.isArray(lido)) throw new Error();
      corpo = lido;
    } catch {
      return responder(req, 400, { erro: "Mande um JSON." });
    }
    acao = typeof corpo.acao === "string" ? corpo.acao : "";
  } else {
    return responder(req, 405, { erro: "Use POST." });
  }

  const testeInterno = req.headers.has("x-simulador-chave") ? await chaveInternaValida(req).catch(() => false) : false;
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("cf-connecting-ip") || null;
  const r = await tratar(bancoDoMatch, { acao, corpo, token: req.headers.get("x-match-token"), ip, testeInterno });
  return responder(req, r.status, r.corpo, r.cabecalhos);
});
