-- Locação: tela de feriados (Locação → Feriados).
-- A gestão (gestor e administrativo) inclui, altera e tira feriados. Eles
-- entram na conta dos dias úteis (vencimento e repasse). Cobranças e repasses
-- que já foram gerados não mudam; vale para os próximos cálculos.
-- A auditoria passa a identificar o feriado pela data (a tabela não tem id).

create or replace function interno.auditar_locacao()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_antes jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_depois jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
begin
  if tg_op = 'UPDATE' and v_antes = v_depois then
    return new;
  end if;
  insert into public.locacao_auditoria (tabela, registro_id, acao, antes, depois, corretor_id)
  values (
    tg_table_name,
    coalesce(v_depois ->> 'id', v_antes ->> 'id', v_depois ->> 'chave', v_antes ->> 'chave', v_depois ->> 'data', v_antes ->> 'data'),
    case tg_op when 'INSERT' then 'criar' when 'UPDATE' then 'alterar' else 'excluir' end,
    v_antes, v_depois, interno.meu_corretor_id()
  );
  return coalesce(new, old);
end;
$function$;

-- Inclui (p_data_original nulo) ou altera um feriado.
create or replace function public.salvar_feriado(p_data_original date, p_data date, p_nome text, p_abrangencia text)
 returns public.feriados
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_nome text := regexp_replace(trim(coalesce(p_nome, '')), '\s+', ' ', 'g');
  v_feriado public.feriados;
begin
  if not interno.acessa_locacao() then
    raise exception 'Só a gestão mexe nos feriados';
  end if;
  if p_data is null then
    raise exception 'Informe a data';
  end if;
  if length(v_nome) < 2 or length(v_nome) > 120 then
    raise exception 'Informe o nome do feriado';
  end if;
  if coalesce(p_abrangencia, '') not in ('nacional', 'bancario', 'estadual', 'municipal') then
    raise exception 'Tipo de feriado inválido';
  end if;
  if (p_data_original is null or p_data <> p_data_original) and exists (select 1 from public.feriados f where f.data = p_data) then
    raise exception 'Já existe um feriado em %: %', to_char(p_data, 'DD/MM/YYYY'), (select f.nome from public.feriados f where f.data = p_data);
  end if;
  if p_data_original is null then
    insert into public.feriados (data, nome, abrangencia) values (p_data, v_nome, p_abrangencia)
    returning * into v_feriado;
  else
    update public.feriados set data = p_data, nome = v_nome, abrangencia = p_abrangencia
    where data = p_data_original
    returning * into v_feriado;
    if v_feriado.data is null then
      raise exception 'Feriado não encontrado';
    end if;
  end if;
  return v_feriado;
end;
$$;
revoke all on function public.salvar_feriado(date, date, text, text) from public, anon;
grant execute on function public.salvar_feriado(date, date, text, text) to authenticated;

create or replace function public.excluir_feriado(p_data date)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $$
begin
  if not interno.acessa_locacao() then
    raise exception 'Só a gestão mexe nos feriados';
  end if;
  delete from public.feriados where data = p_data;
  if not found then
    raise exception 'Feriado não encontrado';
  end if;
end;
$$;
revoke all on function public.excluir_feriado(date) from public, anon;
grant execute on function public.excluir_feriado(date) to authenticated;
