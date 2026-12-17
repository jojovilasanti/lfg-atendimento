// API oficial do Instagram (Graph API, "Instagram API com login do Facebook").
// O token é de um usuário do sistema do Portfólio Empresarial da LFG e fica só
// no segredo INSTAGRAM_TOKEN das funções: nunca no código, no banco ou no painel.
// Nada aqui faz scraping: só endereços documentados da Meta.

const VERSAO_API = Deno.env.get("INSTAGRAM_API_VERSION")?.trim() || "v27.0";
const BASE = `https://graph.facebook.com/${VERSAO_API}`;

// Permissões que o token precisa ter para as três frentes (análise, publicação
// e atendimento). As duas de mensagens e comentários só valem para o público
// depois da revisão da Meta (Acesso Avançado).
export const PERMISSOES_NECESSARIAS = [
  "instagram_basic",
  "instagram_manage_insights",
  "instagram_content_publish",
  "instagram_manage_comments",
  "instagram_manage_messages",
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_metadata",
  "business_management",
] as const;

// Só servem para ligar os avisos (webhooks) do Direct e dos comentários, na
// etapa do atendimento. Sem elas a análise e a publicação funcionam, e a
// conexão não fica "incompleta".
export const SO_PARA_O_ATENDIMENTO: readonly string[] = ["pages_manage_metadata"];

export const faltamAgora = (faltando: readonly string[]) => faltando.filter((p) => !SO_PARA_O_ATENDIMENTO.includes(p));

// Para que serve cada permissão, em palavras simples (aparece no painel).
export const PARA_QUE_SERVE: Record<string, string> = {
  instagram_basic: "ler o perfil e os posts",
  instagram_manage_insights: "ler alcance, visualizações e público",
  instagram_content_publish: "publicar posts e Reels",
  instagram_manage_comments: "ler, responder e ocultar comentários",
  instagram_manage_messages: "ler e responder o Direct",
  pages_show_list: "achar a Página ligada ao Instagram",
  pages_read_engagement: "ler a Página ligada ao Instagram",
  pages_manage_metadata: "receber os avisos (webhooks) da Página",
  business_management: "usar os ativos do Portfólio Empresarial",
};

export class ErroDaMeta extends Error {
  constructor(
    mensagem: string,
    public status: number,
    public codigo?: number,
    public subcodigo?: number,
  ) {
    super(mensagem);
  }
}

export const temToken = () => Boolean(Deno.env.get("INSTAGRAM_TOKEN")?.trim());

function token(): string {
  const valor = Deno.env.get("INSTAGRAM_TOKEN")?.trim();
  if (!valor) throw new ErroDaMeta("Falta o token do Instagram (segredo INSTAGRAM_TOKEN no Supabase).", 0);
  return valor;
}

// A Meta conta o uso por aplicativo e por conta. Perto do limite, só avisa no log.
function avisarUso(resposta: Response) {
  for (const cabecalho of ["x-business-use-case-usage", "x-app-usage"]) {
    const valor = resposta.headers.get(cabecalho);
    if (!valor) continue;
    const numeros = [...valor.matchAll(/"(?:call_count|total_cputime|total_time)"\s*:\s*(\d+)/g)].map((m) => Number(m[1]));
    const maior = Math.max(0, ...numeros);
    if (maior >= 80) console.warn(`Uso da API da Meta em ${maior}% (${cabecalho}).`);
  }
}

type Parametros = Record<string, string | number | boolean | undefined | null>;

// Chamada à Graph API. Erros viram ErroDaMeta com a mensagem da Meta.
export async function chamarGraph<T = Record<string, unknown>>(
  caminho: string,
  { metodo = "GET", parametros = {}, corpo }: { metodo?: "GET" | "POST" | "DELETE"; parametros?: Parametros; corpo?: Record<string, unknown> } = {},
): Promise<T> {
  const url = new URL(`${BASE}${caminho.startsWith("/") ? caminho : `/${caminho}`}`);
  for (const [chave, valor] of Object.entries(parametros)) {
    if (valor !== undefined && valor !== null) url.searchParams.set(chave, String(valor));
  }
  const resposta = await fetch(url, {
    method: metodo,
    headers: { Authorization: `Bearer ${token()}`, ...(corpo ? { "Content-Type": "application/json" } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  avisarUso(resposta);
  const json = await resposta.json().catch(() => ({})) as Record<string, unknown> & {
    error?: { message?: string; code?: number; error_subcode?: number; error_user_msg?: string };
  };
  if (!resposta.ok || json.error) {
    const e = json.error ?? {};
    const texto = e.error_user_msg || e.message || `HTTP ${resposta.status}`;
    throw new ErroDaMeta(`A Meta recusou: ${texto}`, resposta.status, e.code, e.error_subcode);
  }
  return json as T;
}

// Lê uma lista paginada até o limite de itens (a Meta devolve "paging.next").
export async function lerTodasAsPaginas<T>(caminho: string, parametros: Parametros, limiteDeItens = 5000): Promise<T[]> {
  const itens: T[] = [];
  let depois: string | undefined;
  do {
    const pagina = await chamarGraph<{ data?: T[]; paging?: { cursors?: { after?: string }; next?: string } }>(caminho, {
      parametros: { ...parametros, after: depois },
    });
    itens.push(...(pagina.data ?? []));
    depois = pagina.paging?.next ? pagina.paging.cursors?.after : undefined;
  } while (depois && itens.length < limiteDeItens);
  return itens.slice(0, limiteDeItens);
}

export type ContaInstagram = {
  id: string;
  username: string;
  name?: string;
  profile_picture_url?: string;
  followers_count?: number;
  media_count?: number;
};

export type Conexao = {
  usuario_do_sistema: string | null;
  pagina: { id: string; nome: string } | null;
  conta: ContaInstagram | null;
  paginas_vistas: number;
  permissoes: string[];
  faltando: string[];
  limite_de_publicacao: { usados: number | null; total: number | null } | null;
};

// Confere o token: quem é, que Página e conta do Instagram ele alcança e quais
// permissões foram concedidas. Prefere a conta com o @ esperado (lfg_imoveis).
export async function conferirConexao(usuarioEsperado = "lfg_imoveis"): Promise<Conexao> {
  const [eu, paginas, permissoes] = await Promise.all([
    chamarGraph<{ id: string; name?: string }>("/me", { parametros: { fields: "id,name" } }),
    lerTodasAsPaginas<{ id: string; name: string; instagram_business_account?: ContaInstagram }>("/me/accounts", {
      fields: "id,name,instagram_business_account{id,username,name,profile_picture_url,followers_count,media_count}",
      limit: 50,
    }, 200),
    chamarGraph<{ data?: { permission: string; status: string }[] }>("/me/permissions").catch(() => ({ data: [] })),
  ]);

  const comInstagram = paginas.filter((p) => p.instagram_business_account?.id);
  const escolhida = comInstagram.find((p) => p.instagram_business_account?.username?.toLowerCase() === usuarioEsperado.toLowerCase())
    ?? comInstagram[0]
    ?? null;
  const concedidas = (permissoes.data ?? []).filter((p) => p.status === "granted").map((p) => p.permission).sort();
  const faltando = PERMISSOES_NECESSARIAS.filter((p) => !concedidas.includes(p));

  let limite: Conexao["limite_de_publicacao"] = null;
  const conta = escolhida?.instagram_business_account ?? null;
  if (conta && concedidas.includes("instagram_content_publish")) {
    try {
      const uso = await chamarGraph<{ data?: { quota_usage?: number; config?: { quota_total?: number } }[] }>(
        `/${conta.id}/content_publishing_limit`,
        { parametros: { fields: "quota_usage,config" } },
      );
      limite = { usados: uso.data?.[0]?.quota_usage ?? null, total: uso.data?.[0]?.config?.quota_total ?? null };
    } catch (erro) {
      console.warn("Não leu o limite de publicação", erro instanceof Error ? erro.message : erro);
    }
  }

  return {
    usuario_do_sistema: eu.name ?? null,
    pagina: escolhida ? { id: escolhida.id, nome: escolhida.name } : null,
    conta,
    paginas_vistas: paginas.length,
    permissoes: concedidas,
    faltando,
    limite_de_publicacao: limite,
  };
}
