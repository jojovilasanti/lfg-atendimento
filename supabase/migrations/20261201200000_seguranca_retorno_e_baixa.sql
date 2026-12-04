-- Segurança da baixa de cobranças (auditoria de 01/12/2026, falhas 6 e 4a).
-- * Retorno CNAB: a cobrança só é achada pelo nosso número que foi numa
--   remessa gerada (não cancelada) no mesmo modo (simulação ou oficial). Antes,
--   sem remessa, procurava pelos dígitos do nosso_numero: "SIM000004023" casava
--   com o nosso número 4023 do Unilocweb e baixava a cobrança errada.
-- * Retorno: valor pago ou valor do título diferente do calculado vira "erro"
--   (confira e dê a baixa manual), não baixa sozinho.
-- * Retorno: arquivo com no máximo 2 MB e 10.000 linhas, cada linha com 400
--   posições e numeração em ordem, trailer no fim e agência/conta da LFG em
--   cada título. Arquivo igual com outro fim de linha não é lido de novo.
-- * Retorno em simulação só mostra a prévia: processar_retorno recusa.
-- * Baixa manual: multa, juros ou valor pago diferentes do calculado exigem
--   motivo, que fica nas observações da cobrança (e na auditoria). Multa +
--   juros não passam do valor da cobrança; data do pagamento não pode ser mais
--   de 90 dias antes do vencimento.

-- 1. Nosso número -> cobrança, só pela remessa.
create or replace function interno.cobranca_do_nosso_numero(p_nn text)
 returns uuid language sql stable set search_path to '' as $$
  select ri.cobranca_id
  from public.remessa_itens ri
  join public.remessas rm on rm.id = ri.remessa_id
  where ri.nosso_numero = p_nn
    and rm.situacao = 'gerada'
    and rm.simulacao = coalesce((select (c.valor ->> 'simulacao')::boolean from public.configuracoes c where c.chave = 'cobranca_bradesco'), true)
  order by rm.numero desc
  limit 1;
$$;

-- 2. Baixa manual com motivo quando foge do calculado.
drop function if exists public.baixar_cobranca(uuid, date, text, numeric, numeric, numeric);
create or replace function public.baixar_cobranca(p_id uuid, p_data date, p_destino text,
  p_multa numeric default null, p_juros numeric default null, p_valor_pago numeric default null, p_motivo text default null)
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
  v_pago numeric;
  v_motivo text := nullif(trim(coalesce(p_motivo, '')), '');
  v_ajuste boolean;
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
  if p_data < k.vencimento - 90 then raise exception 'Data do pagamento muito antiga para esta cobrança: confira'; end if;
  v_calc := public.calcular_baixa(p_id, p_data);
  v_multa := round(coalesce(p_multa, (v_calc ->> 'multa')::numeric), 2);
  v_juros := round(coalesce(p_juros, (v_calc ->> 'juros')::numeric), 2);
  v_desconto := (v_calc ->> 'desconto')::numeric;
  if v_multa < 0 or v_juros < 0 then raise exception 'Multa e juros não podem ser negativos'; end if;
  if v_multa + v_juros > k.total then raise exception 'Multa e juros passam do valor da cobrança: confira'; end if;
  v_total := k.total + v_multa + v_juros - v_desconto;
  v_pago := round(coalesce(p_valor_pago, v_total), 2);
  if v_pago <= 0 then raise exception 'O valor pago precisa ser maior que zero'; end if;
  if v_pago > v_total * 2 then raise exception 'Valor pago muito acima do total: confira'; end if;
  v_ajuste := abs(v_multa - (v_calc ->> 'multa')::numeric) > 0.05
           or abs(v_juros - (v_calc ->> 'juros')::numeric) > 0.05
           or abs(v_pago - v_total) > 0.05;
  if v_ajuste and length(coalesce(v_motivo, '')) < 5 then
    raise exception 'Multa, juros ou valor pago estão diferentes do calculado: informe o motivo';
  end if;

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
    situacao = 'paga', pago_em = p_data, valor_pago = v_pago, multa = v_multa, juros = v_juros,
    desconto_concedido = v_desconto, destino = p_destino, baixada_em = now(), baixada_por = interno.meu_corretor_id(), atualizado_em = now(),
    observacoes = case when v_ajuste then concat_ws(E'\n', observacoes, format('Baixa diferente do calculado (calculado R$ %s, pago R$ %s): %s',
      to_char((v_calc ->> 'total')::numeric, 'FM999G999G990D00'), to_char(v_pago, 'FM999G999G990D00'), left(v_motivo, 300))) else observacoes end
  where id = p_id;
  update public.contrato_lancamentos set situacao = 'pago', atualizado_em = now() where cobranca_id = p_id and situacao = 'cobrado';
  return jsonb_build_object('total', v_total, 'multa', v_multa, 'juros', v_juros, 'desconto', v_desconto, 'dias_atraso', v_calc -> 'dias_atraso', 'valor_pago', v_pago);
end;
$$;
revoke all on function public.baixar_cobranca(uuid, date, text, numeric, numeric, numeric, text) from public, anon;
grant execute on function public.baixar_cobranca(uuid, date, text, numeric, numeric, numeric, text) to authenticated;

-- 3. Passo 1 do retorno: confere o arquivo e monta a prévia. Não baixa nada.
create or replace function public.ler_retorno_bradesco(p_nome text, p_conteudo text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  cfg jsonb := (select valor from public.configuracoes where chave = 'cobranca_bradesco');
  v_simulacao boolean := coalesce((cfg ->> 'simulacao')::boolean, true);
  v_linhas text[];
  v_total_linhas int;
  v_header text;
  v_hash text;
  v_existente public.retornos;
  v_ret public.retornos;
  v_l text;
  v_nn text;
  v_oc text;
  v_cob public.cobrancas;
  v_calc jsonb;
  v_res text;
  v_msg text;
  v_pago numeric;
  v_mora numeric;
  v_titulo numeric;
  v_data date;
  v_n int := 0;
  v_hoje date := (now() at time zone 'America/Campo_Grande')::date;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if length(coalesce(p_conteudo, '')) > 2000000 then
    raise exception 'Arquivo grande demais para um retorno';
  end if;
  -- Linhas sem o fim de linha; descarta linhas vazias e o caractere de fim de arquivo.
  select coalesce(array_agg(l order by n), '{}') into v_linhas
  from unnest(regexp_split_to_array(coalesce(p_conteudo, ''), E'\r?\n')) with ordinality as x(l, n)
  where l !~ E'^[\\s\\x1a]*$';
  v_total_linhas := coalesce(array_length(v_linhas, 1), 0);
  if v_total_linhas > 10000 then
    raise exception 'Arquivo com linhas demais para um retorno';
  end if;
  v_header := v_linhas[1];
  if v_header is null or substr(v_header, 1, 9) <> '02RETORNO' then
    raise exception 'Este arquivo não é um retorno de cobrança (CNAB 400)';
  end if;
  if substr(v_header, 77, 3) <> '237' then
    raise exception 'Este retorno não é do Bradesco';
  end if;
  if ltrim(substr(v_header, 27, 20), '0') <> ltrim(coalesce(cfg ->> 'codigo_empresa', ''), '0') then
    raise exception 'Este retorno é de outra conta (código da empresa %)', ltrim(substr(v_header, 27, 20), '0');
  end if;
  for i in 1 .. v_total_linhas loop
    if length(v_linhas[i]) <> 400 then
      raise exception 'A linha % do arquivo não tem 400 posições: o arquivo está incompleto ou foi alterado', i;
    end if;
    if substr(v_linhas[i], 395, 6) !~ '^\d{6}$' or substr(v_linhas[i], 395, 6)::int <> i then
      raise exception 'A numeração da linha % está fora de ordem: o arquivo está incompleto ou foi alterado', i;
    end if;
  end loop;
  if v_total_linhas < 2 or substr(v_linhas[v_total_linhas], 1, 1) <> '9' then
    raise exception 'O arquivo não termina com o trailer do banco: está incompleto';
  end if;
  -- O mesmo arquivo com outro fim de linha também conta como repetido.
  v_hash := md5(array_to_string(v_linhas, E'\n'));
  select * into v_existente from public.retornos where hash = v_hash;
  if v_existente.id is not null then
    raise exception 'Este arquivo já foi lido em %', to_char(v_existente.lido_em at time zone 'America/Campo_Grande', 'DD/MM/YYYY HH24:MI');
  end if;

  insert into public.retornos (nome_arquivo, conteudo, hash, data_arquivo, aviso_bancario, quantidade, lido_por)
  values (left(coalesce(nullif(trim(p_nome), ''), 'retorno.ret'), 120), p_conteudo, v_hash,
          interno.cnab_ler_data(substr(v_header, 95, 6)), nullif(ltrim(substr(v_header, 109, 5), '0'), ''), 0, interno.meu_corretor_id())
  returning * into v_ret;

  for i in 2 .. v_total_linhas loop
    v_l := v_linhas[i];
    continue when substr(v_l, 1, 1) <> '1';
    v_n := v_n + 1;
    v_nn := substr(v_l, 71, 11);
    v_oc := substr(v_l, 109, 2);
    v_data := interno.cnab_ler_data(substr(v_l, 111, 6));
    v_titulo := interno.cnab_ler_valor(substr(v_l, 153, 13));
    v_pago := interno.cnab_ler_valor(substr(v_l, 254, 13));
    v_mora := interno.cnab_ler_valor(substr(v_l, 267, 13));
    v_cob := null;
    select * into v_cob from public.cobrancas where id = interno.cobranca_do_nosso_numero(v_nn);
    v_msg := null;
    if v_oc in ('06', '15', '17') then
      if v_cob.id is null then
        v_res := 'nao_encontrada';
        v_msg := 'Nenhuma remessa enviada com este nosso número';
      -- Posições 21-37: zero + carteira (3) + agência (5) + conta (7) + dígito.
      elsif substr(v_l, 25, 5) !~ '^\d{5}$' or substr(v_l, 30, 7) !~ '^\d{7}$'
         or substr(v_l, 25, 5)::int <> coalesce(nullif(cfg ->> 'agencia', '')::int, -1)
         or substr(v_l, 30, 7)::int <> coalesce(nullif(cfg ->> 'conta', '')::int, -1) then
        v_res := 'erro';
        v_msg := 'Agência ou conta do título não são as da LFG: confira';
      elsif v_cob.situacao = 'paga' then
        v_res := 'ja_paga';
        v_msg := 'Já estava paga em ' || to_char(v_cob.pago_em, 'DD/MM/YYYY');
      elsif v_cob.situacao = 'cancelada' then
        v_res := 'erro';
        v_msg := 'A cobrança está cancelada: confira e dê a baixa manual';
      elsif v_data is null or v_data > v_hoje then
        v_res := 'erro';
        v_msg := 'Data do pagamento inválida no arquivo';
      elsif v_data < v_cob.vencimento - 90 then
        v_res := 'erro';
        v_msg := 'Data do pagamento muito antiga para esta cobrança: confira';
      elsif abs(v_titulo - v_cob.total) > 0.05 then
        v_res := 'erro';
        v_msg := format('Valor do título no banco R$ %s; a cobrança é de R$ %s. Confira e dê a baixa manual',
          to_char(v_titulo, 'FM999G999G990D00'), to_char(v_cob.total, 'FM999G999G990D00'));
      else
        v_calc := public.calcular_baixa(v_cob.id, v_data);
        if abs(v_pago - (v_calc ->> 'total')::numeric) > 0.05 then
          v_res := 'erro';
          v_msg := format('Pago R$ %s; o sistema calcula R$ %s. Confira e dê a baixa manual', to_char(v_pago, 'FM999G999G990D00'), to_char((v_calc ->> 'total')::numeric, 'FM999G999G990D00'));
        else
          v_res := 'a_baixar';
          if v_simulacao then
            v_msg := 'Simulação: só prévia, não dá baixa';
          end if;
        end if;
      end if;
    elsif v_oc in ('03', '24', '27', '30', '32') then
      v_res := 'rejeitada';
      v_msg := nullif('Motivos do banco: ' || trim(substr(v_l, 319, 10)), 'Motivos do banco: ');
    else
      v_res := 'informativo';
    end if;

    insert into public.retorno_itens (retorno_id, linha, nosso_numero, ocorrencia, ocorrencia_texto, motivos, data_ocorrencia,
      data_credito, vencimento, valor_titulo, valor_pago, juros_mora, desconto, abatimento, tarifa, cobranca_id, resultado, mensagem)
    values (v_ret.id, i, v_nn || '-' || substr(v_l, 82, 1), v_oc, interno.bradesco_ocorrencia(v_oc), nullif(trim(substr(v_l, 319, 10)), ''),
      v_data, interno.cnab_ler_data(substr(v_l, 296, 6)), interno.cnab_ler_data(substr(v_l, 147, 6)),
      v_titulo, v_pago, v_mora,
      interno.cnab_ler_valor(substr(v_l, 241, 13)), interno.cnab_ler_valor(substr(v_l, 228, 13)),
      interno.cnab_ler_valor(substr(v_l, 176, 13)), v_cob.id, v_res, v_msg);
  end loop;

  if v_n = 0 then
    raise exception 'O arquivo não tem nenhum título';
  end if;
  update public.retornos set quantidade = v_n where id = v_ret.id;
  return jsonb_build_object('id', v_ret.id, 'quantidade', v_n, 'simulacao', v_simulacao,
    'resumo', (select jsonb_object_agg(resultado, n) from (select resultado, count(*) n from public.retorno_itens where retorno_id = v_ret.id group by resultado) x));
end;
$$;
revoke all on function public.ler_retorno_bradesco(text, text) from public, anon;
grant execute on function public.ler_retorno_bradesco(text, text) to authenticated;

-- 4. Passo 2: dá baixa nas linhas "a baixar". Em simulação, recusa.
create or replace function public.processar_retorno(p_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_ret public.retornos;
  it public.retorno_itens;
  v_calc jsonb;
  v_multa numeric;
  v_baixadas int := 0;
  v_erros int := 0;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if coalesce((select (c.valor ->> 'simulacao')::boolean from public.configuracoes c where c.chave = 'cobranca_bradesco'), true) then
    raise exception 'Em simulação o retorno só mostra a prévia: nada foi baixado';
  end if;
  select * into v_ret from public.retornos where id = p_id for update;
  if v_ret.id is null then raise exception 'Retorno não encontrado'; end if;
  if v_ret.situacao = 'processado' then raise exception 'Este retorno já foi processado'; end if;

  for it in select * from public.retorno_itens where retorno_id = p_id and resultado = 'a_baixar' order by linha loop
    begin
      v_calc := public.calcular_baixa(it.cobranca_id, it.data_ocorrencia);
      -- Juros de mora do banco = multa + juros: a multa do contrato primeiro.
      v_multa := least((v_calc ->> 'multa')::numeric, it.juros_mora);
      perform public.baixar_cobranca(it.cobranca_id, it.data_ocorrencia, 'conta', v_multa, it.juros_mora - v_multa, it.valor_pago,
        'Retorno do banco ' || v_ret.nome_arquivo);
      update public.retorno_itens set resultado = 'baixada' where id = it.id;
      v_baixadas := v_baixadas + 1;
    exception when others then
      update public.retorno_itens set resultado = 'erro', mensagem = sqlerrm where id = it.id;
      v_erros := v_erros + 1;
    end;
  end loop;

  update public.retornos set situacao = 'processado', processado_em = now(), processado_por = interno.meu_corretor_id() where id = p_id;
  return jsonb_build_object('baixadas', v_baixadas, 'erros', v_erros);
end;
$$;
revoke all on function public.processar_retorno(uuid) from public, anon;
grant execute on function public.processar_retorno(uuid) to authenticated;
