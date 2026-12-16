// Conversões para a Meta: avisa que um lead que veio de anúncio "Enviar mensagem"
// virou lead qualificado. Vai só o código do clique (ctwa_clid): nem nome, nem
// telefone, nem conversa. O banco chama a cada 10 minutos quando há o que mandar
// (interno.processar_conversoes).
//
// POST /functions/v1/conversoes
// Cabeçalho: x-avisos-chave (o mesmo da função avisos)
// { "acao": "conferir" }       mostra as permissões do token e o conjunto de dados, sem mudar nada
// { "acao": "criar_conjunto" } cria (ou acha) o conjunto de dados do número na Meta
// { "acao": "enviar" }         manda a fila; não faz nada com a opção desligada
import { confereChave, json } from "../_shared/acesso.ts";
import { banco, exigir } from "../_shared/banco.ts";

const VERSAO_API = Deno.env.get("META_API_VERSION") ?? "v27.0";
const CONTA_WHATSAPP = Deno.env.get("WHATSAPP_CONTA_ID")?.trim() || "1843216357807333";
// Token próprio, se houver; senão, o do WhatsApp (precisa das duas permissões abaixo).
const TOKEN = (Deno.env.get("META_CONVERSOES_TOKEN") ?? Deno.env.get("WHATSAPP_TOKEN") ?? "").trim();
const PERMISSOES = ["whatsapp_business_management", "whatsapp_business_manage_events"];
const MAXIMO_DE_TENTATIVAS = 5;

type Config = { ativo?: boolean; dataset_id?: string | null; codigo_de_teste?: string | null };
type Conversao = { id: string; ctwa_clid: string; evento: string; ocorrido_em: string; tentativas: number };

class Recusa extends Error {}

// O token vai no cabeçalho, nunca no endereço. Recusa = a Meta respondeu que
// não (dá para tentar de novo); outro erro = não se sabe se ela recebeu.
async function meta(caminho: string, metodo: "GET" | "POST" = "GET", corpo?: unknown): Promise<Record<string, unknown>> {
  const resposta = await fetch(`https://graph.facebook.com/${VERSAO_API}/${caminho}`, {
    method: metodo,
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: corpo ? JSON.stringify(corpo) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const dados = await resposta.json().catch(() => ({})) as Record<string, unknown> & { error?: { message?: string; code?: number; error_user_msg?: string } };
  if (!resposta.ok) {
    throw new Recusa(`HTTP ${resposta.status}${dados.error?.code ? `, código ${dados.error.code}` : ""}: ${dados.error?.error_user_msg ?? dados.error?.message ?? "sem detalhe"}`);
  }
  return dados;
}
const mensagemDe = (erro: unknown) => (erro instanceof Error ? erro.message : String(erro)).slice(0, 300);
const tentar = (pedido: Promise<unknown>) => pedido.catch((erro) => ({ erro: mensagemDe(erro) }));

async function conferir(config: Config) {
  const permissoes = await tentar(meta("me/permissions").then((r) => {
    const tem = ((r.data ?? []) as { permission: string; status: string }[]).filter((p) => p.status === "granted").map((p) => p.permission);
    return Object.fromEntries(PERMISSOES.map((p) => [p, tem.includes(p)]));
  }));
  const contar = async (situacao: string) =>
    (await banco.from("conversoes_meta").select("id", { count: "exact", head: true }).eq("situacao", situacao)).count ?? 0;
  return {
    ativo: config.ativo === true,
    dataset_id: config.dataset_id ?? null,
    em_teste: Boolean(config.codigo_de_teste),
    token: TOKEN ? (Deno.env.get("META_CONVERSOES_TOKEN") ? "próprio" : "do WhatsApp") : "falta",
    permissoes,
    conjunto_na_meta: await tentar(meta(`${CONTA_WHATSAPP}/dataset`)),
    cliques_guardados: (await banco.from("anuncio_cliques").select("whatsapp", { count: "exact", head: true })).count ?? 0,
    fila: { pendente: await contar("pendente"), enviada: await contar("enviada"), falhou: await contar("falhou") },
  };
}

async function enviar(config: Config) {
  if (config.ativo !== true) return { parado: "desligado" };
  if (!/^\d+$/.test(config.dataset_id ?? "")) return { parado: "falta o conjunto de dados" };
  const fila = exigir(
    await banco.from("conversoes_meta").select("id, ctwa_clid, evento, ocorrido_em, tentativas")
      .eq("situacao", "pendente").order("criado_em").limit(20),
    "ler fila",
  ) as Conversao[];

  let enviadas = 0;
  let recusadas = 0;
  for (const conversao of fila) {
    const { id } = conversao;
    // Marca antes de mandar: se duas chamadas se cruzarem, só uma envia.
    const { data: minha } = await banco.from("conversoes_meta")
      .update({ situacao: "enviando", tentativas: conversao.tentativas + 1 }).eq("id", id).eq("situacao", "pendente").select("id");
    if (!minha?.length) continue;
    try {
      await meta(`${config.dataset_id}/events`, "POST", {
        data: [{
          event_name: conversao.evento,
          event_time: Math.floor(new Date(conversao.ocorrido_em).getTime() / 1000),
          action_source: "business_messaging",
          messaging_channel: "whatsapp",
          user_data: { whatsapp_business_account_id: CONTA_WHATSAPP, ctwa_clid: conversao.ctwa_clid },
        }],
        ...(config.codigo_de_teste ? { test_event_code: config.codigo_de_teste } : {}),
      });
      await banco.from("conversoes_meta").update({ situacao: "enviada", enviado_em: new Date().toISOString(), erro: null }).eq("id", id);
      enviadas += 1;
    } catch (erro) {
      // A Meta não junta eventos repetidos: sem resposta clara, não manda de novo.
      const tentaDeNovo = erro instanceof Recusa && conversao.tentativas + 1 < MAXIMO_DE_TENTATIVAS;
      await banco.from("conversoes_meta").update({ situacao: tentaDeNovo ? "pendente" : "falhou", erro: mensagemDe(erro) }).eq("id", id);
      console.warn("Conversão não foi aceita pela Meta", mensagemDe(erro));
      recusadas += 1;
    }
  }
  return { enviadas, recusadas };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ erro: "Use POST." }, 405);
  if (!(await confereChave("avisos", req.headers.get("x-avisos-chave")))) return json({ erro: "Chave inválida." }, 401);
  const { acao } = await req.json().catch(() => ({})) as { acao?: string };
  const registro = exigir(await banco.from("configuracoes").select("valor").eq("chave", "conversoes_meta").maybeSingle(), "ler configuração") as { valor: Config } | null;
  const config = registro?.valor ?? {};
  if (acao === "conferir") return json(await conferir(config));
  if (acao === "criar_conjunto") return json(await tentar(meta(`${CONTA_WHATSAPP}/dataset`, "POST")));
  if (acao === "enviar") return json(await enviar(config));
  return json({ erro: "Ação desconhecida." }, 400);
});
