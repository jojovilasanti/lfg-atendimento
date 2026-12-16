-- Etapa 9: financeiro da locação.
-- * Contas bancárias (banco e caixa do escritório) com saldo inicial.
-- * Controle de caixa: movimentos de crédito (C) e débito (D). A baixa de uma
--   cobrança gera o crédito sozinha; o estorno da baixa apaga. Movimentos
--   manuais e transferências entre contas. Conferência (conciliação) em lote.
-- * Contas a pagar: lançamentos que a imobiliária paga a terceiros (IPTU,
--   condomínio, seguros, consumo, reparos) viram contas a pagar sozinhos, e as
--   despesas avulsas da imobiliária. Pagar gera o débito no caixa; o estorno apaga.

-- 1. Contas bancárias.
create table if not exists public.contas_bancarias (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  tipo text not null check (tipo in ('banco', 'caixa')),
  banco text,
  agencia text,
  conta text,
  plano_codigo text references public.plano_contas (codigo),
  saldo_inicial numeric(14,2) not null default 0,
  saldo_inicial_em date not null default ((now() at time zone 'America/Campo_Grande')::date),
  padrao boolean not null default false,
  ativa boolean not null default true,
  criado_em timestamptz not null default now()
);
create unique index if not exists contas_bancarias_padrao on public.contas_bancarias (tipo) where padrao;
alter table public.contas_bancarias enable row level security;
revoke all on public.contas_bancarias from anon;
drop policy if exists "Gestão vê as contas bancárias" on public.contas_bancarias;
create policy "Gestão vê as contas bancárias" on public.contas_bancarias for select to authenticated using ((select interno.acessa_locacao()));
grant select on public.contas_bancarias to authenticated;
create trigger contas_bancarias_auditoria after insert or update or delete on public.contas_bancarias for each row execute function interno.auditar_locacao();

insert into public.contas_bancarias (nome, tipo, banco, plano_codigo, saldo_inicial, saldo_inicial_em, padrao)
select * from (values
  ('Bradesco · conta principal', 'banco', '237 Bradesco', '5.1.1', 0::numeric, date '2026-11-01', true),
  ('Caixa do escritório', 'caixa', null, '5.2.1', 0::numeric, date '2026-11-01', true)
) v
where not exists (select 1 from public.contas_bancarias);

-- 2. Movimentos do caixa.
create table if not exists public.movimentos_caixa (
  id uuid primary key default gen_random_uuid(),
  conta_bancaria_id uuid not null references public.contas_bancarias (id),
  data date not null,
  natureza text not null check (natureza in ('C', 'D')),
  valor numeric(14,2) not null check (valor > 0),
  plano_codigo text references public.plano_contas (codigo),
  descricao text not null check (length(trim(descricao)) > 0),
  origem text not null default 'manual' check (origem in ('cobranca', 'conta_pagar', 'repasse', 'rescisao', 'estorno', 'transferencia', 'manual')),
  origem_id uuid,
  contrato_id uuid references public.contratos (id) on delete set null,
  agrupador uuid,
  conferido boolean not null default false,
  conferido_por uuid references public.corretores (id) on delete set null,
  conferido_em timestamptz,
  observacoes text,
  criado_por uuid references public.corretores (id) on delete set null,
  criado_em timestamptz not null default now()
);
comment on table public.movimentos_caixa is 'Controle de caixa (Etapa 9). C = entrou, D = saiu. Movimentos automáticos só saem estornando a origem.';
create index if not exists movimentos_caixa_conta on public.movimentos_caixa (conta_bancaria_id, data);
create index if not exists movimentos_caixa_origem on public.movimentos_caixa (origem, origem_id);
alter table public.movimentos_caixa enable row level security;
revoke all on public.movimentos_caixa from anon;
drop policy if exists "Gestão vê o caixa" on public.movimentos_caixa;
create policy "Gestão vê o caixa" on public.movimentos_caixa for select to authenticated using ((select interno.acessa_locacao()));
grant select on public.movimentos_caixa to authenticated;
create trigger movimentos_caixa_auditoria after insert or update or delete on public.movimentos_caixa for each row execute function interno.auditar_locacao();

-- 3. Contas a pagar.
create table if not exists public.contas_pagar (
  id uuid primary key default gen_random_uuid(),
  origem text not null check (origem in ('lancamento', 'despesa')),
  lancamento_id uuid unique references public.contrato_lancamentos (id) on delete cascade,
  contrato_id uuid references public.contratos (id) on delete set null,
  plano_codigo text references public.plano_contas (codigo),
  favorecido text,
  descricao text not null,
  vencimento date not null,
  valor numeric(14,2) not null check (valor > 0),
  situacao text not null default 'aberta' check (situacao in ('aberta', 'paga', 'cancelada')),
  pago_em date,
  valor_pago numeric(14,2),
  conta_bancaria_id uuid references public.contas_bancarias (id),
  movimento_id uuid references public.movimentos_caixa (id) on delete set null,
  parcela int not null default 1,
  parcelas int not null default 1,
  grupo_id uuid,
  motivo_cancelamento text,
  observacoes text,
  criado_por uuid references public.corretores (id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
comment on table public.contas_pagar is 'Contas a pagar (Etapa 9): lançamentos que a imobiliária paga a terceiros e despesas avulsas.';
create index if not exists contas_pagar_situacao on public.contas_pagar (situacao, vencimento);
create index if not exists contas_pagar_contrato on public.contas_pagar (contrato_id);
alter table public.contas_pagar enable row level security;
revoke all on public.contas_pagar from anon;
drop policy if exists "Gestão vê as contas a pagar" on public.contas_pagar;
create policy "Gestão vê as contas a pagar" on public.contas_pagar for select to authenticated using ((select interno.acessa_locacao()));
grant select on public.contas_pagar to authenticated;
create trigger contas_pagar_auditoria after insert or update or delete on public.contas_pagar for each row execute function interno.auditar_locacao();

-- 4. Lançamento → conta a pagar. Vira conta a pagar quando a imobiliária paga
--    a um terceiro: crédito "terceiro", ou crédito "imobiliária" em conta de
--    repasse a terceiros (condomínio, IPTU, consumo, seguros, internet) — é como
--    o Unilocweb registra o seguro fiança e o IPTU.
create or replace function interno.lancamento_vira_conta_pagar(l public.contrato_lancamentos)
returns boolean
language sql
immutable
set search_path to ''
as $$
  select l.situacao <> 'cancelado' and (
    l.credito = 'terceiro'
    or (l.credito = 'imobiliaria' and (l.conta_codigo in ('3.1.2', '3.1.4', '3.1.5', '3.1.6', '3.1.7', '3.1.8', '3.1.17') or l.conta_codigo like '3.1.3%'))
  );
$$;

create or replace function interno.sincronizar_conta_pagar() returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_cp public.contas_pagar;
  v_numero bigint;
  v_venc date;
  v_favorecido text;
begin
  select * into v_cp from public.contas_pagar where lancamento_id = new.id;
  if interno.lancamento_vira_conta_pagar(new) then
    select numero into v_numero from public.contratos where id = new.contrato_id;
    v_venc := coalesce(nullif(new.dados -> 'unilocweb' ->> 'vencimento_locador', '')::date, new.vencimento);
    v_favorecido := coalesce(nullif(new.dados ->> 'seguradora', ''), case
      when new.conta_codigo like '3.1.3%' then 'Prefeitura (IPTU)'
      when new.conta_codigo = '3.1.2' then 'Condomínio'
      when new.conta_codigo in ('3.1.7', '3.1.8') then 'Seguradora'
      when new.conta_codigo in ('3.1.4', '3.1.5', '3.1.6', '3.1.17') then 'Concessionária'
      else null end);
    if v_cp.id is null then
      insert into public.contas_pagar (origem, lancamento_id, contrato_id, plano_codigo, favorecido, descricao, vencimento, valor)
      values ('lancamento', new.id, new.contrato_id, new.conta_codigo, v_favorecido,
        format('%s · contrato %s', new.descricao, v_numero), v_venc, new.valor);
    elsif v_cp.situacao = 'aberta' then
      update public.contas_pagar set plano_codigo = new.conta_codigo, descricao = format('%s · contrato %s', new.descricao, v_numero),
        vencimento = v_venc, valor = new.valor, atualizado_em = now()
      where id = v_cp.id;
    elsif v_cp.situacao = 'cancelada' then
      update public.contas_pagar set situacao = 'aberta', motivo_cancelamento = null, valor = new.valor, vencimento = v_venc, atualizado_em = now()
      where id = v_cp.id;
    end if;
  elsif v_cp.id is not null and v_cp.situacao = 'aberta' then
    update public.contas_pagar set situacao = 'cancelada', motivo_cancelamento = 'Lançamento cancelado ou alterado', atualizado_em = now()
    where id = v_cp.id;
  end if;
  return null;
end;
$$;

create trigger contrato_lancamentos_conta_pagar
after insert or update of situacao, credito, conta_codigo, valor, vencimento, descricao on public.contrato_lancamentos
for each row execute function interno.sincronizar_conta_pagar();

-- Os lançamentos que já existem (importados do Unilocweb).
update public.contrato_lancamentos set descricao = descricao
where interno.lancamento_vira_conta_pagar(contrato_lancamentos);

-- 5. Cobrança paga → crédito no caixa; baixa estornada → sai do caixa.
create or replace function interno.cobranca_no_caixa() returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_conta uuid;
  v_numero bigint;
begin
  if new.situacao = 'paga' and old.situacao is distinct from 'paga' then
    select id into v_conta from public.contas_bancarias
      where tipo = case when new.destino = 'caixa' then 'caixa' else 'banco' end and padrao and ativa;
    if v_conta is null then
      raise exception 'Cadastre a conta % padrão em Financeiro → Contas bancárias', case when new.destino = 'caixa' then 'de caixa' else 'bancária' end;
    end if;
    select numero into v_numero from public.contratos where id = new.contrato_id;
    insert into public.movimentos_caixa (conta_bancaria_id, data, natureza, valor, plano_codigo, descricao, origem, origem_id, contrato_id, criado_por)
    values (v_conta, new.pago_em, 'C', new.valor_pago, '1.1.1',
      format('Aluguel do contrato %s · cobrança %s', v_numero, new.numero), 'cobranca', new.id, new.contrato_id, interno.meu_corretor_id());
  elsif old.situacao = 'paga' and new.situacao <> 'paga' then
    delete from public.movimentos_caixa where origem = 'cobranca' and origem_id = new.id;
  end if;
  return null;
end;
$$;

create trigger cobrancas_no_caixa
after update of situacao on public.cobrancas
for each row execute function interno.cobranca_no_caixa();

-- 6. Pagar contas (em lote) e estornar o pagamento.
create or replace function public.pagar_contas(p_ids uuid[], p_data date, p_conta uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  c record;
  v_mov uuid;
  v_n int := 0;
  v_total numeric := 0;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if p_data is null then raise exception 'Informe a data do pagamento'; end if;
  if p_data > (now() at time zone 'America/Campo_Grande')::date then raise exception 'A data do pagamento não pode ser futura'; end if;
  if not exists (select 1 from public.contas_bancarias where id = p_conta and ativa) then raise exception 'Escolha a conta de onde sai o dinheiro'; end if;
  for c in select * from public.contas_pagar where id = any (p_ids) and situacao = 'aberta' for update loop
    insert into public.movimentos_caixa (conta_bancaria_id, data, natureza, valor, plano_codigo, descricao, origem, origem_id, contrato_id, criado_por)
    values (p_conta, p_data, 'D', c.valor, c.plano_codigo, concat_ws(' · ', c.favorecido, c.descricao), 'conta_pagar', c.id, c.contrato_id, interno.meu_corretor_id())
    returning id into v_mov;
    update public.contas_pagar set situacao = 'paga', pago_em = p_data, valor_pago = c.valor, conta_bancaria_id = p_conta,
      movimento_id = v_mov, atualizado_em = now()
    where id = c.id;
    v_n := v_n + 1;
    v_total := v_total + c.valor;
  end loop;
  return jsonb_build_object('pagas', v_n, 'total', v_total);
end;
$$;
revoke all on function public.pagar_contas(uuid[], date, uuid) from public, anon;
grant execute on function public.pagar_contas(uuid[], date, uuid) to authenticated;

create or replace function public.estornar_pagamento_conta(p_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  c public.contas_pagar;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Informe o motivo do estorno'; end if;
  select * into c from public.contas_pagar where id = p_id for update;
  if c.situacao <> 'paga' then raise exception 'Só conta paga pode ter o pagamento estornado'; end if;
  delete from public.movimentos_caixa where origem = 'conta_pagar' and origem_id = p_id;
  update public.contas_pagar set situacao = 'aberta', pago_em = null, valor_pago = null, conta_bancaria_id = null, movimento_id = null,
    observacoes = concat_ws(E'\n', observacoes, format('Pagamento estornado em %s: %s', to_char(now() at time zone 'America/Campo_Grande', 'DD/MM/YYYY HH24:MI'), trim(p_motivo))),
    atualizado_em = now()
  where id = p_id;
end;
$$;
revoke all on function public.estornar_pagamento_conta(uuid, text) from public, anon;
grant execute on function public.estornar_pagamento_conta(uuid, text) to authenticated;

-- 7. Despesas avulsas da imobiliária (com parcelas) e cancelamento.
create or replace function public.criar_despesa(p jsonb)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_n int := coalesce(nullif(p ->> 'parcelas', '')::int, 1);
  v_valor numeric := nullif(p ->> 'valor', '')::numeric;
  v_primeiro date := nullif(p ->> 'vencimento', '')::date;
  v_desc text := trim(coalesce(p ->> 'descricao', ''));
  v_grupo uuid := gen_random_uuid();
  v_cada numeric;
  i int;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if v_desc = '' then raise exception 'Informe a descrição'; end if;
  if v_primeiro is null then raise exception 'Informe o vencimento'; end if;
  if v_valor is null or v_valor <= 0 then raise exception 'Informe um valor maior que zero'; end if;
  if v_n < 1 or v_n > 120 then raise exception 'Parcelas: de 1 a 120'; end if;
  if not exists (select 1 from public.plano_contas where codigo = p ->> 'plano_codigo' and nivel >= 3 and (codigo like '2.%' or codigo like '3.%')) then
    raise exception 'Escolha uma conta de despesa do plano de contas';
  end if;
  v_cada := trunc(v_valor / v_n, 2);
  for i in 1 .. v_n loop
    insert into public.contas_pagar (origem, contrato_id, plano_codigo, favorecido, descricao, vencimento, valor, parcela, parcelas, grupo_id, observacoes, criado_por)
    values ('despesa', nullif(p ->> 'contrato_id', '')::uuid, p ->> 'plano_codigo', nullif(trim(p ->> 'favorecido'), ''),
      v_desc || case when v_n > 1 then format(' (%s/%s)', i, v_n) else '' end,
      (v_primeiro + make_interval(months => i - 1))::date,
      v_cada + case when i = v_n then v_valor - v_cada * v_n else 0 end,
      i, v_n, v_grupo, nullif(trim(p ->> 'observacoes'), ''), interno.meu_corretor_id());
  end loop;
  return v_grupo;
end;
$$;
revoke all on function public.criar_despesa(jsonb) from public, anon;
grant execute on function public.criar_despesa(jsonb) to authenticated;

create or replace function public.cancelar_conta_pagar(p_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  c public.contas_pagar;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Informe o motivo do cancelamento'; end if;
  select * into c from public.contas_pagar where id = p_id for update;
  if c.id is null then raise exception 'Conta não encontrada'; end if;
  if c.situacao <> 'aberta' then raise exception 'Só conta em aberto pode ser cancelada'; end if;
  if c.origem = 'lancamento' then raise exception 'Esta conta vem de um lançamento do contrato: cancele o lançamento em Lançamentos'; end if;
  update public.contas_pagar set situacao = 'cancelada', motivo_cancelamento = trim(p_motivo), atualizado_em = now() where id = p_id;
end;
$$;
revoke all on function public.cancelar_conta_pagar(uuid, text) from public, anon;
grant execute on function public.cancelar_conta_pagar(uuid, text) to authenticated;

-- 8. Movimentos manuais, transferência, exclusão (só manuais) e conferência.
create or replace function public.criar_movimento(p jsonb)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_id uuid;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if coalesce(trim(p ->> 'descricao'), '') = '' then raise exception 'Informe a descrição'; end if;
  if coalesce(nullif(p ->> 'valor', '')::numeric, 0) <= 0 then raise exception 'Informe um valor maior que zero'; end if;
  if p ->> 'natureza' not in ('C', 'D') then raise exception 'Escolha entrada ou saída'; end if;
  insert into public.movimentos_caixa (conta_bancaria_id, data, natureza, valor, plano_codigo, descricao, origem, observacoes, criado_por)
  values ((p ->> 'conta_bancaria_id')::uuid, (p ->> 'data')::date, p ->> 'natureza', (p ->> 'valor')::numeric,
    nullif(p ->> 'plano_codigo', ''), trim(p ->> 'descricao'), 'manual', nullif(trim(p ->> 'observacoes'), ''), interno.meu_corretor_id())
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.criar_movimento(jsonb) from public, anon;
grant execute on function public.criar_movimento(jsonb) to authenticated;

create or replace function public.transferir_entre_contas(p_de uuid, p_para uuid, p_data date, p_valor numeric, p_descricao text default null)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_grupo uuid := gen_random_uuid();
  v_desc text;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if p_de = p_para then raise exception 'Escolha contas diferentes'; end if;
  if coalesce(p_valor, 0) <= 0 then raise exception 'Informe um valor maior que zero'; end if;
  v_desc := coalesce(nullif(trim(p_descricao), ''), format('Transferência: %s → %s',
    (select nome from public.contas_bancarias where id = p_de), (select nome from public.contas_bancarias where id = p_para)));
  insert into public.movimentos_caixa (conta_bancaria_id, data, natureza, valor, plano_codigo, descricao, origem, agrupador, criado_por)
  values (p_de, p_data, 'D', p_valor, '5.3.1', v_desc, 'transferencia', v_grupo, interno.meu_corretor_id()),
         (p_para, p_data, 'C', p_valor, '5.3.1', v_desc, 'transferencia', v_grupo, interno.meu_corretor_id());
  return v_grupo;
end;
$$;
revoke all on function public.transferir_entre_contas(uuid, uuid, date, numeric, text) from public, anon;
grant execute on function public.transferir_entre_contas(uuid, uuid, date, numeric, text) to authenticated;

create or replace function public.excluir_movimento(p_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  m public.movimentos_caixa;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  select * into m from public.movimentos_caixa where id = p_id;
  if m.id is null then raise exception 'Movimento não encontrado'; end if;
  if m.origem not in ('manual', 'transferencia') then
    raise exception 'Movimento automático: estorne a origem (baixa da cobrança ou pagamento da conta)';
  end if;
  if m.conferido then raise exception 'Movimento conferido: desconfira antes de excluir'; end if;
  if m.origem = 'transferencia' then
    delete from public.movimentos_caixa where agrupador = m.agrupador;
  else
    delete from public.movimentos_caixa where id = p_id;
  end if;
end;
$$;
revoke all on function public.excluir_movimento(uuid) from public, anon;
grant execute on function public.excluir_movimento(uuid) to authenticated;

create or replace function public.conferir_movimentos(p_ids uuid[], p_conferido boolean)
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
  update public.movimentos_caixa set
    conferido = p_conferido,
    conferido_por = case when p_conferido then interno.meu_corretor_id() end,
    conferido_em = case when p_conferido then now() end
  where id = any (p_ids) and conferido is distinct from p_conferido;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.conferir_movimentos(uuid[], boolean) from public, anon;
grant execute on function public.conferir_movimentos(uuid[], boolean) to authenticated;

-- 9. Contas bancárias: salvar (nova ou existente) e saldos.
create or replace function public.salvar_conta_bancaria(p_id uuid, p jsonb)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_id uuid := p_id;
  v_tipo text := coalesce(nullif(p ->> 'tipo', ''), 'banco');
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if coalesce(trim(p ->> 'nome'), '') = '' then raise exception 'Informe o nome da conta'; end if;
  if coalesce((p ->> 'padrao')::boolean, false) then
    update public.contas_bancarias set padrao = false where tipo = v_tipo and id is distinct from v_id;
  end if;
  if v_id is null then
    insert into public.contas_bancarias (nome, tipo, banco, agencia, conta, plano_codigo, saldo_inicial, saldo_inicial_em, padrao, ativa)
    values (trim(p ->> 'nome'), v_tipo, nullif(trim(p ->> 'banco'), ''), nullif(trim(p ->> 'agencia'), ''), nullif(trim(p ->> 'conta'), ''),
      case when v_tipo = 'caixa' then '5.2.1' else '5.1.1' end,
      coalesce(nullif(p ->> 'saldo_inicial', '')::numeric, 0),
      coalesce(nullif(p ->> 'saldo_inicial_em', '')::date, (now() at time zone 'America/Campo_Grande')::date),
      coalesce((p ->> 'padrao')::boolean, false), true)
    returning id into v_id;
  else
    update public.contas_bancarias set
      nome = trim(p ->> 'nome'), banco = nullif(trim(p ->> 'banco'), ''), agencia = nullif(trim(p ->> 'agencia'), ''),
      conta = nullif(trim(p ->> 'conta'), ''),
      saldo_inicial = coalesce(nullif(p ->> 'saldo_inicial', '')::numeric, saldo_inicial),
      saldo_inicial_em = coalesce(nullif(p ->> 'saldo_inicial_em', '')::date, saldo_inicial_em),
      padrao = coalesce((p ->> 'padrao')::boolean, padrao), ativa = coalesce((p ->> 'ativa')::boolean, ativa)
    where id = v_id;
  end if;
  return v_id;
end;
$$;
revoke all on function public.salvar_conta_bancaria(uuid, jsonb) from public, anon;
grant execute on function public.salvar_conta_bancaria(uuid, jsonb) to authenticated;

create or replace function public.saldos_contas()
returns table (conta_bancaria_id uuid, nome text, tipo text, saldo numeric, creditos numeric, debitos numeric, nao_conferidos int)
language sql
stable
security definer
set search_path to ''
as $$
  select b.id, b.nome, b.tipo,
    b.saldo_inicial + coalesce(sum(case when m.natureza = 'C' then m.valor else -m.valor end) filter (where m.data >= b.saldo_inicial_em), 0),
    coalesce(sum(m.valor) filter (where m.natureza = 'C'), 0),
    coalesce(sum(m.valor) filter (where m.natureza = 'D'), 0),
    (count(m.id) filter (where not m.conferido))::int
  from public.contas_bancarias b
  left join public.movimentos_caixa m on m.conta_bancaria_id = b.id
  where interno.acessa_locacao() and b.ativa
  group by b.id
  order by b.tipo, b.nome;
$$;
revoke all on function public.saldos_contas() from public, anon;
grant execute on function public.saldos_contas() to authenticated;
