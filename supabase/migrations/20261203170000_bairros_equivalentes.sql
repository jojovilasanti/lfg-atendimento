-- Bairros escritos de formas diferentes que são o mesmo bairro (ex.: "Montevidéu" e
-- "Jardim Montevidéu"). Maiúsculas, minúsculas e acentos o sistema já junta sozinho;
-- aqui ficam só os nomes realmente diferentes. O imóvel nunca é editado (o Univen
-- sobrescreve): a junção acontece na hora da busca, no painel e no site.
-- de_chave: o nome "de" em minúsculas, sem acento, com hífens (igual ao slug do site).

create table if not exists public.bairros_equivalentes (
  de_chave text primary key check (de_chave ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(de_chave) <= 60),
  de_nome text not null check (length(trim(de_nome)) between 1 and 80),
  para_nome text not null check (length(trim(para_nome)) between 1 and 80),
  criado_em timestamptz not null default now(),
  criado_por uuid default auth.uid()
);

alter table public.bairros_equivalentes enable row level security;

drop policy if exists "Equipe vê os bairros equivalentes" on public.bairros_equivalentes;
create policy "Equipe vê os bairros equivalentes" on public.bairros_equivalentes for select to authenticated using (true);

drop policy if exists "Gestor inclui bairros equivalentes" on public.bairros_equivalentes;
create policy "Gestor inclui bairros equivalentes" on public.bairros_equivalentes for insert to authenticated
  with check ((select interno.sou_gestor_pleno()));

drop policy if exists "Gestor tira bairros equivalentes" on public.bairros_equivalentes;
create policy "Gestor tira bairros equivalentes" on public.bairros_equivalentes for delete to authenticated
  using ((select interno.sou_gestor_pleno()));

revoke all on public.bairros_equivalentes from anon;
grant select, insert, delete on public.bairros_equivalentes to authenticated;

-- O site recebe os equivalentes junto com os outros dados (e se refaz quando mudam).
create or replace function public.site_dados()
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  select jsonb_build_object(
    'config', (select c.valor from public.configuracoes c where c.chave = 'site'),
    'empresa', (select c.valor - 'api' from public.configuracoes c where c.chave = 'empresa'),
    'equipe', coalesce((
      select jsonb_agg(jsonb_build_object(
        'nome', r.nome, 'papel', r.papel::text, 'creci', r.creci, 'foto_url', r.foto_url,
        'slug', case when r.papel::text <> 'administrativo' then r.slug end,
        'whatsapp', case when r.papel::text <> 'administrativo' then r.whatsapp end,
        'destaque', r.destaque_site
      ) order by (r.papel::text = 'gestor') desc, r.nome)
      from public.corretores r
      where r.ativo
    ), '[]'::jsonb),
    'imoveis', coalesce((
      select jsonb_agg(jsonb_build_object(
        'codigo', i.codigo, 'referencia', i.referencia, 'tipo', i.tipo, 'titulo', i.titulo, 'descricao', i.descricao,
        'venda', i.venda, 'locacao', i.locacao, 'valor_venda', i.valor_venda, 'valor_locacao', i.valor_locacao,
        'valor_condominio', i.valor_condominio, 'valor_iptu', i.valor_iptu,
        'dormitorios', i.dormitorios, 'suites', i.suites, 'banheiros', i.banheiros, 'vagas', i.vagas,
        'area_construida', i.area_construida, 'area_terreno', i.area_terreno, 'area_util', i.area_util,
        'bairro', i.bairro, 'cidade', i.cidade, 'uf', i.uf, 'link_site', i.link_site,
        'foto_principal', i.foto_principal, 'foto_mini', i.foto_mini, 'fotos', to_jsonb(i.fotos),
        'aceita_financiamento', i.aceita_financiamento = 1, 'aceita_pet', i.aceita_pet, 'mobiliado', i.mobiliado,
        'origem', i.origem, 'captador', i.captador,
        'lat', round(nullif(i.latitude, 0)::numeric, 2), 'lng', round(nullif(i.longitude, 0)::numeric, 2),
        'corretor', (
          select jsonb_build_object('nome', r.nome, 'creci', r.creci, 'foto_url', r.foto_url, 'slug', r.slug)
          from public.corretores r
          where r.ativo and i.captador is not null
            and (lower(r.nome_no_univen) = lower(i.captador) or lower(r.nome) = lower(i.captador))
          order by (lower(r.nome_no_univen) = lower(i.captador)) desc nulls last
          limit 1
        ),
        'comodidades', (
          select coalesce(jsonb_agg(k.key), '[]'::jsonb)
          from jsonb_each_text(i.caracteristicas) k
          where k.value = '1' and k.key in (
            'Piscina', 'Arealazer', 'Varandagourmet', 'Gourmet', 'Portaria24horas', 'Quintal', 'Varanda', 'Arcondicionado',
            'Armariocozinha', 'Lavanderia', 'Suitemaster', 'Murado', 'Portaoeletronico', 'Alarme', 'Interforne', 'Salafesta',
            'Porcelanato', 'Copa', 'Banheiroauxiliar'
          )
        ),
        'atualizado', i.atualizado_univen
      ) order by i.atualizado_univen desc nulls last, i.codigo)
      from public.imoveis i
      where i.ativo
    ), '[]'::jsonb),
    'empreendimentos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'slug', m.slug, 'nome', m.nome, 'construtora', m.construtora, 'tipo', m.tipo, 'status', m.status,
        'bairro', m.bairro, 'endereco', m.endereco, 'cidade', m.cidade, 'uf', m.uf,
        'previsao_entrega', m.previsao_entrega, 'metragens', m.metragens, 'preco_a_partir', m.preco_a_partir,
        'resumo', m.resumo, 'descricao', m.descricao, 'lazer', to_jsonb(m.lazer), 'diferenciais', to_jsonb(m.diferenciais),
        'fotos', to_jsonb(m.fotos), 'plantas', to_jsonb(m.plantas), 'video_url', m.video_url,
        'latitude', m.latitude, 'longitude', m.longitude, 'link_oficial', m.link_oficial,
        'conclusao', to_char(m.conclusao, 'YYYY-MM'), 'area_min', m.area_min, 'area_max', m.area_max,
        'dormitorios_min', m.dormitorios_min, 'dormitorios_max', m.dormitorios_max,
        'suites_min', m.suites_min, 'suites_max', m.suites_max
      ) order by m.ordem, m.nome)
      from public.empreendimentos m
      where m.ativo
    ), '[]'::jsonb),
    'banners', coalesce((
      select jsonb_agg(jsonb_build_object(
        'imagem_url', b.imagem_url, 'imagem_celular_url', b.imagem_celular_url,
        'titulo', b.titulo, 'texto', b.texto, 'botao', b.botao, 'link', b.link, 'etiqueta', b.etiqueta,
        'empreendimento', (select m.slug from public.empreendimentos m where m.id = b.empreendimento_id),
        'imovel_codigo', b.imovel_codigo
      ) order by b.ordem)
      from public.banners_site b
      where b.ativo
    ), '[]'::jsonb),
    'bairros_equivalentes', coalesce((
      select jsonb_agg(jsonb_build_object('de', q.de_chave, 'para', q.para_nome) order by q.de_chave)
      from public.bairros_equivalentes q
    ), '[]'::jsonb)
  );
$function$;
