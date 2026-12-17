// Instagram (só o gestor): a central do @lfg_imoveis. Abas da Análise (Visão
// geral, Posts, O que funciona, Público, em ../marketing/) e a aba Conexão:
// a ligação com a Meta (o token fica no segredo INSTAGRAM_TOKEN, nunca no
// painel: aqui aparecem a Página e a conta que ele alcança, as permissões e o
// passo a passo) e a coleta de hora em hora (mkt_config.coleta). A produção de
// conteúdo e o atendimento entram nas próximas etapas.
import { useCallback, useEffect, useState } from "react";
import Segmento from "../base/Segmento.jsx";
import { Carregando, dataHora, Erro, haQuanto, useCarregar } from "../comum.jsx";
import { carregarAnalise } from "../marketing/dados.js";
import DetalheDoPost from "../marketing/DetalheDoPost.jsx";
import OQueFunciona from "../marketing/OQueFunciona.jsx";
import PostsDoInstagram from "../marketing/PostsDoInstagram.jsx";
import Publico from "../marketing/Publico.jsx";
import VisaoGeral from "../marketing/VisaoGeral.jsx";
import { useSessao } from "../sessao.jsx";
import { chamarMarketing, exigir, mensagemDeErro, supabase } from "../supabase.js";

const ABAS = [
  { id: "visao", rotulo: "Visão geral" },
  { id: "posts", rotulo: "Posts" },
  { id: "funciona", rotulo: "O que funciona" },
  { id: "publico", rotulo: "Público" },
  { id: "conexao", rotulo: "Conexão" },
];

// A mesma lista da função "marketing" (_shared/instagram.ts).
const PERMISSOES = [
  ["instagram_basic", "Ler o perfil e os posts"],
  ["instagram_manage_insights", "Ler alcance, visualizações e público"],
  ["instagram_content_publish", "Publicar posts e Reels"],
  ["instagram_manage_comments", "Ler, responder e ocultar comentários"],
  ["instagram_manage_messages", "Ler e responder o Direct"],
  ["pages_show_list", "Achar a Página ligada ao Instagram"],
  ["pages_read_engagement", "Ler a Página ligada ao Instagram"],
  ["pages_manage_metadata", "Receber os avisos (webhooks) da Página"],
  ["business_management", "Usar os ativos do Portfólio Empresarial"],
];
// Só para ligar os avisos do Direct e dos comentários, na etapa do atendimento
// (SO_PARA_O_ATENDIMENTO em _shared/instagram.ts). Sem ela, a conexão vale.
const SO_PARA_O_ATENDIMENTO = new Set(["pages_manage_metadata"]);

const SITUACAO = {
  conectado: ["Conectado", "pronto"],
  incompleto: ["Faltam permissões", "alerta"],
  erro: ["Com erro", "critico"],
  nao_conectado: ["Não conectado", "pendente"],
};

const numero = (n) => (n == null ? "—" : Number(n).toLocaleString("pt-BR"));

function PassoDaMeta({ feito, titulo, children }) {
  return (
    <li className={`ig-passo${feito ? " feito" : ""}`}>
      <span className="ig-passo-marca" aria-hidden="true">{feito ? "✓" : ""}</span>
      <details>
        <summary><b>{titulo}</b> <span className="mudo pequeno">{feito ? "feito" : "a fazer"}</span></summary>
        <div className="pequeno ig-passo-texto">{children}</div>
      </details>
    </li>
  );
}

// Conta as linhas guardadas pela coleta (a leitura já é só do gestor no banco).
async function contar(consulta) {
  const { count, error } = await consulta;
  if (error) throw error;
  return count ?? 0;
}

function CartaoDaColeta({ config, recarregar }) {
  const coleta = config.coleta ?? {};
  const ultima = coleta.ultima;
  const rodando = Boolean(coleta.rodando_desde) && Date.now() - Date.parse(coleta.rodando_desde) < 4 * 60_000;
  const [pedindo, setPedindo] = useState(false);
  const [aviso, setAviso] = useState(null);
  const { dados: n } = useCarregar(async () => {
    const posts = () => supabase.from("mkt_posts").select("id", { count: "exact", head: true }).is("removido_em", null);
    const [guardados, comMetricas, classificados, dias, publico] = await Promise.all([
      contar(posts()),
      contar(posts().not("metricas_em", "is", null)),
      contar(posts().not("classificacao", "is", null)),
      contar(supabase.from("mkt_conta_diaria").select("dia", { count: "exact", head: true })),
      contar(supabase.from("mkt_publico").select("tipo", { count: "exact", head: true })),
    ]);
    return { guardados, comMetricas, classificados, dias, publico };
  }, [coleta.ultima_em, coleta.rodando_desde]);

  // Enquanto a coleta roda, a tela se atualiza a cada 10 segundos.
  useEffect(() => {
    if (!rodando) return undefined;
    const relogio = setInterval(recarregar, 10_000);
    return () => clearInterval(relogio);
  }, [rodando, recarregar]);

  async function coletar() {
    setPedindo(true);
    setAviso(null);
    try {
      const r = await chamarMarketing("coletar_agora");
      setAviso(["ok", r.ja_coletando
        ? "Já há uma coleta em andamento. Os números se atualizam sozinhos."
        : "A coleta começou. Os números aparecem aqui em 1 ou 2 minutos; na primeira vez, o resto chega nas próximas horas."]);
      setTimeout(recarregar, 4000);
    } catch (e) {
      setAviso(["erro", mensagemDeErro(e)]);
    } finally {
      setPedindo(false);
    }
  }

  const erros = ultima?.erros ?? [];
  const avisos = ultima?.avisos ?? [];
  return (
    <div className="painel formulario">
      <div className="ig-cabeca-cartao">
        <h3 style={{ margin: 0 }}>Coleta dos dados</h3>
        <span className={`etiqueta ${rodando ? "alerta" : coleta.ultima_em ? "pronto" : "pendente"}`}>
          {rodando ? "Coletando…" : coleta.ultima_em ? "Ligada" : "Ainda não coletou"}
        </span>
      </div>
      <p className="mudo pequeno" style={{ margin: 0 }}>
        De hora em hora o sistema lê na Meta o perfil, os posts e as métricas, e a IA classifica os posts novos. A curva de seguidores
        começa no primeiro dia da coleta; as métricas da conta voltam 30 dias e as dos posts valem para os publicados nos últimos 2 anos.
      </p>
      <dl className="pares">
        <dt>Última coleta</dt><dd>{coleta.ultima_em ? `${dataHora(coleta.ultima_em)} (${haQuanto(coleta.ultima_em)})` : "—"}</dd>
        <dt>Posts guardados</dt><dd>{numero(n?.guardados)}</dd>
        <dt>Com métricas</dt><dd>{numero(n?.comMetricas)}{ultima?.posts_pendentes ? ` (${numero(ultima.posts_pendentes)} na fila)` : ""}</dd>
        <dt>Classificados pela IA</dt><dd>{numero(n?.classificados)}{ultima?.posts_a_classificar ? ` (${numero(ultima.posts_a_classificar)} na fila)` : ""}</dd>
        <dt>Dias da conta</dt><dd>{numero(n?.dias)}</dd>
        <dt>Público</dt><dd>{n?.publico ? `${numero(n.publico)} retratos` : "—"}</dd>
      </dl>
      {erros.length > 0 && (
        <details className="pequeno">
          <summary>{erros.length === 1 ? "1 erro" : `${erros.length} erros`} na última coleta{ultima?.parou ? ` (parou: ${ultima.parou})` : ""}</summary>
          <ul className="mudo">{erros.map((e, i) => <li key={i}>{e}</li>)}</ul>
        </details>
      )}
      {avisos.length > 0 && (
        <details className="pequeno">
          <summary>Avisos da Meta</summary>
          <ul className="mudo">{avisos.map((a, i) => <li key={i}>{a}</li>)}</ul>
        </details>
      )}
      {aviso && <p className={aviso[0] === "ok" ? "aviso-ok" : "aviso-erro"} role="status" style={{ margin: 0 }}>{aviso[1]}</p>}
      <div>
        <button type="button" className="botao secundario" disabled={pedindo || rodando} onClick={coletar}>
          {rodando ? "Coletando…" : pedindo ? "Pedindo…" : "Coletar agora"}
        </button>
      </div>
    </div>
  );
}

export default function Instagram() {
  const { versao } = useSessao();
  const [rodada, setRodada] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);
  const recarregar = useCallback(() => setRodada((n) => n + 1), []);
  const { dados: config, erro } = useCarregar(
    async () => exigir(await supabase.from("mkt_config").select("*").eq("id", true).maybeSingle()),
    [versao, rodada],
  );
  const contaLigada = Boolean(config?.instagram_id) && ["conectado", "incompleto"].includes(config?.situacao);
  // Os dados da Análise são lidos uma vez e de novo a cada coleta terminada.
  const { dados: analise, erro: erroDaAnalise } = useCarregar(
    async () => (contaLigada ? carregarAnalise() : null),
    [versao, contaLigada, config?.coleta?.ultima_em],
  );
  const [abaEscolhida, setAbaEscolhida] = useState(() => {
    try {
      return sessionStorage.getItem("ig-aba") || "visao";
    } catch {
      return "visao";
    }
  });
  const [postAberto, setPostAberto] = useState(null);
  const escolherAba = (id) => {
    setAbaEscolhida(id);
    try {
      sessionStorage.setItem("ig-aba", id);
    } catch {
      // sem sessionStorage: a aba só não fica guardada
    }
  };

  if (config === undefined) {
    return <section className="vista"><Erro mensagem={erro} /><Carregando /></section>;
  }

  async function conferir() {
    setOcupado(true);
    setAviso(null);
    try {
      const r = await chamarMarketing("conferir_conexao");
      if (r.sem_token) setAviso(["erro", "Ainda não há token. Siga o passo 4 abaixo e depois clique em Conferir de novo."]);
      else if (r.situacao === "conectado") {
        const depois = (r.faltando ?? []).length > 0;
        setAviso(["ok", `Tudo certo: @${r.conta?.username} conectado.${depois ? " A permissão dos avisos da Página só entra na etapa do atendimento." : ""}`]);
      }
      else setAviso(["erro", r.erro ?? "A conexão está incompleta. Veja abaixo o que falta."]);
    } catch (e) {
      setAviso(["erro", mensagemDeErro(e)]);
    } finally {
      setOcupado(false);
      setRodada((n) => n + 1);
    }
  }

  const c = config ?? {};
  const [rotulo, cor] = SITUACAO[c.situacao] ?? SITUACAO.nao_conectado;
  const conferido = Boolean(c.conferido_em);
  const concedidas = new Set(c.permissoes ?? []);
  const temToken = conferido && !(c.situacao === "nao_conectado" && /token/i.test(c.ultimo_erro ?? ""));
  const ligada = Boolean(c.instagram_id) && ["conectado", "incompleto"].includes(c.situacao);
  const todasPermissoes = PERMISSOES.every(([p]) => concedidas.has(p) || SO_PARA_O_ATENDIMENTO.has(p));
  const aba = ligada ? abaEscolhida : "conexao";

  return (
    <section className="vista larga" aria-labelledby="t-instagram">
      <div className="cabeca-vista">
        <div>
          <h2 id="t-instagram">Instagram</h2>
          <p>
            A central do Instagram da LFG: análise, produção de conteúdo e atendimento. Só o gestor vê esta tela.{" "}
            {ligada ? "A conta está ligada pela API oficial da Meta." : "Primeiro passo: ligar o sistema à conta pela API oficial da Meta."}
          </p>
        </div>
        <div className="acoes-cabeca">
          <button type="button" className="botao" disabled={ocupado} onClick={conferir}>
            {ocupado ? "Conferindo…" : conferido ? "Conferir de novo" : "Conferir conexão"}
          </button>
        </div>
      </div>
      {aviso && <p className={aviso[0] === "ok" ? "aviso-ok" : "aviso-erro"} role="status" style={{ margin: 0 }}>{aviso[1]}</p>}
      <Erro mensagem={erro} />

      {ligada && <Segmento rotulo="Partes da central do Instagram" opcoes={ABAS} valor={aba} aoMudar={escolherAba} />}

      {aba !== "conexao" && (
        <>
          <Erro mensagem={erroDaAnalise} />
          {!analise ? <Carregando /> : (
            <div className="ig-aba" key={aba}>
              {aba === "visao" && <VisaoGeral dados={analise} config={c} aoAbrirPost={setPostAberto} />}
              {aba === "posts" && <PostsDoInstagram dados={analise} aoAbrirPost={setPostAberto} />}
              {aba === "funciona" && <OQueFunciona dados={analise} />}
              {aba === "publico" && <Publico dados={analise} />}
            </div>
          )}
          {postAberto && analise && <DetalheDoPost post={postAberto} imoveis={analise.imoveis} aoFechar={() => setPostAberto(null)} />}
        </>
      )}

      {aba === "conexao" && <>
      <div className="ig-grade">
        <div className="painel formulario">
          <div className="ig-cabeca-cartao">
            <h3 style={{ margin: 0 }}>Conexão com a Meta</h3>
            <span className={`etiqueta ${cor}`}>{rotulo}</span>
          </div>
          {c.instagram_id ? (
            <div className="ig-conta">
              {c.foto_url
                ? <img src={c.foto_url} alt="" referrerPolicy="no-referrer" width="56" height="56" />
                : <span className="avatar" aria-hidden="true">IG</span>}
              <div>
                <b>@{c.usuario}</b>
                {c.nome && <div className="mudo pequeno">{c.nome}</div>}
              </div>
            </div>
          ) : (
            <p className="mudo pequeno" style={{ margin: 0 }}>
              {conferido ? "Nenhuma conta do Instagram encontrada ainda." : "Ainda não conferido. Depois de fazer os passos abaixo, clique em Conferir conexão."}
            </p>
          )}
          <dl className="pares">
            <dt>Seguidores</dt><dd><b>{numero(c.seguidores)}</b></dd>
            <dt>Posts</dt><dd>{numero(c.posts)}</dd>
            <dt>Página do Facebook</dt><dd>{c.pagina_nome ?? "—"}</dd>
            <dt>Última conferência</dt><dd>{conferido ? `${dataHora(c.conferido_em)} (${haQuanto(c.conferido_em)})` : "—"}</dd>
          </dl>
          {c.ultimo_erro && <p className="pequeno texto-alerta" style={{ margin: 0 }}>{c.ultimo_erro}</p>}
        </div>

        <div className="painel">
          <h3>Permissões do token</h3>
          <ul className="ig-permissoes">
            {PERMISSOES.map(([p, paraQue]) => {
              const tem = concedidas.has(p);
              const depois = !tem && SO_PARA_O_ATENDIMENTO.has(p);
              return (
                <li key={p}>
                  <span className={`etiqueta ${!conferido || !temToken || depois ? "pendente" : tem ? "pronto" : "alerta"}`}>
                    {!conferido || !temToken ? "—" : tem ? "Concedida" : depois ? "Depois" : "Falta"}
                  </span>
                  <div>
                    <div>{paraQue}</div>
                    <code className="mudo pequeno">{p}</code>
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="mudo pequeno" style={{ margin: "10px 0 0" }}>"Depois" é a permissão dos avisos da Página: ela só entra na etapa do atendimento. Direct e comentários do público só chegam depois da revisão da Meta (Acesso Avançado).</p>
        </div>
      </div>

      {ligada && <CartaoDaColeta config={c} recarregar={recarregar} />}

      <div className="painel">
        <h3>Passo a passo na Meta</h3>
        <p className="mudo pequeno" style={{ marginTop: 0 }}>O que precisa ser feito uma vez, por quem administra as contas da LFG. Toque em cada passo para ver como.</p>
        <ol className="ig-passos">
          <PassoDaMeta feito={Boolean(c.instagram_id)} titulo="1. Conta Empresa ligada à Página">
            No app do Instagram, confira que @lfg_imoveis é conta profissional do tipo <b>Empresa</b> (não Criador) e que está ligada à Página da LFG no Facebook.
          </PassoDaMeta>
          <PassoDaMeta feito={Boolean(c.pagina_id)} titulo="2. Página e Instagram no Portfólio Empresarial">
            Em business.facebook.com, no portfólio da LFG: Contas → Páginas e Contas → Contas do Instagram. As duas precisam estar lá.
          </PassoDaMeta>
          <PassoDaMeta feito={concedidas.has("instagram_basic")} titulo="3. Instagram no app da Meta">
            Em developers.facebook.com, no app "claudin", adicione o caso de uso do Instagram (gerenciar mensagens e conteúdo, com login do Facebook). Se a opção não aparecer, avise: criamos um app novo no mesmo portfólio.
          </PassoDaMeta>
          <PassoDaMeta feito={temToken} titulo="4. Token do usuário do sistema">
            Configurações do negócio → Usuários do sistema → crie um usuário (Funcionário) só para o Instagram → Atribuir ativos: a Página, a conta do Instagram e o app, com controle total.
            Depois, Gerar token: app "claudin", validade <b>Nunca</b>, com as permissões da lista ao lado (a dos avisos da Página só na etapa do atendimento).
            Cole o token no Supabase como segredo <code>INSTAGRAM_TOKEN</code> (Edge Functions → Secrets). Não mande o token por mensagem.
          </PassoDaMeta>
          <PassoDaMeta feito={conferido && todasPermissoes} titulo="5. Conferir aqui">
            Clique em <b>Conferir conexão</b>. Se faltar alguma permissão, gere o token de novo marcando a que falta e troque o segredo.
          </PassoDaMeta>
        </ol>
      </div>

      <div className="painel">
        <h3>O que vem depois</h3>
        <ol className="ig-fases pequeno">
          <li><b>Análise:</b> visão geral, posts, o que funciona e público já estão nas abas acima. Faltam concorrentes, limpeza de seguidores e aprendizados.</li>
          <li><b>Produção de conteúdo:</b> carrossel e Reels a partir dos imóveis, legendas, calendário e aprovação antes de publicar.</li>
          <li><b>Atendimento:</b> Direct e comentários com a Thais, depois da revisão da Meta.</li>
        </ol>
      </div>
      </>}
    </section>
  );
}
