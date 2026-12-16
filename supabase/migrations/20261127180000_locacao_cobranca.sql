-- Etapa 8: cobrança dos aluguéis (geração por mês, emissão, baixa manual com
-- multa e juros do contrato, cancelamento). Boleto simulado: banco e PIX reais
-- só na Etapa 13. Nada é enviado ao cliente.
-- * Cada cobrança é o aluguel de um período do contrato (contrato_periodos)
--   mais os lançamentos do locatário que vencem até o fim do mês do vencimento
--   (regra do Unilocweb: o lançamento de 01/12 entra no boleto que vence em 12).
-- * Créditos ao locatário (desconto) entram negativos.

create sequence if not exists public.locacao_cobranca_numero;

create table if not exists public.cobrancas (
  id uuid primary key default gen_random_uuid(),
  numero bigint not null unique default nextval('public.locacao_cobranca_numero'),
  contrato_id uuid not null references public.contratos (id) on delete cascade,
  periodo_numero int not null,
  periodo_inicio date not null,
  periodo_fim date not null,
  vencimento date not null,
  valor_aluguel numeric(14,2) not null default 0,
  valor_debitos numeric(14,2) not null default 0,
  valor_creditos numeric(14,2) not null default 0,
  total numeric(14,2) not null,
  desconto_pontualidade numeric(14,2) not null default 0,
  situacao text not null default 'aberta' check (situacao in ('aberta', 'emitida', 'paga', 'cancelada')),
  forma_emissao text check (forma_emissao in ('recibo', 'boleto_simulado')),
  nosso_numero text,
  emitida_em timestamptz,
  pago_em date,
  valor_pago numeric(14,2),
  multa numeric(14,2) not null default 0,
  juros numeric(14,2) not null default 0,
  desconto_concedido numeric(14,2) not null default 0,
  destino text check (destino in ('caixa', 'conta')),
  baixada_em timestamptz,
  baixada_por uuid references public.corretores (id) on delete set null,
  cancelada_em timestamptz,
  motivo_cancelamento text,
  observacoes text,
  criado_por uuid references public.corretores (id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
comment on table public.cobrancas is 'Cobranças dos aluguéis (Etapa 8). Uma por período do contrato; lançamentos do locatário entram junto.';
create unique index if not exists cobrancas_uma_por_periodo on public.cobrancas (contrato_id, periodo_numero) where situacao <> 'cancelada';
create index if not exists cobrancas_vencimento on public.cobrancas (situacao, vencimento);
create index if not exists cobrancas_contrato on public.cobrancas (contrato_id, vencimento);
alter table public.cobrancas enable row level security;
revoke all on public.cobrancas from anon;
drop policy if exists "Gestão vê as cobranças" on public.cobrancas;
create policy "Gestão vê as cobranças" on public.cobrancas for select to authenticated using ((select interno.acessa_locacao()));
grant select on public.cobrancas to authenticated;
create trigger cobrancas_auditoria after insert or update or delete on public.cobrancas for each row execute function interno.auditar_locacao();

create table if not exists public.cobranca_itens (
  id uuid primary key default gen_random_uuid(),
  cobranca_id uuid not null references public.cobrancas (id) on delete cascade,
  ordem int not null,
  tipo text not null check (tipo in ('aluguel', 'lancamento', 'multa', 'juros', 'desconto')),
  conta_codigo text references public.plano_contas (codigo),
  descricao text not null,
  valor numeric(14,2) not null,
  lancamento_id uuid references public.contrato_lancamentos (id) on delete set null
);
create index if not exists cobranca_itens_cobranca on public.cobranca_itens (cobranca_id, ordem);
alter table public.cobranca_itens enable row level security;
revoke all on public.cobranca_itens from anon;
drop policy if exists "Gestão vê os itens das cobranças" on public.cobranca_itens;
create policy "Gestão vê os itens das cobranças" on public.cobranca_itens for select to authenticated using ((select interno.acessa_locacao()));
grant select on public.cobranca_itens to authenticated;

-- Lançamentos ganham o vínculo com a cobrança e as situações cobrado/pago.
alter table public.contrato_lancamentos add column if not exists cobranca_id uuid references public.cobrancas (id) on delete set null;
alter table public.contrato_lancamentos drop constraint if exists contrato_lancamentos_situacao_check;
alter table public.contrato_lancamentos add constraint contrato_lancamentos_situacao_check check (situacao in ('aberto', 'cobrado', 'pago', 'cancelado'));
create index if not exists contrato_lancamentos_cobranca on public.contrato_lancamentos (cobranca_id);

-- Lançamento "cobrado" ou "pago" não se altera nem se cancela por fora.
create or replace function public.editar_lancamento(p_id uuid, p jsonb)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  l public.contrato_lancamentos;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  select * into l from public.contrato_lancamentos where id = p_id for update;
  if l.id is null then raise exception 'Lançamento não encontrado'; end if;
  if l.situacao <> 'aberto' then raise exception 'Só lançamento em aberto pode ser alterado (este já está numa cobrança)'; end if;
  update public.contrato_lancamentos set
    descricao = coalesce(nullif(trim(p ->> 'descricao'), ''), descricao),
    vencimento = coalesce(nullif(p ->> 'vencimento', '')::date, vencimento),
    valor = coalesce(nullif(p ->> 'valor', '')::numeric, valor),
    debito = coalesce(nullif(p ->> 'debito', ''), debito),
    credito = coalesce(nullif(p ->> 'credito', ''), credito),
    cobrar = coalesce((p ->> 'cobrar')::boolean, cobrar),
    incide_taxa = coalesce((p ->> 'incide_taxa')::boolean, incide_taxa),
    dados = coalesce(p -> 'dados', dados),
    observacoes = case when p ? 'observacoes' then nullif(trim(p ->> 'observacoes'), '') else observacoes end,
    atualizado_em = now()
  where id = p_id;
end;
$$;

-- 1. Prévia da geração: períodos que vencem no mês, com os lançamentos que entrariam.
create or replace function public.cobrancas_previa(p_mes date, p_contratos uuid[] default null)
returns table (
  contrato_id uuid, contrato_numero bigint, locatarios text, periodo_numero int, periodo_inicio date, periodo_fim date,
  vencimento date, valor_aluguel numeric, valor_debitos numeric, valor_creditos numeric, total numeric,
  lancamentos int, situacao text)
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_ini date := date_trunc('month', p_mes)::date;
  v_fim date := (date_trunc('month', p_mes) + interval '1 month - 1 day')::date;
  r record;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  for r in
    select c.id, c.numero, p.numero as pnum, p.inicio, p.fim, p.vencimento as venc, p.valor
    from public.contratos c
    join public.contrato_periodos p on p.contrato_id = c.id
    where c.situacao = 'ativo' and not p.anterior_a_movimentacao
      and p.vencimento between v_ini and v_fim
      and (p_contratos is null or c.id = any (p_contratos))
    order by p.vencimento, c.numero
  loop
    contrato_id := r.id;
    contrato_numero := r.numero;
    periodo_numero := r.pnum;
    periodo_inicio := r.inicio;
    periodo_fim := r.fim;
    vencimento := r.venc;
    valor_aluguel := r.valor;
    select string_agg(pe.nome, ', ' order by cp.ordem) into locatarios
      from public.contrato_partes cp join public.pessoas pe on pe.id = cp.pessoa_id
      where cp.contrato_id = r.id and cp.papel = 'locatario';
    select coalesce(sum(l.valor) filter (where l.debito = 'locatario'), 0),
           coalesce(sum(l.valor) filter (where l.credito = 'locatario'), 0),
           count(*)
      into valor_debitos, valor_creditos, lancamentos
      from public.contrato_lancamentos l
      where l.contrato_id = r.id and l.situacao = 'aberto' and l.cobrar
        and (l.debito = 'locatario' or l.credito = 'locatario')
        and l.vencimento <= v_fim;
    total := valor_aluguel + valor_debitos - valor_creditos;
    situacao := case
      when exists (select 1 from public.cobrancas k where k.contrato_id = r.id and k.periodo_numero = r.pnum and k.situacao <> 'cancelada') then 'ja_gerada'
      when total <= 0 then 'sem_valor'
      else 'gerar' end;
    return next;
  end loop;
end;
$$;
revoke all on function public.cobrancas_previa(date, uuid[]) from public, anon;
grant execute on function public.cobrancas_previa(date, uuid[]) to authenticated;

-- 2. Gerar (mesma conta da prévia; só as "gerar").
create or replace function public.gerar_cobrancas(p_mes date, p_contratos uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_fim date := (date_trunc('month', p_mes) + interval '1 month - 1 day')::date;
  r record;
  c public.contratos;
  v_id uuid;
  v_ordem int;
  v_geradas int := 0;
  v_total numeric := 0;
  l record;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  for r in select * from public.cobrancas_previa(p_mes, p_contratos) x where x.situacao = 'gerar' loop
    select * into c from public.contratos where id = r.contrato_id for update;
    insert into public.cobrancas (contrato_id, periodo_numero, periodo_inicio, periodo_fim, vencimento, valor_aluguel,
      valor_debitos, valor_creditos, total, desconto_pontualidade, criado_por)
    values (r.contrato_id, r.periodo_numero, r.periodo_inicio, r.periodo_fim, r.vencimento, r.valor_aluguel,
      r.valor_debitos, r.valor_creditos, r.total,
      round(r.valor_aluguel * coalesce(c.desconto_pontualidade, 0) / 100, 2), interno.meu_corretor_id())
    returning id into v_id;

    insert into public.cobranca_itens (cobranca_id, ordem, tipo, conta_codigo, descricao, valor)
    values (v_id, 1, 'aluguel', '3.1.1', format('ALUGUEL %s a %s', to_char(r.periodo_inicio, 'DD/MM/YYYY'), to_char(r.periodo_fim, 'DD/MM/YYYY')), r.valor_aluguel);
    v_ordem := 1;
    for l in
      select * from public.contrato_lancamentos x
      where x.contrato_id = r.contrato_id and x.situacao = 'aberto' and x.cobrar
        and (x.debito = 'locatario' or x.credito = 'locatario') and x.vencimento <= v_fim
      order by x.vencimento, x.criado_em
      for update
    loop
      v_ordem := v_ordem + 1;
      insert into public.cobranca_itens (cobranca_id, ordem, tipo, conta_codigo, descricao, valor, lancamento_id)
      values (v_id, v_ordem, 'lancamento', l.conta_codigo, l.descricao, case when l.debito = 'locatario' then l.valor else -l.valor end, l.id);
      update public.contrato_lancamentos set situacao = 'cobrado', cobranca_id = v_id, atualizado_em = now() where id = l.id;
    end loop;
    v_geradas := v_geradas + 1;
    v_total := v_total + r.total;
  end loop;
  return jsonb_build_object('geradas', v_geradas, 'total', v_total);
end;
$$;
revoke all on function public.gerar_cobrancas(date, uuid[]) from public, anon;
grant execute on function public.gerar_cobrancas(date, uuid[]) to authenticated;

-- 3. Emitir (boleto simulado ou recibo). Pode reemitir uma já emitida.
create or replace function public.emitir_cobrancas(p_ids uuid[], p_forma text default 'boleto_simulado')
returns int
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_n int;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if p_forma not in ('recibo', 'boleto_simulado') then raise exception 'Forma de emissão inválida'; end if;
  update public.cobrancas set
    situacao = 'emitida', forma_emissao = p_forma, emitida_em = now(),
    nosso_numero = coalesce(nosso_numero, 'SIM' || lpad(numero::text, 9, '0')), atualizado_em = now()
  where id = any (p_ids) and situacao in ('aberta', 'emitida');
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.emitir_cobrancas(uuid[], text) from public, anon;
grant execute on function public.emitir_cobrancas(uuid[], text) to authenticated;

-- 4. Cálculo da baixa: multa e juros pelas regras do contrato.
--    Vencimento em fim de semana ou feriado vai para o próximo dia útil.
create or replace function public.calcular_baixa(p_id uuid, p_data date)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  k public.cobrancas;
  c public.contratos;
  v_venc date;
  v_dias int;
  v_base numeric;
  v_multa numeric := 0;
  v_juros numeric := 0;
  v_desconto numeric := 0;
  v_pj boolean;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  select * into k from public.cobrancas where id = p_id;
  if k.id is null then raise exception 'Cobrança não encontrada'; end if;
  select * into c from public.contratos where id = k.contrato_id;
  v_venc := k.vencimento;
  while not interno.dia_util(v_venc) loop
    v_venc := v_venc + 1;
  end loop;
  v_dias := greatest(p_data - v_venc, 0);
  v_base := case when c.multa_base = 'aluguel' then k.valor_aluguel else k.total end;
  select pe.tipo = 'pj' into v_pj
    from public.contrato_partes cp join public.pessoas pe on pe.id = cp.pessoa_id
    where cp.contrato_id = c.id and cp.papel = 'locatario' order by cp.ordem limit 1;

  if v_dias > 0 and v_dias >= coalesce(c.multa_a_partir_dia, 1) and not (c.multa_pj_omitir and coalesce(v_pj, false)) then
    v_multa := round(v_base * c.multa_percentual / 100 *
      case when c.multa_forma = 'diaria_30' then least(v_dias, 30) / 30.0 else 1 end, 2);
  end if;
  if v_dias > 0 and v_dias >= coalesce(c.juros_a_partir_dia, 1) then
    v_juros := round(k.total * c.juros_percentual / 100 *
      case when c.juros_periodo = 'mes' then v_dias / 30.0 else v_dias end, 2);
  end if;
  if v_dias = 0 then
    v_desconto := k.desconto_pontualidade;
  end if;
  return jsonb_build_object('vencimento_util', v_venc, 'dias_atraso', v_dias, 'valor', k.total,
    'multa', v_multa, 'juros', v_juros, 'desconto', v_desconto, 'total', k.total + v_multa + v_juros - v_desconto);
end;
$$;
revoke all on function public.calcular_baixa(uuid, date) from public, anon;
grant execute on function public.calcular_baixa(uuid, date) to authenticated;

-- 5. Baixa manual. Multa e juros podem ser alterados antes de confirmar.
create or replace function public.baixar_cobranca(p_id uuid, p_data date, p_destino text,
  p_multa numeric default null, p_juros numeric default null, p_valor_pago numeric default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  k public.cobrancas;
  v_calc jsonb;
  v_multa numeric;
  v_juros numeric;
  v_desconto numeric;
  v_total numeric;
  v_ordem int;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  select * into k from public.cobrancas where id = p_id for update;
  if k.id is null then raise exception 'Cobrança não encontrada'; end if;
  if k.situacao not in ('aberta', 'emitida') then raise exception 'Esta cobrança não está em aberto'; end if;
  if p_destino not in ('caixa', 'conta') then raise exception 'Informe para onde vai o dinheiro (caixa ou conta)'; end if;
  if p_data is null then raise exception 'Informe a data do pagamento'; end if;
  if p_data > (now() at time zone 'America/Campo_Grande')::date then raise exception 'A data do pagamento não pode ser futura'; end if;
  v_calc := public.calcular_baixa(p_id, p_data);
  v_multa := round(coalesce(p_multa, (v_calc ->> 'multa')::numeric), 2);
  v_juros := round(coalesce(p_juros, (v_calc ->> 'juros')::numeric), 2);
  v_desconto := (v_calc ->> 'desconto')::numeric;
  if v_multa < 0 or v_juros < 0 then raise exception 'Multa e juros não podem ser negativos'; end if;
  v_total := k.total + v_multa + v_juros - v_desconto;

  select max(ordem) into v_ordem from public.cobranca_itens where cobranca_id = p_id;
  if v_multa > 0 then
    v_ordem := v_ordem + 1;
    insert into public.cobranca_itens (cobranca_id, ordem, tipo, conta_codigo, descricao, valor) values (p_id, v_ordem, 'multa', '1.2.2', 'MULTA POR ATRASO', v_multa);
  end if;
  if v_juros > 0 then
    v_ordem := v_ordem + 1;
    insert into public.cobranca_itens (cobranca_id, ordem, tipo, conta_codigo, descricao, valor) values (p_id, v_ordem, 'juros', '1.2.1', 'JUROS DE MORA', v_juros);
  end if;
  if v_desconto > 0 then
    v_ordem := v_ordem + 1;
    insert into public.cobranca_itens (cobranca_id, ordem, tipo, conta_codigo, descricao, valor) values (p_id, v_ordem, 'desconto', '3.1.14', 'DESCONTO DE PONTUALIDADE', -v_desconto);
  end if;

  update public.cobrancas set
    situacao = 'paga', pago_em = p_data, valor_pago = coalesce(p_valor_pago, v_total), multa = v_multa, juros = v_juros,
    desconto_concedido = v_desconto, destino = p_destino, baixada_em = now(), baixada_por = interno.meu_corretor_id(), atualizado_em = now()
  where id = p_id;
  update public.contrato_lancamentos set situacao = 'pago', atualizado_em = now() where cobranca_id = p_id and situacao = 'cobrado';
  return jsonb_build_object('total', v_total, 'multa', v_multa, 'juros', v_juros, 'desconto', v_desconto, 'dias_atraso', v_calc -> 'dias_atraso');
end;
$$;
revoke all on function public.baixar_cobranca(uuid, date, text, numeric, numeric, numeric) from public, anon;
grant execute on function public.baixar_cobranca(uuid, date, text, numeric, numeric, numeric) to authenticated;

-- 6. Estornar a baixa (volta para emitida/aberta; tira multa, juros e desconto).
create or replace function public.estornar_baixa(p_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  k public.cobrancas;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Informe o motivo do estorno'; end if;
  select * into k from public.cobrancas where id = p_id for update;
  if k.situacao <> 'paga' then raise exception 'Só cobrança paga pode ter a baixa estornada'; end if;
  delete from public.cobranca_itens where cobranca_id = p_id and tipo in ('multa', 'juros', 'desconto');
  update public.cobrancas set
    situacao = case when emitida_em is null then 'aberta' else 'emitida' end,
    pago_em = null, valor_pago = null, multa = 0, juros = 0, desconto_concedido = 0, destino = null,
    baixada_em = null, baixada_por = null,
    observacoes = concat_ws(E'\n', observacoes, format('Baixa estornada em %s: %s', to_char(now() at time zone 'America/Campo_Grande', 'DD/MM/YYYY HH24:MI'), trim(p_motivo))),
    atualizado_em = now()
  where id = p_id;
  update public.contrato_lancamentos set situacao = 'cobrado', atualizado_em = now() where cobranca_id = p_id and situacao = 'pago';
end;
$$;
revoke all on function public.estornar_baixa(uuid, text) from public, anon;
grant execute on function public.estornar_baixa(uuid, text) to authenticated;

-- 7. Cancelar (lançamentos voltam para "em aberto" e entram na próxima).
create or replace function public.cancelar_cobranca(p_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  k public.cobrancas;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Informe o motivo do cancelamento'; end if;
  select * into k from public.cobrancas where id = p_id for update;
  if k.id is null then raise exception 'Cobrança não encontrada'; end if;
  if k.situacao not in ('aberta', 'emitida') then raise exception 'Cobrança paga: estorne a baixa antes de cancelar'; end if;
  update public.contrato_lancamentos set situacao = 'aberto', cobranca_id = null, atualizado_em = now() where cobranca_id = p_id;
  update public.cobrancas set situacao = 'cancelada', cancelada_em = now(), motivo_cancelamento = trim(p_motivo), atualizado_em = now() where id = p_id;
end;
$$;
revoke all on function public.cancelar_cobranca(uuid, text) from public, anon;
grant execute on function public.cancelar_cobranca(uuid, text) to authenticated;
