-- Match LFG, etapa 2 (docs/match/ESPECIFICACAO.md, "Swipe e etiquetas"):
-- etiquetas de cada imóvel de venda, geradas das características do Univen,
-- revisão pelo captador na ficha do imóvel e relatório do que falta no estoque.
--
-- As chaves de caracteristicas foram conferidas em 08/12/2026 (sempre "1"). O
-- Univen repete algumas com o prefixo Empre (EmpreArcondicionado...): contam igual.
-- Nada muda em imoveis: tudo fica em match_imovel_perfil.

-- Etiquetas que o match conhece. O nome que aparece na tela fica no painel.
create or replace function interno.etiquetas_validas_do_match() returns text[]
language sql immutable set search_path = ''
as $$
  select array['piscina', 'area_gourmet', 'quintal', 'condominio', 'terrea', 'sobrado',
    'mobiliado', 'suite_master', 'ar_condicionado', 'aceita_pet', 'lazer_completo']::text[];
$$;

-- Regra automática de cada etiqueta (sem revisão do captador).
create or replace function interno.etiquetas_automaticas_do_match(i public.imoveis) returns text[]
language sql stable set search_path = ''
as $$
  with c as (
    select coalesce(i.caracteristicas, '{}'::jsonb) as k,
      i.tipo in ('CASA', 'TWO STORY HOUSE') as casa,
      i.tipo = 'TWO STORY HOUSE' or (i.tipo = 'CASA' and i.titulo ilike '%sobrado%') as sobrado
  ),
  -- Lazer do condomínio: cada item conta uma vez, mesmo repetido com Empre.
  lazer as (
    select count(*) filter (where existe) as itens
    from c, lateral (values
      (c.k->>'Piscina' = '1' or c.k->>'Piscinainfantil' = '1' or c.k->>'EmprePiscinainfantil' = '1' or c.k->>'EmprePiscinaaquecida' = '1'),
      (c.k->>'Quadrapoliesportiva' = '1'),
      (c.k->>'Sauna' = '1'),
      (c.k->>'Salafesta' = '1' or c.k->>'EmpreSalafesta' = '1' or c.k->>'EmpreSalaofesta' = '1' or c.k->>'EmpreSalaofestaadulto' = '1' or c.k->>'EmpreSalaofestaadultoinfantil' = '1'),
      (c.k->>'Salaginastica' = '1'),
      (c.k->>'Playground' = '1'),
      (c.k->>'Arealazer' = '1' or c.k->>'EmpreArealazer' = '1'),
      (c.k->>'EmpreSalaojogos' = '1' or c.k->>'EmpreLanhouse' = '1')
    ) as v(existe)
  )
  select array_remove(array[
    case when c.k->>'Piscina' = '1' or c.k->>'Piscinaprivativa' = '1' then 'piscina' end,
    case when c.k->>'Churrasqueira' = '1' or c.k->>'Gourmet' = '1' or c.k->>'Varandagourmet' = '1' or c.k->>'EmpreGourmet' = '1' then 'area_gourmet' end,
    case when c.casa and (c.k->>'Quintal' = '1' or coalesce(i.area_terreno, 0) - coalesce(i.area_construida, 0) >= 50) and coalesce(i.area_construida, 0) > 0 then 'quintal' end,
    case when c.casa and (c.k->>'Condominio' = '1' or coalesce(i.valor_condominio, 0) > 0 or coalesce(trim(c.k->>'Condominionome'), '') <> '') then 'condominio' end,
    case when i.tipo = 'CASA' and not c.sobrado then 'terrea' end,
    case when c.sobrado then 'sobrado' end,
    case when i.mobiliado or i.mobilia in ('mobiliado', 'semi') or c.k->>'Semimobiliado' = '1' or c.k->>'EmpreMobiliado' = '1' then 'mobiliado' end,
    case when c.k->>'Suitemaster' = '1' then 'suite_master' end,
    case when c.k->>'Arcondicionado' = '1' or c.k->>'EmpreArcondicionado' = '1' then 'ar_condicionado' end,
    case when i.aceita_pet then 'aceita_pet' end,
    case when lazer.itens >= 3 then 'lazer_completo' end
  ]::text[], null)
  from c, lazer;
$$;

-- Cria a linha de cada imóvel de venda disponível e refaz as etiquetas
-- automáticas. Etiquetas revisadas por alguém (revisado_por) não mudam sozinhas.
-- Permuta e "mostrar no match" nunca mudam sozinhos.
create or replace function interno.atualizar_etiquetas_do_match() returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_gravados integer;
begin
  with gravados as (
    insert into public.match_imovel_perfil as p (codigo, etiquetas)
    select i.codigo, interno.etiquetas_automaticas_do_match(i)
    from public.imoveis i
    where i.ativo and i.venda and i.situacao = 'disponivel' and i.valor_venda > 0
    on conflict (codigo) do update set etiquetas = excluded.etiquetas, atualizado_em = now()
      where p.revisado_por is null and p.etiquetas is distinct from excluded.etiquetas
    returning 1
  )
  select count(*)::integer into v_gravados from gravados;
  return v_gravados;
end;
$$;
revoke all on function interno.atualizar_etiquetas_do_match() from public, anon, authenticated;

-- Revisão na ficha do imóvel: gestor, administrativo ou o captador do imóvel
-- (a mesma regra de salvar_ajuste_portal). p_automatico volta às etiquetas da
-- regra e deixa o sistema atualizá-las de novo.
create or replace function public.salvar_perfil_do_match(
  p_codigo text, p_etiquetas text[], p_aceita_permuta boolean, p_tipos_permuta text[],
  p_ativo_no_match boolean, p_automatico boolean default false
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_imovel public.imoveis;
  v_etiquetas text[];
  v_tipos text[];
  v_perfil public.match_imovel_perfil;
begin
  select * into v_imovel from public.imoveis where codigo = p_codigo;
  if v_imovel.codigo is null then
    raise exception 'Imóvel não encontrado';
  end if;
  if not (interno.sou_gestor() or interno.corretor_do_captador(v_imovel.captador) = interno.meu_corretor_id()) then
    raise exception 'Só o gestor, o administrativo ou o captador do imóvel mudam o match';
  end if;
  if not coalesce(v_imovel.venda, false) then
    raise exception 'Só imóveis à venda entram no match';
  end if;

  if p_automatico then
    v_etiquetas := interno.etiquetas_automaticas_do_match(v_imovel);
  else
    select coalesce(array_agg(distinct e order by e), '{}') into v_etiquetas from unnest(coalesce(p_etiquetas, '{}')) e;
    if not v_etiquetas <@ interno.etiquetas_validas_do_match() then
      raise exception 'Etiqueta desconhecida';
    end if;
  end if;

  select coalesce(array_agg(distinct t order by t), '{}') into v_tipos from unnest(coalesce(p_tipos_permuta, '{}')) t;
  if not v_tipos <@ array['imovel', 'carro', 'terreno']::text[] then
    raise exception 'Tipo de permuta desconhecido';
  end if;
  if not coalesce(p_aceita_permuta, false) then
    v_tipos := '{}';
  end if;

  insert into public.match_imovel_perfil as p (codigo, etiquetas, aceita_permuta, tipos_permuta, ativo_no_match, revisado_por, atualizado_em)
  values (
    p_codigo, v_etiquetas, coalesce(p_aceita_permuta, false), v_tipos, coalesce(p_ativo_no_match, true),
    case when p_automatico then null else interno.meu_corretor_id() end, now()
  )
  on conflict (codigo) do update set
    etiquetas = excluded.etiquetas, aceita_permuta = excluded.aceita_permuta, tipos_permuta = excluded.tipos_permuta,
    ativo_no_match = excluded.ativo_no_match, revisado_por = excluded.revisado_por, atualizado_em = now()
  returning * into v_perfil;
  return to_jsonb(v_perfil);
end;
$$;
revoke all on function public.salvar_perfil_do_match(text, text[], boolean, text[], boolean, boolean) from public, anon;
grant execute on function public.salvar_perfil_do_match(text, text[], boolean, text[], boolean, boolean) to authenticated;

-- O que falta no estoque de venda para o match calcular bem (gestor e
-- administrativo). Base do relatório da etapa 2 e do painel da etapa 8.
-- Regras combinadas em 08/12/2026: IPTU -1 ou 0 é "não informado"; condomínio 0
-- é "não informado" em apartamento e em casa de condomínio; IPTU abaixo de 0,1%
-- do preço parece mensal.
create or replace function public.pendencias_do_match()
 returns table (codigo text, referencia text, tipo text, bairro text, captador text, valor_venda numeric, pendencias text[])
 language plpgsql
 stable
 security definer
 set search_path to ''
as $$
begin
  if not interno.sou_gestor() then
    raise exception 'Só o gestor e o administrativo veem este relatório';
  end if;
  return query
  select i.codigo, i.referencia, i.tipo, i.bairro, i.captador, i.valor_venda,
    array_remove(array[
      case when i.foto_principal is null and cardinality(i.fotos) = 0 then 'sem foto' end,
      case when coalesce(i.valor_iptu, 0) <= 0 then 'IPTU não informado' end,
      case when i.valor_iptu > 0 and i.valor_iptu / i.valor_venda < 0.001 then 'IPTU parece mensal' end,
      case when coalesce(i.valor_condominio, 0) <= 0
        and (i.tipo = 'APARTAMENTO' or 'condominio' = any (coalesce(p.etiquetas, '{}'))) then 'condomínio não informado' end,
      case when coalesce(i.dormitorios, 0) = 0 then 'sem quartos' end,
      case when i.tipo = 'CASA' and i.titulo not ilike '%sobrado%' and i.descricao ilike '%sobrado%' then 'cita sobrado só na descrição' end,
      case when p.codigo is null then 'sem etiquetas' end
    ]::text[], null)
  from public.imoveis i
  left join public.match_imovel_perfil p on p.codigo = i.codigo
  where i.ativo and i.venda and i.situacao = 'disponivel' and i.valor_venda > 0
    and i.tipo in ('CASA', 'APARTAMENTO', 'TWO STORY HOUSE')
  order by i.tipo, i.bairro, i.referencia;
end;
$$;
revoke all on function public.pendencias_do_match() from public, anon;
grant execute on function public.pendencias_do_match() to authenticated;

-- Primeira geração e atualização a cada hora (imóveis novos do Univen entram
-- sozinhos; o estoque sincroniza a cada 15 minutos).
select interno.atualizar_etiquetas_do_match();
select cron.schedule('etiquetas-match', '23 * * * *', 'select interno.atualizar_etiquetas_do_match()');
