-- Match LFG, etapa 4 (docs/match/ESPECIFICACAO.md, "Funções do servidor"): o
-- que a função match precisa no banco. Só a chave de serviço (a função) chama;
-- o visitante e a equipe não chamam nada daqui.
--
-- * Limite de chamadas: um contador por chave (hash do IP ou id da sessão) e
--   por minuto ou por hora, em interno, fora da API. A limpeza diária apaga o que passou.
-- * Estoque do match: os imóveis residenciais à venda com as etiquetas. Não
--   sai captador, endereço, número nem telefone (regra da especificação).

create table if not exists interno.match_chamadas (
  chave text not null check (length(chave) <= 80),
  janela timestamptz not null,
  total integer not null default 1,
  primary key (chave, janela)
);
alter table interno.match_chamadas enable row level security;
comment on table interno.match_chamadas is 'Match LFG: chamadas por minuto ou por hora de cada IP (hash) e de cada sessão, para o limite da função match.';

-- Soma 1 na chave nesta janela (minuto ou hora) e diz se ainda está dentro do limite.
create or replace function public.match_contar_chamada(p_chave text, p_limite integer, p_janela text default 'minute')
 returns boolean
 language sql
 security definer
 set search_path to ''
as $$
  insert into interno.match_chamadas as c (chave, janela)
  values (left(p_chave, 80), date_trunc(case when p_janela = 'hour' then 'hour' else 'minute' end, now()))
  on conflict (chave, janela) do update set total = c.total + 1
  returning total <= p_limite;
$$;
revoke all on function public.match_contar_chamada(text, integer, text) from public, anon, authenticated;
grant execute on function public.match_contar_chamada(text, integer, text) to service_role;

-- Estoque para o motor, os cartões do swipe e a vitrine.
create or replace function public.match_estoque()
 returns jsonb
 language sql
 stable
 security definer
 set search_path to ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'codigo', i.codigo,
    'tipo', i.tipo,
    'titulo', i.titulo,
    'cidade', i.cidade,
    'bairro', i.bairro,
    'valor_venda', i.valor_venda,
    'valor_promocional', i.valor_promocional,
    'valor_condominio', i.valor_condominio,
    'valor_iptu', i.valor_iptu,
    'dormitorios', i.dormitorios,
    'suites', i.suites,
    'vagas', i.vagas,
    'area_construida', i.area_construida,
    'latitude', i.latitude,
    'longitude', i.longitude,
    'foto_principal', i.foto_principal,
    'fotos', coalesce(i.fotos[1:8], '{}'),
    'etiquetas', coalesce(p.etiquetas, '{}'),
    'aceita_permuta', coalesce(p.aceita_permuta, false),
    'tipos_permuta', coalesce(p.tipos_permuta, '{}'),
    'ativo_no_match', coalesce(p.ativo_no_match, true)
  ) order by i.codigo), '[]'::jsonb)
  from public.imoveis i
  left join public.match_imovel_perfil p on p.codigo = i.codigo
  where i.ativo and i.venda and i.tipo in ('CASA', 'APARTAMENTO', 'TWO STORY HOUSE');
$$;
revoke all on function public.match_estoque() from public, anon, authenticated;
grant execute on function public.match_estoque() to service_role;

-- Limpeza diária: agora também apaga o contador de chamadas com mais de 2 horas.
create or replace function interno.limpar_sessoes_do_match() returns integer
language sql security definer set search_path = ''
as $$
  delete from interno.match_chamadas where janela < now() - interval '2 hours';
  with apagadas as (
    delete from public.match_sessoes
    where lead_id is null and expira_em < now()
    returning 1
  )
  select count(*)::integer from apagadas;
$$;
revoke all on function interno.limpar_sessoes_do_match() from public, anon, authenticated;
