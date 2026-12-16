-- Site: destaque de corretores, banner ligado a empreendimento/imóvel e dados
-- novos dos cards de empreendimento.
--   * corretores.destaque_site: só quem tem o destaque ligado aparece em "Nossa
--     equipe" no site. Não mexe no acesso ao sistema nem na página /corretor.
--     Só o gestor (sou_gestor_pleno) liga ou desliga: RPC destacar_no_site e um
--     gatilho que recusa a troca por qualquer outro caminho. Começa ligado para
--     quem está ativo hoje, para o site não mudar no dia.
--   * banners_site: o banner pode apontar para um empreendimento ou um imóvel
--     (foto, nome e link vêm do cadastro) e ganha uma etiqueta ("LANÇAMENTO").
--     A imagem própria passa a ser opcional quando há vínculo.
--   * empreendimentos: conclusão (mês/ano), área privativa, dormitórios e suítes
--     de/até, para o card do site.
--   * site_dados manda os campos novos ao gerador do site.

-- 1) Destaque de corretores no site ------------------------------------------
alter table public.corretores add column if not exists destaque_site boolean not null default false;
update public.corretores set destaque_site = true where ativo and not destaque_site;

create or replace function interno.destaque_so_gestor()
 returns trigger
 language plpgsql
 set search_path to ''
as $$
begin
  -- Sem usuário logado (migração, tarefas do sistema) passa; logado, só o gestor.
  if new.destaque_site is distinct from old.destaque_site
     and (select auth.uid()) is not null and not interno.sou_gestor_pleno() then
    raise exception 'Só o gestor muda o destaque no site';
  end if;
  return new;
end;
$$;
drop trigger if exists corretores_destaque_so_gestor on public.corretores;
create trigger corretores_destaque_so_gestor before update of destaque_site on public.corretores
  for each row execute function interno.destaque_so_gestor();

create or replace function public.destacar_no_site(p_id uuid, p_ligado boolean)
 returns boolean
 language plpgsql
 security definer
 set search_path to ''
as $$
begin
  if not interno.sou_gestor_pleno() then
    raise exception 'Só o gestor muda o destaque no site';
  end if;
  update public.corretores set destaque_site = coalesce(p_ligado, false) where id = p_id;
  if not found then
    raise exception 'Pessoa não encontrada';
  end if;
  return coalesce(p_ligado, false);
end;
$$;
revoke all on function public.destacar_no_site(uuid, boolean) from public, anon;
grant execute on function public.destacar_no_site(uuid, boolean) to authenticated;

-- 2) Banners ligados a empreendimento ou imóvel ------------------------------
alter table public.banners_site
  add column if not exists empreendimento_id uuid references public.empreendimentos (id) on delete cascade,
  add column if not exists imovel_codigo text check (imovel_codigo is null or length(imovel_codigo) <= 40),
  add column if not exists etiqueta text check (etiqueta is null or length(etiqueta) <= 30);
alter table public.banners_site alter column imagem_url drop not null;
alter table public.banners_site drop constraint if exists banners_site_tem_imagem;
alter table public.banners_site add constraint banners_site_tem_imagem
  check (imagem_url is not null or empreendimento_id is not null or imovel_codigo is not null);

create or replace function public.salvar_banners(p_banners jsonb)
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_item jsonb;
  v_n integer := 0;
  v_emp uuid;
  v_imovel text;
begin
  if not interno.sou_gestor_pleno() then
    raise exception 'Só o gestor muda os banners do site';
  end if;
  if jsonb_typeof(p_banners) <> 'array' or jsonb_array_length(p_banners) > 12 then
    raise exception 'Até 12 banners';
  end if;
  delete from public.banners_site where true;
  for v_item in select * from jsonb_array_elements(p_banners) loop
    v_n := v_n + 1;
    v_emp := nullif(v_item ->> 'empreendimento_id', '')::uuid;
    v_imovel := nullif(trim(v_item ->> 'imovel_codigo'), '');
    if v_emp is not null and v_imovel is not null then
      raise exception 'Banner %: escolha um empreendimento ou um imóvel, não os dois', v_n;
    end if;
    if v_emp is not null and not exists (select 1 from public.empreendimentos where id = v_emp) then
      raise exception 'Banner %: empreendimento não encontrado', v_n;
    end if;
    if v_imovel is not null and not exists (select 1 from public.imoveis where codigo = v_imovel) then
      raise exception 'Banner %: não achei o imóvel de código %', v_n, v_imovel;
    end if;
    begin
      insert into public.banners_site (ordem, ativo, imagem_url, imagem_celular_url, titulo, texto, botao, link, empreendimento_id, imovel_codigo, etiqueta)
      values (
        v_n, coalesce((v_item ->> 'ativo')::boolean, true), nullif(trim(v_item ->> 'imagem_url'), ''),
        nullif(trim(v_item ->> 'imagem_celular_url'), ''), nullif(trim(v_item ->> 'titulo'), ''),
        nullif(trim(v_item ->> 'texto'), ''), nullif(trim(v_item ->> 'botao'), ''), nullif(trim(v_item ->> 'link'), ''),
        v_emp, v_imovel, nullif(trim(v_item ->> 'etiqueta'), '')
      );
    exception when check_violation or not_null_violation then
      raise exception 'Banner %: precisa de imagem ou de um empreendimento/imóvel; o link começa com https:// ou com /; etiqueta até 30 letras, título até 90, texto até 200 e botão até 40', v_n;
    end;
  end loop;
  return v_n;
end;
$$;
revoke all on function public.salvar_banners(jsonb) from public, anon;
grant execute on function public.salvar_banners(jsonb) to authenticated;

-- 3) Dados novos do card de empreendimento -----------------------------------
alter table public.empreendimentos
  add column if not exists conclusao date,
  add column if not exists area_min numeric check (area_min is null or area_min > 0),
  add column if not exists area_max numeric check (area_max is null or area_max > 0),
  add column if not exists dormitorios_min smallint check (dormitorios_min is null or dormitorios_min between 0 and 20),
  add column if not exists dormitorios_max smallint check (dormitorios_max is null or dormitorios_max between 0 and 20),
  add column if not exists suites_min smallint check (suites_min is null or suites_min between 0 and 20),
  add column if not exists suites_max smallint check (suites_max is null or suites_max between 0 and 20);
alter table public.empreendimentos drop constraint if exists empreendimentos_faixas_em_ordem;
alter table public.empreendimentos add constraint empreendimentos_faixas_em_ordem check (
  (area_min is null or area_max is null or area_min <= area_max)
  and (dormitorios_min is null or dormitorios_max is null or dormitorios_min <= dormitorios_max)
  and (suites_min is null or suites_max is null or suites_min <= suites_max)
);

create or replace function public.salvar_empreendimento(p_id uuid, p_dados jsonb)
 returns uuid
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_id uuid;
  v_slug text := lower(trim(coalesce(p_dados ->> 'slug', '')));
  v_fotos text[];
  v_plantas text[];
  v_conclusao text := nullif(trim(coalesce(p_dados ->> 'conclusao', '')), '');
begin
  if not interno.sou_gestor() then
    raise exception 'Só o gestor ou o administrativo cadastram empreendimentos';
  end if;
  if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'Endereço da página inválido: use letras minúsculas, números e hífen (ex.: atmosphere)';
  end if;
  if v_conclusao is not null and v_conclusao !~ '^\d{4}-\d{2}(-\d{2})?$' then
    raise exception 'Confira a conclusão: mês e ano';
  end if;
  select coalesce(array_agg(u), '{}') into v_fotos from jsonb_array_elements_text(coalesce(p_dados -> 'fotos', '[]')) u where u ~ '^https://';
  select coalesce(array_agg(u), '{}') into v_plantas from jsonb_array_elements_text(coalesce(p_dados -> 'plantas', '[]')) u where u ~ '^https://';
  if cardinality(v_fotos) > 40 or cardinality(v_plantas) > 20 then
    raise exception 'Até 40 fotos e 20 plantas por empreendimento';
  end if;
  begin
    if p_id is null then
      insert into public.empreendimentos (slug, nome) values (v_slug, trim(p_dados ->> 'nome')) returning id into v_id;
    else
      v_id := p_id;
      if not exists (select 1 from public.empreendimentos where id = v_id) then
        raise exception 'Empreendimento não encontrado';
      end if;
    end if;
    update public.empreendimentos set
      slug = v_slug,
      nome = trim(p_dados ->> 'nome'),
      construtora = nullif(trim(p_dados ->> 'construtora'), ''),
      tipo = coalesce(nullif(p_dados ->> 'tipo', ''), 'loteamento'),
      status = coalesce(nullif(p_dados ->> 'status', ''), 'lancamento'),
      bairro = nullif(trim(p_dados ->> 'bairro'), ''),
      endereco = nullif(trim(p_dados ->> 'endereco'), ''),
      cidade = coalesce(nullif(trim(p_dados ->> 'cidade'), ''), 'Campo Grande'),
      uf = upper(coalesce(nullif(trim(p_dados ->> 'uf'), ''), 'MS')),
      previsao_entrega = nullif(trim(p_dados ->> 'previsao_entrega'), ''),
      metragens = nullif(trim(p_dados ->> 'metragens'), ''),
      preco_a_partir = nullif(p_dados ->> 'preco_a_partir', '')::numeric,
      resumo = nullif(trim(p_dados ->> 'resumo'), ''),
      descricao = nullif(trim(p_dados ->> 'descricao'), ''),
      lazer = interno.lista_limpa(array(select jsonb_array_elements_text(coalesce(p_dados -> 'lazer', '[]')))),
      diferenciais = interno.lista_limpa(array(select jsonb_array_elements_text(coalesce(p_dados -> 'diferenciais', '[]')))),
      fotos = v_fotos,
      plantas = v_plantas,
      video_url = nullif(trim(p_dados ->> 'video_url'), ''),
      latitude = nullif(p_dados ->> 'latitude', '')::numeric,
      longitude = nullif(p_dados ->> 'longitude', '')::numeric,
      link_oficial = nullif(trim(p_dados ->> 'link_oficial'), ''),
      campanha_ia_id = nullif(p_dados ->> 'campanha_ia_id', '')::uuid,
      ativo = coalesce((p_dados ->> 'ativo')::boolean, true),
      ordem = coalesce(nullif(p_dados ->> 'ordem', '')::integer, 0),
      conclusao = date_trunc('month', (left(v_conclusao, 7) || '-01')::date)::date,
      area_min = nullif(p_dados ->> 'area_min', '')::numeric,
      area_max = nullif(p_dados ->> 'area_max', '')::numeric,
      dormitorios_min = nullif(p_dados ->> 'dormitorios_min', '')::smallint,
      dormitorios_max = nullif(p_dados ->> 'dormitorios_max', '')::smallint,
      suites_min = nullif(p_dados ->> 'suites_min', '')::smallint,
      suites_max = nullif(p_dados ->> 'suites_max', '')::smallint,
      atualizado_em = now(),
      atualizado_por = interno.meu_corretor_id()
    where id = v_id;
  exception
    when unique_violation then raise exception 'Já existe um empreendimento com o endereço "%"', v_slug;
    when check_violation then raise exception 'Confira os campos: nome de 2 a 80 letras, links começando com https://, textos dentro do tamanho e o "de" menor ou igual ao "até"';
    when invalid_text_representation or numeric_value_out_of_range then raise exception 'Confira os números: preço, áreas, dormitórios, suítes, latitude e longitude';
    when invalid_datetime_format or datetime_field_overflow then raise exception 'Confira a conclusão: mês e ano';
  end;
  return v_id;
end;
$$;
revoke all on function public.salvar_empreendimento(uuid, jsonb) from public, anon;
grant execute on function public.salvar_empreendimento(uuid, jsonb) to authenticated;

-- 4) Dados públicos do site com os campos novos ------------------------------
create or replace function public.site_dados()
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $$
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
    ), '[]'::jsonb)
  );
$$;
