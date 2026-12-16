-- Locação: vencimento e repasse como a LFG usa no Unilocweb (conferido em
-- 3 contratos reais, 26/11):
-- * período pelo mês do calendário (dia do início do período = 1);
-- * cobrança "após o período" no dia 05 ou 10;
-- * repasse 1 dia útil após o recebimento.
-- Novas opções: cobrança e repasse "antes do período"; repasse "dias úteis
-- após o recebimento" (na simulação: vencimento + N dias úteis, sem sábado e
-- domingo; feriados entram com a etapa do banco).

alter table public.contratos drop constraint if exists contratos_cobranca_referencia_check;
alter table public.contratos add constraint contratos_cobranca_referencia_check
  check (cobranca_referencia in ('apos_periodo', 'no_periodo', 'antes_periodo'));
alter table public.contratos drop constraint if exists contratos_repasse_referencia_check;
alter table public.contratos add constraint contratos_repasse_referencia_check
  check (repasse_referencia in ('apos_periodo', 'no_periodo', 'antes_periodo', 'dias_uteis_recebimento'));
alter table public.contratos alter column repasse_referencia set default 'dias_uteis_recebimento';

-- Última data com o dia `p_dia` antes de `p_ate` (sem incluir o próprio dia).
create or replace function interno.data_anterior_no_dia(p_ate date, p_dia int)
 returns date language plpgsql immutable set search_path to '' as $$
declare
  v date := interno.dia_do_mes(p_ate, p_dia);
begin
  if v >= p_ate then
    v := interno.dia_do_mes((date_trunc('month', p_ate) - interval '1 month')::date, p_dia);
  end if;
  return v;
end;
$$;

-- `p_data` + `p_dias` dias úteis (pula sábado e domingo).
create or replace function interno.somar_dias_uteis(p_data date, p_dias int)
 returns date language plpgsql immutable set search_path to '' as $$
declare
  v date := p_data;
  v_falta int := greatest(coalesce(p_dias, 0), 0);
begin
  while v_falta > 0 loop
    v := v + 1;
    if extract(isodow from v) < 6 then
      v_falta := v_falta - 1;
    end if;
  end loop;
  return v;
end;
$$;

create or replace function interno.calcular_periodos(p jsonb)
 returns table (numero int, inicio date, fim date, vencimento date, repasse date, valor numeric, proporcional boolean, reajuste boolean, anterior_a_movimentacao boolean)
 language plpgsql
 immutable
 set search_path to ''
as $$
declare
  v_inicio date := (p ->> 'inicio')::date;
  v_prazo int := (p ->> 'prazo_meses')::int;
  v_reajuste int := (p ->> 'reajuste_meses')::int;
  v_dia_periodo int := coalesce(nullif(p ->> 'dia_inicio_periodo', '')::int, extract(day from (p ->> 'inicio')::date)::int);
  v_dia_cobranca int := (p ->> 'dia_cobranca')::int;
  v_cob_ref text := coalesce(nullif(p ->> 'cobranca_referencia', ''), 'apos_periodo');
  v_dia_repasse int := (p ->> 'dia_repasse')::int;
  v_rep_ref text := coalesce(nullif(p ->> 'repasse_referencia', ''), 'apos_periodo');
  v_valor numeric := (p ->> 'valor_inicial')::numeric;
  v_proporcional boolean := coalesce((p ->> 'taxa_proporcional')::boolean, true);
  v_movimento date := nullif(p ->> 'movimentacao_desde', '')::date;
  v_vigente numeric := nullif(p ->> 'valor_vigente', '')::numeric;
  v_termino date;
  v_ini date;
  v_fim date;
  v_fronteira date;
  v_ciclo int;
  v_dias int;
  v_n int := 0;
  v_proximo_reajuste date;
  v_marca boolean;
begin
  if v_inicio is null or v_prazo is null or v_reajuste is null or v_dia_cobranca is null or v_dia_repasse is null or v_valor is null then
    return;
  end if;
  v_termino := (v_inicio + make_interval(months => v_prazo))::date - 1;
  v_proximo_reajuste := (v_inicio + make_interval(months => v_reajuste))::date;
  v_ini := v_inicio;
  while v_ini <= v_termino and v_n < 600 loop
    v_n := v_n + 1;
    v_fronteira := interno.proxima_data_no_dia(v_ini, v_dia_periodo, false);
    v_fim := least(v_fronteira - 1, v_termino);
    -- Tamanho do período cheio: do dia do início do mês anterior à fronteira
    -- (dias reais do mês: 28, 29, 30 ou 31).
    v_ciclo := v_fronteira - interno.dia_do_mes((v_fronteira - interval '1 month')::date, v_dia_periodo);
    v_dias := v_fim - v_ini + 1;
    v_marca := false;
    if v_ini >= v_proximo_reajuste then
      v_marca := true;
      while v_proximo_reajuste <= v_ini loop
        v_proximo_reajuste := (v_proximo_reajuste + make_interval(months => v_reajuste))::date;
      end loop;
    end if;
    numero := v_n;
    inicio := v_ini;
    fim := v_fim;
    proporcional := v_dias < v_ciclo;
    reajuste := v_marca;
    anterior_a_movimentacao := v_movimento is not null and v_fim < v_movimento;
    valor := case when v_movimento is not null and v_vigente is not null and v_fim >= v_movimento then v_vigente else v_valor end;
    if proporcional and v_proporcional then
      valor := round(valor * v_dias / v_ciclo, 2);
    end if;
    vencimento := case v_cob_ref
      when 'apos_periodo' then interno.proxima_data_no_dia(v_fim, v_dia_cobranca, false)
      when 'antes_periodo' then interno.data_anterior_no_dia(v_ini, v_dia_cobranca)
      else least(interno.proxima_data_no_dia(v_ini, v_dia_cobranca, true), greatest(v_fim, v_ini)) end;
    if v_rep_ref = 'dias_uteis_recebimento' then
      -- Previsão: conta a partir do vencimento; na baixa, conta do dia do pagamento.
      repasse := interno.somar_dias_uteis(vencimento, v_dia_repasse);
    else
      repasse := case v_rep_ref
        when 'apos_periodo' then interno.proxima_data_no_dia(v_fim, v_dia_repasse, false)
        when 'antes_periodo' then interno.data_anterior_no_dia(v_ini, v_dia_repasse)
        else least(interno.proxima_data_no_dia(v_ini, v_dia_repasse, true), greatest(v_fim, v_ini)) end;
      -- O repasse nunca vem antes do vencimento da cobrança.
      if repasse < vencimento then
        repasse := interno.proxima_data_no_dia(vencimento, v_dia_repasse, true);
      end if;
    end if;
    return next;
    v_ini := v_fim + 1;
  end loop;
end;
$$;

create or replace function public.salvar_locacao_padroes(p_valor jsonb)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_numeros text[] := array['prazo_meses', 'reajuste_meses', 'dia_cobranca', 'dia_repasse', 'taxa_administracao', 'taxa_intermediacao',
    'multa_percentual', 'multa_a_partir_dia', 'juros_percentual', 'juros_a_partir_dia', 'multa_rescisoria_alugueis', 'desconto_pontualidade'];
  v_campo text;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if jsonb_typeof(p_valor) <> 'object' then
    raise exception 'Parâmetros inválidos';
  end if;
  foreach v_campo in array v_numeros loop
    if jsonb_typeof(p_valor -> v_campo) <> 'number' or (p_valor ->> v_campo)::numeric < 0 then
      raise exception 'Valor inválido em %', v_campo;
    end if;
  end loop;
  if (p_valor ->> 'dia_cobranca')::int not between 1 and 31 or (p_valor ->> 'dia_repasse')::int not between 0 and 31 then
    raise exception 'O dia de cobrança vai de 1 a 31 e o de repasse de 0 a 31';
  end if;
  if p_valor ? 'dia_inicio_periodo' and (jsonb_typeof(p_valor -> 'dia_inicio_periodo') <> 'number' or (p_valor ->> 'dia_inicio_periodo')::int not between 1 and 31) then
    raise exception 'O dia do início do período vai de 1 a 31';
  end if;
  if (p_valor ->> 'prazo_meses')::int < 1 or (p_valor ->> 'reajuste_meses')::int < 1 then
    raise exception 'Prazo e reajuste precisam de pelo menos 1 mês';
  end if;
  if coalesce(p_valor ->> 'indice', '') not in ('IGP-M', 'IPCA', 'INPC', 'IVAR', 'IGP-DI', 'FIXO')
    or coalesce(p_valor ->> 'cobranca_referencia', '') not in ('apos_periodo', 'no_periodo', 'antes_periodo')
    or coalesce(p_valor ->> 'repasse_referencia', '') not in ('apos_periodo', 'no_periodo', 'antes_periodo', 'dias_uteis_recebimento')
    or coalesce(p_valor ->> 'taxa_base', '') not in ('percentual_aluguel', 'valor_fixo', 'percentual_cobranca')
    or coalesce(p_valor ->> 'multa_forma', '') not in ('integral', 'diaria_30')
    or coalesce(p_valor ->> 'multa_base', '') not in ('total', 'aluguel')
    or coalesce(p_valor ->> 'juros_periodo', '') not in ('dia', 'mes') then
    raise exception 'Opção inválida nos parâmetros';
  end if;
  update public.configuracoes
  set valor = p_valor || jsonb_build_object('confirmado', true), atualizado_em = now()
  where chave = 'locacao_padroes';
end;
$$;
revoke all on function public.salvar_locacao_padroes(jsonb) from public, anon;
grant execute on function public.salvar_locacao_padroes(jsonb) to authenticated;

-- Padrões com o que a LFG usa hoje (o gestor confere em Locação → Parâmetros).
update public.configuracoes
set valor = valor || jsonb_build_object(
      'prazo_meses', 30,
      'dia_inicio_periodo', 1,
      'dia_cobranca', 5,
      'cobranca_referencia', 'apos_periodo',
      'dia_repasse', 1,
      'repasse_referencia', 'dias_uteis_recebimento'),
    atualizado_em = now()
where chave = 'locacao_padroes';
