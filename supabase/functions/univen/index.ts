// Estoque pela API do Univen 2.0 (que roda na Tokko Broker).
//
// A lista XML da Union só é refeita uma vez por dia. A API mostra o imóvel na
// hora. Esta função lê a API e entrega ao banco (public.aplicar_univen_api) só
// os imóveis criados ou alterados DEPOIS da última lista da Union, e os que
// saíram do Univen. A lista da Union continua valendo para o resto e decide,
// na versão seguinte, se um imóvel novo fica no site.
//
// POST /functions/v1/univen   cabeçalho x-avisos-chave (o mesmo das outras funções internas)
//   { "acao": "sincronizar" }   roda pelo cron a cada 5 minutos (só se univen_api.ativo)
//   { "acao": "simular" }       monta o pacote sem gravar nada (para conferir)
//   { "acao": "previa" }        compara a API com o banco, campo por campo
//   { "acao": "conferir", "codigo": "14953416" }
//
// Cada imóvel da API traz dados do proprietário e da equipe (internal_data,
// producer, lead_receiver_user, branch). Nada disso é lido, gravado ou devolvido.
import { banco, exigir } from "../_shared/banco.ts";
import { confereChave, json } from "../_shared/acesso.ts";

const API = "https://www.tokkobroker.com/api/v1";
const CHAVE = (Deno.env.get("UNIVEN_API_TOKEN") ?? "").trim();
const POR_PAGINA = 100;

type Dados = Record<string, unknown>;

// A API só aceita a chave no endereço. Por isso: só HTTPS, sem seguir
// redirecionamento e sem repassar a mensagem original do erro, que traria a chave.
async function consultar(caminho: string, extras: Record<string, string> = {}): Promise<{ status: number; dados: Dados | null }> {
  const endereco = new URL(`${API}/${caminho}`);
  endereco.search = new URLSearchParams({ format: "json", lang: "pt_br", ...extras, key: CHAVE }).toString();
  try {
    const resposta = await fetch(endereco, { redirect: "manual", signal: AbortSignal.timeout(30_000) });
    if (!resposta.ok) {
      await resposta.body?.cancel();
      return { status: resposta.status, dados: null };
    }
    return { status: resposta.status, dados: await resposta.json().catch(() => null) as Dados | null };
  } catch {
    return { status: 0, dados: null };
  }
}

// Todos os imóveis, página por página. Devolve null se alguma página falhar.
async function todos(lang = "pt_br"): Promise<Dados[] | null> {
  const lista: Dados[] = [];
  for (let offset = 0; offset < 5000; offset += POR_PAGINA) {
    const pagina = await consultar("property/", { limit: String(POR_PAGINA), offset: String(offset), lang });
    if (pagina.status !== 200 || !pagina.dados) return null;
    const objetos = (pagina.dados.objects ?? []) as Dados[];
    lista.push(...objetos);
    const total = Number((pagina.dados.meta as Dados | undefined)?.total_count ?? 0);
    if (!objetos.length || lista.length >= total) break;
  }
  return lista;
}

// Só os nomes e os tipos dos campos, sem valores (pode haver dados do proprietário).
function campos(valor: unknown, nivel = 0): unknown {
  if (Array.isArray(valor)) return valor.length ? [campos(valor[0], nivel)] : [];
  if (valor && typeof valor === "object") {
    if (nivel >= 3) return "objeto";
    return Object.fromEntries(Object.entries(valor as Dados).map(([nome, v]) => [nome, campos(v, nivel + 1)]));
  }
  return valor === null ? "vazio" : typeof valor;
}

async function conferir(codigo: string | undefined) {
  if (!CHAVE) return { erro: "Falta o segredo UNIVEN_API_TOKEN." };
  const lista = await consultar("property/", { limit: "1" });
  if (lista.status !== 200) return { status: lista.status };
  const meta = (lista.dados?.meta ?? {}) as Dados;
  const primeiro = ((lista.dados?.objects ?? []) as Dados[])[0];
  const um = codigo && /^\d+$/.test(codigo) ? await consultar(`property/${codigo}/`) : null;
  return {
    status: lista.status,
    total: meta.total_count ?? null,
    limite: meta.limit ?? null,
    campos: campos(primeiro),
    imovel: um && {
      status: um.status,
      codigo: um.dados?.id ?? null,
      referencia: um.dados?.reference_code ?? null,
      situacao: um.dados?.status ?? null,
      fotos: Array.isArray(um.dados?.photos) ? um.dados.photos.length : null,
    },
  };
}

// ---------- Leitura de um imóvel da API (só campos públicos do anúncio) ----------

const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const numero = (v: unknown) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
};
const inteiro = (v: unknown) => { const n = numero(v); return n === null ? null : Math.round(n); };
const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
const slug = (s: string) => semAcento(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const curto = (v: unknown) => (v === null || v === undefined ? null : String(v).slice(0, 70));

const SIGLAS: Record<string, string> = {
  "Acre": "AC", "Alagoas": "AL", "Amapá": "AP", "Amazonas": "AM", "Bahia": "BA", "Ceará": "CE", "Distrito Federal": "DF",
  "Espírito Santo": "ES", "Goiás": "GO", "Maranhão": "MA", "Mato Grosso": "MT", "Mato Grosso do Sul": "MS", "Minas Gerais": "MG",
  "Pará": "PA", "Paraíba": "PB", "Paraná": "PR", "Pernambuco": "PE", "Piauí": "PI", "Rio de Janeiro": "RJ",
  "Rio Grande do Norte": "RN", "Rio Grande do Sul": "RS", "Rondônia": "RO", "Roraima": "RR", "Santa Catarina": "SC",
  "São Paulo": "SP", "Sergipe": "SE", "Tocantins": "TO",
};

type Operacao = { operation_id?: number; operation_type?: string; prices?: { price?: number; currency?: string; is_promotional?: boolean }[] };

function preco(i: Dados, id: number) {
  const op = ((i.operations ?? []) as Operacao[]).find((o) => o.operation_id === id);
  const p = op?.prices?.find((x) => !x.is_promotional) ?? op?.prices?.[0];
  return { tem: !!op, valor: numero(p?.price) };
}

// "Brasil | Mato Grosso do Sul | Campo Grande | Jardim Tijuca": cidade e bairro.
// No interior vem só "Brasil | Mato Grosso do Sul | Terenos": sem bairro.
function local(i: Dados) {
  const l = (i.location ?? {}) as Dados;
  const partes = String(l.full_location ?? "").split("|").map((p) => p.trim()).filter(Boolean);
  return {
    estado: partes[1] ?? null,
    cidade: partes[2] ?? null,
    bairro: partes.length >= 4 ? partes[partes.length - 1] : null,
  };
}

function fotos(i: Dados, campo: "image" | "original" = "image") {
  const lista = [...((i.photos ?? []) as Dados[])];
  lista.sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0));
  const urls = lista.map((f) => texto(f[campo])).filter((u): u is string => !!u && u.startsWith("https://"));
  const capa = lista.find((f) => f.is_front_cover);
  return { urls, principal: (capa && texto(capa[campo])) || urls[0] || null };
}

// "deleted_at" da API é, na prática, a data da última alteração (em UTC, sem fuso).
function modificado(i: Dados): string | null {
  const s = texto(i.deleted_at) ?? texto(i.created_at);
  if (!s) return null;
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

// Como a lista da Union preenche as áreas (conferido na prévia com 244 imóveis):
// construída = total_surface; útil = livable_area ou, sem ela, total_surface.
const positivo = (v: unknown) => { const n = numero(v); return n && n > 0 ? n : 0; };

// ---------- Pacote para o banco ----------

type Item = Record<string, unknown> & { codigo: string; modificado: string | null };

const CATEGORIAS = new Set(["NORMAL", "TERREO(A)", "SOBRADO", "KITNET", "DUPLEX"]);
const FINALIDADES = new Set(["RESIDENCIAL", "COMERCIAL", "RURAL"]);

async function montar(api: Dados[], xmlModificado: string | null) {
  const existentes = exigir(
    await banco.from("imoveis").select("codigo, tipo, link_site, ativo").eq("origem", "univen"),
    "ler imóveis",
  ) as { codigo: string; tipo: string | null; link_site: string | null; ativo: boolean }[];
  const porCodigo = new Map(existentes.map((e) => [e.codigo, e]));
  const dominio = (() => {
    for (const e of existentes) { try { if (e.link_site) return new URL(e.link_site).origin; } catch { /* segue */ } }
    return "https://www.lfgimoveis.com.br";
  })();

  // Como a lista da Union chama cada tipo da API: o do imóvel mais novo do mesmo tipo.
  const tipoDaUnion = new Map<string, { tipo: string; codigo: number }>();
  for (const i of api) {
    const e = porCodigo.get(String(i.id));
    const t = String((i.type as Dados | undefined)?.id ?? "");
    if (!e?.tipo || !t) continue;
    const atual = tipoDaUnion.get(t);
    if (!atual || Number(i.id) > atual.codigo) tipoDaUnion.set(t, { tipo: e.tipo, codigo: Number(i.id) });
  }

  const itens: Item[] = [];
  for (const i of api) {
    const codigo = String(i.id ?? "");
    if (!/^\d+$/.test(codigo)) continue;
    const venda = preco(i, 1), aluguel = preco(i, 2);
    const l = local(i);
    const f = fotos(i);
    const etiquetas = ((i.custom_tags ?? []) as Dados[]).map((t) => String(t.name ?? "").trim().toUpperCase());
    const tipoApi = (i.type ?? {}) as Dados;
    itens.push({
      codigo,
      modificado: modificado(i),
      referencia: texto(i.reference_code),
      tipo_id: tipoApi.id ?? null,
      tipo: tipoDaUnion.get(String(tipoApi.id ?? ""))?.tipo ?? null, // sem par: completa abaixo, em inglês
      categoria: etiquetas.find((e) => CATEGORIAS.has(e)) ?? null,
      finalidade: etiquetas.find((e) => FINALIDADES.has(e)) ?? null,
      venda: venda.tem,
      locacao: aluguel.tem,
      valor_venda: venda.valor ?? 0,
      valor_locacao: aluguel.valor ?? 0,
      valor_condominio: numero(i.expenses) ?? 0,
      valor_iptu: numero(i.iptu) ?? 0,
      dormitorios: inteiro(i.suite_amount) ?? 0,
      suites: inteiro(i.total_suites) ?? 0,
      banheiros: inteiro(i.bathroom_amount) ?? 0,
      vagas: inteiro(i.parking_lot_amount) ?? 0,
      area_construida: positivo(i.total_surface),
      area_terreno: numero(i.surface) ?? 0,
      area_util: positivo(i.livable_area) || positivo(i.total_surface),
      bairro: l.bairro,
      cidade: l.cidade,
      uf: (l.estado && SIGLAS[l.estado]) ?? null,
      cep: texto(String(i.zip_code ?? "").replace(/\D/g, "")),
      latitude: numero(i.geo_lat),
      longitude: numero(i.geo_long),
      titulo: texto(i.publication_title),
      descricao: texto(i.description),
      foto_principal: f.principal,
      fotos: f.urls,
      link_site: null as string | null,
    });
  }

  // Imóvel que ainda não está no site: tipo e link no padrão da Union, que usa
  // o nome do tipo em inglês ("warehouse", "two-story-house"). Uma consulta por imóvel novo.
  for (const item of itens) {
    const e = porCodigo.get(item.codigo);
    if (e?.link_site) item.link_site = e.link_site;
    if (e?.ativo || !xmlModificado || !item.modificado || item.modificado <= xmlModificado) continue;
    let ingles: string | null = null;
    if (!item.tipo || !item.link_site) {
      const em = await consultar(`property/${item.codigo}/`, { lang: "en_us" });
      ingles = texto((em.dados?.type as Dados | undefined)?.name);
    }
    if (!item.tipo && ingles) item.tipo = semAcento(ingles).toUpperCase();
    if (!item.link_site && ingles && item.cidade) {
      const trecho = (s: string) => s.trim().replace(/\//g, " ").replace(/\s+/g, "-");
      const partes = [item.venda ? "comprar" : "alugar", String(item.uf ?? "MS"), trecho(String(item.cidade)),
        item.bairro ? trecho(String(item.bairro)) : null, slug(ingles), item.codigo].filter(Boolean);
      item.link_site = `${dominio}/${partes.join("/")}`;
    }
  }
  return itens;
}

// Data da lista da Union guardada pelo banco, no mesmo formato de "modificado".
function iso(v: unknown): string | null {
  const d = new Date(String(v ?? ""));
  return texto(v) && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
}

async function config(chave: string): Promise<Dados> {
  const linha = exigir(await banco.from("configuracoes").select("valor").eq("chave", chave).maybeSingle(), `ler ${chave}`) as { valor: Dados } | null;
  return linha?.valor ?? {};
}

// Resumo do que o pacote faria, sem dados de pessoas nem textos longos.
function resumo(itens: Item[], xmlModificado: string | null, ativos: Set<string>) {
  const depois = itens.filter((i) => xmlModificado && i.modificado && i.modificado > xmlModificado);
  const naApi = new Set(itens.map((i) => i.codigo));
  return {
    na_api: itens.length,
    lista_da_union: xmlModificado,
    alterados_depois_da_lista: depois.length,
    novos_no_site: depois.filter((i) => !ativos.has(i.codigo)).map((i) => ({
      codigo: i.codigo, referencia: i.referencia, tipo: i.tipo, bairro: i.bairro, cidade: i.cidade, uf: i.uf,
      venda: i.venda, locacao: i.locacao, valor_venda: i.valor_venda, valor_locacao: i.valor_locacao,
      dormitorios: i.dormitorios, banheiros: i.banheiros, vagas: i.vagas, area_util: i.area_util, area_terreno: i.area_terreno,
      fotos: (i.fotos as string[]).length, titulo: curto(i.titulo), link_site: i.link_site, modificado: i.modificado,
    })),
    atualizados: depois.filter((i) => ativos.has(i.codigo)).map((i) => ({ codigo: i.codigo, modificado: i.modificado })),
    sairiam_do_site: [...ativos].filter((c) => !naApi.has(c)),
  };
}

// "lista" permite simular antes de o banco guardar a data da lista da Union.
async function simular(lista?: string) {
  if (!CHAVE) return { erro: "Falta o segredo UNIVEN_API_TOKEN." };
  const api = await todos();
  if (!api) return { erro: "A API não respondeu todas as páginas." };
  const xmlModificado = iso(lista) ?? iso((await config("univen_xml")).modificado);
  const itens = await montar(api, xmlModificado);
  const ativos = exigir(await banco.from("imoveis").select("codigo").eq("origem", "univen").eq("ativo", true), "ler ativos") as { codigo: string }[];
  return { resumo: resumo(itens, xmlModificado, new Set(ativos.map((a) => a.codigo))), pacote: { completa: true, imoveis: itens } };
}

async function sincronizar() {
  const liga = await config("univen_api");
  if (liga.ativo !== true) return { ok: true, desligada: true };
  if (!CHAVE) return { erro: "Falta o segredo UNIVEN_API_TOKEN." };
  const api = await todos();
  if (!api) {
    exigir(await banco.rpc("aplicar_univen_api", { p: { completa: false, erro: "A API não respondeu todas as páginas.", imoveis: [] } }), "registrar falha");
    return { erro: "A API não respondeu todas as páginas." };
  }
  const itens = await montar(api, iso((await config("univen_xml")).modificado));
  const feito = exigir(await banco.rpc("aplicar_univen_api", { p: { completa: true, imoveis: itens } }), "aplicar no banco");
  return { ok: true, feito };
}

// ---------- Prévia: API × banco, sem gravar nada ----------

const igualNum = (a: unknown, b: unknown) => (numero(a) ?? 0) === (numero(b) ?? 0);
const igualTexto = (a: unknown, b: unknown) =>
  (texto(a) ?? "").replace(/\s+/g, " ").trim() === (texto(b) ?? "").replace(/\s+/g, " ").trim();

async function previa() {
  if (!CHAVE) return { erro: "Falta o segredo UNIVEN_API_TOKEN." };
  const api = await todos();
  if (!api) return { erro: "A API não respondeu todas as páginas." };
  const itens = new Map((await montar(api, null)).map((i) => [i.codigo, i]));
  const colunas = "codigo, referencia, tipo, categoria, finalidade, venda, locacao, valor_venda, valor_locacao, valor_condominio, " +
    "valor_iptu, dormitorios, suites, banheiros, vagas, area_construida, area_terreno, area_util, bairro, cidade, uf, cep, " +
    "latitude, longitude, titulo, descricao, link_site, foto_principal, fotos, ativo";
  const doBanco = exigir(await banco.from("imoveis").select(colunas).eq("origem", "univen").eq("ativo", true), "ler imóveis") as Dados[];
  const numericos = ["valor_venda", "valor_locacao", "valor_condominio", "valor_iptu", "dormitorios", "suites", "banheiros", "vagas",
    "area_construida", "area_terreno", "area_util", "latitude", "longitude"];
  const textos = ["referencia", "tipo", "categoria", "finalidade", "bairro", "cidade", "uf", "cep", "titulo", "descricao", "link_site", "foto_principal"];
  const mostrar = new Set(["tipo", "categoria", "finalidade", "bairro", "cidade", "uf", "area_construida", "area_util", "valor_iptu", "link_site"]);
  const campos: Record<string, { diferentes: number; exemplos: unknown[] }> = {};
  for (const b of doBanco) {
    const i = itens.get(String(b.codigo));
    if (!i) continue;
    const comparar = (nome: string, igual: boolean) => {
      campos[nome] ??= { diferentes: 0, exemplos: [] };
      if (igual) return;
      campos[nome].diferentes++;
      if (campos[nome].exemplos.length < 3) {
        campos[nome].exemplos.push(mostrar.has(nome) ? { codigo: b.codigo, api: curto(i[nome]), banco: curto(b[nome]) } : { codigo: b.codigo });
      }
    };
    for (const n of numericos) comparar(n, igualNum(i[n], b[n]));
    for (const n of textos) comparar(n, igualTexto(i[n], b[n]));
    comparar("venda", i.venda === !!b.venda);
    comparar("locacao", i.locacao === !!b.locacao);
    comparar("fotos", JSON.stringify(i.fotos) === JSON.stringify(b.fotos ?? []));
  }
  return { comparados: doBanco.filter((b) => itens.has(String(b.codigo))).length, campos };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ erro: "Use POST." }, 405);
  if (!(await confereChave("avisos", req.headers.get("x-avisos-chave")))) return json({ erro: "Chave inválida." }, 401);
  const { acao, codigo, lista } = await req.json().catch(() => ({})) as { acao?: string; codigo?: string; lista?: string };
  try {
    if (acao === "sincronizar") return json(await sincronizar());
    if (acao === "simular") return json(await simular(lista));
    if (acao === "previa") return json(await previa());
    if (acao === "conferir") return json(await conferir(codigo));
    return json({ erro: "Ação desconhecida." }, 400);
  } catch (erro) {
    // Mensagens do banco não trazem a chave da API (ela só vai no endereço da API).
    return json({ erro: String((erro as Error)?.message ?? erro).slice(0, 300) }, 500);
  }
});
