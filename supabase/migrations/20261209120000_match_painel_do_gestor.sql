-- Match LFG, etapa 8 (docs/match/ESPECIFICACAO.md): parâmetros conferidos pelo
-- banco e o painel do gestor (funil, portas de entrada e buscas sem resultado).
--
-- Quem lê e altera a chave match em configuracoes continua sendo só o gestor
-- (regras de configuracoes: sou_gestor_pleno). Esta migração acrescenta:
--   * uma conferência na gravação: valores fora das faixas são recusados e o
--     match não liga enquanto faltar algum parâmetro;
--   * a função match_painel, que só o gestor chama.

-- Conferência dos parâmetros ---------------------------------------------------
create or replace function interno.conferir_config_do_match()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
declare
  v jsonb := new.valor;
  v_chave text;
  v_soma numeric := 0;
  v_falta text[] := '{}';
  v_num text[] := array['taxa_juros_anual', 'financiado_max', 'itbi_aliquota', 'cartorio_estimativa', 'minutos_por_km'];
begin
  if jsonb_typeof(v) is distinct from 'object' then
    raise exception 'Parâmetros do Match inválidos.' using errcode = '22023';
  end if;

  for v_chave in select jsonb_object_keys(v) loop
    if v_chave <> all (array['ativo', 'texto_menu', 'taxa_juros_anual', 'sistema', 'prazo_meses', 'financiado_max',
                             'comprometimento_renda', 'itbi_aliquota', 'cartorio_estimativa', 'minutos_por_km', 'pesos']) then
      raise exception 'Parâmetro desconhecido no Match: %.', v_chave using errcode = '22023';
    end if;
  end loop;

  if jsonb_typeof(v -> 'ativo') is distinct from 'boolean' then
    raise exception 'Informe se o Match está ligado ou desligado.' using errcode = '22023';
  end if;
  if jsonb_typeof(v -> 'texto_menu') is distinct from 'string' or length(trim(v ->> 'texto_menu')) not between 3 and 40 then
    raise exception 'O texto do menu precisa ter de 3 a 40 letras.' using errcode = '22023';
  end if;
  if (v ->> 'sistema') is distinct from 'SAC' and (v ->> 'sistema') is distinct from 'PRICE' then
    raise exception 'O sistema de amortização é SAC ou Price.' using errcode = '22023';
  end if;
  if jsonb_typeof(v -> 'prazo_meses') is distinct from 'number' or (v ->> 'prazo_meses')::numeric not between 60 and 420
     or (v ->> 'prazo_meses')::numeric <> trunc((v ->> 'prazo_meses')::numeric) then
    raise exception 'O prazo vai de 60 a 420 meses.' using errcode = '22023';
  end if;
  if jsonb_typeof(v -> 'comprometimento_renda') is distinct from 'number' or (v ->> 'comprometimento_renda')::numeric not between 0.1 and 0.5 then
    raise exception 'A parcela pode ocupar de 10%% a 50%% da renda.' using errcode = '22023';
  end if;

  -- Os que o gestor ainda pode deixar em branco (o match fica sem calcular).
  foreach v_chave in array v_num loop
    if v -> v_chave is null or jsonb_typeof(v -> v_chave) = 'null' then
      v_falta := v_falta || v_chave;
    elsif jsonb_typeof(v -> v_chave) <> 'number' then
      raise exception 'O parâmetro % precisa ser um número.', v_chave using errcode = '22023';
    end if;
  end loop;
  if (v ->> 'taxa_juros_anual')::numeric not between 0.01 and 0.30 then
    raise exception 'A taxa de juros vai de 1%% a 30%% ao ano.' using errcode = '22023';
  end if;
  if (v ->> 'financiado_max')::numeric not between 0.10 and 0.95 then
    raise exception 'O banco financia de 10%% a 95%% do imóvel.' using errcode = '22023';
  end if;
  if (v ->> 'itbi_aliquota')::numeric not between 0 and 0.10 then
    raise exception 'O ITBI vai de 0%% a 10%%.' using errcode = '22023';
  end if;
  if (v ->> 'cartorio_estimativa')::numeric not between 0 and 100000 then
    raise exception 'A estimativa de escritura e registro vai de R$ 0 a R$ 100 mil.' using errcode = '22023';
  end if;
  if (v ->> 'minutos_por_km')::numeric not between 0.5 and 10 then
    raise exception 'Os minutos por km vão de 0,5 a 10.' using errcode = '22023';
  end if;

  if jsonb_typeof(v -> 'pesos') is distinct from 'object' then
    raise exception 'Informe os pesos da nota.' using errcode = '22023';
  end if;
  foreach v_chave in array array['bolso', 'localizacao', 'formato', 'tamanho', 'gosto'] loop
    if jsonb_typeof(v -> 'pesos' -> v_chave) is distinct from 'number'
       or (v -> 'pesos' ->> v_chave)::numeric not between 0 and 100
       or (v -> 'pesos' ->> v_chave)::numeric <> trunc((v -> 'pesos' ->> v_chave)::numeric) then
      raise exception 'Cada peso é um número inteiro de 0 a 100.' using errcode = '22023';
    end if;
    v_soma := v_soma + (v -> 'pesos' ->> v_chave)::numeric;
  end loop;
  if (select count(*) from jsonb_object_keys(v -> 'pesos')) <> 5 then
    raise exception 'Os pesos são cinco: bolso, localização, formato, tamanho e gosto.' using errcode = '22023';
  end if;
  if v_soma <> 100 then
    raise exception 'Os pesos precisam somar 100 (hoje somam %).', v_soma using errcode = '22023';
  end if;

  if (v ->> 'ativo')::boolean and cardinality(v_falta) > 0 then
    raise exception 'Preencha todos os parâmetros antes de ligar o Match.' using errcode = '22023';
  end if;

  new.valor := v || jsonb_build_object('texto_menu', trim(v ->> 'texto_menu'));
  return new;
end;
$function$;

drop trigger if exists configuracoes_conferir_match on public.configuracoes;
create trigger configuracoes_conferir_match
  before insert or update on public.configuracoes
  for each row when (new.chave = 'match')
  execute function interno.conferir_config_do_match();

-- Painel do gestor -------------------------------------------------------------
-- Período em dias do fuso da empresa. Sessões de teste (origem teste-... ou lead
-- sim-...) ficam de fora.
create or replace function public.match_painel(p_desde date, p_ate date)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare
  v_ini timestamptz;
  v_fim timestamptz;
  v_res jsonb;
begin
  if not interno.sou_gestor_pleno() then
    raise exception 'Só o gestor vê o painel do Match.' using errcode = '42501';
  end if;
  if p_desde is null or p_ate is null or p_ate < p_desde or p_ate - p_desde > 366 then
    raise exception 'Escolha um período de até um ano.' using errcode = '22023';
  end if;
  v_ini := p_desde::timestamp at time zone 'America/Campo_Grande';
  v_fim := (p_ate + 1)::timestamp at time zone 'America/Campo_Grande';

  with sessoes as (
    select s.id, coalesce(nullif(s.origem, ''), 'direto') as origem, s.capacidade, s.lead_id, s.criado_em
    from public.match_sessoes s
    left join public.leads l on l.id = s.lead_id
    where s.criado_em >= v_ini and s.criado_em < v_fim
      and coalesce(s.origem, '') not like 'teste%'
      and coalesce(l.whatsapp, '') not like 'sim-%'
  ),
  etapas as (
    select s.*,
      s.capacidade is not null as prova,
      exists (select 1 from public.match_eventos e where e.sessao_id = s.id and e.nome in ('resultado_visto', 'resultado_vazio')) as resultado,
      exists (select 1 from public.match_eventos e where e.sessao_id = s.id and e.nome = 'visita_pedida') as pedida,
      s.lead_id is not null and exists (
        select 1 from public.visitas v
        where v.lead_id = s.lead_id and v.status <> 'cancelada' and v.criado_em >= s.criado_em
      ) as marcada
    from sessoes s
  ),
  entradas as (
    select coalesce(nullif(e.dados ->> 'origem', ''), 'direto') as origem, count(*) as n
    from public.match_eventos e
    where e.nome = 'entrada_vista' and e.criado_em >= v_ini and e.criado_em < v_fim
      and coalesce(e.dados ->> 'origem', '') not like 'teste%'
    group by 1
  ),
  portas as (
    select o.origem,
      coalesce((select n from entradas en where en.origem = o.origem), 0) as entradas,
      count(et.id) as sessoes,
      count(et.id) filter (where et.prova) as prova,
      count(et.id) filter (where et.resultado) as resultado,
      count(et.id) filter (where et.pedida) as pedidas,
      count(et.id) filter (where et.marcada) as marcadas
    from (select origem from entradas union select origem from etapas) o
    left join etapas et on et.origem = o.origem
    group by o.origem
  ),
  vazias as (
    select
      case
        when (e.dados ->> 'capacidade')::numeric < 200000 then 1
        when (e.dados ->> 'capacidade')::numeric < 300000 then 2
        when (e.dados ->> 'capacidade')::numeric < 400000 then 3
        when (e.dados ->> 'capacidade')::numeric < 600000 then 4
        when (e.dados ->> 'capacidade')::numeric < 1000000 then 5
        else 6
      end as ordem,
      coalesce(nullif(e.dados ->> 'bairro', ''), 'Sem bairro escolhido') as bairro
    from public.match_eventos e
    join sessoes s on s.id = e.sessao_id
    where e.nome = 'resultado_vazio' and jsonb_typeof(e.dados -> 'capacidade') = 'number'
  ),
  leads_periodo as (
    select l.id, l.origem = 'match' as do_match,
      exists (select 1 from public.visitas v where v.lead_id = l.id and v.status <> 'cancelada') as com_visita
    from public.leads l
    where l.criado_em >= v_ini and l.criado_em < v_fim
      and l.interesse = 'compra' and l.whatsapp not like 'sim-%'
  )
  select jsonb_build_object(
    'funil', (select jsonb_build_object(
      'entradas', (select coalesce(sum(n), 0) from entradas),
      'sessoes', count(*),
      'prova', count(*) filter (where prova),
      'resultado', count(*) filter (where resultado),
      'pedidas', count(*) filter (where pedida),
      'marcadas', count(*) filter (where marcada)
    ) from etapas),
    'portas', coalesce((select jsonb_agg(to_jsonb(p) order by p.entradas desc, p.sessoes desc, p.origem) from portas p), '[]'),
    'sem_resultado', coalesce((select jsonb_agg(jsonb_build_object(
        'faixa', (array['Até R$ 200 mil', 'R$ 200 a 300 mil', 'R$ 300 a 400 mil', 'R$ 400 a 600 mil', 'R$ 600 mil a 1 milhão', 'Acima de R$ 1 milhão'])[x.ordem],
        'bairro', x.bairro, 'buscas', x.n) order by x.n desc, x.ordem, x.bairro)
      from (select ordem, bairro, count(*) as n from vazias group by ordem, bairro) x), '[]'),
    'comparacao', (select jsonb_build_object(
      'match_leads', count(*) filter (where do_match),
      'match_com_visita', count(*) filter (where do_match and com_visita),
      'outros_leads', count(*) filter (where not do_match),
      'outros_com_visita', count(*) filter (where not do_match and com_visita)
    ) from leads_periodo)
  ) into v_res;
  return v_res;
end;
$function$;

revoke all on function public.match_painel(date, date) from public, anon;
grant execute on function public.match_painel(date, date) to authenticated;
comment on function public.match_painel(date, date) is 'Match LFG: funil, portas de entrada, buscas sem resultado e comparação com os outros leads de compra (só o gestor).';
