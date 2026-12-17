// Leitura dos dados da Análise do Instagram. As tabelas mkt_ só devolvem
// linhas para o gestor (RLS no banco); a tela já é só dele.
import { exigir, supabase } from "../supabase.js";

const COLUNAS_DO_POST =
  "id, tipo, produto, publicado_em, link, codigo, miniatura_url, filhos, curtidas, comentarios, metricas, metricas_em, imovel_referencia, abertura, classificacao, classificacao_versao, removido_em";

export async function carregarAnalise() {
  const [posts, dias, publico] = await Promise.all([
    supabase.from("mkt_posts").select(COLUNAS_DO_POST).is("removido_em", null).order("publicado_em", { ascending: false }).limit(3000).then(exigir),
    supabase.from("mkt_conta_diaria").select("dia, seguidores, metricas").order("dia").limit(1000).then(exigir),
    supabase.from("mkt_publico").select("tipo, recorte, referencia, periodo, dados, coletado_em").order("referencia", { ascending: false }).limit(500).then(exigir),
  ]);
  const referencias = [...new Set(posts.map((p) => p.imovel_referencia).filter(Boolean))];
  const imoveis = new Map();
  for (let i = 0; i < referencias.length; i += 200) {
    const lote = await supabase.from("imoveis").select("referencia, codigo, titulo, bairro, tipo, valor_venda, valor_locacao")
      .in("referencia", referencias.slice(i, i + 200)).then(exigir);
    for (const imovel of lote) imoveis.set(imovel.referencia, imovel);
  }
  return { posts, dias, publico, imoveis };
}

// A legenda inteira só é lida quando o gestor abre um post.
export async function carregarLegenda(id) {
  const linha = await supabase.from("mkt_posts").select("legenda, classificacao_erro").eq("id", id).maybeSingle().then(exigir);
  return linha ?? {};
}
