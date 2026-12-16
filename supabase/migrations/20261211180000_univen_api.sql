-- Estoque mais rápido pela API do Univen 2.0 (Tokko Broker).
--
-- A lista XML da Union só é refeita uma vez por dia (por volta das 18h). A
-- função univen lê a API a cada 5 minutos e entrega aqui os imóveis criados ou
-- alterados DEPOIS da última lista, e os que saíram do Univen.
--
-- Regras para as duas fontes não brigarem:
-- 1. A lista da Union só é processada quando muda (Last-Modified diferente).
-- 2. Imóvel alterado na API depois da lista que está sendo lida fica com a
--    versão da API: a lista não sobrescreve nem desativa (se a API estiver viva).
-- 3. A API só traz imóveis alterados depois da última lista. Um imóvel que a
--    Union deixa de fora de propósito sai na lista seguinte e a API não o traz de volta.
-- 4. Se a API parar, a lista volta a mandar em tudo, como antes.

alter table public.imoveis add column if not exists modificado_univen timestamptz;
comment on column public.imoveis.modificado_univen is
  'Última alteração do imóvel vista na API do Univen (ou quando a API o tirou do site).';

create table if not exists public.sincronizacoes_api (
  id bigint generated always as identity primary key,
  iniciada_em timestamptz not null default now(),
  sucesso boolean not null default false,
  na_api integer,
  novos integer,
  atualizados integer,
  inativados integer,
  erro text
);
alter table public.sincronizacoes_api enable row level security;
revoke all on public.sincronizacoes_api from public, anon, authenticated;
grant select on public.sincronizacoes_api to authenticated;
create policy "gestor lê" on public.sincronizacoes_api for select to authenticated using (interno.sou_gestor());
grant select, insert, update, delete on public.sincronizacoes_api to service_role;

insert into public.configuracoes (chave, valor, descricao) values
  ('univen_api', '{"ativo": false}', 'Atualização do estoque pela API do Univen a cada 5 minutos (ativo, último sucesso).'),
  ('univen_xml', '{}', 'Última lista XML da Union processada (Last-Modified).')
on conflict (chave) do nothing;

-- A API está respondendo? (ligada e com sucesso nos últimos 30 minutos)
create or replace function interno.api_univen_viva()
returns boolean
language sql stable
security definer
set search_path to ''
as $$
  select coalesce((valor->>'ativo')::boolean, false)
     and coalesce((valor->>'ultimo_sucesso')::timestamptz > now() - interval '30 minutes', false)
  from public.configuracoes where chave = 'univen_api'
$$;

-- Recebe o pacote montado pela função univen (só campos públicos do anúncio).
create or replace function public.aplicar_univen_api(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_xml timestamptz := (select (valor->>'modificado')::timestamptz from public.configuracoes where chave = 'univen_xml');
  v_ativos integer;
  v_na_api integer := coalesce(jsonb_array_length(p->'imoveis'), 0);
  v_novos integer := 0;
  v_atualizados integer := 0;
  v_inativados integer := 0;
begin
  if coalesce((p->>'completa')::boolean, false) is false then
    insert into public.sincronizacoes_api (sucesso, na_api, erro)
    values (false, v_na_api, coalesce(p->>'erro', 'Pacote incompleto.'));
    return jsonb_build_object('ok', false);
  end if;

  select count(*) into v_ativos from public.imoveis where ativo and origem = 'univen';
  -- Lista vazia ou pela metade (falha da API) não mexe em nada.
  if v_na_api = 0 or (v_ativos >= 20 and v_na_api < v_ativos / 2) then
    insert into public.sincronizacoes_api (sucesso, na_api, erro)
    values (false, v_na_api, format('A API trouxe %s imóveis, mas há %s no site; nada foi alterado.', v_na_api, v_ativos));
    return jsonb_build_object('ok', false);
  end if;

  drop table if exists pg_temp.api_imoveis;
  create temporary table api_imoveis on commit drop as
  select
    x.codigo, x.modificado, x.referencia, x.tipo, x.categoria, x.finalidade, x.venda, x.locacao,
    x.valor_venda, x.valor_locacao, x.valor_condominio, x.valor_iptu, x.dormitorios, x.suites, x.banheiros, x.vagas,
    x.area_construida, x.area_terreno, x.area_util, x.bairro, x.cidade, x.uf, x.cep, x.latitude, x.longitude,
    x.titulo, x.descricao, x.link_site, x.foto_principal,
    coalesce(array(select jsonb_array_elements_text(e->'fotos')), '{}') as fotos
  from jsonb_array_elements(p->'imoveis') e
  cross join lateral jsonb_to_record(e) as x(
    codigo text, modificado timestamptz, referencia text, tipo text, categoria text, finalidade text,
    venda boolean, locacao boolean, valor_venda numeric, valor_locacao numeric, valor_condominio numeric, valor_iptu numeric,
    dormitorios integer, suites integer, banheiros integer, vagas integer,
    area_construida numeric, area_terreno numeric, area_util numeric, bairro text, cidade text, uf text, cep text,
    latitude double precision, longitude double precision, titulo text, descricao text, link_site text, foto_principal text
  )
  where x.codigo ~ '^\d+$';

  if v_xml is not null then
    -- Novos no site: criados ou alterados depois da última lista da Union.
    with novos as (
      insert into public.imoveis as i (
        codigo, referencia, tipo, categoria, finalidade, venda, locacao,
        valor_venda, valor_locacao, valor_promocional, valor_condominio, valor_iptu,
        dormitorios, suites, banheiros, vagas, area_construida, area_terreno, area_util,
        bairro, cidade, uf, cep, latitude, longitude, titulo, descricao, link_site, foto_principal, fotos,
        mobiliado, ativo, sincronizado_em, inativado_em, modificado_univen, origem
      )
      select
        a.codigo, a.referencia, a.tipo, a.categoria, a.finalidade, a.venda, a.locacao,
        a.valor_venda, a.valor_locacao, 0, a.valor_condominio, a.valor_iptu,
        a.dormitorios, a.suites, a.banheiros, a.vagas, a.area_construida, a.area_terreno, a.area_util,
        a.bairro, a.cidade, a.uf, a.cep, a.latitude, a.longitude, a.titulo, a.descricao, a.link_site, a.foto_principal, a.fotos,
        false, true, now(), null, a.modificado, 'univen'
      from api_imoveis a
      left join public.imoveis e on e.codigo = a.codigo
      where a.modificado > v_xml
        and a.link_site is not null
        and (e.codigo is null or (e.origem = 'univen' and not e.ativo))
      on conflict (codigo) do update set
        referencia = excluded.referencia, tipo = excluded.tipo, categoria = excluded.categoria,
        finalidade = excluded.finalidade, venda = excluded.venda, locacao = excluded.locacao,
        valor_venda = excluded.valor_venda, valor_locacao = excluded.valor_locacao,
        valor_condominio = excluded.valor_condominio, valor_iptu = excluded.valor_iptu,
        dormitorios = excluded.dormitorios, suites = excluded.suites, banheiros = excluded.banheiros,
        vagas = excluded.vagas, area_construida = excluded.area_construida, area_terreno = excluded.area_terreno,
        area_util = excluded.area_util, bairro = excluded.bairro, cidade = excluded.cidade, uf = excluded.uf,
        cep = excluded.cep, latitude = excluded.latitude, longitude = excluded.longitude,
        titulo = excluded.titulo, descricao = excluded.descricao, link_site = excluded.link_site,
        foto_principal = excluded.foto_principal, fotos = excluded.fotos,
        ativo = true, sincronizado_em = now(), inativado_em = null, modificado_univen = excluded.modificado_univen
      where i.origem = 'univen' and not i.ativo
      returning 1
    )
    select count(*) into v_novos from novos;

    -- Já no site e alterados depois da lista: só os campos que a API e a lista
    -- preenchem igual (preço, quartos, áreas, fotos, texto...). Tipo, link, bairro,
    -- IPTU e características continuam vindo da lista.
    with mudados as (
      update public.imoveis i set
        referencia = a.referencia, venda = a.venda, locacao = a.locacao,
        valor_venda = a.valor_venda, valor_locacao = a.valor_locacao, valor_condominio = a.valor_condominio,
        dormitorios = a.dormitorios, suites = a.suites, banheiros = a.banheiros, vagas = a.vagas,
        area_construida = a.area_construida, area_terreno = a.area_terreno, area_util = a.area_util, cep = a.cep, latitude = a.latitude, longitude = a.longitude,
        titulo = coalesce(a.titulo, i.titulo), descricao = coalesce(a.descricao, i.descricao),
        foto_principal = coalesce(a.foto_principal, i.foto_principal),
        fotos = case when cardinality(a.fotos) > 0 then a.fotos else i.fotos end,
        sincronizado_em = now(), modificado_univen = a.modificado
      from api_imoveis a
      where i.codigo = a.codigo and i.origem = 'univen' and i.ativo
        and a.modificado > v_xml
        and i.modificado_univen is distinct from a.modificado
      returning 1
    )
    select count(*) into v_atualizados from mudados;
  end if;

  -- Saíram do Univen: some do site na hora.
  update public.imoveis i set ativo = false, inativado_em = now(), modificado_univen = now()
  where i.origem = 'univen' and i.ativo
    and not exists (select 1 from api_imoveis a where a.codigo = i.codigo);
  get diagnostics v_inativados = row_count;

  update public.configuracoes
  set valor = valor || jsonb_build_object('ultimo_sucesso', now()), atualizado_em = now()
  where chave = 'univen_api';

  delete from public.sincronizacoes_api where iniciada_em < now() - interval '30 days';

  insert into public.sincronizacoes_api (sucesso, na_api, novos, atualizados, inativados, erro)
  values (true, v_na_api, v_novos, v_atualizados, v_inativados,
          case when v_xml is null then 'Ainda sem lista da Union processada: só saídas foram aplicadas.' end);

  return jsonb_build_object('ok', true, 'novos', v_novos, 'atualizados', v_atualizados, 'inativados', v_inativados);
end;
$$;
revoke all on function public.aplicar_univen_api(jsonb) from public, anon, authenticated;
grant execute on function public.aplicar_univen_api(jsonb) to service_role;
revoke all on function interno.api_univen_viva() from public, anon, authenticated;

-- Lista da Union: só quando muda, e sem desfazer o que a API trouxe de mais novo.
create or replace function interno.sincronizar_imoveis()
 returns public.sincronizacoes
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_execucao public.sincronizacoes;
  v_resposta extensions.http_response;
  v_xml xml;
  v_ativos_antes integer;
  v_codigos text[];
  v_inativados integer;
  v_gravados integer;
  v_modificado timestamptz;
  v_api_viva boolean := interno.api_univen_viva();
begin
  insert into public.sincronizacoes default values returning * into v_execucao;

  begin
    select count(*) into v_ativos_antes from public.imoveis where ativo and origem = 'univen';

    perform extensions.http_set_curlopt('CURLOPT_TIMEOUT', '60');
    v_resposta := extensions.http_get('https://integracaounion.com.br/union/42115/42115.xml');
    if v_resposta.status <> 200 then
      raise exception 'XML do Univen respondeu HTTP %', v_resposta.status;
    end if;

    select (h).value::timestamptz into v_modificado
    from unnest(v_resposta.headers) h where lower((h).field) = 'last-modified' limit 1;

    -- Mesma lista já processada: nada a fazer (a API cuida do que mudou depois).
    if v_modificado is not null
       and v_modificado = (select (valor->>'modificado')::timestamptz from public.configuracoes where chave = 'univen_xml') then
      update public.sincronizacoes
      set finalizada_em = now(), sucesso = true, inativados = 0,
          imoveis_no_xml = (select s.imoveis_no_xml from public.sincronizacoes s
                            where s.sucesso and s.imoveis_no_xml is not null and s.id <> v_execucao.id
                            order by s.id desc limit 1)
      where id = v_execucao.id
      returning * into v_execucao;
      return v_execucao;
    end if;

    v_xml := xmlparse(document ltrim(v_resposta.content, U&'\FEFF'));

    with xml_imoveis as (
      select x.*
      from xmltable('/Union/Imoveis/Imovel' passing v_xml columns
        codigo text path 'Codigoimovel[1]',
        referencia text path 'Referencia[1]',
        tipo text path 'Tipo[1]',
        categoria text path 'Categoria[1]',
        finalidade text path 'Finalidade[1]',
        venda text path 'Venda[1]',
        locacao text path 'Locacao[1]',
        valor_venda text path 'Valorvenda[1]',
        valor_locacao text path 'Valorlocacao[1]',
        valor_promocional text path 'Valorpromocional[1]',
        valor_condominio text path 'Valorcondominio[1]',
        valor_iptu text path 'Valoriptu[1]',
        dormitorios text path 'Dormitorios[1]',
        suites text path 'Suite[1]',
        banheiros text path 'Banheiro2[1]',
        banheiros_alt text path 'Banheiro[1]',
        vagas text path 'Garagem[1]',
        area_construida text path 'Areacosntruida[1]',
        area_terreno text path 'Areaterreno[1]',
        area_util text path 'Areautil[1]',
        endereco text path 'Endereco[1]',
        numero text path 'Numero[1]',
        complemento text path 'Complemento[1]',
        bairro text path 'Bairro[1]',
        cidade text path 'Cidade[1]',
        uf text path 'UnidadeFederativa[1]',
        cep text path 'CEP[1]',
        latitude text path 'Latitude[1]',
        longitude text path 'Longitude[1]',
        titulo text path 'Titulo[1]',
        segundo_titulo text path 'Segundotitulo[1]',
        descricao text path 'Anuncioparainternet[1]',
        link_site text path 'LinkImovelSite[1]',
        aceita_financiamento text path 'Aceitafinanciamento[1]',
        aceita_pet text path 'AceitaPet[1]',
        mobiliado text path 'Mobiliado[1]',
        atualizado text path 'Atualizadoem[1]',
        captador text path 'Captador[1]',
        imovel_xml xml path '.'
      ) as x
      where interno.texto(x.codigo) is not null
    ),
    gravados as (
      insert into public.imoveis as i (
        codigo, referencia, tipo, categoria, finalidade, venda, locacao,
        valor_venda, valor_locacao, valor_promocional, valor_condominio, valor_iptu,
        dormitorios, suites, banheiros, vagas, area_construida, area_terreno, area_util,
        endereco, numero, complemento, bairro, cidade, uf, cep, latitude, longitude,
        titulo, descricao, link_site, foto_principal, fotos,
        aceita_financiamento, aceita_pet, mobiliado, caracteristicas,
        ativo, atualizado_univen, sincronizado_em, inativado_em, captador
      )
      select
        trim(x.codigo),
        interno.texto(x.referencia),
        interno.texto(x.tipo),
        interno.texto(x.categoria),
        interno.texto(x.finalidade),
        interno.sim_nao(x.venda),
        interno.sim_nao(x.locacao),
        interno.numero(x.valor_venda),
        interno.numero(x.valor_locacao),
        interno.numero(x.valor_promocional),
        interno.numero(x.valor_condominio),
        interno.numero(x.valor_iptu),
        interno.numero(x.dormitorios)::integer,
        interno.numero(x.suites)::integer,
        coalesce(interno.numero(x.banheiros), interno.numero(x.banheiros_alt))::integer,
        interno.numero(x.vagas)::integer,
        interno.numero(x.area_construida),
        interno.numero(x.area_terreno),
        interno.numero(x.area_util),
        interno.texto(x.endereco),
        interno.texto(x.numero),
        interno.texto(x.complemento),
        interno.texto(x.bairro),
        interno.texto(x.cidade),
        interno.texto(x.uf),
        interno.texto(x.cep),
        interno.numero(x.latitude)::double precision,
        interno.numero(x.longitude)::double precision,
        coalesce(interno.texto(x.titulo), interno.texto(x.segundo_titulo)),
        interno.texto(x.descricao),
        interno.texto(x.link_site),
        coalesce(fotos.principal, fotos.urls[1]),
        coalesce(fotos.urls, '{}'),
        interno.numero(x.aceita_financiamento)::smallint,
        interno.sim_nao(x.aceita_pet),
        interno.sim_nao(x.mobiliado),
        coalesce(caracteristicas.dados, '{}'),
        true,
        interno.data_br(x.atualizado),
        now(),
        null,
        interno.texto(x.captador)
      from xml_imoveis x
      left join lateral (
        select
          array_agg(trim(f.url) order by f.ordem) filter (where interno.texto(f.url) is not null) as urls,
          (array_agg(trim(f.url) order by f.ordem) filter (where trim(f.principal) = '1' and interno.texto(f.url) is not null))[1] as principal
        from xmltable('/Imovel/Fotos/Foto' passing x.imovel_xml columns
          ordem for ordinality,
          url text path 'URL',
          principal text path 'Principal'
        ) as f
      ) as fotos on true
      left join lateral (
        -- Campos que não viraram coluna, sem dados administrativos ou internos
        -- (captador, onde ficam as chaves, contatos da imobiliária, SEO).
        select jsonb_object_agg(c.nome, trim(c.valor)) as dados
        from xmltable('/Imovel/*[not(*)]' passing x.imovel_xml columns
          nome text path 'local-name()',
          valor text path '.'
        ) as c
        where trim(c.valor) not in ('', '0', '0.00')
          and c.nome <> all (array[
            'Codigoimovel', 'Referencia', 'Tipo', 'Categoria', 'Finalidade', 'Venda', 'Locacao',
            'Valorvenda', 'Valorlocacao', 'Valorpromocional', 'Valorcondominio', 'Valoriptu',
            'Dormitorios', 'Suite', 'Banheiro', 'Banheiro2', 'Garagem',
            'Areacosntruida', 'Areaterreno', 'Areautil', 'Endereco', 'Numero', 'Complemento',
            'Bairro', 'Cidade', 'UnidadeFederativa', 'CEP', 'Latitude', 'Longitude',
            'Titulo', 'Segundotitulo', 'Anuncioparainternet', 'LinkImovelSite',
            'Aceitafinanciamento', 'AceitaPet', 'Mobiliado', 'Atualizadoem',
            'NomeImobiliaria', 'CodigoImobiliaria', 'SiteImobiliaria', 'EmailImobiliaria',
            'TelefoneImobiliaria', 'TelefoneImobiliaria2', 'TelefoneImobiliaria3',
            'Cadastradoem', 'Atualizadopor', 'Cadastradopor', 'Captador', 'Corretor', 'Localchaves',
            'Dataatual', 'Dataatulemingles', 'Datacadastroemingels', 'Somentedata', 'Somentehora',
            'Dataatualcompleta', 'Dataativacao', 'Dataexclussao', 'PalavraschavesSEO', 'MetadescriptionSEO',
            'Pais', 'Reserva', 'Bairrocomercial', 'Precomediovenda', 'Precomediolocacao',
            'Areaterrenosemdeciamal', 'Areacosntruidasemdeciamal', 'Areautilsemdeciamal',
            'Areatotalsemdeciamal', 'Areacomunsemdeciamal', 'Destaque', 'Oportunidadenegocio',
            'Contratoexclusividade'
          ])
      ) as caracteristicas on true
      on conflict (codigo) do update set
        referencia = excluded.referencia,
        tipo = excluded.tipo,
        categoria = excluded.categoria,
        finalidade = excluded.finalidade,
        venda = excluded.venda,
        locacao = excluded.locacao,
        valor_venda = excluded.valor_venda,
        valor_locacao = excluded.valor_locacao,
        valor_promocional = excluded.valor_promocional,
        valor_condominio = excluded.valor_condominio,
        valor_iptu = excluded.valor_iptu,
        dormitorios = excluded.dormitorios,
        suites = excluded.suites,
        banheiros = excluded.banheiros,
        vagas = excluded.vagas,
        area_construida = excluded.area_construida,
        area_terreno = excluded.area_terreno,
        area_util = excluded.area_util,
        endereco = excluded.endereco,
        numero = excluded.numero,
        complemento = excluded.complemento,
        bairro = excluded.bairro,
        cidade = excluded.cidade,
        uf = excluded.uf,
        cep = excluded.cep,
        latitude = excluded.latitude,
        longitude = excluded.longitude,
        titulo = excluded.titulo,
        descricao = excluded.descricao,
        link_site = excluded.link_site,
        foto_principal = excluded.foto_principal,
        fotos = excluded.fotos,
        aceita_financiamento = excluded.aceita_financiamento,
        aceita_pet = excluded.aceita_pet,
        mobiliado = excluded.mobiliado,
        caracteristicas = excluded.caracteristicas,
        ativo = true,
        atualizado_univen = excluded.atualizado_univen,
        sincronizado_em = excluded.sincronizado_em,
        inativado_em = null,
        captador = excluded.captador
      -- Alterado na API depois desta lista: fica a versão da API.
      where not coalesce(v_api_viva and i.modificado_univen > v_modificado, false)
      returning i.codigo
    )
    select count(*) into v_gravados from gravados;

    -- Todos os códigos da lista (inclusive os que ficaram com a versão da API).
    select array_agg(trim(c.codigo)) into v_codigos
    from xmltable('/Union/Imoveis/Imovel' passing v_xml columns codigo text path 'Codigoimovel[1]') as c
    where interno.texto(c.codigo) is not null;

    -- Um XML vazio ou pela metade (falha do Univen) não pode desativar o estoque.
    if coalesce(cardinality(v_codigos), 0) = 0
       or (v_ativos_antes >= 20 and cardinality(v_codigos) < v_ativos_antes / 2) then
      raise exception 'XML do Univen trouxe % imóveis, mas havia % ativos; nada foi alterado',
        coalesce(cardinality(v_codigos), 0), v_ativos_antes;
    end if;

    update public.imoveis
    set ativo = false, inativado_em = now()
    where ativo and origem = 'univen' and codigo <> all (v_codigos)
      -- Criado ou alterado na API depois desta lista: a lista ainda não o conhece.
      and not coalesce(v_api_viva and modificado_univen > v_modificado, false);
    get diagnostics v_inativados = row_count;

    if v_modificado is not null then
      update public.configuracoes
      set valor = jsonb_build_object('modificado', v_modificado, 'processado_em', now()), atualizado_em = now()
      where chave = 'univen_xml';
    end if;

    update public.sincronizacoes
    set finalizada_em = now(), sucesso = true,
        imoveis_no_xml = cardinality(v_codigos), inativados = v_inativados
    where id = v_execucao.id
    returning * into v_execucao;
  exception when others then
    update public.sincronizacoes
    set finalizada_em = now(), sucesso = false, erro = sqlerrm
    where id = v_execucao.id
    returning * into v_execucao;
  end;

  return v_execucao;
end;
$function$;

-- A cada 5 minutos (a função não faz nada enquanto univen_api.ativo for falso).
select cron.schedule('univen-api', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://nlbonjxmzmwsyuirxnzu.supabase.co/functions/v1/univen',
    body := '{"acao": "sincronizar"}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-avisos-chave', (select decrypted_secret from vault.decrypted_secrets where name = 'avisos_chave')
    ),
    timeout_milliseconds := 120000
  )
$$);
