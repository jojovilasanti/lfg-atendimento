-- Etapa 11: rescisões (assistente em 4 passos, como no Unilocweb).
-- Regras do gestor (26/11/2026):
-- * Multa rescisória = aluguel × nº de aluguéis da multa (3) ÷ prazo do contrato
--   × meses que faltam, com os dias exatos (fração do mês pelos dias reais).
--   Ex.: R$ 2.000, 30 meses, saiu faltando 15 → 6.000 ÷ 30 × 15 = R$ 3.000.
-- * Aluguel do período da saída: proporcional aos dias reais.
-- Ao executar:
-- * o período da saída termina na data de saída (valor proporcional) e os
--   períodos seguintes saem; cobranças em aberto desses períodos são canceladas
--   (a do período da saída é gerada de novo com o valor proporcional);
-- * os itens da rescisão viram lançamentos do contrato (entram na cobrança final
--   e no repasse); lançamentos em aberto que vencem depois são cancelados;
-- * o contrato fica "rescindido". O imóvel do Univen volta pela sincronização;
--   o cadastrado aqui fica inativo (a equipe publica quando quiser).

alter table public.contratos add column if not exists rescindido_em date;

-- A geração de cobranças passa a incluir os contratos rescindidos: o último
-- período (proporcional) e os itens da rescisão ainda precisam ser cobrados.
do $$
declare
  v_def text := pg_get_functiondef('public.cobrancas_previa(date, uuid[])'::regprocedure);
  v_novo text;
begin
  v_novo := replace(v_def, 'where c.situacao = ''ativo'' and not p.anterior_a_movimentacao',
    'where c.situacao in (''ativo'', ''rescindido'') and not p.anterior_a_movimentacao');
  if v_novo = v_def then
    raise exception 'Trecho de cobrancas_previa não encontrado';
  end if;
  execute v_novo;
end $$;

create sequence if not exists public.locacao_rescisao_numero;

create table if not exists public.rescisoes (
  id uuid primary key default gen_random_uuid(),
  numero bigint not null unique default nextval('public.locacao_rescisao_numero'),
  contrato_id uuid not null references public.contratos (id) on delete cascade,
  situacao text not null default 'aberta' check (situacao in ('aberta', 'executada', 'cancelada')),
  data_rescisao date not null,
  data_saida date not null,
  data_vistoria date,
  motivo text,
  chaves_entregues boolean not null default false,
  controle_entregue boolean not null default false,
  isentar_multa boolean not null default false,
  calculo jsonb not null default '{}',
  total_locatario numeric(14,2) not null default 0,
  total_locador numeric(14,2) not null default 0,
  observacoes text,
  executada_em timestamptz,
  executada_por uuid references public.corretores (id) on delete set null,
  cancelada_em timestamptz,
  motivo_cancelamento text,
  criado_por uuid references public.corretores (id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
comment on table public.rescisoes is 'Rescisões de contrato (Etapa 11).';
create unique index if not exists rescisoes_uma_aberta on public.rescisoes (contrato_id) where situacao <> 'cancelada';
alter table public.rescisoes enable row level security;
revoke all on public.rescisoes from anon;
drop policy if exists "Gestão vê as rescisões" on public.rescisoes;
create policy "Gestão vê as rescisões" on public.rescisoes for select to authenticated using ((select interno.acessa_locacao()));
grant select on public.rescisoes to authenticated;
create trigger rescisoes_auditoria after insert or update or delete on public.rescisoes for each row execute function interno.auditar_locacao();

create table if not exists public.rescisao_itens (
  id uuid primary key default gen_random_uuid(),
  rescisao_id uuid not null references public.rescisoes (id) on delete cascade,
  ordem int not null,
  tipo text not null check (tipo in ('multa_rescisoria', 'devolucao_proporcional', 'caucao', 'vistoria', 'pintura', 'manual')),
  conta_codigo text references public.plano_contas (codigo),
  descricao text not null,
  debito text not null check (debito in ('locatario', 'locador', 'imobiliaria')),
  credito text not null check (credito in ('locatario', 'locador', 'imobiliaria', 'terceiro')),
  valor numeric(14,2) not null check (valor > 0),
  vencimento date,
  observacoes text,
  lancamento_id uuid references public.contrato_lancamentos (id) on delete set null,
  check (debito <> credito)
);
create index if not exists rescisao_itens_rescisao on public.rescisao_itens (rescisao_id, ordem);
alter table public.rescisao_itens enable row level security;
revoke all on public.rescisao_itens from anon;
drop policy if exists "Gestão vê os itens das rescisões" on public.rescisao_itens;
create policy "Gestão vê os itens das rescisões" on public.rescisao_itens for select to authenticated using ((select interno.acessa_locacao()));
grant select on public.rescisao_itens to authenticated;

-- 1. Cálculo (não grava nada).
create or replace function public.calcular_rescisao(p_contrato uuid, p_data_saida date, p_isentar_multa boolean default false)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  c public.contratos;
  p public.contrato_periodos;
  v_ciclo int;
  v_dias int;
  v_proporcional numeric := 0;
  v_cobranca public.cobrancas;
  v_meses int := 0;
  v_frac numeric := 0;
  v_ref date;
  v_prox date;
  v_multa numeric := 0;
  v_itens jsonb := '[]';
  v_venc_final date;
  v_fim_mes date;
  v_caucao numeric;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  select * into c from public.contratos where id = p_contrato;
  if c.id is null then raise exception 'Contrato não encontrado'; end if;
  if c.situacao <> 'ativo' then raise exception 'Só contrato ativo pode ser rescindido'; end if;
  if p_data_saida is null then raise exception 'Informe a data de saída'; end if;
  if p_data_saida < c.inicio then raise exception 'A saída não pode ser antes do início do contrato'; end if;

  -- Período da saída e aluguel proporcional (dias reais).
  select * into p from public.contrato_periodos where contrato_id = c.id and p_data_saida between inicio and fim;
  if p.contrato_id is null then
    select * into p from public.contrato_periodos where contrato_id = c.id order by numero desc limit 1;
  end if;
  v_ciclo := (p.inicio + interval '1 month')::date - p.inicio;
  v_dias := least(p_data_saida, p.fim) - p.inicio + 1;
  v_proporcional := round(c.valor_atual * v_dias / v_ciclo, 2);
  if not p.proporcional and v_dias >= (p.fim - p.inicio + 1) then
    v_proporcional := p.valor;
  end if;
  v_venc_final := p.vencimento;
  v_fim_mes := (date_trunc('month', v_venc_final) + interval '1 month - 1 day')::date;
  select * into v_cobranca from public.cobrancas where contrato_id = c.id and periodo_numero = p.numero and situacao <> 'cancelada';

  -- Multa rescisória proporcional ao tempo que falta.
  if not p_isentar_multa and p_data_saida < c.termino and coalesce(c.multa_rescisoria_alugueis, 0) > 0 then
    v_ref := p_data_saida;
    loop
      v_prox := (v_ref + interval '1 month')::date;
      exit when v_prox > c.termino;
      v_meses := v_meses + 1;
      v_ref := v_prox;
    end loop;
    if v_ref < c.termino then
      v_frac := (c.termino - v_ref)::numeric / (((v_ref + interval '1 month')::date) - v_ref);
    end if;
    v_multa := round(c.valor_atual * c.multa_rescisoria_alugueis / c.prazo_meses * (v_meses + v_frac), 2);
  end if;
  if v_multa > 0 then
    v_itens := v_itens || jsonb_build_object('tipo', 'multa_rescisoria', 'conta_codigo', '3.1.19',
      'descricao', format('MULTA RESCISÓRIA (%s aluguéis ÷ %s meses × %s meses restantes)', c.multa_rescisoria_alugueis::int, c.prazo_meses,
        replace(round(v_meses + v_frac, 2)::text, '.', ',')),
      'debito', 'locatario', 'credito', 'locador', 'valor', v_multa, 'vencimento', v_venc_final);
  end if;

  -- Período da saída já cobrado e pago: devolve a parte não usada.
  if v_cobranca.id is not null and v_cobranca.situacao = 'paga' and v_cobranca.valor_aluguel > v_proporcional then
    v_itens := v_itens || jsonb_build_object('tipo', 'devolucao_proporcional', 'conta_codigo', '3.1.1',
      'descricao', format('DEVOLUÇÃO DE ALUGUEL (%s a %s não usados)', to_char(least(p_data_saida, p.fim) + 1, 'DD/MM/YYYY'), to_char(p.fim, 'DD/MM/YYYY')),
      'debito', 'locador', 'credito', 'locatario', 'valor', v_cobranca.valor_aluguel - v_proporcional, 'vencimento', v_venc_final);
  end if;

  -- Caução: devolução ao locatário (descontos entram como outros itens).
  if c.garantia_tipo = 'caucao' then
    v_caucao := nullif(c.garantia_dados ->> 'valor', '')::numeric;
    if coalesce(v_caucao, 0) > 0 then
      v_itens := v_itens || jsonb_build_object('tipo', 'caucao', 'conta_codigo', '3.1.10', 'descricao', 'DEVOLUÇÃO DA CAUÇÃO',
        'debito', 'locador', 'credito', 'locatario', 'valor', v_caucao, 'vencimento', v_venc_final);
    end if;
  end if;

  return jsonb_build_object(
    'periodo', jsonb_build_object('numero', p.numero, 'inicio', p.inicio, 'fim', p.fim, 'vencimento', p.vencimento, 'valor', p.valor),
    'dias_usados', v_dias, 'dias_do_mes', v_ciclo, 'valor_mensal', c.valor_atual, 'aluguel_proporcional', v_proporcional,
    'cobranca_do_periodo', case when v_cobranca.id is null then null else jsonb_build_object('numero', v_cobranca.numero, 'situacao', v_cobranca.situacao, 'valor_aluguel', v_cobranca.valor_aluguel) end,
    'termino', c.termino, 'prazo_meses', c.prazo_meses, 'meses_restantes', round(v_meses + v_frac, 4),
    'multa_alugueis', c.multa_rescisoria_alugueis, 'multa', v_multa, 'vencimento_final', v_venc_final,
    'cobrancas_abertas', coalesce((select jsonb_agg(jsonb_build_object('numero', k.numero, 'vencimento', k.vencimento, 'total', k.total, 'situacao', k.situacao,
        'cancela', k.periodo_numero >= p.numero) order by k.vencimento)
      from public.cobrancas k where k.contrato_id = c.id and k.situacao in ('aberta', 'emitida')), '[]'),
    'lancamentos_cancelados', coalesce((select jsonb_agg(jsonb_build_object('descricao', l.descricao, 'vencimento', l.vencimento, 'valor', l.valor) order by l.vencimento)
      from public.contrato_lancamentos l where l.contrato_id = c.id and l.situacao = 'aberto' and l.vencimento > v_fim_mes), '[]'),
    'itens', v_itens);
end;
$$;
revoke all on function public.calcular_rescisao(uuid, date, boolean) from public, anon;
grant execute on function public.calcular_rescisao(uuid, date, boolean) to authenticated;

-- 2. Salvar (nova ou em aberto) com os itens conferidos.
create or replace function public.salvar_rescisao(p_id uuid, p jsonb)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_id uuid := p_id;
  v_calc jsonb;
  x jsonb;
  v_ordem int := 0;
  v_loc numeric := 0;
  v_ldr numeric := 0;
  r public.rescisoes;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if v_id is not null then
    select * into r from public.rescisoes where id = v_id for update;
    if r.situacao <> 'aberta' then raise exception 'Só rescisão em aberto pode ser alterada'; end if;
  end if;
  v_calc := public.calcular_rescisao((p ->> 'contrato_id')::uuid, (p ->> 'data_saida')::date, coalesce((p ->> 'isentar_multa')::boolean, false));
  if v_id is null then
    insert into public.rescisoes (contrato_id, data_rescisao, data_saida, data_vistoria, motivo, chaves_entregues, controle_entregue, isentar_multa, calculo, observacoes, criado_por)
    values ((p ->> 'contrato_id')::uuid, coalesce(nullif(p ->> 'data_rescisao', '')::date, (now() at time zone 'America/Campo_Grande')::date),
      (p ->> 'data_saida')::date, nullif(p ->> 'data_vistoria', '')::date, nullif(trim(p ->> 'motivo'), ''),
      coalesce((p ->> 'chaves_entregues')::boolean, false), coalesce((p ->> 'controle_entregue')::boolean, false),
      coalesce((p ->> 'isentar_multa')::boolean, false), v_calc, nullif(trim(p ->> 'observacoes'), ''), interno.meu_corretor_id())
    returning id into v_id;
  else
    update public.rescisoes set
      data_rescisao = coalesce(nullif(p ->> 'data_rescisao', '')::date, data_rescisao), data_saida = (p ->> 'data_saida')::date,
      data_vistoria = nullif(p ->> 'data_vistoria', '')::date, motivo = nullif(trim(p ->> 'motivo'), ''),
      chaves_entregues = coalesce((p ->> 'chaves_entregues')::boolean, false), controle_entregue = coalesce((p ->> 'controle_entregue')::boolean, false),
      isentar_multa = coalesce((p ->> 'isentar_multa')::boolean, false), calculo = v_calc, observacoes = nullif(trim(p ->> 'observacoes'), ''), atualizado_em = now()
    where id = v_id;
    delete from public.rescisao_itens where rescisao_id = v_id;
  end if;
  for x in select * from jsonb_array_elements(coalesce(p -> 'itens', '[]')) loop
    continue when coalesce(nullif(x ->> 'valor', '')::numeric, 0) <= 0;
    v_ordem := v_ordem + 1;
    insert into public.rescisao_itens (rescisao_id, ordem, tipo, conta_codigo, descricao, debito, credito, valor, vencimento, observacoes)
    values (v_id, v_ordem, coalesce(nullif(x ->> 'tipo', ''), 'manual'), nullif(x ->> 'conta_codigo', ''), trim(x ->> 'descricao'),
      x ->> 'debito', x ->> 'credito', (x ->> 'valor')::numeric,
      coalesce(nullif(x ->> 'vencimento', '')::date, (v_calc ->> 'vencimento_final')::date), nullif(trim(x ->> 'observacoes'), ''));
  end loop;
  select coalesce(sum(case when debito = 'locatario' then valor when credito = 'locatario' then -valor else 0 end), 0),
         coalesce(sum(case when credito = 'locador' then valor when debito = 'locador' then -valor else 0 end), 0)
    into v_loc, v_ldr from public.rescisao_itens where rescisao_id = v_id;
  update public.rescisoes set
    total_locatario = v_loc + coalesce((v_calc ->> 'aluguel_proporcional')::numeric, 0) * case when (v_calc -> 'cobranca_do_periodo' ->> 'situacao') = 'paga' then 0 else 1 end,
    total_locador = v_ldr
  where id = v_id;
  return v_id;
end;
$$;
revoke all on function public.salvar_rescisao(uuid, jsonb) from public, anon;
grant execute on function public.salvar_rescisao(uuid, jsonb) to authenticated;

-- 3. Executar.
create or replace function public.executar_rescisao(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  r public.rescisoes;
  c public.contratos;
  v_calc jsonb;
  v_pnum int;
  v_fim_mes date;
  i record;
  v_lanc uuid;
  v_cob_canceladas int := 0;
  v_lanc_cancelados int := 0;
  v_lanc_criados int := 0;
  kc record;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  select * into r from public.rescisoes where id = p_id for update;
  if r.id is null then raise exception 'Rescisão não encontrada'; end if;
  if r.situacao <> 'aberta' then raise exception 'Esta rescisão não está em aberto'; end if;
  select * into c from public.contratos where id = r.contrato_id for update;
  if c.situacao <> 'ativo' then raise exception 'O contrato não está ativo'; end if;
  -- Recalcula com os dados de hoje (cobranças podem ter mudado).
  v_calc := public.calcular_rescisao(c.id, r.data_saida, r.isentar_multa);
  v_pnum := (v_calc -> 'periodo' ->> 'numero')::int;
  v_fim_mes := (date_trunc('month', (v_calc ->> 'vencimento_final')::date) + interval '1 month - 1 day')::date;

  -- Cobranças em aberto do período da saída em diante: canceladas.
  for kc in select id from public.cobrancas where contrato_id = c.id and situacao in ('aberta', 'emitida') and periodo_numero >= v_pnum loop
    perform public.cancelar_cobranca(kc.id, format('Rescisão %s', r.numero));
    v_cob_canceladas := v_cob_canceladas + 1;
  end loop;

  -- Períodos: o da saída termina na data de saída; os seguintes saem.
  if (v_calc -> 'cobranca_do_periodo' ->> 'situacao') is distinct from 'paga' then
    update public.contrato_periodos set fim = least(r.data_saida, fim), valor = (v_calc ->> 'aluguel_proporcional')::numeric,
      proporcional = (v_calc ->> 'aluguel_proporcional')::numeric < (v_calc ->> 'valor_mensal')::numeric
    where contrato_id = c.id and numero = v_pnum;
  end if;
  delete from public.contrato_periodos p where p.contrato_id = c.id and p.numero > v_pnum
    and not exists (select 1 from public.cobrancas k where k.contrato_id = c.id and k.periodo_numero = p.numero and k.situacao <> 'cancelada');

  -- Lançamentos em aberto que vencem depois do mês final: cancelados.
  update public.contrato_lancamentos set situacao = 'cancelado', motivo_cancelamento = format('Rescisão %s', r.numero), atualizado_em = now()
  where contrato_id = c.id and situacao = 'aberto' and vencimento > v_fim_mes;
  get diagnostics v_lanc_cancelados = row_count;

  -- Itens da rescisão viram lançamentos (entram na cobrança final e no repasse).
  for i in select * from public.rescisao_itens where rescisao_id = p_id order by ordem loop
    insert into public.contrato_lancamentos (contrato_id, conta_codigo, tipo, descricao, vencimento, valor, debito, credito, cobrar, incide_taxa, observacoes, criado_por)
    values (c.id, coalesce(i.conta_codigo, '3.1.25'), 'avulso', i.descricao, coalesce(i.vencimento, (v_calc ->> 'vencimento_final')::date), i.valor,
      i.debito, i.credito, true, false, concat_ws(' · ', format('Rescisão %s', r.numero), i.observacoes), interno.meu_corretor_id())
    returning id into v_lanc;
    update public.rescisao_itens set lancamento_id = v_lanc where id = i.id;
    v_lanc_criados := v_lanc_criados + 1;
  end loop;

  -- Contrato rescindido; imóvel cadastrado aqui fica inativo (o do Univen volta pela sincronização).
  update public.contratos set situacao = 'rescindido', rescindido_em = r.data_saida, termino = r.data_saida, atualizado_em = now() where id = c.id;
  update public.imoveis set situacao = 'inativo' where codigo = c.imovel_codigo and origem <> 'univen' and situacao = 'alugado';

  update public.rescisoes set situacao = 'executada', calculo = v_calc, executada_em = now(), executada_por = interno.meu_corretor_id(), atualizado_em = now()
  where id = p_id;
  return jsonb_build_object('cobrancas_canceladas', v_cob_canceladas, 'lancamentos_cancelados', v_lanc_cancelados, 'lancamentos_criados', v_lanc_criados);
end;
$$;
revoke all on function public.executar_rescisao(uuid) from public, anon;
grant execute on function public.executar_rescisao(uuid) to authenticated;

create or replace function public.cancelar_rescisao(p_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Informe o motivo'; end if;
  update public.rescisoes set situacao = 'cancelada', cancelada_em = now(), motivo_cancelamento = trim(p_motivo), atualizado_em = now()
  where id = p_id and situacao = 'aberta';
  if not found then raise exception 'Só rescisão em aberto pode ser cancelada'; end if;
end;
$$;
revoke all on function public.cancelar_rescisao(uuid, text) from public, anon;
grant execute on function public.cancelar_rescisao(uuid, text) to authenticated;

-- 4. Indicadores da Locação ganham as rescisões (em aberto e executadas).
create or replace function public.locacao_indicadores()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_hoje date := (now() at time zone 'America/Campo_Grande')::date;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  return (
    select jsonb_build_object(
      'ativos', count(*) filter (where situacao = 'ativo'),
      'novos', count(*) filter (where situacao = 'ativo' and inicio >= v_hoje - 30),
      'reajuste', count(*) filter (where situacao = 'ativo' and proximo_reajuste <= (date_trunc('month', v_hoje) + interval '1 month - 1 day')::date),
      'vencendo', count(*) filter (where situacao = 'ativo' and termino between v_hoje and v_hoje + 15),
      'vencidos', count(*) filter (where situacao = 'ativo' and termino < v_hoje),
      'sem_garantia', count(*) filter (where situacao = 'ativo' and garantia_tipo = 'nenhuma'),
      'rascunhos', count(*) filter (where situacao = 'rascunho'),
      'rescisoes_abertas', (select count(*) from public.rescisoes where situacao = 'aberta'),
      'rescisoes_executadas', (select count(*) from public.rescisoes where situacao = 'executada')
    )
    from public.contratos
  );
end;
$$;
