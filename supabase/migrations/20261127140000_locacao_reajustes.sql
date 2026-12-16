-- Etapa 6: reajustes, no mesmo jeito do Unilocweb.
-- * Índice do mês = variação acumulada dos 12 meses que terminam no mês do
--   reajuste. Se esse mês ainda não saiu, opção "usar o período anterior"
--   (12 meses que terminam no mês anterior).
-- * Acumulado negativo: o aluguel fica igual (registra o reajuste com 0%).
-- * Ou um percentual informado para todos os selecionados.
-- * O reajuste vale do primeiro período que começa na data do reajuste em diante.

-- 1. Índices econômicos (variação mensal em %). Banco Central para IGP-M,
--    IPCA, INPC e IGP-DI (o painel busca e grava); IVAR digitado.
create table if not exists public.indices_economicos (
  indice text not null check (indice in ('IGP-M', 'IPCA', 'INPC', 'IVAR', 'IGP-DI')),
  mes date not null check (extract(day from mes) = 1),
  variacao numeric(9,4) not null,
  fonte text not null default 'manual' check (fonte in ('bcb', 'manual')),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references public.corretores (id) on delete set null,
  primary key (indice, mes)
);
comment on table public.indices_economicos is 'Variação mensal (%) dos índices de reajuste. O acumulado de 12 meses é calculado por interno.indice_acumulado.';
alter table public.indices_economicos enable row level security;
revoke all on public.indices_economicos from anon;
drop policy if exists "Gestão vê os índices" on public.indices_economicos;
create policy "Gestão vê os índices" on public.indices_economicos for select to authenticated using ((select interno.acessa_locacao()));
grant select on public.indices_economicos to authenticated;

-- 2. Histórico dos reajustes aplicados.
create table if not exists public.contrato_reajustes (
  id uuid primary key default gen_random_uuid(),
  contrato_id uuid not null references public.contratos (id) on delete cascade,
  data_reajuste date not null,
  forma text not null check (forma in ('automatico', 'percentual')),
  indice text,
  mes_indice date,
  percentual numeric(9,4) not null,
  negativo boolean not null default false,
  valor_anterior numeric(14,2) not null,
  valor_novo numeric(14,2) not null,
  criado_por uuid references public.corretores (id) on delete set null,
  criado_em timestamptz not null default now(),
  unique (contrato_id, data_reajuste)
);
create index if not exists contrato_reajustes_contrato on public.contrato_reajustes (contrato_id, data_reajuste desc);
alter table public.contrato_reajustes enable row level security;
revoke all on public.contrato_reajustes from anon;
drop policy if exists "Gestão vê os reajustes" on public.contrato_reajustes;
create policy "Gestão vê os reajustes" on public.contrato_reajustes for select to authenticated using ((select interno.acessa_locacao()));
grant select on public.contrato_reajustes to authenticated;
create trigger contrato_reajustes_auditoria after insert or update or delete on public.contrato_reajustes for each row execute function interno.auditar_locacao();

-- 3. Acumulado de 12 meses terminando em p_fim (null se faltar algum mês).
create or replace function interno.indice_acumulado(p_indice text, p_fim date, p_meses int default 12)
returns numeric
language sql
stable
set search_path to ''
as $$
  select case when count(*) = p_meses
              then round((exp(sum(ln(1 + variacao / 100))) - 1) * 100, 4) end
  from public.indices_economicos
  where indice = p_indice
    and mes between (date_trunc('month', p_fim) - make_interval(months => p_meses - 1))::date
                and date_trunc('month', p_fim)::date;
$$;

-- 4. Gravar índices (lista de {indice, mes, variacao, fonte}).
create or replace function public.salvar_indices(p_itens jsonb)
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
  insert into public.indices_economicos as i (indice, mes, variacao, fonte, atualizado_em, atualizado_por)
  select x ->> 'indice', date_trunc('month', (x ->> 'mes')::date)::date, (x ->> 'variacao')::numeric,
         coalesce(nullif(x ->> 'fonte', ''), 'manual'), now(), interno.meu_corretor_id()
  from jsonb_array_elements(p_itens) x
  on conflict (indice, mes) do update set
    variacao = excluded.variacao, fonte = excluded.fonte, atualizado_em = now(), atualizado_por = excluded.atualizado_por
  where i.variacao is distinct from excluded.variacao or i.fonte is distinct from excluded.fonte;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.salvar_indices(jsonb) from public, anon;
grant execute on function public.salvar_indices(jsonb) to authenticated;

-- 5. Prévia ("Aluguéis para reajuste"). Sem p_contratos: contratos ativos com
--    reajuste até o fim do mês escolhido (inclui atrasados).
create or replace function public.reajustes_previa(
  p_mes date, p_forma text default 'automatico', p_percentual numeric default null,
  p_usar_anterior boolean default false, p_contratos uuid[] default null)
returns table (
  contrato_id uuid, numero bigint, locadores text, locatarios text, data_reajuste date,
  indice text, mes_indice date, percentual numeric, valor_atual numeric, valor_novo numeric, situacao text)
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  c record;
  v_fim_mes date := (date_trunc('month', p_mes) + interval '1 month - 1 day')::date;
  v_pct numeric;
  v_mes date;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if p_forma not in ('automatico', 'percentual') then raise exception 'Forma de cálculo inválida'; end if;
  if p_forma = 'percentual' and p_percentual is null then raise exception 'Informe o percentual'; end if;

  for c in
    select k.* from public.contratos k
    where k.situacao = 'ativo' and k.proximo_reajuste is not null
      and (case when p_contratos is null then k.proximo_reajuste <= v_fim_mes else k.id = any (p_contratos) end)
    order by k.proximo_reajuste, k.numero
  loop
    contrato_id := c.id;
    numero := c.numero;
    data_reajuste := c.proximo_reajuste;
    valor_atual := c.valor_atual;
    select string_agg(p.nome, ', ' order by cp.ordem) into locadores
      from public.contrato_partes cp join public.pessoas p on p.id = cp.pessoa_id where cp.contrato_id = c.id and cp.papel = 'locador';
    select string_agg(p.nome, ', ' order by cp.ordem) into locatarios
      from public.contrato_partes cp join public.pessoas p on p.id = cp.pessoa_id where cp.contrato_id = c.id and cp.papel = 'locatario';

    v_pct := null;
    v_mes := null;
    if p_forma = 'percentual' then
      indice := 'Informado';
      v_pct := p_percentual;
    elsif c.indice = 'FIXO' then
      indice := 'Fixo';
      v_pct := c.indice_fixo;
    else
      indice := c.indice;
      v_mes := date_trunc('month', c.proximo_reajuste)::date;
      v_pct := interno.indice_acumulado(c.indice, v_mes);
      if v_pct is null and p_usar_anterior then
        v_mes := (v_mes - interval '1 month')::date;
        v_pct := interno.indice_acumulado(c.indice, v_mes);
      end if;
    end if;
    mes_indice := v_mes;
    percentual := v_pct;
    if v_pct is null then
      situacao := 'sem_indice';
      valor_novo := null;
    elsif v_pct <= 0 then
      situacao := 'negativo';
      valor_novo := c.valor_atual;
    else
      situacao := 'apto';
      valor_novo := round(c.valor_atual * (1 + v_pct / 100), 2);
    end if;
    return next;
  end loop;
end;
$$;
revoke all on function public.reajustes_previa(date, text, numeric, boolean, uuid[]) from public, anon;
grant execute on function public.reajustes_previa(date, text, numeric, boolean, uuid[]) to authenticated;

-- 6. Aplicar: mesma conta da prévia. Aptos e negativos entram no histórico e
--    andam a data do próximo reajuste; "sem índice" fica para depois.
create or replace function public.aplicar_reajustes(
  p_mes date, p_forma text default 'automatico', p_percentual numeric default null,
  p_usar_anterior boolean default false, p_contratos uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  r record;
  v_aplicados int := 0;
  v_negativos int := 0;
  v_sem int := 0;
  v_fator numeric;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  for r in select * from public.reajustes_previa(p_mes, p_forma, p_percentual, p_usar_anterior, p_contratos) loop
    if r.situacao = 'sem_indice' then
      v_sem := v_sem + 1;
      continue;
    end if;
    perform 1 from public.contratos where id = r.contrato_id and situacao = 'ativo' and proximo_reajuste = r.data_reajuste for update;
    if not found then continue; end if;

    insert into public.contrato_reajustes (contrato_id, data_reajuste, forma, indice, mes_indice, percentual, negativo, valor_anterior, valor_novo, criado_por)
    values (r.contrato_id, r.data_reajuste, p_forma, r.indice, r.mes_indice, r.percentual, r.situacao = 'negativo', r.valor_atual, r.valor_novo, interno.meu_corretor_id());

    update public.contratos k set
      valor_atual = r.valor_novo,
      ultimo_reajuste_em = r.data_reajuste,
      proximo_reajuste = (r.data_reajuste + make_interval(months => k.reajuste_meses))::date,
      atualizado_em = now()
    where k.id = r.contrato_id;

    if r.valor_novo <> r.valor_atual and r.valor_atual > 0 then
      v_fator := r.valor_novo / r.valor_atual;
      update public.contrato_periodos set valor = round(valor * v_fator, 2)
      where contrato_id = r.contrato_id and inicio >= r.data_reajuste;
    end if;

    if r.situacao = 'negativo' then v_negativos := v_negativos + 1; else v_aplicados := v_aplicados + 1; end if;
  end loop;
  return jsonb_build_object('aplicados', v_aplicados, 'negativos', v_negativos, 'sem_indice', v_sem);
end;
$$;
revoke all on function public.aplicar_reajustes(date, text, numeric, boolean, uuid[]) from public, anon;
grant execute on function public.aplicar_reajustes(date, text, numeric, boolean, uuid[]) to authenticated;

-- 7. Correção da importação: ela pulava reajustes cuja data já tinha passado
--    (no Unilocweb eles continuam "para reajuste"). Agora o próximo reajuste é
--    sempre o último + meses do reajuste.
do $$
declare
  v_def text := pg_get_functiondef('public.importar_unilocweb(jsonb, boolean)'::regprocedure);
  v_novo text;
begin
  v_novo := replace(v_def,
'        while v_proximo <= (now() at time zone ''America/Campo_Grande'')::date loop
          v_proximo := (v_proximo + make_interval(months => v_reajuste))::date;
        end loop;
', '');
  if v_novo = v_def then
    raise exception 'Trecho da importação não encontrado';
  end if;
  execute v_novo;
end $$;

update public.contratos
set proximo_reajuste = (ultimo_reajuste_em + make_interval(months => reajuste_meses))::date
where origem = 'unilocweb' and situacao = 'ativo' and ultimo_reajuste_em is not null
  and proximo_reajuste > (ultimo_reajuste_em + make_interval(months => reajuste_meses))::date;
