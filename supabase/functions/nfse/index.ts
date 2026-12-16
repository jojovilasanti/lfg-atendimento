// Nota fiscal de serviço (NFS-e) dos repasses pelo Emissor Nacional (Etapa 13d).
// 13d-1: só PRÉVIA. Monta a DPS de cada repasse no serviço da VPS (vps/nfse),
// confere com o esquema oficial e guarda em notas_fiscais. Nada vai ao governo.
//
// POST /functions/v1/nfse   Authorization: Bearer <sessão de quem está logado>
//   { "acao": "previa", "repasse_ids": ["..."] }
//   -> { "notas": [{ "repasse_id", "valido", "erros", "avisos" }] }   só gestor e administrativo
//
// Segredo: o token do serviço fica no Vault ("nfse_token"), lido por segredo_nfse().
import { banco, exigir } from "../_shared/banco.ts";

const SERVICO = "https://srv2083149.hstgr.cloud/nfse/dps";
const ORIGENS_DO_PAINEL = ["https://lfg.jojodigitals.com", "http://localhost:5173"];
const LIMITE_REPASSES = 300;

class ErroNota extends Error {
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

// Quem está logado (mesma conferência da função documentos). Só a gestão.
async function quemChama(req: Request): Promise<{ id: string; papel: string }> {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw new ErroNota(401, "Entre no painel de novo.");
  let usuarioId: string | null = null;
  try {
    const { data, error } = await banco.auth.getClaims(token);
    if (!error && typeof data?.claims?.sub === "string") usuarioId = data.claims.sub;
  } catch {
    // segue para a consulta ao login
  }
  if (!usuarioId) {
    const { data, error } = await banco.auth.getUser(token);
    if (error || !data.user) throw new ErroNota(401, "Sua sessão expirou. Entre no painel de novo.");
    usuarioId = data.user.id;
  }
  const { data } = await banco.from("corretores").select("id, papel, ativo").eq("usuario_id", usuarioId).maybeSingle();
  if (!data?.ativo) throw new ErroNota(403, "Seu acesso não está ativo.");
  if (data.papel !== "gestor" && data.papel !== "administrativo") throw new ErroNota(403, "Só a gestão mexe com nota fiscal.");
  return { id: data.id, papel: data.papel };
}

type Resultado = { xml: string | null; id: string | null; valido: boolean; erros: string[]; avisos: string[] };

async function montarDps(token: string, dados: unknown): Promise<Resultado> {
  const resposta = await fetch(SERVICO, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ dados }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!resposta.ok) {
    console.error("Serviço de NFS-e", resposta.status);
    throw new ErroNota(502, "O serviço de nota fiscal não respondeu. Tente de novo em instantes.");
  }
  return await resposta.json() as Resultado;
}

// CEP do imóvel é obrigatório na nota. Os imóveis administrados costumam vir do
// Univen sem CEP: procura pelo endereço (ViaCEP), com a mesma regra da função
// "feeds" (só quando há um CEP sem dúvida para a rua no bairro), e guarda em
// imoveis_ajustes_portal, onde os portais também leem.
const digitos = (t: unknown) => String(t ?? "").replace(/\D/g, "");
const semAcento = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
async function completarCepDoImovel(contratoId: string): Promise<boolean> {
  const { data: c } = await banco.from("contratos").select("imovel_codigo").eq("id", contratoId).maybeSingle();
  if (!c?.imovel_codigo) return false;
  const { data: i } = await banco.from("imoveis").select("codigo, endereco, bairro, cidade, uf").eq("codigo", c.imovel_codigo).maybeSingle();
  if (!i) return false;
  const rua = (i.endereco ?? "").replace(/,.*$/, "").replace(/\s+/g, " ").trim();
  if (rua.length < 3 || !i.cidade || !i.uf) return false;
  const { data: ajuste } = await banco.from("imoveis_ajustes_portal").select("cep, titulo, cep_tentado_em").eq("imovel_codigo", i.codigo).maybeSingle();
  if (ajuste?.cep_tentado_em && Date.now() - new Date(ajuste.cep_tentado_em).getTime() < 7 * 86400000) return false;
  let cep: string | null = null;
  try {
    const url = `https://viacep.com.br/ws/${encodeURIComponent(i.uf)}/${encodeURIComponent(i.cidade)}/${encodeURIComponent(rua)}/json/`;
    const resposta = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const lista = resposta.ok ? (await resposta.json().catch(() => [])) as { cep?: string; bairro?: string }[] : [];
    const validos = Array.isArray(lista) ? lista.filter((l) => Number(digitos(l.cep).slice(5)) < 900) : [];
    const bairro = semAcento(i.bairro ?? "");
    const doBairro = validos.filter((l) => bairro && semAcento(l.bairro ?? "") === bairro);
    const candidatos = new Set((doBairro.length ? doBairro : validos).map((l) => digitos(l.cep)).filter((x) => x.length === 8));
    if (candidatos.size === 1) {
      const achado = [...candidatos][0];
      cep = `${achado.slice(0, 5)}-${achado.slice(5)}`;
    }
  } catch (erro) {
    console.warn("CEP não consultado", erro instanceof Error ? erro.message : erro);
  }
  const { error } = await banco.from("imoveis_ajustes_portal").upsert(
    { imovel_codigo: i.codigo, cep: cep ?? ajuste?.cep ?? null, cep_automatico: !!cep, cep_tentado_em: new Date().toISOString() },
    { onConflict: "imovel_codigo" },
  );
  if (error) console.warn("Ajuste de CEP não gravado", error.message);
  return !!cep;
}

async function previa(quem: { id: string }, corpo: Record<string, unknown>) {
  const ids = Array.isArray(corpo.repasse_ids) ? corpo.repasse_ids.filter((x): x is string => typeof x === "string" && /^[0-9a-f-]{36}$/.test(x)) : [];
  if (!ids.length) throw new ErroNota(400, "Escolha ao menos um repasse.");
  if (ids.length > LIMITE_REPASSES) throw new ErroNota(400, `No máximo ${LIMITE_REPASSES} repasses por vez.`);
  const token = exigir(await banco.rpc("segredo_nfse"), "ler token do serviço de NFS-e") as string;
  const notas = [];
  for (const id of ids) {
    try {
      let dados = exigir(await banco.rpc("dados_nfse_do_repasse", { p_id: id }), "dados da nota") as Record<string, unknown>;
      const imovel = dados.imovel as Record<string, unknown> | undefined;
      if (digitos(imovel?.cep).length !== 8 && await completarCepDoImovel(String(dados.contrato_id))) {
        dados = exigir(await banco.rpc("dados_nfse_do_repasse", { p_id: id }), "dados da nota") as Record<string, unknown>;
      }
      const resultado = await montarDps(token, dados);
      exigir(await banco.rpc("registrar_previa_nfse", { p_dados: dados, p_resultado: resultado, p_corretor_id: quem.id }), "guardar prévia");
      notas.push({ repasse_id: id, valido: resultado.valido, erros: resultado.erros, avisos: resultado.avisos });
    } catch (erro) {
      if (erro instanceof ErroNota && erro.status === 502) throw erro;
      notas.push({ repasse_id: id, valido: false, erros: [erro instanceof Error ? erro.message : "erro"], avisos: [] });
    }
  }
  return { notas };
}

Deno.serve(async (req) => {
  const cabecalhos = cors(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cabecalhos });
  const responder = (corpo: unknown, status = 200) =>
    new Response(JSON.stringify(corpo), { status, headers: { ...cabecalhos, "Content-Type": "application/json; charset=utf-8" } });
  if (req.method !== "POST") return responder({ erro: "Use POST." }, 405);
  try {
    const corpo = await req.json().catch(() => ({})) as Record<string, unknown>;
    const quem = await quemChama(req);
    if (corpo.acao === "previa") return responder(await previa(quem, corpo));
    return responder({ erro: "Ação desconhecida." }, 400);
  } catch (erro) {
    if (erro instanceof ErroNota) return responder({ erro: erro.message }, erro.status);
    console.error("nfse", erro instanceof Error ? erro.message : erro);
    return responder({ erro: "Algo deu errado no servidor. Tente de novo." }, 500);
  }
});
