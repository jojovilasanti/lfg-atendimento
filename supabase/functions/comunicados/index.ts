// Comunicado aos inquilinos com contrato ativo (só o gestor). É separado dos
// Disparos: não lê nem grava campanhas, campanha_destinatarios ou descadastros.
//
// Com a sessão do gestor (Authorization: Bearer <sessão>):
//   { "acao": "pedir_aprovacao", "id" }        manda o texto (e o anexo) para a Meta aprovar
//   { "acao": "conferir_aprovacao", "id" }     pergunta à Meta se já aprovou
//   { "acao": "enviar_teste", "id" }           manda o comunicado para o WhatsApp do gestor
//   { "acao": "responder", "destinatario_id", "texto" } responde a um inquilino (até 24 h depois da resposta dele)
//   { "acao": "situacao_do_numero" }           qualidade e limite diário do número
// Com a chave interna (x-avisos-chave), chamado pelo banco a cada minuto:
//   { "acao": "enviar_lote" }                  envia o próximo lote dos comunicados em andamento
//
// A Meta só deixa escrever primeiro para quem não falou nas últimas 24 horas
// com um modelo aprovado. Por isso cada comunicado vira um modelo de
// "Utilidade": {nome_inquilino} e {endereco_imovel} viram {{1}} e {{2}}, e o
// anexo vai no cabeçalho (imagem ou PDF).
import { confereChave } from "../_shared/acesso.ts";
import { banco, exigir } from "../_shared/banco.ts";
import { notificar } from "../_shared/notificacoes.ts";
import { consultarNumero, enviarTexto, subirMidia } from "../_shared/whatsapp.ts";

const CONTA_WHATSAPP = Deno.env.get("WHATSAPP_CONTA_ID")?.trim() || "1843216357807333";
const VERSAO_API = Deno.env.get("WHATSAPP_API_VERSION") ?? "v23.0";
const ORIGENS_DO_PAINEL = ["https://lfg.jojodigitals.com", "https://srv2083149.hstgr.cloud", "http://localhost:5173"];
const LIMITE_DO_NIVEL: Record<string, number> = { TIER_50: 50, TIER_250: 250, TIER_1K: 1000, TIER_10K: 10000, TIER_100K: 100000 };
// Mídia subida para a Meta vale 30 dias; renova antes disso.
const VALIDADE_DA_MIDIA_MS = 25 * 24 * 3600 * 1000;
const VARIAVEIS = ["nome_inquilino", "endereco_imovel"] as const;
const EXEMPLOS: Record<string, string> = { nome_inquilino: "Maria", endereco_imovel: "Rua das Flores, 100, Centro" };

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

type Gestor = { id: string; nome: string; whatsapp: string | null };

async function exigirGestor(req: Request): Promise<Gestor> {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw new Erro(401, "Entre no painel de novo.");
  const { data, error } = await banco.auth.getUser(token);
  if (error || !data.user) throw new Erro(401, "Sua sessão expirou. Entre no painel de novo.");
  const eu = exigir(await banco.from("corretores").select("id, nome, papel, ativo, whatsapp").eq("usuario_id", data.user.id).maybeSingle(), "ler cadastro") as
    | (Gestor & { papel: string; ativo: boolean })
    | null;
  if (!eu?.ativo || eu.papel !== "gestor") throw new Erro(403, "Só o gestor usa os comunicados.");
  return eu;
}

// ---------- Chamadas à Meta que só este módulo usa ----------

function token(): string {
  const t = Deno.env.get("WHATSAPP_TOKEN")?.trim();
  if (!t) throw new Error("WhatsApp sem configuração: falta WHATSAPP_TOKEN.");
  return t;
}

async function graph(caminho: string, metodo: "GET" | "POST", corpo?: Record<string, unknown>): Promise<Record<string, unknown>> {
  const resposta = await fetch(`https://graph.facebook.com/${VERSAO_API}${caminho}`, {
    method: metodo,
    headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const json = await resposta.json().catch(() => ({}));
  if (!resposta.ok) {
    const erro = (json as { error?: { message?: string; code?: number; error_user_msg?: string } }).error;
    throw new Error(`WhatsApp recusou (HTTP ${resposta.status}${erro?.code ? `, código ${erro.code}` : ""}): ${erro?.error_user_msg ?? erro?.message ?? "sem detalhe"}`);
  }
  return json;
}

// O modelo com imagem ou PDF no cabeçalho precisa de um arquivo de exemplo,
// subido pela "Resumable Upload API" do app da Meta. O ID do app vem do token.
async function idDoApp(): Promise<string> {
  const doAmbiente = Deno.env.get("META_APP_ID")?.trim();
  if (doAmbiente) return doAmbiente;
  const app = await graph("/app", "GET").catch(() => null) as { id?: string } | null;
  if (app?.id) return app.id;
  const depuracao = await graph(`/debug_token?input_token=${encodeURIComponent(token())}`, "GET") as { data?: { app_id?: string } };
  if (!depuracao.data?.app_id) throw new Error("Não foi possível descobrir o ID do app da Meta para subir o anexo de exemplo.");
  return depuracao.data.app_id;
}

async function exemploDeCabecalho(bytes: Uint8Array<ArrayBuffer>, tipo: string, nome: string): Promise<string> {
  const app = await idDoApp();
  const sessao = await graph(
    `/${app}/uploads?file_name=${encodeURIComponent(nome)}&file_length=${bytes.length}&file_type=${encodeURIComponent(tipo)}`,
    "POST",
  ) as { id?: string };
  if (!sessao.id) throw new Error("A Meta não abriu o envio do anexo de exemplo.");
  const resposta = await fetch(`https://graph.facebook.com/${VERSAO_API}/${sessao.id}`, {
    method: "POST",
    headers: { Authorization: `OAuth ${token()}`, file_offset: "0" },
    body: bytes,
  });
  const json = await resposta.json().catch(() => ({})) as { h?: string; error?: { message?: string } };
  if (!resposta.ok || !json.h) throw new Error(`A Meta recusou o anexo de exemplo (HTTP ${resposta.status}): ${json.error?.message ?? "sem detalhe"}`);
  return json.h;
}

// ---------- Comunicado ----------

type Comunicado = {
  id: string; titulo: string; texto: string; situacao: string; modelo: string | null;
  anexo_caminho: string | null; anexo_tipo: "image" | "document" | null; anexo_nome: string | null;
  anexo_midia_id: string | null; anexo_midia_em: string | null; criado_em: string;
};

async function lerComunicado(id: unknown): Promise<Comunicado> {
  if (typeof id !== "string" || !id) throw new Erro(400, "Comunicado não informado.");
  const c = exigir(await banco.from("comunicados").select("*").eq("id", id).maybeSingle(), "ler comunicado") as Comunicado | null;
  if (!c) throw new Erro(404, "Comunicado não encontrado.");
  return c;
}

// Ordem das variáveis no modelo: a da primeira aparição no texto.
function variaveisDoTexto(texto: string): string[] {
  const achadas: string[] = [];
  for (const m of texto.matchAll(/\{(nome_inquilino|endereco_imovel)\}/g)) if (!achadas.includes(m[1])) achadas.push(m[1]);
  return achadas;
}

function corpoDoModelo(texto: string, variaveis: string[]): string {
  return texto.replace(/\{(nome_inquilino|endereco_imovel)\}/g, (_, nome) => `{{${variaveis.indexOf(nome) + 1}}}`);
}

async function baixarAnexo(c: Comunicado): Promise<{ bytes: Uint8Array<ArrayBuffer>; tipo: string }> {
  const { data, error } = await banco.storage.from("comunicados").download(c.anexo_caminho!);
  if (error || !data) throw new Erro(400, "Não encontrei o anexo do comunicado. Envie o arquivo de novo.");
  return { bytes: new Uint8Array(await data.arrayBuffer()), tipo: data.type || (c.anexo_tipo === "image" ? "image/jpeg" : "application/pdf") };
}

async function pedirAprovacao(c: Comunicado) {
  if (!["rascunho", "recusado"].includes(c.situacao)) throw new Erro(400, "Este comunicado já foi para a Meta.");
  const variaveis = variaveisDoTexto(c.texto);
  // Nome único: comunicado_<data>_<pedaço do id>. A Meta não aceita repetir nome.
  const data = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const nome = `comunicado_${data}_${c.id.replace(/-/g, "").slice(0, 8)}${c.situacao === "recusado" ? `_${Date.now().toString(36).slice(-4)}` : ""}`;
  const componentes: Record<string, unknown>[] = [];
  if (c.anexo_caminho && c.anexo_tipo) {
    const anexo = await baixarAnexo(c);
    const exemplo = await exemploDeCabecalho(anexo.bytes, anexo.tipo, c.anexo_nome ?? "anexo");
    componentes.push({ type: "HEADER", format: c.anexo_tipo === "image" ? "IMAGE" : "DOCUMENT", example: { header_handle: [exemplo] } });
  }
  componentes.push({
    type: "BODY",
    text: corpoDoModelo(c.texto, variaveis),
    ...(variaveis.length ? { example: { body_text: [variaveis.map((v) => EXEMPLOS[v])] } } : {}),
  });
  componentes.push({ type: "FOOTER", text: "LFG Imóveis · Administração de locação" });
  try {
    await graph(`/${CONTA_WHATSAPP}/message_templates`, "POST", { name: nome, language: "pt_BR", category: "UTILITY", components: componentes });
  } catch (erro) {
    const mensagem = erro instanceof Error ? erro.message : String(erro);
    await banco.from("comunicados").update({ situacao: "recusado", motivo: mensagem.slice(0, 400), atualizado_em: new Date().toISOString() }).eq("id", c.id);
    throw new Erro(400, mensagem);
  }
  exigir(await banco.from("comunicados").update({ modelo: nome, situacao: "em_aprovacao", motivo: null, atualizado_em: new Date().toISOString() }).eq("id", c.id), "guardar modelo");
  return { modelo: nome, situacao: "em_aprovacao" };
}

const MOTIVOS_DA_META: Record<string, string> = {
  INVALID_FORMAT: "formato inválido",
  ABUSIVE_CONTENT: "conteúdo considerado abusivo",
  INCORRECT_CATEGORY: "a Meta entendeu que não é mensagem de serviço (parece divulgação)",
  PROMOTIONAL: "a Meta entendeu que é divulgação",
  TAG_CONTENT_MISMATCH: "o texto não combina com a categoria",
  SCAM: "suspeita de golpe",
};

async function conferirAprovacao(c: Comunicado) {
  if (!c.modelo) return { situacao: c.situacao };
  const resposta = await graph(`/${CONTA_WHATSAPP}/message_templates?name=${encodeURIComponent(c.modelo)}&fields=name,status,category,rejected_reason`, "GET") as
    { data?: { name: string; status: string; category: string; rejected_reason?: string }[] };
  const modelo = resposta.data?.find((m) => m.name === c.modelo);
  if (!modelo) return { situacao: c.situacao, meta: "não encontrado" };
  if (c.situacao !== "em_aprovacao") return { situacao: c.situacao, meta: modelo.status, categoria: modelo.category };
  let situacao = c.situacao;
  let motivo: string | null = null;
  if (modelo.status === "APPROVED") situacao = "aprovado";
  if (["REJECTED", "DISABLED", "PAUSED"].includes(modelo.status)) {
    situacao = "recusado";
    motivo = `A Meta recusou: ${MOTIVOS_DA_META[modelo.rejected_reason ?? ""] ?? modelo.rejected_reason ?? modelo.status}. Ajuste o texto e peça a aprovação de novo.`;
  }
  // Se a Meta reclassificou como divulgação, avisa: o envio funciona, mas
  // segue as regras (e o preço) de marketing.
  if (situacao === "aprovado" && modelo.category === "MARKETING") {
    motivo = "A Meta aprovou como divulgação (marketing), e não como serviço. O envio funciona, mas custa mais e quem bloqueou divulgação pode não receber.";
  }
  if (situacao !== c.situacao || motivo) {
    await banco.from("comunicados").update({ situacao, motivo, atualizado_em: new Date().toISOString() }).eq("id", c.id);
  }
  return { situacao, meta: modelo.status, categoria: modelo.category, motivo };
}

// Sobe o anexo para a Meta uma vez e reaproveita o ID em todos os envios.
async function midiaDoAnexo(c: Comunicado): Promise<string | null> {
  if (!c.anexo_caminho || !c.anexo_tipo) return null;
  if (c.anexo_midia_id && c.anexo_midia_em && Date.now() - new Date(c.anexo_midia_em).getTime() < VALIDADE_DA_MIDIA_MS) return c.anexo_midia_id;
  const anexo = await baixarAnexo(c);
  const id = await subirMidia(anexo.bytes, anexo.tipo, c.anexo_nome ?? "anexo");
  await banco.from("comunicados").update({ anexo_midia_id: id, anexo_midia_em: new Date().toISOString() }).eq("id", c.id);
  c.anexo_midia_id = id;
  c.anexo_midia_em = new Date().toISOString();
  return id;
}

// A Meta não aceita quebra de linha, tabulação nem mais de 4 espaços seguidos
// dentro de uma variável.
function limparVariavel(valor: string | null | undefined, reserva: string): string {
  const limpo = String(valor ?? "").replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim();
  return (limpo || reserva).slice(0, 200);
}

async function enviarComunicado(c: Comunicado, para: string, dados: { nome_inquilino: string; endereco_imovel: string }): Promise<string | null> {
  const variaveis = variaveisDoTexto(c.texto);
  const midia = await midiaDoAnexo(c);
  const componentes: Record<string, unknown>[] = [];
  if (midia) {
    componentes.push({
      type: "header",
      parameters: [c.anexo_tipo === "image"
        ? { type: "image", image: { id: midia } }
        : { type: "document", document: { id: midia, filename: c.anexo_nome ?? "comunicado.pdf" } }],
    });
  }
  if (variaveis.length) {
    componentes.push({ type: "body", parameters: variaveis.map((v) => ({ type: "text", text: dados[v as typeof VARIAVEIS[number]] })) });
  }
  const numeroId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID")?.trim();
  if (!numeroId) throw new Error("WhatsApp sem configuração: falta WHATSAPP_PHONE_NUMBER_ID.");
  const json = await graph(`/${numeroId}/messages`, "POST", {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: para,
    type: "template",
    template: { name: c.modelo, language: { code: "pt_BR" }, components: componentes },
  });
  return (json.messages as { id: string }[] | undefined)?.[0]?.id ?? null;
}

async function enviarTeste(c: Comunicado, gestor: Gestor) {
  if (!["aprovado", "enviando", "pausado", "concluido"].includes(c.situacao)) {
    throw new Erro(400, "O teste só sai depois que a Meta aprovar o comunicado.");
  }
  if (!gestor.whatsapp) throw new Erro(400, "Seu WhatsApp não está no cadastro (Configurações → Minha conta).");
  // Endereço de verdade de um imóvel administrado, só para mostrar como fica.
  const contrato = (await banco.from("contratos").select("imovel_codigo").eq("situacao", "ativo").not("imovel_codigo", "is", null).limit(1)).data?.[0] as
    { imovel_codigo: string } | undefined;
  const imovel = contrato
    ? (await banco.from("imoveis").select("endereco, numero, complemento, bairro").eq("codigo", contrato.imovel_codigo).maybeSingle()).data as
      { endereco: string | null; numero: string | null; complemento: string | null; bairro: string | null } | null
    : null;
  const endereco = imovel ? [[imovel.endereco, imovel.numero].filter(Boolean).join(", "), imovel.complemento, imovel.bairro].filter(Boolean).join(", ") : "";
  await enviarComunicado(c, gestor.whatsapp, {
    nome_inquilino: limparVariavel(gestor.nome.split(/\s+/)[0], "tudo bem"),
    endereco_imovel: limparVariavel(endereco, EXEMPLOS.endereco_imovel),
  });
  return { enviado_para: gestor.whatsapp.replace(/^(\d{2})(\d{2})\d+(\d{4})$/, "($2) •••••-$3") };
}

async function avisarGestores(titulo: string, texto: string) {
  const gestores = ((await banco.from("corretores").select("id").eq("papel", "gestor").eq("ativo", true)).data ?? []) as { id: string }[];
  await notificar(gestores.map((g) => g.id), { titulo, texto, url: "/#comunicados", tag: "comunicados" }).catch(() => 0);
}

type Destinatario = { id: number; telefone: string; nome_mensagem: string | null; endereco: string | null };

async function enviarLote() {
  const cfg = ((await banco.from("configuracoes").select("valor").eq("chave", "disparos").maybeSingle()).data?.valor ?? {}) as
    { limite_dia?: number; por_minuto?: number };
  const comunicados = exigir(await banco.from("comunicados").select("*").eq("situacao", "enviando").order("iniciado_em"), "ler comunicados") as Comunicado[];
  if (!comunicados.length) return { enviados: 0, motivo: "nenhum comunicado em andamento" };

  const numero = await consultarNumero() as { quality_rating?: string; messaging_limit_tier?: string };
  if (numero.quality_rating === "RED") {
    await banco.from("comunicados").update({ situacao: "pausado", motivo: "A Meta baixou a qualidade do número para vermelha. O envio foi pausado para proteger o número." }).eq("situacao", "enviando");
    await avisarGestores("Comunicado pausado", "A qualidade do número caiu para vermelha. Veja na tela Comunicados.");
    return { enviados: 0, motivo: "qualidade vermelha" };
  }
  // O limite diário é do número: conta o que os Disparos e os comunicados mandaram.
  const limiteDia = Math.min(cfg.limite_dia ?? 200, LIMITE_DO_NIVEL[numero.messaging_limit_tier ?? ""] ?? 250);
  const desde = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const [disparos, deComunicados] = await Promise.all([
    banco.from("campanha_destinatarios").select("id", { count: "exact", head: true }).gte("enviado_em", desde),
    banco.from("comunicado_destinatarios").select("id", { count: "exact", head: true }).gte("enviado_em", desde),
  ]);
  let restante = Math.min(limiteDia - (disparos.count ?? 0) - (deComunicados.count ?? 0), cfg.por_minuto ?? 20);
  if (restante <= 0) return { enviados: 0, motivo: "limite das últimas 24 horas atingido" };

  let enviados = 0;
  for (const c of comunicados) {
    if (restante <= 0) break;
    const fila = exigir(
      await banco.from("comunicado_destinatarios").select("id, telefone, nome_mensagem, endereco").eq("comunicado_id", c.id).eq("status", "na_fila").order("id").limit(restante),
      "ler fila do comunicado",
    ) as Destinatario[];
    for (const d of fila) {
      try {
        const whatsappId = await enviarComunicado(c, d.telefone, {
          nome_inquilino: limparVariavel(d.nome_mensagem, "tudo bem"),
          endereco_imovel: limparVariavel(d.endereco, "seu imóvel"),
        });
        const agora = new Date().toISOString();
        await banco.from("comunicado_destinatarios").update({ status: "enviado", whatsapp_id: whatsappId, enviado_em: agora, atualizado_em: agora }).eq("id", d.id);
        enviados++;
        restante--;
      } catch (erro) {
        const mensagem = erro instanceof Error ? erro.message : String(erro);
        await banco.from("comunicado_destinatarios").update({ status: "falhou", erro: mensagem.slice(0, 300), atualizado_em: new Date().toISOString() }).eq("id", d.id);
        if (/c[oó]digo 13201[56]|c[oó]digo 132001|template.*(paused|disabled|does not exist)/i.test(mensagem)) {
          await banco.from("comunicados").update({ situacao: "pausado", motivo: `A Meta não aceitou a mensagem: ${mensagem.slice(0, 200)}` }).eq("id", c.id);
          await avisarGestores("Comunicado pausado", "A Meta não aceitou o comunicado. Veja o motivo na tela Comunicados.");
          break;
        }
      }
    }
    const { count: naFila } = await banco.from("comunicado_destinatarios").select("id", { count: "exact", head: true }).eq("comunicado_id", c.id).eq("status", "na_fila");
    if (!naFila) {
      await banco.from("comunicados").update({ situacao: "concluido", concluido_em: new Date().toISOString() }).eq("id", c.id).eq("situacao", "enviando");
    }
  }
  return { enviados };
}

// Resposta do gestor a um inquilino. A Meta só aceita texto livre até 24 horas
// depois da última mensagem do inquilino.
async function responder(gestor: Gestor, destinatarioId: unknown, texto: unknown) {
  const conteudo = String(texto ?? "").trim();
  if (!conteudo) throw new Erro(400, "Escreva a resposta.");
  if (conteudo.length > 2000) throw new Erro(400, "A resposta pode ter até 2.000 caracteres.");
  const d = exigir(await banco.from("comunicado_destinatarios").select("id, comunicado_id, telefone").eq("id", Number(destinatarioId)).maybeSingle(), "ler inquilino") as
    { id: number; comunicado_id: string; telefone: string } | null;
  if (!d) throw new Erro(404, "Inquilino não encontrado neste comunicado.");
  const ultima = exigir(
    await banco.from("comunicado_respostas").select("criado_em").eq("destinatario_id", d.id).eq("autor", "inquilino").order("criado_em", { ascending: false }).limit(1).maybeSingle(),
    "ler última resposta",
  ) as { criado_em: string } | null;
  if (!ultima || Date.now() - new Date(ultima.criado_em).getTime() > 24 * 3600 * 1000) {
    throw new Erro(400, "Já passaram 24 horas da última mensagem do inquilino. A Meta só deixa responder com mensagem aprovada.");
  }
  const whatsappId = await enviarTexto(d.telefone, conteudo);
  exigir(await banco.from("comunicado_respostas").insert({
    comunicado_id: d.comunicado_id, destinatario_id: d.id, autor: "equipe", corretor_id: gestor.id, conteudo, whatsapp_id: whatsappId, lida: true,
  }), "guardar resposta");
  return { ok: true };
}

Deno.serve(async (req) => {
  const cabecalhos = cors(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cabecalhos });
  const responderJson = (corpo: unknown, status = 200) =>
    new Response(JSON.stringify(corpo), { status, headers: { ...cabecalhos, "Content-Type": "application/json; charset=utf-8" } });
  if (req.method !== "POST") return responderJson({ erro: "Use POST." }, 405);

  try {
    const dados = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    if (dados.acao === "enviar_lote") {
      if (!(await confereChave("avisos", req.headers.get("x-avisos-chave")))) throw new Erro(401, "Chave inválida.");
      return responderJson(await enviarLote());
    }
    const gestor = await exigirGestor(req);
    switch (dados.acao) {
      case "pedir_aprovacao":
        return responderJson(await pedirAprovacao(await lerComunicado(dados.id)));
      case "conferir_aprovacao":
        return responderJson(await conferirAprovacao(await lerComunicado(dados.id)));
      case "enviar_teste":
        return responderJson(await enviarTeste(await lerComunicado(dados.id), gestor));
      case "responder":
        return responderJson(await responder(gestor, dados.destinatario_id, dados.texto));
      case "situacao_do_numero": {
        const numero = await consultarNumero() as { quality_rating?: string; messaging_limit_tier?: string };
        return responderJson({ qualidade: numero.quality_rating ?? null, limite_do_nivel: LIMITE_DO_NIVEL[numero.messaging_limit_tier ?? ""] ?? null });
      }
      default:
        return responderJson({ erro: "Ação desconhecida." }, 400);
    }
  } catch (erro) {
    if (erro instanceof Erro) return responderJson({ erro: erro.message }, erro.status);
    console.error(erro);
    const mensagem = erro instanceof Error ? erro.message : String(erro);
    return responderJson({ erro: mensagem.startsWith("WhatsApp recusou") || mensagem.startsWith("A Meta") ? mensagem : "Algo deu errado no servidor. Tente de novo." }, 500);
  }
});
