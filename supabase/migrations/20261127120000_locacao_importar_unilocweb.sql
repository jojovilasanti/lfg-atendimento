-- Locação, Etapa 3: importação do Unilocweb.
--
-- public.importar_unilocweb(p_contratos, p_gravar):
-- * p_contratos: a lista gerada por scripts/locacao/previa_importacao_unilocweb.py
--   (um item por contrato ativo, com locadores, locatários e fiadores).
-- * p_gravar = false (padrão): ENSAIO. Faz tudo e desfaz no fim; devolve o
--   resumo e os erros. p_gravar = true grava de verdade.
-- * Não duplica: contrato, imóvel e pessoa já importados (origem 'unilocweb'
--   + código do Unilocweb, ou o mesmo CPF/CNPJ) são reaproveitados.
-- * O contrato mantém o número do Unilocweb; depois da gravação, os contratos
--   novos continuam a numeração a partir do maior número importado.
-- * Imóvel importado entra como próprio e "alugado" (fora do site e dos
--   portais), com código 'UL' + código do Unilocweb.
-- * Períodos: gerados pela mesma conta dos contratos novos; a movimentação
--   (cobrança/repasse por este sistema) começa no mês atual.
-- Só gestão (interno.acessa_locacao()); tudo passa pela auditoria da Locação.

create or replace function interno.importar_pessoa_unilocweb(p jsonb, p_papel text, inout p_contagem jsonb, out p_id uuid)
 language plpgsql
 set search_path to ''
as $$
declare
  d jsonb := p -> 'db';
  v_doc text := regexp_replace(coalesce(d ->> 'documento', ''), '\D', '', 'g');
begin
  select id into p_id from public.pessoas where documento = v_doc;
  if p_id is not null then
    update public.pessoas x set
      papeis = case when p_papel = any (x.papeis) then x.papeis else array_append(x.papeis, p_papel) end,
      telefones = case when cardinality(x.telefones) = 0 then coalesce(array(select jsonb_array_elements_text(d -> 'telefones')), '{}') else x.telefones end,
      emails = case when cardinality(x.emails) = 0 then coalesce(array(select jsonb_array_elements_text(d -> 'emails')), '{}') else x.emails end,
      atualizado_em = now()
    where x.id = p_id;
    p_contagem := jsonb_set(p_contagem, '{pessoas_existentes}', to_jsonb(coalesce((p_contagem ->> 'pessoas_existentes')::int, 0) + 1));
    return;
  end if;
  insert into public.pessoas (tipo, nome, documento, rg, nascimento, estado_civil, nacionalidade, profissao, emails, telefones,
    cep, logradouro, numero, complemento, bairro, cidade, uf, conjuge_nome, conjuge_documento,
    banco, agencia, conta, conta_tipo, pix_tipo, pix_chave, papeis, origem, origem_codigo, criado_por)
  values (
    coalesce(d ->> 'tipo', case when length(v_doc) = 14 then 'pj' else 'pf' end),
    trim(d ->> 'nome'), v_doc, nullif(d ->> 'rg', ''), nullif(d ->> 'nascimento', '')::date,
    nullif(d ->> 'estado_civil', ''), nullif(d ->> 'nacionalidade', ''), nullif(d ->> 'profissao', ''),
    coalesce(array(select jsonb_array_elements_text(d -> 'emails')), '{}'),
    coalesce(array(select jsonb_array_elements_text(d -> 'telefones')), '{}'),
    nullif(d ->> 'cep', ''), nullif(d ->> 'logradouro', ''), nullif(d ->> 'numero', ''), nullif(d ->> 'complemento', ''),
    nullif(d ->> 'bairro', ''), nullif(d ->> 'cidade', ''), nullif(d ->> 'uf', ''),
    nullif(d ->> 'conjuge_nome', ''), nullif(d ->> 'conjuge_documento', ''),
    nullif(d ->> 'banco', ''), nullif(d ->> 'agencia', ''), nullif(d ->> 'conta', ''), nullif(d ->> 'conta_tipo', ''),
    nullif(d ->> 'pix_tipo', ''), nullif(d ->> 'pix_chave', ''),
    array[p_papel], 'unilocweb', nullif(d ->> 'origem_codigo', ''), interno.meu_corretor_id())
  returning id into p_id;
  p_contagem := jsonb_set(p_contagem, '{pessoas_novas}', to_jsonb(coalesce((p_contagem ->> 'pessoas_novas')::int, 0) + 1));
end;
$$;
revoke all on function interno.importar_pessoa_unilocweb(jsonb, text, jsonb) from public, anon, authenticated;

create or replace function public.importar_unilocweb(p_contratos jsonb, p_gravar boolean default false)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  c jsonb;
  p jsonb;
  im jsonb;
  v_cod text;
  v_imovel text;
  v_contrato uuid;
  v_pessoa uuid;
  v_inicio date;
  v_termino date;
  v_prazo int;
  v_reajuste int;
  v_base date;
  v_proximo date;
  v_ordem int;
  v_mov date := date_trunc('month', (now() at time zone 'America/Campo_Grande'))::date;
  v_cont jsonb := '{"contratos_importados":0,"ja_importados":0,"imoveis_novos":0,"pessoas_novas":0,"pessoas_existentes":0,"periodos":0}';
  v_erros jsonb := '[]';
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if jsonb_typeof(p_contratos) <> 'array' then
    raise exception 'Envie a lista de contratos gerada pela prévia';
  end if;

  begin
    for c in select * from jsonb_array_elements(p_contratos) loop
      v_cod := c ->> 'origem_codigo';
      begin
        if exists (select 1 from public.contratos where origem = 'unilocweb' and origem_codigo = v_cod) then
          v_cont := jsonb_set(v_cont, '{ja_importados}', to_jsonb((v_cont ->> 'ja_importados')::int + 1));
          continue;
        end if;
        if jsonb_array_length(coalesce(c -> 'locatarios', '[]')) = 0 or jsonb_array_length(coalesce(c -> 'locadores', '[]')) = 0 then
          raise exception 'Contrato sem locador ou sem locatário';
        end if;

        -- Imóvel (próprio, alugado: fora do site e dos portais).
        im := c -> 'imovel';
        v_imovel := 'UL' || (im ->> 'codigo_unilocweb');
        if not exists (select 1 from public.imoveis where codigo = v_imovel) then
          insert into public.imoveis (codigo, origem, situacao, locacao, venda, endereco, numero, complemento, bairro, cidade, uf, valor_locacao, finalidade)
          values (v_imovel, 'proprio', 'alugado', true, false, nullif(im ->> 'endereco', ''), nullif(im ->> 'numero', ''),
            nullif(im ->> 'complemento', ''), nullif(im ->> 'bairro', ''), nullif(im ->> 'cidade', ''), nullif(im ->> 'uf', ''),
            nullif(c ->> 'valor_vigente', '')::numeric, case when c ->> 'finalidade' = 'comercial' then 'comercial' else 'residencial' end);
          v_cont := jsonb_set(v_cont, '{imoveis_novos}', to_jsonb((v_cont ->> 'imoveis_novos')::int + 1));
        end if;
        insert into public.imoveis_locacao (imovel_codigo, origem, origem_codigo, criado_por)
        values (v_imovel, 'unilocweb', im ->> 'codigo_unilocweb', interno.meu_corretor_id())
        on conflict (imovel_codigo) do nothing;
        for p in select * from jsonb_array_elements(c -> 'locadores') loop
          select x.p_id, x.p_contagem into v_pessoa, v_cont from interno.importar_pessoa_unilocweb(p, 'locador', v_cont) x;
          insert into public.imovel_locadores (imovel_codigo, pessoa_id, percentual)
          values (v_imovel, v_pessoa, coalesce(nullif(p ->> 'percentual', '')::numeric, 100))
          on conflict (imovel_codigo, pessoa_id) do nothing;
        end loop;

        -- Contrato.
        v_inicio := (c ->> 'inicio')::date;
        v_termino := nullif(c ->> 'termino_unilocweb', '')::date;
        v_reajuste := coalesce(nullif(c ->> 'reajuste_meses', '')::int, 12);
        v_prazo := coalesce(nullif(c ->> 'prazo_meses', '')::int, 12);
        if v_termino is not null and v_termino > v_inicio then
          -- Renovado ou aditado: o prazo passa a ir até o término que está no Unilocweb.
          v_prazo := greatest(1, (extract(year from age(v_termino + 1, v_inicio)) * 12 + extract(month from age(v_termino + 1, v_inicio)))::int
                     + case when extract(day from age(v_termino + 1, v_inicio)) > 0 then 1 else 0 end);
        end if;
        v_base := coalesce(nullif(c ->> 'ultimo_reajuste_em', '')::date, v_inicio);
        v_proximo := (v_base + make_interval(months => v_reajuste))::date;
        while v_proximo <= (now() at time zone 'America/Campo_Grande')::date loop
          v_proximo := (v_proximo + make_interval(months => v_reajuste))::date;
        end loop;

        insert into public.contratos (numero, situacao, imovel_codigo, preferencia_pagamento, finalidade, valor_inicial, valor_atual, indice,
          garantia_aluguel, inicio, prazo_meses, reajuste_meses, dia_inicio_periodo, dia_cobranca, cobranca_referencia, dia_repasse,
          repasse_referencia, taxa_administracao, taxa_base, multa_percentual, multa_a_partir_dia, juros_percentual, juros_periodo,
          juros_a_partir_dia, irrf_modo, garantia_tipo, garantia_dados, clausula_pintura, clausula_meses, fora_do_lote,
          movimentacao_desde, ultimo_reajuste_em, valor_vigente, termino, proximo_reajuste, snapshot, origem, origem_codigo,
          criado_por, ativado_em, ativado_por)
        values (v_cod::bigint, 'ativo', v_imovel, 'indiferente',
          case when c ->> 'finalidade' in ('residencial', 'comercial', 'industrial', 'temporada', 'rural') then c ->> 'finalidade' else 'residencial' end,
          nullif(c ->> 'valor_inicial', '')::numeric, coalesce(nullif(c ->> 'valor_vigente', '')::numeric, nullif(c ->> 'valor_inicial', '')::numeric),
          coalesce(nullif(c ->> 'indice', ''), 'IGP-M'), coalesce((c ->> 'garantia_aluguel')::boolean, false),
          v_inicio, v_prazo, v_reajuste, coalesce(nullif(c ->> 'dia_inicio_periodo', '')::int, 1),
          coalesce(nullif(c ->> 'dia_cobranca', '')::int, 10), coalesce(nullif(c ->> 'cobranca_referencia', ''), 'apos_periodo'),
          coalesce(nullif(c ->> 'dia_repasse', '')::int, 1), coalesce(nullif(c ->> 'repasse_referencia', ''), 'dias_uteis_recebimento'),
          nullif(c ->> 'taxa_administracao', '')::numeric, coalesce(nullif(c ->> 'taxa_base', ''), 'percentual_aluguel'),
          coalesce(nullif(c ->> 'multa_percentual', '')::numeric, 10), coalesce(nullif(c ->> 'multa_a_partir_dia', '')::int, 1),
          coalesce(nullif(c ->> 'juros_percentual', '')::numeric, 0.033), 'dia', coalesce(nullif(c ->> 'juros_a_partir_dia', '')::int, 1),
          coalesce(nullif(c ->> 'irrf_modo', ''), 'percentual'), coalesce(nullif(c ->> 'garantia_tipo', ''), 'nenhuma'),
          coalesce(c -> 'garantia_dados', '{}'), coalesce((c ->> 'clausula_pintura')::boolean, false),
          coalesce((c ->> 'clausula_meses')::boolean, false), coalesce((c ->> 'fora_do_lote')::boolean, false),
          v_mov, nullif(c ->> 'ultimo_reajuste_em', '')::date, nullif(c ->> 'valor_vigente', '')::numeric,
          coalesce(v_termino, (v_inicio + make_interval(months => v_prazo))::date - 1), v_proximo,
          c - 'locadores' - 'locatarios' - 'fiadores', 'unilocweb', v_cod, interno.meu_corretor_id(), now(), interno.meu_corretor_id())
        returning id into v_contrato;

        v_ordem := 0;
        for p in select * from jsonb_array_elements(c -> 'locatarios') loop
          v_ordem := v_ordem + 1;
          select x.p_id, x.p_contagem into v_pessoa, v_cont from interno.importar_pessoa_unilocweb(p, 'locatario', v_cont) x;
          insert into public.contrato_partes (contrato_id, pessoa_id, papel, ordem) values (v_contrato, v_pessoa, 'locatario', v_ordem)
          on conflict do nothing;
        end loop;
        v_ordem := 0;
        for p in select * from jsonb_array_elements(coalesce(c -> 'fiadores', '[]')) loop
          v_ordem := v_ordem + 1;
          select x.p_id, x.p_contagem into v_pessoa, v_cont from interno.importar_pessoa_unilocweb(p, 'fiador', v_cont) x;
          insert into public.contrato_partes (contrato_id, pessoa_id, papel, ordem) values (v_contrato, v_pessoa, 'fiador', v_ordem)
          on conflict do nothing;
        end loop;
        insert into public.contrato_partes (contrato_id, pessoa_id, papel, percentual, ordem)
        select v_contrato, l.pessoa_id, 'locador', l.percentual, row_number() over (order by l.percentual desc)
        from public.imovel_locadores l where l.imovel_codigo = v_imovel
        on conflict do nothing;

        insert into public.contrato_periodos (contrato_id, numero, inicio, fim, vencimento, repasse, valor, proporcional, reajuste, anterior_a_movimentacao)
        select v_contrato, x.* from public.contratos k, interno.calcular_periodos(to_jsonb(k)) x where k.id = v_contrato;
        get diagnostics v_ordem = row_count;
        v_cont := jsonb_set(v_cont, '{periodos}', to_jsonb((v_cont ->> 'periodos')::int + v_ordem));
        v_cont := jsonb_set(v_cont, '{contratos_importados}', to_jsonb((v_cont ->> 'contratos_importados')::int + 1));
      exception when others then
        v_erros := v_erros || jsonb_build_object('contrato', v_cod, 'erro', sqlerrm);
      end;
    end loop;

    if p_gravar then
      -- Contratos novos continuam a numeração depois do maior número importado.
      perform setval('public.locacao_contrato_numero', greatest((select coalesce(max(numero), 0) from public.contratos), 1));
    else
      raise exception using errcode = 'P0001', message = 'ENSAIO_DESFEITO';
    end if;
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'ENSAIO_DESFEITO' then
      raise;
    end if;
  end;

  return v_cont || jsonb_build_object('gravado', p_gravar, 'erros', v_erros, 'total_enviado', jsonb_array_length(p_contratos));
end;
$$;
revoke all on function public.importar_unilocweb(jsonb, boolean) from public, anon;
grant execute on function public.importar_unilocweb(jsonb, boolean) to authenticated;
