-- Agenda unificada (pedido do gestor, 27/11/2026): Demandas passam a ser itens
-- da Agenda, que vira o lugar único de compromissos e tarefas.
--
-- Visitas (aluguel e venda) e captações continuam na tabela "visitas", com a
-- grade de horários, o aviso ao cliente e a regra de um imóvel por horário.
-- Os outros tipos ficam na tabela "demandas", que ganha:
--   * tipo: demanda, ligacao (ligação/retorno), reuniao (reunião/treinamento),
--     vistoria ou assinatura (assinatura de contrato);
--   * duração (o prazo vira o início do compromisso);
--   * imóvel e contato, quando fizer sentido;
--   * o status "cancelada".
-- As demandas que já existem viram o tipo "demanda", sem perder nada: não muda
-- de tabela, de id, de participantes nem de evento no Google Agenda.

alter table public.demandas
  add column if not exists tipo text not null default 'demanda',
  add column if not exists duracao_minutos integer not null default 30,
  add column if not exists imovel_codigo text references public.imoveis (codigo) on delete set null,
  add column if not exists contato text;

alter table public.demandas drop constraint if exists demandas_tipo_check;
alter table public.demandas add constraint demandas_tipo_check
  check (tipo in ('demanda', 'ligacao', 'reuniao', 'vistoria', 'assinatura'));
alter table public.demandas drop constraint if exists demandas_duracao_check;
alter table public.demandas add constraint demandas_duracao_check
  check (duracao_minutos between 5 and 720);
alter table public.demandas drop constraint if exists demandas_contato_check;
alter table public.demandas add constraint demandas_contato_check
  check (contato is null or length(contato) <= 160);
alter table public.demandas drop constraint if exists demandas_status_check;
alter table public.demandas add constraint demandas_status_check
  check (status in ('pendente', 'em_andamento', 'concluida', 'cancelada'));

create index if not exists demandas_prazo_idx on public.demandas (prazo);

-- Status: aceita "cancelada".
do $$
declare
  v_def text;
  v_novo text;
begin
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'mudar_status_demanda';
  v_novo := replace(v_def, $t$not in ('pendente', 'em_andamento', 'concluida')$t$, $t$not in ('pendente', 'em_andamento', 'concluida', 'cancelada')$t$);
  if v_def is null or v_novo = v_def then
    raise exception 'Trecho não encontrado em mudar_status_demanda';
  end if;
  execute v_novo;
end $$;

-- Salvar: mesmo comportamento de antes, mais tipo, duração, imóvel e contato.
drop function if exists public.salvar_demanda(uuid, text, text, uuid, timestamptz, text, uuid[]);
create or replace function public.salvar_demanda(
  p_id uuid, p_titulo text, p_descricao text, p_responsavel_id uuid, p_prazo timestamp with time zone,
  p_status text default 'pendente', p_participantes uuid[] default null,
  p_tipo text default 'demanda', p_duracao integer default 30, p_imovel text default null, p_contato text default null)
 returns uuid
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_eu uuid := interno.meu_corretor_id();
  v_pleno boolean := interno.sou_gestor_pleno();
  v_atual public.demandas;
  v_id uuid;
  v_participantes uuid[];
  v_antes uuid[] := '{}';
  v_avisar uuid[] := '{}';
  v_tipo text := coalesce(nullif(p_tipo, ''), 'demanda');
  v_duracao integer := coalesce(p_duracao, 30);
  v_imovel text := nullif(trim(coalesce(p_imovel, '')), '');
  v_contato text := nullif(trim(coalesce(p_contato, '')), '');
begin
  if v_eu is null then
    raise exception 'Sem acesso à agenda';
  end if;
  if coalesce(p_status, '') not in ('pendente', 'em_andamento', 'concluida', 'cancelada') then
    raise exception 'Status inválido';
  end if;
  if v_tipo not in ('demanda', 'ligacao', 'reuniao', 'vistoria', 'assinatura') then
    raise exception 'Tipo inválido';
  end if;
  if v_duracao not between 5 and 720 then
    raise exception 'Duração entre 5 minutos e 12 horas';
  end if;
  if v_imovel is not null and not exists (select 1 from public.imoveis i where i.codigo = v_imovel) then
    raise exception 'Imóvel não encontrado';
  end if;
  if p_prazo is null then
    raise exception 'Informe a data e a hora';
  end if;
  if not exists (select 1 from public.corretores c where c.id = p_responsavel_id and c.ativo) then
    raise exception 'Responsável inválido';
  end if;
  if not v_pleno and p_responsavel_id <> v_eu then
    raise exception 'Só o gestor cria itens na agenda de outras pessoas';
  end if;

  -- Participantes: só o gestor mexe. Sem repetir o responsável nem gente inativa.
  if p_participantes is not null then
    if not v_pleno then
      raise exception 'Só o gestor adiciona participantes';
    end if;
    select coalesce(array_agg(distinct c.id), '{}') into v_participantes
    from public.corretores c
    where c.id = any (p_participantes) and c.ativo and c.id <> p_responsavel_id;
    if cardinality(v_participantes) <> (select count(distinct x) from unnest(p_participantes) x where x <> p_responsavel_id) then
      raise exception 'Participante inválido';
    end if;
  end if;

  if p_id is null then
    insert into public.demandas (titulo, descricao, responsavel_id, prazo, status, concluida_em, criada_por, tipo, duracao_minutos, imovel_codigo, contato)
    values (trim(p_titulo), nullif(trim(p_descricao), ''), p_responsavel_id, p_prazo, p_status,
            case when p_status = 'concluida' then now() end, v_eu, v_tipo, v_duracao, v_imovel, v_contato)
    returning id into v_id;
    if p_responsavel_id <> v_eu then
      v_avisar := array[p_responsavel_id];
    end if;
  else
    select * into v_atual from public.demandas where id = p_id for update;
    if v_atual.id is null then
      raise exception 'Item da agenda não encontrado';
    end if;
    if not (v_pleno or coalesce(v_atual.criada_por = v_eu, false)) then
      raise exception 'Só quem criou o item ou o gestor editam';
    end if;
    v_id := p_id;
    select coalesce(array_agg(corretor_id), '{}') into v_antes from public.demanda_participantes where demanda_id = v_id;
    update public.demandas set
      titulo = trim(p_titulo),
      descricao = nullif(trim(p_descricao), ''),
      responsavel_id = p_responsavel_id,
      prazo = p_prazo,
      status = p_status,
      concluida_em = case when p_status = 'concluida' then coalesce(concluida_em, now()) end,
      tipo = v_tipo,
      duracao_minutos = v_duracao,
      imovel_codigo = v_imovel,
      contato = v_contato,
      atualizado_em = now()
    where id = v_id;
    if p_responsavel_id <> v_atual.responsavel_id and p_responsavel_id <> v_eu and not (p_responsavel_id = any (v_antes)) then
      v_avisar := array[p_responsavel_id];
    end if;
    -- Quem virou responsável sai da lista de participantes.
    delete from public.demanda_participantes where demanda_id = v_id and corretor_id = p_responsavel_id;
  end if;

  if v_participantes is not null then
    delete from public.demanda_participantes where demanda_id = v_id and not (corretor_id = any (v_participantes));
    insert into public.demanda_participantes (demanda_id, corretor_id, adicionado_por)
    select v_id, x, v_eu from unnest(v_participantes) x
    on conflict do nothing;
    v_avisar := v_avisar || coalesce(
      (select array_agg(x) from unnest(v_participantes) x where not (x = any (v_antes)) and x <> v_eu), '{}');
  end if;

  perform interno.avisar_demanda(v_id, v_avisar);
  return v_id;
end;
$function$;
revoke all on function public.salvar_demanda(uuid, text, text, uuid, timestamptz, text, uuid[], text, integer, text, text) from public, anon;
grant execute on function public.salvar_demanda(uuid, text, text, uuid, timestamptz, text, uuid[], text, integer, text, text) to authenticated;
