-- Etapa 10: repasses aos locadores.
-- * Um repasse por cobrança e por locador (pelo percentual de cada um; vai para
--   o favorecido, se houver).
-- * Só cobrança paga; contrato com aluguel garantido repassa depois do
--   vencimento mesmo sem pagamento.
-- * Valor = aluguel recebido × % − taxa de administração − débitos do locador
--   + créditos do locador − IRRF. Multa e juros ficam com a imobiliária.
-- * Taxa de intermediação (100% do 1º aluguel) no 1º período dos contratos
--   feitos no sistema, se não houver o lançamento 3.1.18.
-- * IRRF: locatário PJ e locador PF, contrato com IRRF ligado, pela tabela
--   progressiva em configuracoes.irrf_tabela (confirmar com o contador).
-- * Data: regra do contrato; "dias úteis após o recebimento" conta do pagamento.
-- * Pagar (em lote) gera o débito no caixa (4.1.1); o estorno apaga.

insert into public.configuracoes (chave, valor, descricao)
values ('irrf_tabela', jsonb_build_object(
  'vigencia', '2026-01',
  'confirmado', false,
  'faixas', jsonb_build_array(
    jsonb_build_object('ate', 2428.80, 'aliquota', 0, 'deducao', 0),
    jsonb_build_object('ate', 2826.65, 'aliquota', 7.5, 'deducao', 182.16),
    jsonb_build_object('ate', 3751.05, 'aliquota', 15, 'deducao', 394.16),
    jsonb_build_object('ate', 4664.68, 'aliquota', 22.5, 'deducao', 675.49),
    jsonb_build_object('ate', null, 'aliquota', 27.5, 'deducao', 908.73)),
  'redutor', jsonb_build_object('isento_ate', 5000, 'ate', 7350, 'fixo', 978.62, 'fator', 0.133145)),
  'Tabela progressiva mensal do IRRF retido no repasse (locatário PJ, locador PF). Conferir com o contador.')
on conflict (chave) do nothing;

create or replace function interno.calcular_irrf(p_base numeric)
returns numeric
language plpgsql
stable
set search_path to ''
as $$
declare
  t jsonb := (select valor from public.configuracoes where chave = 'irrf_tabela');
  f jsonb;
  v_imposto numeric := 0;
  v_reducao numeric := 0;
begin
  if t is null or coalesce(p_base, 0) <= 0 then return 0; end if;
  for f in select * from jsonb_array_elements(t -> 'faixas') loop
    if f ->> 'ate' is null or p_base <= (f ->> 'ate')::numeric then
      v_imposto := p_base * (f ->> 'aliquota')::numeric / 100 - (f ->> 'deducao')::numeric;
      exit;
    end if;
  end loop;
  v_imposto := greatest(v_imposto, 0);
  if t ? 'redutor' then
    if p_base <= (t -> 'redutor' ->> 'isento_ate')::numeric then
      v_reducao := v_imposto;
    elsif p_base <= (t -> 'redutor' ->> 'ate')::numeric then
      v_reducao := greatest((t -> 'redutor' ->> 'fixo')::numeric - (t -> 'redutor' ->> 'fator')::numeric * p_base, 0);
    end if;
  end if;
  return round(greatest(v_imposto - v_reducao, 0), 2);
end;
$$;

create sequence if not exists public.locacao_repasse_numero;

create table if not exists public.repasses (
  id uuid primary key default gen_random_uuid(),
  numero bigint not null unique default nextval('public.locacao_repasse_numero'),
  contrato_id uuid not null references public.contratos (id) on delete cascade,
  cobranca_id uuid not null references public.cobrancas (id) on delete cascade,
  locador_id uuid not null references public.pessoas (id),
  favorecido_id uuid references public.pessoas (id),
  percentual numeric(7,4) not null,
  periodo_inicio date not null,
  periodo_fim date not null,
  data_prevista date not null,
  garantido boolean not null default false,
  valor_aluguel numeric(14,2) not null default 0,
  valor_creditos numeric(14,2) not null default 0,
  valor_debitos numeric(14,2) not null default 0,
  taxa_administracao numeric(14,2) not null default 0,
  taxa_intermediacao numeric(14,2) not null default 0,
  irrf numeric(14,2) not null default 0,
  valor_liquido numeric(14,2) not null,
  situacao text not null default 'aberto' check (situacao in ('aberto', 'pago', 'cancelado')),
  pago_em date,
  forma text check (forma in ('pix', 'ted', 'deposito', 'dinheiro', 'compensacao')),
  conta_bancaria_id uuid references public.contas_bancarias (id),
  movimento_id uuid references public.movimentos_caixa (id) on delete set null,
  cancelado_em timestamptz,
  motivo_cancelamento text,
  observacoes text,
  criado_por uuid references public.corretores (id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
comment on table public.repasses is 'Repasses aos locadores (Etapa 10): um por cobrança e por locador.';
create unique index if not exists repasses_um_por_cobranca on public.repasses (cobranca_id, locador_id) where situacao <> 'cancelado';
create index if not exists repasses_situacao on public.repasses (situacao, data_prevista);
create index if not exists repasses_locador on public.repasses (locador_id, data_prevista);
alter table public.repasses enable row level security;
revoke all on public.repasses from anon;
drop policy if exists "Gestão vê os repasses" on public.repasses;
create policy "Gestão vê os repasses" on public.repasses for select to authenticated using ((select interno.acessa_locacao()));
grant select on public.repasses to authenticated;
create trigger repasses_auditoria after insert or update or delete on public.repasses for each row execute function interno.auditar_locacao();

create table if not exists public.repasse_itens (
  id uuid primary key default gen_random_uuid(),
  repasse_id uuid not null references public.repasses (id) on delete cascade,
  ordem int not null,
  tipo text not null check (tipo in ('aluguel', 'credito', 'debito', 'taxa_administracao', 'taxa_intermediacao', 'irrf')),
  conta_codigo text references public.plano_contas (codigo),
  descricao text not null,
  valor numeric(14,2) not null,
  lancamento_id uuid references public.contrato_lancamentos (id) on delete set null
);
create index if not exists repasse_itens_repasse on public.repasse_itens (repasse_id, ordem);
alter table public.repasse_itens enable row level security;
revoke all on public.repasse_itens from anon;
drop policy if exists "Gestão vê os itens dos repasses" on public.repasse_itens;
create policy "Gestão vê os itens dos repasses" on public.repasse_itens for select to authenticated using ((select interno.acessa_locacao()));
grant select on public.repasse_itens to authenticated;

alter table public.contrato_lancamentos add column if not exists repasse_id uuid references public.repasses (id) on delete set null;
create index if not exists contrato_lancamentos_repasse on public.contrato_lancamentos (repasse_id);

-- Itens de um repasse (cobrança × locador). Usado na prévia e na geração.
create or replace function interno.itens_do_repasse(p_cobranca uuid, p_locador uuid)
returns table (ordem int, tipo text, conta_codigo text, descricao text, valor numeric, lancamento_id uuid)
language plpgsql
stable
set search_path to ''
as $$
declare
  k public.cobrancas;
  c public.contratos;
  v_pct numeric;
  v_fator numeric;
  v_fim_mes date;
  v_aluguel numeric;
  v_base_taxa numeric;
  v_taxa numeric;
  v_n int := 0;
  l record;
  v_pj boolean;
  v_pf boolean;
begin
  select * into k from public.cobrancas where id = p_cobranca;
  select * into c from public.contratos where id = k.contrato_id;
  select cp.percentual into v_pct from public.contrato_partes cp where cp.contrato_id = c.id and cp.papel = 'locador' and cp.pessoa_id = p_locador;
  v_fator := coalesce(v_pct, 100) / 100;
  v_fim_mes := (date_trunc('month', k.vencimento) + interval '1 month - 1 day')::date;

  -- Aluguel (menos o desconto de pontualidade concedido).
  v_aluguel := round((k.valor_aluguel - coalesce(k.desconto_concedido, 0)) * v_fator, 2);
  v_n := v_n + 1;
  ordem := v_n; tipo := 'aluguel'; conta_codigo := '4.1.1';
  descricao := format('ALUGUEL %s a %s', to_char(k.periodo_inicio, 'DD/MM/YYYY'), to_char(k.periodo_fim, 'DD/MM/YYYY'));
  valor := v_aluguel; lancamento_id := null;
  return next;
  v_base_taxa := v_aluguel;

  -- Créditos ao locador: lançamentos da cobrança com crédito para o locador, e
  -- os pagos pela imobiliária ao locador (sem cobrança) até o fim do mês.
  for l in
    select x.* from public.contrato_lancamentos x
    where x.contrato_id = c.id and x.credito = 'locador' and x.repasse_id is null and x.situacao <> 'cancelado'
      and (x.cobranca_id = k.id or (x.cobranca_id is null and x.debito = 'imobiliaria' and x.situacao = 'aberto' and x.vencimento <= v_fim_mes))
    order by x.vencimento, x.criado_em
  loop
    v_n := v_n + 1;
    ordem := v_n; tipo := 'credito'; conta_codigo := l.conta_codigo; descricao := l.descricao;
    valor := round(l.valor * v_fator, 2); lancamento_id := l.id;
    return next;
    if l.incide_taxa then v_base_taxa := v_base_taxa + valor; end if;
  end loop;

  -- Taxa de administração.
  v_taxa := case c.taxa_base
    when 'valor_fixo' then round(c.taxa_administracao * v_fator, 2)
    when 'percentual_cobranca' then round((k.total - k.valor_creditos) * v_fator * c.taxa_administracao / 100, 2)
    else round(v_base_taxa * c.taxa_administracao / 100, 2) end;
  if v_taxa > 0 then
    v_n := v_n + 1;
    ordem := v_n; tipo := 'taxa_administracao'; conta_codigo := '1.1.2';
    descricao := format('TAXA DE ADMINISTRAÇÃO (%s%%)', replace(rtrim(to_char(c.taxa_administracao, 'FM999990.99'), '.'), '.', ','));
    valor := -v_taxa; lancamento_id := null;
    return next;
  end if;

  -- Taxa de intermediação: 1º período de contrato feito no sistema.
  if k.periodo_numero = 1 and c.origem <> 'unilocweb' and coalesce(c.taxa_intermediacao, 0) > 0
     and not exists (select 1 from public.contrato_lancamentos x where x.contrato_id = c.id and x.conta_codigo = '3.1.18' and x.situacao <> 'cancelado') then
    v_n := v_n + 1;
    ordem := v_n; tipo := 'taxa_intermediacao'; conta_codigo := '1.1.3';
    descricao := format('TAXA DE INTERMEDIAÇÃO (%s%% do 1º aluguel)', replace(rtrim(to_char(c.taxa_intermediacao, 'FM999990.99'), '.'), '.', ','));
    valor := -round(c.valor_inicial * c.taxa_intermediacao / 100 * v_fator, 2); lancamento_id := null;
    return next;
  end if;

  -- Débitos do locador: os da cobrança (descontos ao locatário) e os outros
  -- (reparos, taxas) que vencem até o fim do mês do vencimento.
  for l in
    select x.* from public.contrato_lancamentos x
    where x.contrato_id = c.id and x.debito = 'locador' and x.repasse_id is null and x.situacao <> 'cancelado'
      and (x.cobranca_id = k.id or (x.cobranca_id is null and x.situacao = 'aberto' and x.vencimento <= v_fim_mes))
    order by x.vencimento, x.criado_em
  loop
    v_n := v_n + 1;
    ordem := v_n; tipo := 'debito'; conta_codigo := l.conta_codigo; descricao := l.descricao;
    valor := -round(l.valor * v_fator, 2); lancamento_id := l.id;
    return next;
  end loop;

  -- IRRF: locatário PJ e locador PF, com cálculo ligado no contrato.
  if c.irrf_modo <> 'nao_calcular' then
    select pe.tipo = 'pj' into v_pj from public.contrato_partes cp join public.pessoas pe on pe.id = cp.pessoa_id
      where cp.contrato_id = c.id and cp.papel = 'locatario' order by cp.ordem limit 1;
    select pe.tipo = 'pf' into v_pf from public.pessoas pe where pe.id = p_locador;
    if coalesce(v_pj, false) and coalesce(v_pf, false) then
      valor := interno.calcular_irrf(v_aluguel);
      if valor > 0 then
        v_n := v_n + 1;
        ordem := v_n; tipo := 'irrf'; conta_codigo := '3.1.15'; descricao := 'IRRF RETIDO (locatário pessoa jurídica)';
        valor := -valor; lancamento_id := null;
        return next;
      end if;
    end if;
  end if;
end;
$$;

-- Prévia: cobranças pagas (e garantidas vencidas) ainda sem repasse.
create or replace function public.repasses_previa(p_ate date default null)
returns table (cobranca_id uuid, contrato_id uuid, contrato_numero bigint, cobranca_numero bigint, locador_id uuid, locador text,
  favorecido_id uuid, percentual numeric, periodo_inicio date, periodo_fim date, data_prevista date, garantido boolean,
  pago boolean, valor_aluguel numeric, valor_creditos numeric, valor_debitos numeric, taxas numeric, irrf numeric, valor_liquido numeric)
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_ate date := coalesce(p_ate, (now() at time zone 'America/Campo_Grande')::date + 31);
  r record;
  v_ref date;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  for r in
    select k.*, c.numero as cnum, c.garantia_aluguel, c.dia_repasse, c.repasse_referencia, cp.pessoa_id, cp.percentual as pct, cp.favorecido_id as fav,
      pe.nome as pnome, per.repasse as repasse_previsto
    from public.cobrancas k
    join public.contratos c on c.id = k.contrato_id
    join public.contrato_partes cp on cp.contrato_id = c.id and cp.papel = 'locador'
    join public.pessoas pe on pe.id = cp.pessoa_id
    left join public.contrato_periodos per on per.contrato_id = k.contrato_id and per.numero = k.periodo_numero
    where (k.situacao = 'paga' or (c.garantia_aluguel and k.situacao in ('aberta', 'emitida') and k.vencimento < (now() at time zone 'America/Campo_Grande')::date))
      and not exists (select 1 from public.repasses x where x.cobranca_id = k.id and x.locador_id = cp.pessoa_id and x.situacao <> 'cancelado')
    order by k.vencimento, c.numero
  loop
    if r.repasse_referencia = 'dias_uteis_recebimento' then
      v_ref := coalesce(r.pago_em, r.vencimento);
      data_prevista := interno.somar_dias_uteis(v_ref, r.dia_repasse);
    else
      data_prevista := coalesce(r.repasse_previsto, r.vencimento);
    end if;
    continue when data_prevista > v_ate;
    cobranca_id := r.id; contrato_id := r.contrato_id; contrato_numero := r.cnum; cobranca_numero := r.numero;
    locador_id := r.pessoa_id; locador := r.pnome; favorecido_id := r.fav; percentual := coalesce(r.pct, 100);
    periodo_inicio := r.periodo_inicio; periodo_fim := r.periodo_fim; garantido := r.situacao <> 'paga'; pago := r.situacao = 'paga';
    select coalesce(sum(i.valor) filter (where i.tipo = 'aluguel'), 0),
           coalesce(sum(i.valor) filter (where i.tipo = 'credito'), 0),
           coalesce(-sum(i.valor) filter (where i.tipo = 'debito'), 0),
           coalesce(-sum(i.valor) filter (where i.tipo in ('taxa_administracao', 'taxa_intermediacao')), 0),
           coalesce(-sum(i.valor) filter (where i.tipo = 'irrf'), 0),
           coalesce(sum(i.valor), 0)
      into valor_aluguel, valor_creditos, valor_debitos, taxas, irrf, valor_liquido
      from interno.itens_do_repasse(r.id, r.pessoa_id) i;
    return next;
  end loop;
end;
$$;
revoke all on function public.repasses_previa(date) from public, anon;
grant execute on function public.repasses_previa(date) to authenticated;

-- Gerar (os marcados da prévia, ou todos).
create or replace function public.gerar_repasses(p_ate date default null, p_cobrancas uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  r record;
  v_id uuid;
  v_n int := 0;
  v_total numeric := 0;
  i record;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  for r in select * from public.repasses_previa(p_ate) x where p_cobrancas is null or x.cobranca_id = any (p_cobrancas) loop
    insert into public.repasses (contrato_id, cobranca_id, locador_id, favorecido_id, percentual, periodo_inicio, periodo_fim, data_prevista,
      garantido, valor_aluguel, valor_creditos, valor_debitos, taxa_administracao, taxa_intermediacao, irrf, valor_liquido, criado_por)
    values (r.contrato_id, r.cobranca_id, r.locador_id, r.favorecido_id, r.percentual, r.periodo_inicio, r.periodo_fim, r.data_prevista,
      r.garantido, r.valor_aluguel, r.valor_creditos, r.valor_debitos,
      0, 0, r.irrf, r.valor_liquido, interno.meu_corretor_id())
    returning id into v_id;
    for i in select * from interno.itens_do_repasse(r.cobranca_id, r.locador_id) loop
      insert into public.repasse_itens (repasse_id, ordem, tipo, conta_codigo, descricao, valor, lancamento_id)
      values (v_id, i.ordem, i.tipo, i.conta_codigo, i.descricao, i.valor, i.lancamento_id);
      if i.lancamento_id is not null then
        update public.contrato_lancamentos set repasse_id = v_id,
          situacao = case when situacao = 'aberto' then 'cobrado' else situacao end, atualizado_em = now()
        where id = i.lancamento_id;
      end if;
    end loop;
    update public.repasses set
      taxa_administracao = coalesce((select -sum(valor) from public.repasse_itens where repasse_id = v_id and tipo = 'taxa_administracao'), 0),
      taxa_intermediacao = coalesce((select -sum(valor) from public.repasse_itens where repasse_id = v_id and tipo = 'taxa_intermediacao'), 0)
    where id = v_id;
    v_n := v_n + 1;
    v_total := v_total + r.valor_liquido;
  end loop;
  return jsonb_build_object('gerados', v_n, 'total', v_total);
end;
$$;
revoke all on function public.gerar_repasses(date, uuid[]) from public, anon;
grant execute on function public.gerar_repasses(date, uuid[]) to authenticated;

-- Pagar (em lote). Repasse com saldo negativo não sai dinheiro: o saldo vira
-- um débito do locador no mês seguinte.
create or replace function public.pagar_repasses(p_ids uuid[], p_data date, p_conta uuid, p_forma text default 'pix')
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  r record;
  v_mov uuid;
  v_n int := 0;
  v_total numeric := 0;
  v_negativos int := 0;
  v_nome text;
  v_cnum bigint;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if p_data is null then raise exception 'Informe a data do pagamento'; end if;
  if p_data > (now() at time zone 'America/Campo_Grande')::date then raise exception 'A data do pagamento não pode ser futura'; end if;
  if not exists (select 1 from public.contas_bancarias where id = p_conta and ativa) then raise exception 'Escolha a conta de onde sai o dinheiro'; end if;
  if p_forma not in ('pix', 'ted', 'deposito', 'dinheiro', 'compensacao') then raise exception 'Forma de pagamento inválida'; end if;
  for r in select * from public.repasses where id = any (p_ids) and situacao = 'aberto' for update loop
    select coalesce(f.nome, l.nome) into v_nome from public.pessoas l left join public.pessoas f on f.id = r.favorecido_id where l.id = r.locador_id;
    select numero into v_cnum from public.contratos where id = r.contrato_id;
    v_mov := null;
    if r.valor_liquido > 0 then
      insert into public.movimentos_caixa (conta_bancaria_id, data, natureza, valor, plano_codigo, descricao, origem, origem_id, contrato_id, criado_por)
      values (p_conta, p_data, 'D', r.valor_liquido, '4.1.1', format('Repasse a %s · contrato %s', v_nome, v_cnum), 'repasse', r.id, r.contrato_id, interno.meu_corretor_id())
      returning id into v_mov;
    elsif r.valor_liquido < 0 then
      insert into public.contrato_lancamentos (contrato_id, conta_codigo, tipo, descricao, vencimento, valor, debito, credito, observacoes, criado_por)
      values (r.contrato_id, '3.1.25', 'avulso', format('SALDO NEGATIVO DO REPASSE %s', r.numero),
        (date_trunc('month', p_data) + interval '1 month')::date, -r.valor_liquido, 'locador', 'imobiliaria',
        'Gerado ao pagar um repasse com saldo negativo', interno.meu_corretor_id());
      v_negativos := v_negativos + 1;
    end if;
    update public.repasses set situacao = 'pago', pago_em = p_data, forma = p_forma, conta_bancaria_id = p_conta, movimento_id = v_mov, atualizado_em = now()
    where id = r.id;
    update public.contrato_lancamentos set situacao = 'pago', atualizado_em = now() where repasse_id = r.id and situacao = 'cobrado' and debito = 'locador' and cobranca_id is null;
    v_n := v_n + 1;
    v_total := v_total + greatest(r.valor_liquido, 0);
  end loop;
  return jsonb_build_object('pagos', v_n, 'total', v_total, 'negativos', v_negativos);
end;
$$;
revoke all on function public.pagar_repasses(uuid[], date, uuid, text) from public, anon;
grant execute on function public.pagar_repasses(uuid[], date, uuid, text) to authenticated;

create or replace function public.estornar_repasse(p_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  r public.repasses;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Informe o motivo do estorno'; end if;
  select * into r from public.repasses where id = p_id for update;
  if r.situacao <> 'pago' then raise exception 'Só repasse pago pode ser estornado'; end if;
  delete from public.movimentos_caixa where origem = 'repasse' and origem_id = p_id;
  update public.contrato_lancamentos set situacao = 'cancelado', motivo_cancelamento = format('Estorno do repasse %s', r.numero), atualizado_em = now()
  where contrato_id = r.contrato_id and descricao = format('SALDO NEGATIVO DO REPASSE %s', r.numero) and situacao = 'aberto';
  update public.contrato_lancamentos set situacao = 'cobrado', atualizado_em = now() where repasse_id = p_id and situacao = 'pago' and debito = 'locador' and cobranca_id is null;
  update public.repasses set situacao = 'aberto', pago_em = null, forma = null, conta_bancaria_id = null, movimento_id = null,
    observacoes = concat_ws(E'\n', observacoes, format('Pagamento estornado em %s: %s', to_char(now() at time zone 'America/Campo_Grande', 'DD/MM/YYYY HH24:MI'), trim(p_motivo))),
    atualizado_em = now()
  where id = p_id;
end;
$$;
revoke all on function public.estornar_repasse(uuid, text) from public, anon;
grant execute on function public.estornar_repasse(uuid, text) to authenticated;

create or replace function public.cancelar_repasse(p_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  r public.repasses;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Informe o motivo do cancelamento'; end if;
  select * into r from public.repasses where id = p_id for update;
  if r.id is null then raise exception 'Repasse não encontrado'; end if;
  if r.situacao <> 'aberto' then raise exception 'Repasse pago: estorne antes de cancelar'; end if;
  update public.contrato_lancamentos set repasse_id = null,
    situacao = case when situacao = 'cobrado' and cobranca_id is null then 'aberto' else situacao end, atualizado_em = now()
  where repasse_id = p_id;
  update public.repasses set situacao = 'cancelado', cancelado_em = now(), motivo_cancelamento = trim(p_motivo), atualizado_em = now() where id = p_id;
end;
$$;
revoke all on function public.cancelar_repasse(uuid, text) from public, anon;
grant execute on function public.cancelar_repasse(uuid, text) to authenticated;

-- Cobrança com repasse em aberto ou pago não pode ter a baixa estornada nem
-- ser cancelada sem antes cancelar/estornar o repasse.
create or replace function interno.cobranca_com_repasse() returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if old.situacao = 'paga' and new.situacao <> 'paga'
     and exists (select 1 from public.repasses r where r.cobranca_id = new.id and r.situacao <> 'cancelado') then
    raise exception 'Esta cobrança já tem repasse: cancele ou estorne o repasse antes';
  end if;
  if new.situacao = 'cancelada' and old.situacao <> 'cancelada'
     and exists (select 1 from public.repasses r where r.cobranca_id = new.id and r.situacao <> 'cancelado') then
    raise exception 'Esta cobrança já tem repasse (aluguel garantido): cancele o repasse antes';
  end if;
  return new;
end;
$$;
create trigger cobrancas_com_repasse
before update of situacao on public.cobrancas
for each row execute function interno.cobranca_com_repasse();
