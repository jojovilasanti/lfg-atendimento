// Central do Instagram (tela "Instagram" do painel, só o gestor).
//
// Com a sessão do gestor (Authorization: Bearer <sessão>):
//   { "acao": "conferir_conexao" }   confere o token do Instagram: Página, conta,
//                                    permissões concedidas e limite de publicação;
//                                    guarda o resultado em mkt_config e no log.
//   { "acao": "coletar_agora" }      começa uma rodada da coleta da Análise em
//                                    segundo plano (o painel acompanha em mkt_config.coleta).
//
// Com a chave dos avisos (x-avisos-chave), do cron "instagram-coleta":
//   { "acao": "coletar_automatico" } uma rodada da coleta (_shared/instagram-coleta.ts).
//
// O token fica só no segredo INSTAGRAM_TOKEN. O banco guarda IDs, @, números
// e permissões, nunca o token.
import { confereChave } from "../_shared/acesso.ts";
import { banco, exigir } from "../_shared/banco.ts";
import { rodadaDeColeta } from "../_shared/instagram-coleta.ts";
import { conferirConexao, ErroDaMeta, faltamAgora, PARA_QUE_SERVE, PERMISSOES_NECESSARIAS, temToken } from "../_shared/instagram.ts";

declare const EdgeRuntime: { waitUntil(promessa: Promise<unknown>): void };

const ORIGENS_DO_PAINEL = ["https://lfg.jojodigitals.com", "https://srv2083149.hstgr.cloud", "http://localhost:5173"];
const USUARIO_ESPERADO = Deno.env.get("INSTAGRAM_USUARIO")?.trim() || "lfg_imoveis";

class Erro extends Error {
  constructor(public status: number, mensagem: string) {
    super(mensagem);
  }
}

function cors(req: Request): Record<string, string> {
  const origem = req.headers.get("origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ORIGENS_DO_PAINEL.includes(origem) ? origem : ORIGENS_DO_PAINEL[0],
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

type Gestor = { id: string; nome: string };

async function exigirGestor(req: Request): Promise<Gestor> {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw new Erro(401, "Entre no painel de novo.");
  const { data, error } = await banco.auth.getUser(token);
  if (error || !data.user) throw new Erro(401, "Sua sessão expirou. Entre no painel de novo.");
  const eu = exigir(await banco.from("corretores").select("id, nome, papel, ativo").eq("usuario_id", data.user.id).maybeSingle(), "ler cadastro") as
    | (Gestor & { papel: string; ativo: boolean })
    | null;
  if (!eu?.ativo || eu.papel !== "gestor") throw new Erro(403, "Só o gestor usa a central do Instagram.");
  return eu;
}

async function registrar(tipo: string, resumo: string, detalhe: Record<string, unknown>, quem: string | null) {
  const { error } = await banco.from("mkt_log").insert({ tipo, resumo, detalhe, quem });
  if (error) console.warn("Log do Instagram não gravado", error.message);
}

const permissoesExplicadas = (lista: readonly string[]) => lista.map((p) => ({ permissao: p, para_que: PARA_QUE_SERVE[p] ?? "" }));

async function conferir(gestor: Gestor) {
  const agora = new Date().toISOString();
  if (!temToken()) {
    exigir(await banco.from("mkt_config").update({
      situacao: "nao_conectado", conferido_em: agora, conferido_por: gestor.id,
      ultimo_erro: "Falta o token do Instagram (segredo INSTAGRAM_TOKEN no Supabase).",
    }).eq("id", true), "guardar conexão");
    return { situacao: "nao_conectado", sem_token: true, faltando: permissoesExplicadas(PERMISSOES_NECESSARIAS) };
  }

  try {
    const c = await conferirConexao(USUARIO_ESPERADO);
    const situacao = !c.conta ? "erro" : faltamAgora(c.faltando).length ? "incompleto" : "conectado";
    const erro = !c.conta
      ? c.paginas_vistas
        ? "O token vê a Página, mas nenhuma conta do Instagram ligada a ela. Ligue a conta profissional @lfg_imoveis à Página da LFG."
        : "O token não vê nenhuma Página. No Portfólio Empresarial, atribua a Página da LFG ao usuário do sistema."
      : null;
    const atual = exigir(await banco.from("mkt_config").select("conectado_em").eq("id", true).single(), "ler conexão") as { conectado_em: string | null };
    exigir(await banco.from("mkt_config").update({
      situacao,
      pagina_id: c.pagina?.id ?? null,
      pagina_nome: c.pagina?.nome ?? null,
      instagram_id: c.conta?.id ?? null,
      usuario: c.conta?.username ?? null,
      nome: c.conta?.name ?? null,
      foto_url: c.conta?.profile_picture_url ?? null,
      seguidores: c.conta?.followers_count ?? null,
      posts: c.conta?.media_count ?? null,
      permissoes: c.permissoes,
      faltando: c.faltando,
      conferido_em: agora,
      conferido_por: gestor.id,
      conectado_em: atual.conectado_em ?? (situacao === "conectado" ? agora : null),
      ultimo_erro: erro,
    }).eq("id", true), "guardar conexão");
    const resumo = situacao === "conectado"
      ? `Conexão conferida: @${c.conta?.username}${c.faltando.length ? ` (para o atendimento ainda falta ${c.faltando.join(", ")})` : ""}`
      : `Conexão incompleta: ${erro ?? `faltam ${faltamAgora(c.faltando).length} permissões`}`;
    await registrar("conexao", resumo, {
      situacao, conta: c.conta?.username ?? null, faltando: c.faltando, limite_de_publicacao: c.limite_de_publicacao,
    }, gestor.id);
    return {
      situacao,
      erro,
      usuario_do_sistema: c.usuario_do_sistema,
      pagina: c.pagina,
      conta: c.conta,
      faltando: permissoesExplicadas(c.faltando),
      limite_de_publicacao: c.limite_de_publicacao,
    };
  } catch (erro) {
    const mensagem = erro instanceof Error ? erro.message : String(erro);
    // Token vencido ou revogado (código 190): explica o que fazer.
    const texto = erro instanceof ErroDaMeta && erro.codigo === 190
      ? "O token do Instagram não vale mais (vencido ou revogado). Gere outro no Portfólio Empresarial e troque o segredo INSTAGRAM_TOKEN."
      : mensagem;
    await banco.from("mkt_config").update({ situacao: "erro", conferido_em: agora, conferido_por: gestor.id, ultimo_erro: texto.slice(0, 500) }).eq("id", true);
    await registrar("conexao", "Conexão com erro", { erro: texto.slice(0, 500) }, gestor.id);
    throw new Erro(502, texto);
  }
}

// A coleta pedida pelo gestor roda em segundo plano; a resposta volta na hora.
async function coletarAgora(gestor: Gestor) {
  const config = exigir(await banco.from("mkt_config").select("instagram_id, situacao, coleta").eq("id", true).single(), "ler conexão") as
    { instagram_id: string | null; situacao: string; coleta: { rodando_desde?: string | null } | null };
  if (!config.instagram_id || !["conectado", "incompleto"].includes(config.situacao)) {
    throw new Erro(409, "Conecte o Instagram (Conferir conexão) antes de coletar.");
  }
  const desde = config.coleta?.rodando_desde;
  if (desde && Date.now() - Date.parse(desde) < 4 * 60_000) return { ja_coletando: true };
  EdgeRuntime.waitUntil(
    rodadaDeColeta({ orcamentoMs: 110_000, manual: true, quem: gestor.id }).catch((erro) => console.error("Coleta do Instagram falhou", erro)),
  );
  return { iniciada: true };
}

Deno.serve(async (req) => {
  const cabecalhos = cors(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cabecalhos });
  const responderJson = (corpo: unknown, status = 200) =>
    new Response(JSON.stringify(corpo), { status, headers: { ...cabecalhos, "Content-Type": "application/json; charset=utf-8" } });
  if (req.method !== "POST") return responderJson({ erro: "Use POST." }, 405);

  try {
    const dados = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    // O cron chama com a chave dos avisos, nunca com sessão.
    const chaveDoCron = req.headers.get("x-avisos-chave");
    if (chaveDoCron !== null) {
      if (!(await confereChave("avisos", chaveDoCron))) return responderJson({ erro: "Chave inválida." }, 401);
      if (dados.acao !== "coletar_automatico") return responderJson({ erro: "Ação desconhecida." }, 400);
      return responderJson(await rodadaDeColeta({ orcamentoMs: 110_000, manual: false }));
    }

    const gestor = await exigirGestor(req);
    switch (dados.acao) {
      case "conferir_conexao":
        return responderJson(await conferir(gestor));
      case "coletar_agora":
        return responderJson(await coletarAgora(gestor));
      default:
        return responderJson({ erro: "Ação desconhecida." }, 400);
    }
  } catch (erro) {
    if (erro instanceof Erro) return responderJson({ erro: erro.message }, erro.status);
    console.error(erro);
    const mensagem = erro instanceof Error ? erro.message : String(erro);
    return responderJson({ erro: mensagem.startsWith("A Meta") ? mensagem : "Algo deu errado no servidor. Tente de novo." }, 500);
  }
});
