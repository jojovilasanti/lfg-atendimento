-- Importação dos lançamentos em aberto do Unilocweb (gerados por
-- scripts/locacao/previa_lancamentos_unilocweb.py → lancamentos.json).
-- Igual à importação dos contratos: ensaio (faz e desfaz) e gravação; rodar de
-- novo não duplica (origem_codigo).

alter table public.contrato_lancamentos
  add column if not exists origem text not null default 'sistema' check (origem in ('sistema', 'unilocweb')),
  add column if not exists origem_codigo text;
create unique index if not exists contrato_lancamentos_origem on public.contrato_lancamentos (origem, origem_codigo) where origem_codigo is not null;

create or replace function public.importar_lancamentos_unilocweb(p_itens jsonb, p_gravar boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  x jsonb;
  v_contrato uuid;
  v_importados int := 0;
  v_ja int := 0;
  v_erros jsonb := '[]';
  v_por_conta jsonb := '{}';
  v_total numeric := 0;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  begin
    for x in select * from jsonb_array_elements(p_itens) loop
      if exists (select 1 from public.contrato_lancamentos where origem = 'unilocweb' and origem_codigo = x ->> 'origem_codigo') then
        v_ja := v_ja + 1;
        continue;
      end if;
      select id into v_contrato from public.contratos
      where numero = nullif(x ->> 'contrato', '')::bigint and origem = 'unilocweb';
      if v_contrato is null then
        v_erros := v_erros || jsonb_build_object('contrato', x ->> 'contrato', 'erro', 'Contrato não importado no sistema');
        continue;
      end if;
      begin
        insert into public.contrato_lancamentos (contrato_id, conta_codigo, tipo, descricao, vencimento, valor, debito, credito,
          cobrar, incide_taxa, dados, observacoes, origem, origem_codigo)
        values (v_contrato, x ->> 'conta_codigo', coalesce(nullif(x ->> 'tipo', ''), 'avulso'), x ->> 'descricao',
          (x ->> 'vencimento')::date, (x ->> 'valor')::numeric, x ->> 'debito', x ->> 'credito',
          true, false, coalesce(x -> 'dados', '{}'), 'Importado do Unilocweb', 'unilocweb', x ->> 'origem_codigo');
        v_importados := v_importados + 1;
        v_total := v_total + (x ->> 'valor')::numeric;
        v_por_conta := jsonb_set(v_por_conta, array[x ->> 'conta_codigo'], to_jsonb(coalesce((v_por_conta ->> (x ->> 'conta_codigo'))::int, 0) + 1));
      exception when others then
        v_erros := v_erros || jsonb_build_object('contrato', x ->> 'contrato', 'erro', sqlerrm);
      end;
    end loop;
    if not p_gravar then
      raise exception 'ENSAIO_DESFEITO';
    end if;
  exception when raise_exception then
    if sqlerrm <> 'ENSAIO_DESFEITO' then raise; end if;
  end;
  return jsonb_build_object('lancamentos_importados', v_importados, 'ja_importados', v_ja, 'valor_total', v_total,
    'por_conta', v_por_conta, 'erros', v_erros, 'gravado', p_gravar, 'total_enviado', jsonb_array_length(p_itens));
end;
$$;
revoke all on function public.importar_lancamentos_unilocweb(jsonb, boolean) from public, anon;
grant execute on function public.importar_lancamentos_unilocweb(jsonb, boolean) to authenticated;
