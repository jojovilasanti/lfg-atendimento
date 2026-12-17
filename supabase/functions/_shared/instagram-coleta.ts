// Coleta da Análise do Instagram (Fase 1): o que a Meta informa do @lfg_imoveis,
// guardado nas tabelas mkt_. Roda de hora em hora (cron "instagram-coleta") e
// pelo botão "Coletar agora" da tela Instagram. Cada rodada faz só o que estiver
// vencido e para quando o tempo acaba; a seguinte continua de onde parou.
//
// Ordem de uma rodada: perfil (seguidores do dia) → lista de posts (completa uma
// vez por dia, senão só os mais novos) → métricas da conta por dia (uma vez por
// dia) → público (uma vez por dia) → métricas dos posts vencidos → classificação
// dos posts pela IA (instagram-classificar.ts), até o tempo acabar.
import { banco, exigir } from "./banco.ts";
import { classificarPendentes, type Uso } from "./instagram-classificar.ts";
import { chamarGraph, ErroDaMeta, lerTodasAsPaginas } from "./instagram.ts";

const FUSO_PADRAO = "America/Campo_Grande";
const HORA_MS = 3_600_000;
const DIA_MS = 24 * HORA_MS;
const ANOS_COM_METRICAS = 2; // a Meta guarda as métricas dos posts por 2 anos

// Métricas de cada post pelo tipo (documentação da Meta, v27). "impressions",
// "plays" e "video_views" foram desligadas em 2025; "views" ficou no lugar.
// Comparado com o app em 15/12: "views" = Visualizações do Instagram (o app
// soma as do Facebook quando o post é cruzado, e a API não traz essas);
// "viewers" = Visualizadores (o "reach" é uma estimativa um pouco menor);
// "reposts" = Repostagens, que já entram em "total_interactions".
export const METRICAS_DO_FEED = ["reach", "viewers", "views", "likes", "comments", "saved", "shares", "reposts", "total_interactions", "follows", "profile_visits"];
export const METRICAS_DO_REELS = ["reach", "viewers", "views", "likes", "comments", "saved", "shares", "reposts", "total_interactions", "ig_reels_avg_watch_time", "ig_reels_video_view_total_time"];
// Métricas da conta, somadas de uma meia-noite a outra no fuso da empresa.
export const METRICAS_DA_CONTA = ["reach", "views", "accounts_engaged", "total_interactions", "likes", "comments", "shares", "saves", "replies", "profile_links_taps"];

const CAMPOS_DO_POST = "id,caption,media_type,media_product_type,permalink,shortcode,thumbnail_url,media_url,timestamp,like_count,comments_count,is_shared_to_feed,children{id}";
// Campos novos da Meta (abril de 2026). Se a API recusar, a lista sai sem eles.
const CAMPOS_EXTRAS = "saved_count,shares_count,total_views_count";

const PUBLICO = [["follower_demographics", "seguidores"], ["engaged_audience_demographics", "engajados"]] as const;
const RECORTES = [["age", "idade"], ["city", "cidade"], ["country", "pais"], ["gender", "genero"]] as const;

const DIAS_PARA_TRAS_NA_PRIMEIRA_VEZ = 30;
const DIAS_REFEITOS_POR_DIA = 3; // a Meta pode levar até 48 h para fechar um dia
const POSTS_EM_PARALELO = 4;
// Teto por rodada: a função tem 2 s de processamento por chamada. Na primeira
// vez, os posts dos últimos 2 anos chegam ao longo de algumas rodadas.
const POSTS_POR_RODADA = 150;
const FALHAS_SEGUIDAS_PARA_PARAR = 8;

// ---------------------------------------------------------------- peças puras

// "CA00742" na legenda liga o post ao imóvel.
export function referenciaDoImovel(legenda: string | null | undefined): string | null {
  const achado = legenda?.match(/(?<![A-Za-z\d])([A-Za-z]{2}\d{5})(?![A-Za-z\d])/);
  return achado ? achado[1].toUpperCase() : null;
}

// De quanto em quanto tempo as métricas de um post são lidas de novo, pela idade
// dele. Post com mais de 2 anos não tem métricas na Meta (null).
export function intervaloDasMetricas(idadeMs: number): number | null {
  if (idadeMs > ANOS_COM_METRICAS * 365 * DIA_MS) return null;
  if (idadeMs < 2 * DIA_MS) return 3 * HORA_MS;
  if (idadeMs < 14 * DIA_MS) return 6 * HORA_MS;
  if (idadeMs < 90 * DIA_MS) return DIA_MS;
  return 7 * DIA_MS;
}

export type PostParaMetricas = { id: string; produto: string | null; publicado_em: string; metricas_em: string | null; sem_metricas_ate: string | null };

export function postVencido(post: PostParaMetricas, agora: number): boolean {
  const intervalo = intervaloDasMetricas(agora - Date.parse(post.publicado_em));
  if (intervalo === null) return false;
  if (post.sem_metricas_ate && Date.parse(post.sem_metricas_ate) > agora) return false;
  return !post.metricas_em || agora - Date.parse(post.metricas_em) >= intervalo;
}

type ItemDeInsights = { name?: string; values?: { value?: unknown }[]; total_value?: { value?: unknown } };

// { data: [{ name, values: [{ value }] }] } ou { data: [{ name, total_value: { value } }] } → { name: número }
export function lerValores(resposta: unknown): Record<string, number> {
  const valores: Record<string, number> = {};
  for (const item of ((resposta as { data?: ItemDeInsights[] })?.data ?? [])) {
    const valor = item.total_value?.value ?? item.values?.[0]?.value;
    if (item.name && typeof valor === "number" && Number.isFinite(valor)) valores[item.name] = valor;
  }
  return valores;
}

type Recorte = { chave: string; valor: number };

// Resposta com breakdown → [{ chave, valor }] do maior para o menor.
export function lerRecortes(resposta: unknown): Recorte[] {
  const item = (resposta as { data?: { total_value?: { breakdowns?: { results?: { dimension_values?: string[]; value?: number }[] }[] } }[] })?.data?.[0];
  const resultados = item?.total_value?.breakdowns?.[0]?.results ?? [];
  return resultados
    .filter((r) => typeof r.value === "number")
    .map((r) => ({ chave: (r.dimension_values ?? []).join(" / "), valor: r.value as number }))
    .sort((a, b) => b.valor - a.valor);
}

// "YYYY-MM-DD" de um instante no fuso.
export function diaNoFuso(instante: number, fuso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: fuso, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(instante));
}

function deslocamentoMs(instante: number, fuso: string): number {
  const nome = new Intl.DateTimeFormat("en-US", { timeZone: fuso, timeZoneName: "longOffset" })
    .formatToParts(new Date(instante)).find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = nome.match(/GMT([+-])(\d{2}):?(\d{2})?/);
  if (!m) return 0;
  return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) * 60_000;
}

// Meia-noite de um dia no fuso, em segundos desde 1970 (o since/until da Meta).
export function inicioDoDia(dia: string, fuso: string): number {
  const [a, m, d] = dia.split("-").map(Number);
  const meiaNoiteUtc = Date.UTC(a, m - 1, d);
  let instante = meiaNoiteUtc - deslocamentoMs(meiaNoiteUtc, fuso);
  instante = meiaNoiteUtc - deslocamentoMs(instante, fuso); // acerta a virada de horário de verão
  return Math.floor(instante / 1000);
}

export function diaSeguinte(dia: string): string {
  const [a, m, d] = dia.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d + 1)).toISOString().slice(0, 10);
}

export function diasAntes(dia: string, quantos: number): string[] {
  const [a, m, d] = dia.split("-").map(Number);
  return Array.from({ length: quantos }, (_, i) => new Date(Date.UTC(a, m - 1, d - 1 - i)).toISOString().slice(0, 10));
}

// token: o token não vale mais; limite: a Meta pediu para esperar; recusa: a Meta
// não aceitou o pedido (métrica, campo ou post sem dados); falha: erro passageiro.
const CODIGOS_DE_LIMITE = new Set([4, 17, 32, 613, 80001, 80002, 80006]);
export type TipoDeErro = "token" | "limite" | "recusa" | "falha";
export function tipoDoErro(erro: unknown): TipoDeErro {
  if (!(erro instanceof ErroDaMeta)) return "falha";
  if (erro.codigo === 190 || erro.status === 0) return "token";
  if (erro.status === 429 || (erro.codigo !== undefined && CODIGOS_DE_LIMITE.has(erro.codigo))) return "limite";
  if (erro.status >= 400 && erro.status < 500) return "recusa";
  return "falha";
}

// A Meta responde "An unknown error has occurred" (código 1) quando um pedido
// mistura métrica que não serve; vale separar as métricas e tentar de novo.
const valeSeparar = (erro: unknown) => tipoDoErro(erro) === "recusa" || (erro instanceof ErroDaMeta && erro.codigo === 1);

// Pede várias métricas de uma vez. Se a Meta recusar o pedido, tenta uma por
// uma: as que funcionam são guardadas e as recusadas entram em `recusadas`,
// para as próximas chamadas da rodada nem pedirem. Se nenhuma funcionar, o
// problema é do post (ou da conta), não da métrica: o erro original segue.
export async function lerMetricasTolerante(
  chamar: (metricas: string[]) => Promise<unknown>,
  metricas: readonly string[],
  recusadas: Set<string>,
): Promise<Record<string, number>> {
  const lista = metricas.filter((m) => !recusadas.has(m));
  if (!lista.length) throw new ErroDaMeta("Nenhuma métrica aceita para este tipo de post.", 400);
  try {
    return lerValores(await chamar(lista));
  } catch (erro) {
    if (!valeSeparar(erro) || lista.length === 1) throw erro;
    const valores: Record<string, number> = {};
    const falharam: string[] = [];
    for (const metrica of lista) {
      try {
        Object.assign(valores, lerValores(await chamar([metrica])));
      } catch (outro) {
        if (!valeSeparar(outro)) throw outro;
        falharam.push(metrica);
      }
    }
    if (falharam.length === lista.length) throw erro;
    for (const metrica of falharam) recusadas.add(metrica);
    return valores;
  }
}

type MidiaDaMeta = {
  id: string;
  caption?: string;
  media_type: string;
  media_product_type?: string;
  permalink?: string;
  shortcode?: string;
  thumbnail_url?: string;
  media_url?: string;
  timestamp: string;
  like_count?: number;
  comments_count?: number;
  is_shared_to_feed?: boolean;
  children?: { data?: unknown[] };
  saved_count?: number;
  shares_count?: number;
  total_views_count?: number;
};

// Todas as linhas com as mesmas colunas: o upsert em lote não apaga o que não veio.
export function linhaDoPost(m: MidiaDaMeta, agora: string) {
  return {
    id: m.id,
    tipo: m.media_type,
    produto: m.media_product_type ?? null,
    publicado_em: m.timestamp,
    legenda: m.caption ?? null,
    link: m.permalink ?? null,
    codigo: m.shortcode ?? null,
    miniatura_url: m.thumbnail_url ?? (m.media_type !== "VIDEO" ? m.media_url ?? null : null),
    filhos: m.children?.data?.length ?? null,
    no_feed: m.is_shared_to_feed ?? null,
    curtidas: m.like_count ?? null,
    comentarios: m.comments_count ?? null,
    salvamentos: m.saved_count ?? null,
    compartilhamentos: m.shares_count ?? null,
    visualizacoes: m.total_views_count ?? null,
    imovel_referencia: referenciaDoImovel(m.caption),
    removido_em: null,
    atualizado_em: agora,
  };
}

// ------------------------------------------------------------------- rodada

type Estado = {
  rodando_desde?: string | null;
  ultima_em?: string;
  lista_completa_em?: string;
  conta_dia?: string;
  conta_desde?: string;
  publico_dia?: string;
  ultima?: Resumo;
};

export type Resumo = {
  inicio: string;
  fim?: string;
  manual: boolean;
  seguidores?: number;
  posts_lidos: number;
  posts_removidos: number;
  posts_com_metricas: number;
  posts_sem_metricas: number;
  posts_pendentes: number;
  dias_da_conta: number;
  posts_classificados?: number;
  posts_a_classificar?: number;
  ia?: Uso;
  publico: string[];
  avisos: string[];
  erros: string[];
  parou?: string;
};

type Rodada = {
  igId: string;
  fuso: string;
  agora: number;
  hoje: string;
  prazo: number;
  estado: Estado;
  resumo: Resumo;
  recusadas: Record<string, Set<string>>;
  falhasSeguidas: number;
  parar: string | null;
};

const temTempo = (r: Rodada, reservaMs = 0) => !r.parar && Date.now() + reservaMs < r.prazo;

const mensagem = (erro: unknown) => (erro instanceof Error ? erro.message : String(erro)).slice(0, 300);

// Erros que param a rodada inteira (token e limite); os outros só contam.
function anotarErro(r: Rodada, onde: string, erro: unknown) {
  const tipo = tipoDoErro(erro);
  if (tipo === "token") r.parar = "token";
  else if (tipo === "limite") r.parar = "limite de uso da Meta";
  else if (tipo === "falha" && ++r.falhasSeguidas >= FALHAS_SEGUIDAS_PARA_PARAR) r.parar = "muitas falhas seguidas";
  if (r.resumo.erros.length < 12) r.resumo.erros.push(`${onde}: ${mensagem(erro)}`);
}

async function fusoDaEmpresa(): Promise<string> {
  try {
    const { data } = await banco.rpc("fuso_da_empresa");
    if (typeof data === "string" && data) {
      new Intl.DateTimeFormat("pt-BR", { timeZone: data });
      return data;
    }
  } catch {
    // fica o padrão
  }
  return FUSO_PADRAO;
}

async function coletarPerfil(r: Rodada) {
  const perfil = await chamarGraph<{ username?: string; name?: string; profile_picture_url?: string; followers_count?: number; follows_count?: number; media_count?: number }>(
    `/${r.igId}`,
    { parametros: { fields: "username,name,profile_picture_url,followers_count,follows_count,media_count" } },
  );
  exigir(await banco.from("mkt_config").update({
    usuario: perfil.username ?? undefined,
    nome: perfil.name ?? undefined,
    foto_url: perfil.profile_picture_url ?? undefined,
    seguidores: perfil.followers_count ?? undefined,
    posts: perfil.media_count ?? undefined,
  }).eq("id", true), "guardar perfil");
  exigir(await banco.from("mkt_conta_diaria").upsert({
    dia: r.hoje,
    seguidores: perfil.followers_count ?? null,
    seguindo: perfil.follows_count ?? null,
    posts: perfil.media_count ?? null,
    atualizado_em: new Date().toISOString(),
  }, { onConflict: "dia" }), "guardar seguidores do dia");
  r.resumo.seguidores = perfil.followers_count;
}

async function listarPosts(r: Rodada, completa: boolean) {
  const lerLista = (campos: string) => lerTodasAsPaginas<MidiaDaMeta>(`/${r.igId}/media`, { fields: campos, limit: 50 }, completa ? 10_000 : 50);
  let itens: MidiaDaMeta[];
  try {
    itens = await lerLista(`${CAMPOS_DO_POST},${CAMPOS_EXTRAS}`);
  } catch (erro) {
    if (!valeSeparar(erro)) throw erro;
    r.resumo.avisos.push(`A Meta não aceitou os campos ${CAMPOS_EXTRAS}; a lista saiu sem eles.`);
    itens = await lerLista(CAMPOS_DO_POST);
  }
  const agora = new Date().toISOString();
  const linhas = itens.filter((m) => m.id && m.timestamp && m.media_type).map((m) => linhaDoPost(m, agora));
  for (let i = 0; i < linhas.length; i += 200) {
    exigir(await banco.from("mkt_posts").upsert(linhas.slice(i, i + 200), { onConflict: "id" }), "guardar posts");
  }
  r.resumo.posts_lidos = linhas.length;

  // Lista completa: o que não veio sumiu da conta (apagado ou arquivado). Se
  // voltar numa lista seguinte, o upsert acima tira a marca.
  if (completa) {
    const vistos = new Set(linhas.map((l) => l.id));
    const guardados = exigir(await banco.from("mkt_posts").select("id").is("removido_em", null), "ler posts guardados") as { id: string }[];
    const sumiram = guardados.map((p) => p.id).filter((id) => !vistos.has(id));
    if (sumiram.length && sumiram.length < guardados.length / 2) {
      for (let i = 0; i < sumiram.length; i += 200) {
        exigir(await banco.from("mkt_posts").update({ removido_em: agora }).in("id", sumiram.slice(i, i + 200)), "marcar posts removidos");
      }
      r.resumo.posts_removidos = sumiram.length;
    } else if (sumiram.length) {
      r.resumo.avisos.push(`A lista veio com ${linhas.length} posts e ${sumiram.length} guardados não vieram; nada foi marcado como removido.`);
    }
    r.estado.lista_completa_em = agora;
  }
}

async function coletarDiaDaConta(r: Rodada, dia: string) {
  const since = inicioDoDia(dia, r.fuso);
  const until = inicioDoDia(diaSeguinte(dia), r.fuso);
  const pedir = (metricas: string[], extras: Record<string, string> = {}) =>
    chamarGraph(`/${r.igId}/insights`, { parametros: { metric: metricas.join(","), period: "day", metric_type: "total_value", since, until, ...extras } });

  const metricas: Record<string, unknown> = await lerMetricasTolerante(pedir, METRICAS_DA_CONTA, r.recusadas.conta);
  // Quem seguiu (FOLLOWER) e quem deixou de seguir (NON_FOLLOWER) no dia.
  if (!r.recusadas.conta.has("follows_and_unfollows")) {
    try {
      const recortes = lerRecortes(await pedir(["follows_and_unfollows"], { breakdown: "follow_type" }));
      metricas.follows_and_unfollows = Object.fromEntries(recortes.map((x) => [x.chave, x.valor]));
    } catch (erro) {
      // Só token e limite derrubam o dia; o resto fica anotado e o dia é guardado.
      const tipo = tipoDoErro(erro);
      if (tipo === "token" || tipo === "limite") throw erro;
      if (valeSeparar(erro)) {
        r.recusadas.conta.add("follows_and_unfollows");
        r.resumo.avisos.push(`Quem seguiu e deixou de seguir: ${mensagem(erro)}`);
      } else {
        anotarErro(r, `seguiram ${dia}`, erro);
      }
    }
  }
  exigir(await banco.from("mkt_conta_diaria").upsert({ dia, metricas, atualizado_em: new Date().toISOString() }, { onConflict: "dia" }), "guardar dia da conta");
  r.resumo.dias_da_conta++;
}

async function coletarConta(r: Rodada) {
  const primeiraVez = !r.estado.conta_desde;
  const dias = diasAntes(r.hoje, primeiraVez ? DIAS_PARA_TRAS_NA_PRIMEIRA_VEZ : DIAS_REFEITOS_POR_DIA);
  for (const dia of dias) {
    if (!temTempo(r, 20_000)) return; // termina na próxima rodada
    try {
      await coletarDiaDaConta(r, dia);
      r.falhasSeguidas = 0;
    } catch (erro) {
      anotarErro(r, `conta ${dia}`, erro);
      if (tipoDoErro(erro) !== "recusa") return;
    }
  }
  r.estado.conta_dia = r.hoje;
  if (primeiraVez) r.estado.conta_desde = dias.at(-1);
}

async function coletarPublico(r: Rodada) {
  const referencia = `${r.hoje.slice(0, 7)}-01`;
  for (const [metrica, tipo] of PUBLICO) {
    for (const [breakdown, recorte] of RECORTES) {
      if (!temTempo(r, 20_000)) return;
      let feito = false;
      for (const timeframe of ["this_month", "this_week"]) {
        try {
          const dados = lerRecortes(await chamarGraph(`/${r.igId}/insights`, {
            parametros: { metric: metrica, period: "lifetime", metric_type: "total_value", timeframe, breakdown },
          }));
          exigir(await banco.from("mkt_publico").upsert({ tipo, recorte, referencia, periodo: timeframe, dados, coletado_em: new Date().toISOString() }, { onConflict: "tipo,recorte,referencia" }), "guardar público");
          feito = true;
          break;
        } catch (erro) {
          if (tipoDoErro(erro) !== "recusa") {
            anotarErro(r, `público ${tipo}/${recorte}`, erro);
            return;
          }
          if (timeframe === "this_week") r.resumo.avisos.push(`Público ${tipo} por ${recorte}: ${mensagem(erro)}`);
        }
      }
      if (feito) r.resumo.publico.push(`${tipo}/${recorte}`);
    }
  }

  // Horários em que os seguidores ficam online (hora no fuso da Meta, o do Pacífico).
  try {
    const resposta = await chamarGraph<{ data?: { values?: { value?: Record<string, number>; end_time?: string }[] }[] }>(`/${r.igId}/insights`, {
      parametros: { metric: "online_followers", period: "lifetime" },
    });
    let guardados = 0;
    for (const v of resposta.data?.[0]?.values ?? []) {
      if (!v.end_time || !v.value || !Object.keys(v.value).length) continue;
      guardados++;
      const dia = new Date(Date.parse(v.end_time) - 12 * HORA_MS).toISOString().slice(0, 10);
      exigir(await banco.from("mkt_publico").upsert({
        tipo: "seguidores", recorte: "horario_online", referencia: dia, periodo: "America/Los_Angeles", dados: v.value, coletado_em: new Date().toISOString(),
      }, { onConflict: "tipo,recorte,referencia" }), "guardar horários online");
    }
    // A Meta pode responder sem nenhum horário: aí vira aviso, não "atualizado".
    if (guardados) r.resumo.publico.push("seguidores/horario_online");
    else r.resumo.avisos.push("Horários online: a Meta respondeu sem dados.");
  } catch (erro) {
    if (tipoDoErro(erro) !== "recusa") anotarErro(r, "horários online", erro);
    else r.resumo.avisos.push(`Horários online: ${mensagem(erro)}`);
  }
  r.estado.publico_dia = r.hoje;
}

async function coletarMetricasDeUmPost(r: Rodada, post: PostParaMetricas) {
  const produto = post.produto === "REELS" ? "REELS" : "FEED";
  const recusadas = r.recusadas[produto];
  try {
    const metricas = await lerMetricasTolerante(
      (lista) => chamarGraph(`/${post.id}/insights`, { parametros: { metric: lista.join(",") } }),
      produto === "REELS" ? METRICAS_DO_REELS : METRICAS_DO_FEED,
      recusadas,
    );
    const agora = new Date().toISOString();
    exigir(await banco.from("mkt_posts").update({ metricas, metricas_em: agora, sem_metricas: null, sem_metricas_ate: null }).eq("id", post.id), "guardar métricas do post");
    if (Date.now() - Date.parse(post.publicado_em) < 30 * DIA_MS) {
      exigir(await banco.from("mkt_metricas_post").insert({ post_id: post.id, coletado_em: agora, dados: metricas }), "guardar histórico do post");
    }
    r.resumo.posts_com_metricas++;
    r.falhasSeguidas = 0;
  } catch (erro) {
    if (tipoDoErro(erro) === "recusa") {
      // Post sem métricas na Meta: tenta de novo daqui a 1 dia (novo) ou 30 dias.
      const novo = Date.now() - Date.parse(post.publicado_em) < 14 * DIA_MS;
      await banco.from("mkt_posts").update({
        sem_metricas: mensagem(erro),
        sem_metricas_ate: new Date(Date.now() + (novo ? 1 : 30) * DIA_MS).toISOString(),
      }).eq("id", post.id);
      r.resumo.posts_sem_metricas++;
    } else {
      anotarErro(r, `post ${post.id}`, erro);
    }
  }
}

async function coletarMetricasDosPosts(r: Rodada) {
  const desde = new Date(r.agora - ANOS_COM_METRICAS * 365 * DIA_MS).toISOString();
  const posts = exigir(
    await banco.from("mkt_posts").select("id, produto, publicado_em, metricas_em, sem_metricas_ate")
      .is("removido_em", null).gte("publicado_em", desde).order("publicado_em", { ascending: false }).limit(3000),
    "ler posts",
  ) as PostParaMetricas[];
  const vencidos = posts.filter((p) => postVencido(p, Date.now()));
  const nestaRodada = Math.min(vencidos.length, POSTS_POR_RODADA);
  let proximo = 0;
  const trabalhar = async () => {
    while (proximo < nestaRodada && temTempo(r, 8_000)) {
      await coletarMetricasDeUmPost(r, vencidos[proximo++]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(POSTS_EM_PARALELO, nestaRodada) }, trabalhar));
  r.resumo.posts_pendentes = vencidos.length - proximo;
}

// A classificação usa o tempo que sobrar. Problemas na IA não param a coleta:
// viram erro ou aviso no resumo.
async function classificarPosts(r: Rodada) {
  const c = await classificarPendentes((reservaMs) => temTempo(r, reservaMs));
  r.resumo.posts_classificados = c.classificados;
  r.resumo.posts_a_classificar = c.pendentes;
  if (c.uso.entrada || c.uso.saida) r.resumo.ia = c.uso;
  for (const erro of c.erros) if (r.resumo.erros.length < 12) r.resumo.erros.push(erro);
  if (c.parou) r.resumo.avisos.push(`A classificação pela IA parou nesta rodada: ${c.parou}`);
}

// Ordem de cada parte: perfil, lista, conta, público, métricas e classificação dos posts.
async function executar(r: Rodada) {
  const partes: [string, () => Promise<void>, boolean][] = [
    ["perfil", () => coletarPerfil(r), true],
    ["posts", () => listarPosts(r, !r.estado.lista_completa_em || r.agora - Date.parse(r.estado.lista_completa_em) > 20 * HORA_MS), true],
    ["conta", () => coletarConta(r), r.estado.conta_dia !== r.hoje],
    ["público", () => coletarPublico(r), r.estado.publico_dia !== r.hoje],
    ["métricas dos posts", () => coletarMetricasDosPosts(r), true],
    ["classificação", () => classificarPosts(r), true],
  ];
  for (const [nome, fazer, vencida] of partes) {
    if (!vencida) continue;
    if (!temTempo(r, 15_000)) {
      r.parar ??= "tempo da rodada";
      return;
    }
    try {
      await fazer();
    } catch (erro) {
      anotarErro(r, nome, erro);
      if (r.parar) return;
    }
  }
}

export type OpcoesDaRodada = { orcamentoMs: number; manual: boolean; quem?: string | null };

// Uma rodada da coleta. Não roda duas ao mesmo tempo (a marca rodando_desde
// vale por 4 minutos, caso uma rodada caia no meio).
export async function rodadaDeColeta({ orcamentoMs, manual, quem = null }: OpcoesDaRodada): Promise<Resumo | { pulou: string }> {
  const config = exigir(await banco.from("mkt_config").select("instagram_id, situacao, coleta").eq("id", true).single(), "ler configuração") as
    { instagram_id: string | null; situacao: string; coleta: Estado | null };
  if (!config.instagram_id || !["conectado", "incompleto"].includes(config.situacao)) return { pulou: "Instagram não conectado." };
  const estado: Estado = { ...(config.coleta ?? {}) };
  if (estado.rodando_desde && Date.now() - Date.parse(estado.rodando_desde) < 4 * 60_000) return { pulou: "Já há uma coleta em andamento." };

  const inicio = Date.now();
  const fuso = await fusoDaEmpresa();
  const r: Rodada = {
    igId: config.instagram_id,
    fuso,
    agora: inicio,
    hoje: diaNoFuso(inicio, fuso),
    prazo: inicio + orcamentoMs,
    estado,
    resumo: {
      inicio: new Date(inicio).toISOString(), manual, posts_lidos: 0, posts_removidos: 0, posts_com_metricas: 0, posts_sem_metricas: 0,
      posts_pendentes: 0, dias_da_conta: 0, publico: [], avisos: [], erros: [],
    },
    recusadas: { FEED: new Set(), REELS: new Set(), conta: new Set() },
    falhasSeguidas: 0,
    parar: null,
  };
  const guardarEstado = (extra: Partial<Estado>) =>
    banco.from("mkt_config").update({ coleta: { ...r.estado, ...extra } }).eq("id", true);
  await guardarEstado({ rodando_desde: r.resumo.inicio });

  try {
    await executar(r);
  } finally {
    for (const [onde, lista] of Object.entries(r.recusadas)) {
      if (lista.size) r.resumo.avisos.push(`Métricas recusadas pela Meta (${onde}): ${[...lista].join(", ")}`);
    }
    if (r.parar) r.resumo.parou = r.parar;
    r.resumo.fim = new Date().toISOString();
    await guardarEstado({ rodando_desde: null, ultima_em: r.resumo.fim, ultima: r.resumo });

    if (r.parar === "token") {
      await banco.from("mkt_config").update({
        situacao: "erro",
        ultimo_erro: "O token do Instagram não vale mais (vencido ou revogado). Gere outro no Portfólio Empresarial e troque o segredo INSTAGRAM_TOKEN.",
      }).eq("id", true);
    }
    // No log: as rodadas pedidas pelo gestor, a primeira de cada dia e as com erro.
    const primeiraDoDia = r.resumo.dias_da_conta > 0;
    if (manual || primeiraDoDia || r.resumo.erros.length) {
      const partes = [
        `${r.resumo.posts_lidos} posts lidos`,
        `${r.resumo.posts_com_metricas} com métricas novas`,
        r.resumo.posts_classificados ? `${r.resumo.posts_classificados} classificados pela IA` : "",
        r.resumo.dias_da_conta ? `${r.resumo.dias_da_conta} dias da conta` : "",
        r.resumo.publico.length ? "público atualizado" : "",
        r.resumo.erros.length ? `${r.resumo.erros.length} erros` : "",
        r.parar ? `parou: ${r.parar}` : "",
      ].filter(Boolean);
      const { error } = await banco.from("mkt_log").insert({ tipo: "coleta", resumo: `Coleta: ${partes.join(", ")}`, detalhe: r.resumo, quem });
      if (error) console.warn("Log da coleta não gravado", error.message);
    }
  }
  return r.resumo;
}
