// Match LFG: as ações da função match (docs/match/ESPECIFICACAO.md, "Funções do
// servidor"). Este arquivo não fala com o banco direto: recebe um `Banco` (o
// index.ts liga no Supabase; os testes usam um banco de mentira), para dar para
// testar tudo com `node --test`.
//
// Uma função com ações, no lugar das 7 funções da especificação (combinado com
// o gestor): sessao_criar, vitrine, respostas_salvar, swipe_cartoes,
// swipe_registrar, resultado, visita e evento.
import {
  centroDoBairro, chaveDoBairro, completarCoordenadas, candidatosDoSwipe, CIDADE_DO_MATCH, escolherCartoes, type Gesto, type ImovelDoMatch,
  montarPerfil, NOME_DA_ETIQUETA, pesosDaProva, preferenciasDoSwipe, recomendar, slugDoBairro, triar, type Avaliacao,
} from "../_shared/match/motor.ts";
import {
  EXEMPLOS, FAIXAS_ENTRADA, FAIXAS_PARCELA, FAIXAS_PERMUTA, FAIXAS_RENDA, financeiroCompleto, FORMATOS, OBJETIVOS, type Opcao, PAGAMENTOS, PERFIS,
  primeiraPerguntaEmBranco, QUANDO_MUDAR, type Respostas, temperaturaDoLead, TIPOS_DE_TROCA, TROCA_ESPACO, TROCA_LAZER, validarRespostas,
} from "../_shared/match/prova.ts";
import { AVISO_DE_SIMULACAO, type Parametros, parametrosQueFaltam, precoDoImovel } from "../_shared/match/simulacao.ts";

export type Sessao = {
  id: string;
  perfil: string | null;
  respostas: Respostas;
  preferencias: Record<string, number> | null;
  pesos?: unknown;
  expira_em: string;
  lead_id: string | null;
  origem?: string | null;
};

export type LinhaDoResultado = {
  imovel_codigo: string;
  nota: number;
  notas_bloco: unknown;
  motivos: unknown;
  custo_mensal: number;
  dinheiro_na_mao: number;
  posicao: number;
  grupo: "match" | "quase";
};

export type Equivalente = { de_chave: string; para_nome: string };

// O que a função do banco (match_pedir_visita) recebe: o lead entra pela mesma
// porta do formulário do site e segue captador, rodízio e bolsão.
export type PedidoDeVisita = {
  sessao: string; codigo: string; nome: string; whatsapp: string; assunto: "visita" | "simular";
  ficha: Record<string, unknown>; resumo: string; temperatura: string | null; campanha: string;
  // Chave do simulador: o lead nasce como sim-match-<número> e não vai a corretor.
  teste: boolean;
};
export type VisitaPedida = { lead_id: string; novo: boolean; situacao: string | null; corretor_id: string | null };

// Dados da imobiliária que as telas mostram (rodapé com o CRECI, volta ao site).
export type Empresa = { nome: string | null; creci: string | null; endereco_site: string | null };

export interface Banco {
  configuracao(): Promise<Record<string, unknown> | null>;
  estoque(): Promise<ImovelDoMatch[]>;
  equivalentes(): Promise<Equivalente[]>;
  empresa(): Promise<Empresa>;
  contar(chave: string, limite: number, janela?: "minute" | "hour"): Promise<boolean>;
  sessaoPorToken(tokenHash: string): Promise<Sessao | null>;
  criarSessao(s: { token_hash: string; perfil: string | null; origem: string | null; respostas: Respostas }): Promise<{ id: string }>;
  atualizarSessao(id: string, campos: Record<string, unknown>): Promise<void>;
  swipes(sessaoId: string): Promise<Gesto[]>;
  gravarSwipe(sessaoId: string, codigo: string, acao: Gesto["acao"], ordem: number): Promise<void>;
  gravarResultados(sessaoId: string, linhas: LinhaDoResultado[]): Promise<void>;
  resultadoDaSessao(sessaoId: string): Promise<LinhaDoResultado[]>;
  pedirVisita(p: PedidoDeVisita): Promise<VisitaPedida>;
  avisarCorretor(corretorId: string, leadId: string, titulo: string, texto: string): Promise<void>;
  marcarClique(sessaoId: string, codigo: string): Promise<void>;
  registrarEvento(sessaoId: string | null, nome: string, dados: Record<string, unknown> | null): Promise<void>;
}

export type Pedido = {
  acao: string;
  corpo: Record<string, unknown>;
  token: string | null;
  ip: string | null;
  // Chave do simulador conferida pelo index.ts: deixa testar com o match desligado.
  testeInterno: boolean;
};

export type Resposta = { status: number; corpo: unknown; cabecalhos?: Record<string, string> };

export class ErroMatch extends Error {
  status: number;
  constructor(status: number, mensagem: string) {
    super(mensagem);
    this.status = status;
  }
}

// Limites por minuto (especificação: "por exemplo, 60 por minuto"). O de IP é
// mais alto: no 4G muitos clientes da mesma operadora saem pelo mesmo IP.
export const LIMITE_POR_IP = 300;
export const LIMITE_POR_SESSAO = 60;
export const LIMITE_DE_VISITAS_POR_HORA = 3;
// Tetos de todo o match por hora. O limite por IP depende do x-forwarded-for, que
// quem ataca pode inventar; estes seguram o banco mesmo assim (etapa 9).
export const LIMITE_DE_SESSOES_POR_HORA = 1_500;
export const LIMITE_DE_EVENTOS_SEM_SESSAO_POR_HORA = 5_000;
export const MAXIMO_DE_SWIPES = 30;

// Só para o teste interno enquanto o gestor não preenche os parâmetros (etapa 8).
// Nunca vale para o público: sem os parâmetros, o match responde "em configuração".
export const PARAMETROS_DE_TESTE: Parametros = {
  taxa_juros_anual: 0.11, sistema: "SAC", prazo_meses: 360, financiado_max: 0.8, comprometimento_renda: 0.3,
  itbi_aliquota: 0.03, cartorio_estimativa: 5_000, minutos_por_km: 2.5,
  pesos: { bolso: 30, localizacao: 20, formato: 20, tamanho: 15, gosto: 15 },
};

// Eventos que o navegador pode mandar. resultado_visto e resultado_vazio quem
// grava é o servidor, junto com o resultado.
export const EVENTOS_DO_NAVEGADOR = new Set([
  "entrada_vista", "exemplo_trocado", "prova_iniciada", "pergunta_respondida", "previa_vista",
  "swipe_pulado", "swipe_concluido", "imovel_aberto", "matches_compartilhados",
]);
const EVENTOS_SEM_SESSAO = new Set(["entrada_vista", "exemplo_trocado"]);

// --- Utilidades ----------------------------------------------------------------

export async function sha256(texto: string): Promise<string> {
  const resumo = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return Array.from(new Uint8Array(resumo), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function novoToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
}

const ehObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const CODIGO = /^[A-Za-z0-9-]{1,30}$/;
const ORIGEM = /^[a-z0-9-]{1,60}$/;

function lerCodigo(v: unknown): string {
  if (typeof v !== "string" || !CODIGO.test(v)) throw new ErroMatch(400, "codigo: inválido");
  return v;
}

const arredondarPara = (valor: number, passo: number) => Math.round(valor / passo) * passo;

// --- Contexto de cada pedido ------------------------------------------------------

type Contexto = { parametros: Parametros; deTeste: boolean };

async function contexto(banco: Banco, pedido: Pedido): Promise<Contexto> {
  const config = await banco.configuracao();
  if (!config) throw new ErroMatch(503, "O match ainda não está no ar.");
  if (config.ativo !== true && !pedido.testeInterno) throw new ErroMatch(503, "O match ainda não está no ar.");
  const parametros = config as unknown as Parametros;
  if (parametrosQueFaltam(parametros).length === 0) return { parametros, deTeste: false };
  if (pedido.testeInterno) return { parametros: { ...PARAMETROS_DE_TESTE, pesos: parametros.pesos ?? PARAMETROS_DE_TESTE.pesos }, deTeste: true };
  throw new ErroMatch(503, "O match está em configuração. Volte em breve.");
}

async function sessaoDoPedido(banco: Banco, pedido: Pedido): Promise<Sessao> {
  if (!pedido.token || !/^[0-9a-f]{64}$/.test(pedido.token)) throw new ErroMatch(401, "Sessão inválida. Comece de novo.");
  const sessao = await banco.sessaoPorToken(await sha256(pedido.token));
  if (!sessao || new Date(sessao.expira_em).getTime() < Date.now()) throw new ErroMatch(401, "Sessão inválida ou expirada. Comece de novo.");
  if (!(await banco.contar(`sessao:${sessao.id}`, LIMITE_POR_SESSAO))) throw new ErroMatch(429, "Muitas tentativas. Espere um minuto.");
  return sessao;
}

// Só imóveis de Campo Grande, com coordenada completada pelo centro do bairro.
async function estoqueDoMatch(banco: Banco): Promise<{ imoveis: ImovelDoMatch[]; equivalentes: Equivalente[] }> {
  const [estoque, equivalentes] = await Promise.all([banco.estoque(), banco.equivalentes()]);
  const daCidade = estoque.filter((i) => slugDoBairro(i.cidade) === CIDADE_DO_MATCH);
  return { imoveis: completarCoordenadas(daCidade, equivalentes), equivalentes };
}

function exigirFinanceiro(r: Respostas) {
  if (!financeiroCompleto(r)) throw new ErroMatch(409, "Responda primeiro as perguntas sobre dinheiro.");
}

const preferidasDaSessao = (s: Sessao) => Object.fromEntries(Object.entries(s.preferencias ?? {}).filter(([, v]) => v > 0.5));

// Foto e dados que podem sair para o público (sem captador, endereço nem número).
function vitrineDoImovel(i: ImovelDoMatch) {
  return {
    codigo: i.codigo, tipo: i.tipo, bairro: i.bairro, cidade: i.cidade, dormitorios: i.dormitorios,
    foto: i.foto_principal || (i.fotos ?? [])[0] || null, preco: precoDoImovel(i), etiquetas: i.etiquetas,
  };
}

function imovelDoResultado(a: Avaliacao, i: ImovelDoMatch, capacidade: number) {
  return {
    ...vitrineDoImovel(i),
    titulo: i.titulo ?? null,
    fotos: (i.fotos ?? []).slice(0, 8),
    suites: i.suites, vagas: i.vagas,
    area_construida: (i as { area_construida?: number | null }).area_construida ?? null,
    valor_venda: i.valor_venda,
    grupo: a.grupo, nota: a.nota, rotulo: a.rotulo, notas_bloco: a.notas_bloco, motivos: a.motivos,
    custo: a.custo, minutos: a.minutos, localizacao_aproximada: i.coordenada_aproximada === true,
    // Só no grupo "quase": quanto o preço passa do valor que a pessoa pode buscar.
    acima_do_limite: a.grupo === "quase" && capacidade > 0 ? Math.max(1, Math.round((a.custo.preco / capacidade - 1) * 100)) : null,
    etiquetas: i.etiquetas.map((e) => ({ id: e, nome: NOME_DA_ETIQUETA[e] ?? e })),
  };
}

// --- Ações -------------------------------------------------------------------------

async function sessaoCriar(banco: Banco, pedido: Pedido): Promise<Resposta> {
  await contexto(banco, pedido);
  const { perfil, origem } = pedido.corpo;
  if (perfil !== undefined && perfil !== null && (typeof perfil !== "string" || !(perfil in PERFIS))) throw new ErroMatch(400, "perfil: opção inválida");
  if (origem !== undefined && origem !== null && (typeof origem !== "string" || !ORIGEM.test(origem))) throw new ErroMatch(400, "origem: inválida");
  if (!(await banco.contar("sessoes:todas", LIMITE_DE_SESSOES_POR_HORA, "hour"))) throw new ErroMatch(429, "O Match está muito procurado agora. Tente de novo em alguns minutos.");
  const respostas: Respostas = perfil ? structuredClone(PERFIS[perfil as string].respostas) : {};
  const token = novoToken();
  const { id } = await banco.criarSessao({ token_hash: await sha256(token), perfil: (perfil as string) ?? null, origem: (origem as string) ?? null, respostas });
  return { status: 201, corpo: { sessao_id: id, token, respostas, proxima_pergunta: primeiraPerguntaEmBranco(respostas) } };
}

// Sugestões para a pergunta 10: um nome por bairro (a grafia mais usada no estoque).
export function bairrosDoEstoque(imoveis: ImovelDoMatch[], equivalentes: Equivalente[]): string[] {
  const porChave = new Map<string, Map<string, number>>();
  for (const i of imoveis) {
    const nome = (i.bairro ?? "").replace(/\s+/g, " ").trim();
    const chave = chaveDoBairro(nome, equivalentes);
    if (!chave) continue;
    const grafias = porChave.get(chave) ?? new Map<string, number>();
    grafias.set(nome, (grafias.get(nome) ?? 0) + 1);
    porChave.set(chave, grafias);
  }
  return [...porChave.values()]
    .map((g) => [...g.entries()].sort((a, b) => b[1] - a[1])[0][0])
    .sort((a, b) => a.localeCompare(b, "pt-BR"));
}

let vitrineEmCache: { ate: number; corpo: unknown } | null = null;
export const esquecerVitrine = () => (vitrineEmCache = null);

async function vitrine(banco: Banco, pedido: Pedido): Promise<Resposta> {
  const { parametros, deTeste } = await contexto(banco, pedido);
  // Resposta de teste (parâmetros de exemplo) nunca fica em cache para o público.
  const cabecalhos: Record<string, string> = deTeste ? {} : { "Cache-Control": "public, max-age=3600" };
  if (!deTeste && vitrineEmCache && vitrineEmCache.ate > Date.now()) return { status: 200, corpo: vitrineEmCache.corpo, cabecalhos };
  const [{ imoveis, equivalentes }, empresa] = await Promise.all([estoqueDoMatch(banco), banco.empresa()]);
  const noMatch = imoveis.filter((i) => i.ativo_no_match && precoDoImovel(i) > 0);
  const comFoto = noMatch.filter((i) => i.foto_principal || (i.fotos ?? []).length > 0);
  // Faixa animada: até 12, alternando casa e apartamento, dos mais baratos aos mais caros.
  const ordenados = [...comFoto].sort((a, b) => precoDoImovel(a) - precoDoImovel(b));
  const passo = Math.max(1, Math.floor(ordenados.length / 12));
  const faixa = ordenados.filter((_, n) => n % passo === 0).slice(0, 12).map(vitrineDoImovel);
  const exemplos: Record<string, unknown> = {};
  for (const [perfil, respostas] of Object.entries(EXEMPLOS)) {
    const p = montarPerfil(respostas, parametros);
    const r = recomendar(comFoto, p, parametros, { matches: 3, quase: 0 });
    exemplos[perfil] = {
      rotulo: PERFIS[perfil]?.rotulo ?? perfil,
      capacidade: p.capacidade.capacidade_tela,
      imoveis: r.matches.map((a) => {
        const i = comFoto.find((x) => x.codigo === a.codigo) as ImovelDoMatch;
        // O custo por mês do exemplo sai daqui, para a entrada não fazer conta.
        return {
          ...vitrineDoImovel(i), suites: i.suites, vagas: i.vagas, nota: a.nota, rotulo: a.rotulo, motivo: a.motivos.a_favor[0]?.texto ?? null,
          custo: { parcela: a.custo.parcela, condominio: a.custo.condominio, iptu_mensal: a.custo.iptu_mensal, custo_mensal: a.custo.custo_mensal },
        };
      }),
    };
  }
  const corpo = { total: noMatch.length, faixa, exemplos, empresa, bairros: bairrosDoEstoque(imoveis, equivalentes), aviso: AVISO_DE_SIMULACAO, ...(deTeste ? { parametros_de_teste: true } : {}) };
  if (!deTeste) vitrineEmCache = { ate: Date.now() + 3_600_000, corpo };
  return { status: 200, corpo, cabecalhos };
}

async function respostasSalvar(banco: Banco, pedido: Pedido): Promise<Resposta> {
  const { parametros, deTeste } = await contexto(banco, pedido);
  const sessao = await sessaoDoPedido(banco, pedido);
  const parcial = validarRespostas(pedido.corpo.respostas);
  if (!parcial.ok) throw new ErroMatch(400, parcial.erros.join("; "));
  const juntas = validarRespostas({ ...sessao.respostas, ...parcial.respostas });
  if (!juntas.ok) throw new ErroMatch(400, juntas.erros.join("; "));
  const respostas = juntas.respostas;
  const numero = pedido.corpo.numero;
  if (numero !== undefined && (!Number.isInteger(numero) || (numero as number) < 1 || (numero as number) > 10)) throw new ErroMatch(400, "numero: de 1 a 10");
  // A sessão sem pesos ainda não tinha salvo nenhuma resposta.
  const primeiraResposta = sessao.pesos == null;
  const campos: Record<string, unknown> = { respostas, pesos: pesosDaProva(parametros.pesos, respostas) };
  let previa = null;
  if (financeiroCompleto(respostas)) {
    const c = montarPerfil(respostas, parametros).capacidade;
    campos.capacidade = c.capacidade;
    campos.parcela_max = c.parcela_max;
    previa = {
      capacidade: c.capacidade_tela,
      parcela_max: c.parcela_max === null ? null : Math.floor(c.parcela_max / 10) * 10,
      limitada_por: c.limitada_por,
      composicao: {
        entrada: arredondarPara(c.composicao.entrada, 1_000),
        permuta: arredondarPara(c.composicao.permuta, 1_000),
        financiamento: Math.max(0, c.capacidade_tela - arredondarPara(c.composicao.entrada, 1_000) - arredondarPara(c.composicao.permuta, 1_000)),
      },
      // Para a tela explicar a conta: prazo, sistema, quanto da renda a parcela
      // pode ocupar e o ITBI com cartório de um imóvel no valor da capacidade.
      prazo_meses: c.limitada_por === "a_vista" ? null : parametros.prazo_meses,
      sistema: c.limitada_por === "a_vista" ? null : parametros.sistema,
      comprometimento_renda: respostas.parcela_faixa || c.limitada_por === "a_vista" ? null : parametros.comprometimento_renda,
      custos_da_compra: arredondarPara((parametros.itbi_aliquota as number) * c.capacidade_tela + (parametros.cartorio_estimativa as number), 100),
      aviso: AVISO_DE_SIMULACAO,
    };
  } else {
    campos.capacidade = null;
    campos.parcela_max = null;
  }
  await banco.atualizarSessao(sessao.id, campos);
  // Os eventos da prova vão junto com a resposta (uma chamada a menos por
  // pergunta).
  if (numero !== undefined) {
    if (primeiraResposta) await banco.registrarEvento(sessao.id, "prova_iniciada", { numero });
    await banco.registrarEvento(sessao.id, "pergunta_respondida", { numero });
  }
  return { status: 200, corpo: { respostas, proxima_pergunta: primeiraPerguntaEmBranco(respostas), previa, ...(deTeste ? { parametros_de_teste: true } : {}) } };
}

async function swipeCartoes(banco: Banco, pedido: Pedido): Promise<Resposta> {
  const { parametros } = await contexto(banco, pedido);
  const sessao = await sessaoDoPedido(banco, pedido);
  exigirFinanceiro(sessao.respostas);
  const { imoveis } = await estoqueDoMatch(banco);
  const perfil = montarPerfil(sessao.respostas, parametros);
  const cartoes = escolherCartoes(candidatosDoSwipe(imoveis, perfil, parametros)).map((c) => ({
    codigo: c.codigo, foto: c.foto, tipo: c.tipo, dormitorios: c.dormitorios, bairro: c.bairro,
    etiquetas: c.etiquetas.map((e) => ({ id: e, nome: NOME_DA_ETIQUETA[e] ?? e })),
  }));
  return { status: 200, corpo: { cartoes, pular: cartoes.length === 0 } };
}

async function swipeRegistrar(banco: Banco, pedido: Pedido): Promise<Resposta> {
  const { parametros } = await contexto(banco, pedido);
  const sessao = await sessaoDoPedido(banco, pedido);
  exigirFinanceiro(sessao.respostas);
  const codigo = lerCodigo(pedido.corpo.codigo);
  // O gesto vai em "gesto": "acao" já é o nome da ação no corpo do pedido.
  const acao = pedido.corpo.gesto;
  if (acao !== "passar" && acao !== "curtir" && acao !== "amei") throw new ErroMatch(400, "gesto: use passar, curtir ou amei");
  const ordem = pedido.corpo.ordem;
  if (!Number.isInteger(ordem) || (ordem as number) < 1 || (ordem as number) > MAXIMO_DE_SWIPES) throw new ErroMatch(400, `ordem: de 1 a ${MAXIMO_DE_SWIPES}`);
  const { imoveis } = await estoqueDoMatch(banco);
  const imovel = imoveis.find((i) => i.codigo === codigo);
  if (!imovel || triar(imovel, montarPerfil(sessao.respostas, parametros), parametros).fora !== null) throw new ErroMatch(400, "codigo: imóvel fora do swipe");
  const anteriores = await banco.swipes(sessao.id);
  if (!anteriores.some((g) => g.codigo === codigo) && anteriores.length >= MAXIMO_DE_SWIPES) throw new ErroMatch(400, "O swipe já terminou.");
  await banco.gravarSwipe(sessao.id, codigo, acao, ordem as number);
  const gestos = [...anteriores.filter((g) => g.codigo !== codigo), { codigo, acao }];
  const etiquetasDe = Object.fromEntries(imoveis.map((i) => [i.codigo, i.etiquetas]));
  const { saldos } = preferenciasDoSwipe(gestos, etiquetasDe);
  await banco.atualizarSessao(sessao.id, { preferencias: saldos });
  return { status: 200, corpo: { ok: true, total: gestos.length } };
}

async function resultado(banco: Banco, pedido: Pedido): Promise<Resposta> {
  const { parametros, deTeste } = await contexto(banco, pedido);
  const sessao = await sessaoDoPedido(banco, pedido);
  exigirFinanceiro(sessao.respostas);
  const { imoveis, equivalentes } = await estoqueDoMatch(banco);
  const bairro = sessao.respostas.rotina?.bairro;
  const lugar = bairro ? centroDoBairro(bairro, imoveis.filter((i) => !i.coordenada_aproximada), equivalentes) : null;
  const perfil = montarPerfil(sessao.respostas, parametros, { lugar, preferencias: preferidasDaSessao(sessao) });
  const r = recomendar(imoveis, perfil, parametros);
  const porCodigo = new Map(imoveis.map((i) => [i.codigo, i]));
  const todos = [...r.matches, ...r.quase];
  await banco.gravarResultados(sessao.id, todos.map((a, n) => ({
    imovel_codigo: a.codigo, nota: a.nota, notas_bloco: a.notas_bloco, motivos: a.motivos,
    custo_mensal: a.custo.custo_mensal, dinheiro_na_mao: a.custo.dinheiro_na_mao, posicao: n + 1, grupo: a.grupo,
  })));
  if (todos.length === 0) {
    await banco.registrarEvento(sessao.id, "resultado_vazio", { capacidade: perfil.capacidade.capacidade_tela, bairro: bairro ?? null });
  } else {
    await banco.registrarEvento(sessao.id, "resultado_visto", { matches: r.matches.length, quase: r.quase.length });
  }
  return {
    status: 200,
    corpo: {
      capacidade: perfil.capacidade.capacidade_tela,
      parcela_max: perfil.capacidade.parcela_max === null ? null : Math.floor(perfil.capacidade.parcela_max / 10) * 10,
      bairro_informado: bairro ?? null,
      bairro_encontrado: bairro ? lugar !== null : null,
      matches: r.matches.map((a) => imovelDoResultado(a, porCodigo.get(a.codigo) as ImovelDoMatch, perfil.capacidade.capacidade)),
      quase: r.quase.map((a) => imovelDoResultado(a, porCodigo.get(a.codigo) as ImovelDoMatch, perfil.capacidade.capacidade)),
      aviso: AVISO_DE_SIMULACAO,
      ...(deTeste ? { parametros_de_teste: true } : {}),
    },
  };
}

// --- Pedido de visita (etapa 7) ------------------------------------------------------

const rotuloDe = (opcoes: Opcao[], id: string | undefined) => (id ? opcoes.find((o) => o.id === id)?.rotulo ?? id : null);
const rotulosDe = (opcoes: Opcao[], ids: string[] | undefined) => (ids?.length ? ids.map((id) => rotuloDe(opcoes, id)).join(" ou ") : null);
const milhar = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
export function emReais(valor: number): string {
  if (valor >= 1_000_000) {
    const milhoes = Math.floor(valor / 100_000) / 10;
    return `R$ ${String(milhoes).replace(".", ",")} ${milhoes >= 2 ? "milhões" : "milhão"}`;
  }
  if (valor >= 10_000) return `R$ ${Math.floor(valor / 1_000)} mil`;
  return `R$ ${milhar(valor)}`;
}
const NOME_DO_TIPO: Record<string, string> = { CASA: "casa", APARTAMENTO: "apartamento", "TWO STORY HOUSE": "sobrado" };

// As respostas em texto, como a pessoa viu na prova. Só faixas: nenhum valor exato.
export function respostasEmTexto(r: Respostas): Record<string, string | boolean | number | null> {
  const faixa = (faixas: { id: string; rotulo: string }[], id: string | undefined) => (id ? faixas.find((f) => f.id === id)?.rotulo ?? id : null);
  const texto = {
    objetivo: rotuloDe(OBJETIVOS, r.objetivo),
    pagamento: rotuloDe(PAGAMENTOS, r.pagamento),
    entrada: faixa(FAIXAS_ENTRADA, r.entrada_faixa),
    usa_fgts: r.usa_fgts ?? null,
    renda_familiar: faixa(FAIXAS_RENDA, r.renda_faixa),
    parcela_que_cabe: faixa(FAIXAS_PARCELA, r.parcela_faixa),
    troca: r.permuta && r.permuta.tipo !== "nao"
      ? [rotuloDe(TIPOS_DE_TROCA, r.permuta.tipo), faixa(FAIXAS_PERMUTA, r.permuta.valor_faixa), r.permuta.so_com_troca ? "só compra com a troca" : null]
        .filter(Boolean).join(", ")
      : r.permuta ? "Não" : null,
    tipo: rotulosDe(FORMATOS.tipo, r.formato?.tipo),
    andares: rotulosDe(FORMATOS.andares, r.formato?.andares),
    local: rotulosDe(FORMATOS.local, r.formato?.local),
    pessoas: r.familia?.pessoas ?? null,
    pet: r.familia?.pet ?? null,
    evita_escada: r.familia?.escada ?? null,
    prefere: [rotuloDe(TROCA_ESPACO, r.troca_espaco), rotuloDe(TROCA_LAZER, r.troca_lazer)].filter(Boolean).join("; ") || null,
    bairro_da_rotina: r.rotina?.bairro ?? null,
    quando_quer_mudar: rotuloDe(QUANDO_MUDAR, r.rotina?.mudar),
    bairros_preferidos: r.bairros_preferidos?.length ? r.bairros_preferidos.join(", ") : null,
  };
  return Object.fromEntries(Object.entries(texto).filter(([, v]) => v !== null && v !== ""));
}

// Frase pronta para o corretor (especificação, "Integração com leads").
export function resumoDaVisita(
  r: Respostas, capacidade: { capacidade_tela: number; parcela_max: number | null },
  escolhido: { codigo: string; tipo: string | null; bairro: string | null; nota: number }, assunto: "visita" | "simular",
): string {
  const partes: string[] = [];
  const pessoas = r.familia?.pessoas;
  if (pessoas) partes.push(`${pessoas} ${pessoas === 1 ? "pessoa" : "pessoas"}`);
  if (capacidade.capacidade_tela > 0) partes.push(`até ${emReais(capacidade.capacidade_tela)}`);
  if (capacidade.parcela_max !== null) partes.push(`parcela até R$ ${milhar(Math.floor(capacidade.parcela_max / 10) * 10)}`);
  else if (r.pagamento === "a_vista") partes.push("compra à vista");
  if (r.permuta && r.permuta.tipo !== "nao") partes.push(`tem ${(rotuloDe(TIPOS_DE_TROCA, r.permuta.tipo) ?? "").toLowerCase()} para dar na troca`);
  const formato = [rotulosDe(FORMATOS.tipo, r.formato?.tipo), rotulosDe(FORMATOS.andares, r.formato?.andares), rotulosDe(FORMATOS.local, r.formato?.local)]
    .filter(Boolean).join(" ").toLowerCase();
  if (formato) partes.push(`quer ${formato}`);
  const mudar = rotuloDe(QUANDO_MUDAR, r.rotina?.mudar);
  if (mudar) partes.push(`quer mudar ${mudar.toLowerCase()}`);
  const imovel = `imóvel ${escolhido.codigo}${escolhido.tipo ? ` (${NOME_DO_TIPO[escolhido.tipo] ?? escolhido.tipo.toLowerCase()}${escolhido.bairro ? ` no ${escolhido.bairro}` : ""}, nota ${escolhido.nota})` : ` (nota ${escolhido.nota})`}`;
  const pedido = assunto === "simular" ? `Quer simular o financiamento do ${imovel} com um especialista.` : `Escolheu o ${imovel}.`;
  return `Match: ${partes.length ? `${partes.join(", ")}.` : "sem respostas."} ${pedido}`.replace(/\s+/g, " ").trim();
}

// O pedido de visita vira lead pela mesma porta do formulário do site. O
// visitante só recebe "ok": nada do corretor nem do lead volta para ele.
async function visita(banco: Banco, pedido: Pedido): Promise<Resposta> {
  const { parametros } = await contexto(banco, pedido);
  const sessao = await sessaoDoPedido(banco, pedido);
  const codigo = lerCodigo(pedido.corpo.codigo);
  const { nome, whatsapp, aceite_lgpd, assunto } = pedido.corpo;
  if (aceite_lgpd !== true) throw new ErroMatch(400, "Para pedir a visita, aceite a política de privacidade.");
  if (assunto !== undefined && assunto !== null && assunto !== "visita" && assunto !== "simular") throw new ErroMatch(400, "assunto: inválido");
  const nomeLimpo = typeof nome === "string" ? nome.replace(/[\x00-\x1f\x7f]+/g, " ").replace(/\s+/g, " ").trim() : "";
  if (nomeLimpo.length < 2 || nomeLimpo.length > 80) throw new ErroMatch(400, "Informe seu nome.");
  const digitos = typeof whatsapp === "string" ? whatsapp.replace(/\D/g, "") : "";
  if (digitos.length < 10 || digitos.length > 13) throw new ErroMatch(400, "Informe um WhatsApp com DDD, por exemplo (67) 99999-0000.");
  const linhas = await banco.resultadoDaSessao(sessao.id);
  const escolhida = linhas.find((l) => l.imovel_codigo === codigo);
  if (!escolhida) throw new ErroMatch(400, "codigo: escolha um imóvel do seu resultado.");
  if (!(await banco.contar(`visita:${sessao.id}`, LIMITE_DE_VISITAS_POR_HORA, "hour"))) throw new ErroMatch(429, "Recebemos seu pedido. Se preferir, fale com a gente pelo WhatsApp.");

  // A capacidade sai da mesma conta do resultado, feita aqui no servidor.
  const { imoveis, equivalentes } = await estoqueDoMatch(banco);
  const bairro = sessao.respostas.rotina?.bairro;
  const lugar = bairro ? centroDoBairro(bairro, imoveis.filter((i) => !i.coordenada_aproximada), equivalentes) : null;
  const perfil = montarPerfil(sessao.respostas, parametros, { lugar, preferencias: preferidasDaSessao(sessao) });
  const imovel = imoveis.find((i) => i.codigo === codigo) ?? null;
  const tipoDoPedido = assunto === "simular" ? "simular" : "visita";
  const capacidade = {
    capacidade_tela: perfil.capacidade.capacidade_tela,
    parcela_max: perfil.capacidade.parcela_max === null ? null : Math.floor(perfil.capacidade.parcela_max / 10) * 10,
  };
  const resumo = resumoDaVisita(sessao.respostas, capacidade, { codigo, tipo: imovel?.tipo ?? null, bairro: imovel?.bairro ?? null, nota: escolhida.nota }, tipoDoPedido);
  const motivosAFavor = (m: unknown) =>
    ((m as { a_favor?: { texto: string }[] } | null)?.a_favor ?? []).map((x) => x.texto).slice(0, 3);
  const ficha = {
    sessao: sessao.id,
    pedido: tipoDoPedido === "simular" ? "simular financiamento" : "visita",
    pedido_em: new Date().toISOString(),
    perfil_pronto: sessao.perfil ? PERFIS[sessao.perfil]?.rotulo ?? sessao.perfil : null,
    porta_de_entrada: sessao.origem ?? null,
    respostas: respostasEmTexto(sessao.respostas),
    capacidade: capacidade.capacidade_tela,
    parcela_max: capacidade.parcela_max,
    curtiu_no_swipe: Object.keys(preferidasDaSessao(sessao)).map((e) => NOME_DA_ETIQUETA[e] ?? e),
    imovel_escolhido: {
      codigo, nota: escolhida.nota, grupo: escolhida.grupo, custo_mensal: escolhida.custo_mensal, dinheiro_na_mao: escolhida.dinheiro_na_mao,
      motivos: motivosAFavor(escolhida.motivos),
    },
    resultado: [...linhas].sort((a, b) => a.posicao - b.posicao).slice(0, 5)
      .map((l) => ({ codigo: l.imovel_codigo, nota: l.nota, grupo: l.grupo, custo_mensal: l.custo_mensal })),
    resumo,
    aviso: "Valores calculados pelo Match LFG: são simulação, não aprovação de crédito.",
  };
  const r = await banco.pedirVisita({
    sessao: sessao.id, codigo, nome: nomeLimpo, whatsapp: digitos, assunto: tipoDoPedido, ficha, resumo,
    temperatura: temperaturaDoLead(sessao.respostas.rotina?.mudar), campanha: `Match LFG${sessao.origem ? ` – ${sessao.origem}` : ""}`,
    teste: pedido.testeInterno,
  });
  // Cliente que já está com um corretor: ele fica sabendo do pedido.
  if (r.situacao === "com_corretor" && r.corretor_id) {
    await banco.avisarCorretor(r.corretor_id, r.lead_id, `${nomeLimpo} pediu ${tipoDoPedido === "simular" ? "simulação" : "visita"} pelo Match`, resumo)
      .catch(() => undefined);
  }
  return { status: 200, corpo: { ok: true } };
}

async function evento(banco: Banco, pedido: Pedido): Promise<Resposta> {
  await contexto(banco, pedido);
  const nome = pedido.corpo.nome;
  if (typeof nome !== "string" || !EVENTOS_DO_NAVEGADOR.has(nome)) throw new ErroMatch(400, "nome: evento desconhecido");
  const dados = pedido.corpo.dados ?? null;
  if (dados !== null && (!ehObjeto(dados) || JSON.stringify(dados).length > 1_000)) throw new ErroMatch(400, "dados: até 1.000 letras");
  const sessao = pedido.token || !EVENTOS_SEM_SESSAO.has(nome) ? await sessaoDoPedido(banco, pedido) : null;
  // Sem sessão não há limite por sessão: conta no teto geral e, passado dele, só não grava.
  if (!sessao && !(await banco.contar("eventos:sem-sessao", LIMITE_DE_EVENTOS_SEM_SESSAO_POR_HORA, "hour"))) return { status: 200, corpo: { ok: true } };
  if (nome === "imovel_aberto" && sessao) {
    const codigo = lerCodigo((dados as Record<string, unknown> | null)?.codigo);
    await banco.marcarClique(sessao.id, codigo);
  }
  await banco.registrarEvento(sessao?.id ?? null, nome, dados as Record<string, unknown> | null);
  return { status: 200, corpo: { ok: true } };
}

const ACOES: Record<string, (banco: Banco, pedido: Pedido) => Promise<Resposta>> = {
  sessao_criar: sessaoCriar,
  vitrine,
  respostas_salvar: respostasSalvar,
  swipe_cartoes: swipeCartoes,
  swipe_registrar: swipeRegistrar,
  resultado,
  visita,
  evento,
};

// Ponto de entrada: limite por IP, ação conhecida, e erro vira resposta.
export async function tratar(banco: Banco, pedido: Pedido): Promise<Resposta> {
  try {
    const acao = ACOES[pedido.acao];
    if (!acao) throw new ErroMatch(400, "acao: desconhecida");
    const dia = new Date().toISOString().slice(0, 10);
    if (!(await banco.contar(`ip:${(await sha256(`${pedido.ip ?? "sem-ip"}|${dia}`)).slice(0, 40)}`, LIMITE_POR_IP))) {
      throw new ErroMatch(429, "Muitas tentativas. Espere um minuto.");
    }
    return await acao(banco, pedido);
  } catch (erro) {
    if (erro instanceof ErroMatch) return { status: erro.status, corpo: { erro: erro.message } };
    console.error("match", pedido.acao, erro);
    return { status: 500, corpo: { erro: "Algo deu errado. Tente de novo em instantes." } };
  }
}
