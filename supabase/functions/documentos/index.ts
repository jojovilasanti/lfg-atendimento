// PDFs gerados pelo sistema (Etapa 5c da Locação): o painel manda a página
// pronta (laudo de vistoria, depois contrato, recibo...), o gerador da VPS
// (vps/pdf) devolve o PDF e ele fica guardado na ficha do contrato, como
// documento "gerado pelo sistema" (não pode ser apagado pela tela).
//
// POST /functions/v1/documentos   Authorization: Bearer <sessão de quem está logado>
//   { "acao": "gerar_pdf", "contrato_id", "tipo", "nome", "descricao"?, "html" }
//   -> { "documento": {...} }   só gestor e administrativo
//   { "acao": "boleto", "cobranca_id" } -> { "pdf_base64": "...", "nome": "boleto-123.pdf" }
//     boleto para baixar e mandar ao locatário. O servidor monta a página a
//     partir da cobrança (boleto_da_cobranca, chamada com a sessão de quem
//     pede): o painel não manda HTML (auditoria de 01/12/2026, 4b).
//
// Segredo: o token do gerador fica no Vault ("pdf_token"), lido por segredo_pdf().
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { banco, exigir } from "../_shared/banco.ts";
import { boletoHtml } from "./boleto.ts";

const GERADOR = "https://srv2083149.hstgr.cloud/pdf";
const LOGO_PADRAO = "https://lfg.jojodigitals.com/logo-lfg.png";
const ORIGENS_DO_PAINEL = ["https://lfg.jojodigitals.com", "http://localhost:5173"];
const TIPOS = new Set(["contrato", "aditivo", "laudo", "documento_pessoal", "comprovante", "garantia", "outro"]);
const LIMITE_HTML = 4 * 1024 * 1024;

class ErroDocumento extends Error {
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

// Quem está logado (mesma conferência da função painel). Só a gestão.
async function quemChama(req: Request): Promise<{ id: string; papel: string; token: string }> {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw new ErroDocumento(401, "Entre no painel de novo.");
  let usuarioId: string | null = null;
  try {
    const { data, error } = await banco.auth.getClaims(token);
    if (!error && typeof data?.claims?.sub === "string") usuarioId = data.claims.sub;
  } catch {
    // segue para a consulta ao login
  }
  if (!usuarioId) {
    const { data, error } = await banco.auth.getUser(token);
    if (error || !data.user) throw new ErroDocumento(401, "Sua sessão expirou. Entre no painel de novo.");
    usuarioId = data.user.id;
  }
  const { data } = await banco.from("corretores").select("id, papel, ativo").eq("usuario_id", usuarioId).maybeSingle();
  if (!data?.ativo) throw new ErroDocumento(403, "Seu acesso não está ativo.");
  if (data.papel !== "gestor" && data.papel !== "administrativo") throw new ErroDocumento(403, "Só a gestão gera documentos da Locação.");
  return { id: data.id, papel: data.papel, token };
}

// Cliente com a sessão de quem chamou: as regras do banco valem para ele.
function bancoDaPessoa(token: string) {
  const novas = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  const chave = novas ? JSON.parse(novas).default : Deno.env.get("SUPABASE_ANON_KEY")!;
  return createClient(Deno.env.get("SUPABASE_URL")!, chave, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}

// Logo da empresa embutida no PDF. Só do Storage deste projeto ou do painel:
// nunca de um endereço qualquer gravado na configuração.
async function logoEmbutida(cadastrada: string): Promise<string | null> {
  const storage = `${Deno.env.get("SUPABASE_URL")}/storage/v1/object/public/`;
  const url = cadastrada.startsWith(storage) && !cadastrada.includes("..") ? cadastrada : LOGO_PADRAO;
  try {
    const resposta = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    const tipo = (resposta.headers.get("content-type") ?? "").split(";")[0].trim();
    if (!resposta.ok || !["image/png", "image/jpeg", "image/webp"].includes(tipo)) return null;
    const bytes = new Uint8Array(await resposta.arrayBuffer());
    if (bytes.length > 1024 * 1024) return null;
    return `data:${tipo};base64,${paraBase64(bytes)}`;
  } catch {
    return null;
  }
}

async function gerarBoleto(quem: { token: string }, dados: Record<string, unknown>) {
  const cobrancaId = typeof dados.cobranca_id === "string" ? dados.cobranca_id : "";
  if (!/^[0-9a-f-]{36}$/.test(cobrancaId)) throw new ErroDocumento(400, "Cobrança inválida.");
  const { data: b, error } = await bancoDaPessoa(quem.token).rpc("boleto_da_cobranca", { p_id: cobrancaId });
  if (error) throw new ErroDocumento(400, error.message);
  const { data: config } = await banco.from("configuracoes").select("valor").eq("chave", "empresa").maybeSingle();
  const empresa = { nome: typeof config?.valor?.nome === "string" ? config.valor.nome : "LFG Imóveis" };
  const logo = await logoEmbutida(typeof config?.valor?.logo_url === "string" ? config.valor.logo_url : "");
  const html = boletoHtml(b, { logo, empresa });
  const pdf = await paginaParaPdf(html);
  return { pdf_base64: paraBase64(pdf), nome: `boleto-${b.numero_documento}${b.simulacao ? "-simulacao" : ""}.pdf` };
}

// Nome do arquivo no bucket: só letras simples, números e hífen.
const nomeSeguro = (nome: string) =>
  nome.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9.]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").toLowerCase().slice(-80) || "documento";

// Manda a página ao gerador da VPS e devolve o PDF.
async function paginaParaPdf(html: string): Promise<Uint8Array> {
  if (!html.trim() || html.length > LIMITE_HTML) throw new ErroDocumento(413, "Documento vazio ou grande demais.");
  const token = exigir(await banco.rpc("segredo_pdf"), "ler token do gerador") as string;
  const resposta = await fetch(GERADOR, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ html }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!resposta.ok) {
    const corpo = await resposta.json().catch(() => ({})) as { erro?: string };
    console.error("Gerador de PDF", resposta.status, corpo.erro);
    throw new ErroDocumento(502, "O gerador de PDF não respondeu. Tente de novo em instantes.");
  }
  return new Uint8Array(await resposta.arrayBuffer());
}

function paraBase64(bytes: Uint8Array): string {
  let texto = "";
  for (let i = 0; i < bytes.length; i += 0x8000) texto += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(texto);
}

async function gerarPdf(quem: { id: string }, dados: Record<string, unknown>) {
  const contratoId = typeof dados.contrato_id === "string" ? dados.contrato_id : "";
  const tipo = typeof dados.tipo === "string" && TIPOS.has(dados.tipo) ? dados.tipo : "outro";
  const nome = typeof dados.nome === "string" ? dados.nome.trim().slice(0, 180) : "";
  const descricao = typeof dados.descricao === "string" ? dados.descricao.slice(0, 500) : null;
  const html = typeof dados.html === "string" ? dados.html : "";
  if (!/^[0-9a-f-]{36}$/.test(contratoId)) throw new ErroDocumento(400, "Contrato inválido.");
  if (nome.length < 2) throw new ErroDocumento(400, "Informe o nome do documento.");
  const contrato = exigir(await banco.from("contratos").select("id").eq("id", contratoId).maybeSingle(), "ler contrato");
  if (!contrato) throw new ErroDocumento(404, "Contrato não encontrado.");
  const pdf = await paginaParaPdf(html);

  const arquivo = nome.toLowerCase().endsWith(".pdf") ? nome : `${nome}.pdf`;
  const caminho = `${contratoId}/${Date.now()}-${nomeSeguro(arquivo)}`;
  exigir(await banco.storage.from("contratos").upload(caminho, pdf, { contentType: "application/pdf" }), "guardar PDF");
  try {
    const documento = exigir(await banco.rpc("registrar_documento_gerado", {
      p_contrato_id: contratoId, p_tipo: tipo, p_nome: arquivo, p_descricao: descricao,
      p_caminho: caminho, p_tamanho: pdf.length, p_corretor_id: quem.id,
    }), "registrar documento");
    return { documento };
  } catch (erro) {
    // Sem o registro o PDF ficaria solto no bucket: desfaz.
    await banco.storage.from("contratos").remove([caminho]);
    throw erro;
  }
}

Deno.serve(async (req) => {
  const cabecalhos = cors(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cabecalhos });
  const responder = (corpo: unknown, status = 200) =>
    new Response(JSON.stringify(corpo), { status, headers: { ...cabecalhos, "Content-Type": "application/json; charset=utf-8" } });
  if (req.method !== "POST") return responder({ erro: "Use POST." }, 405);
  try {
    const dados = await req.json().catch(() => ({})) as Record<string, unknown>;
    const quem = await quemChama(req);
    if (dados.acao === "gerar_pdf") return responder(await gerarPdf(quem, dados));
    if (dados.acao === "boleto") return responder(await gerarBoleto(quem, dados));
    return responder({ erro: "Ação desconhecida." }, 400);
  } catch (erro) {
    if (erro instanceof ErroDocumento) return responder({ erro: erro.message }, erro.status);
    console.error("documentos", erro instanceof Error ? erro.message : erro);
    return responder({ erro: "Algo deu errado no servidor. Tente de novo." }, 500);
  }
});
