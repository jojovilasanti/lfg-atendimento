-- Respostas do contador e do gestor (reunião de 04/12/2026):
-- * Nota fiscal: a competência é o mês do aluguel (início do período do repasse),
--   e não o dia do repasse. A NFS-e não aceita competência depois da emissão,
--   então um período que ainda não começou usa a data de hoje.
-- * Percentual aproximado de tributos do Simples: 10,50% (era 10,03%).
-- * Pagamento parcial não é aceito: a baixa recusa valor pago menor que o total.
--   Multa e juros podem ser reduzidos (com motivo), mas o valor pago tem de
--   cobrir o total que sobra. No retorno do banco, um pagamento menor fica como
--   erro naquela linha, para a equipe ver.

update public.configuracoes
set valor = jsonb_set(valor, '{p_tot_trib_sn}', '10.50'::jsonb)
where chave = 'nfse';

create or replace function public.dados_nfse_do_repasse(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  cfg jsonb := (select valor from public.configuracoes where chave = 'nfse');
  r public.repasses;
  pe public.pessoas;
  im record;
  v_hoje date := (now() at time zone 'America/Campo_Grande')::date;
begin
  if cfg is null then raise exception 'Configure a nota fiscal antes'; end if;
  select * into r from public.repasses where id = p_id;
  if r.id is null then raise exception 'Repasse não encontrado'; end if;
  if r.situacao = 'cancelado' then raise exception 'Repasse cancelado'; end if;
  select * into pe from public.pessoas where id = r.locador_id;
  select i.endereco, i.numero, i.complemento, i.bairro, i.cidade, i.uf,
         coalesce(nullif(regexp_replace(coalesce(a.cep, ''), '\D', '', 'g'), ''), i.cep) as cep
    into im
  from public.contratos c
  join public.imoveis i on i.codigo = c.imovel_codigo
  left join public.imoveis_ajustes_portal a on a.imovel_codigo = i.codigo
  where c.id = r.contrato_id;

  return jsonb_build_object(
    'repasse_id', r.id, 'contrato_id', r.contrato_id, 'tomador_id', r.locador_id,
    'ambiente', (cfg ->> 'ambiente')::int, 'serie', cfg ->> 'serie', 'n_dps', 1,
    -- Mês do aluguel (pedido do contador), nunca depois de hoje.
    'competencia', least(coalesce(r.periodo_inicio, r.pago_em, v_hoje), v_hoje),
    'prestador', jsonb_build_object('cnpj', cfg ->> 'cnpj', 'fone', cfg ->> 'fone', 'email', cfg ->> 'email',
      'c_mun', cfg ->> 'c_mun', 'op_simp_nac', (cfg ->> 'op_simp_nac')::int,
      'reg_ap_trib_sn', (cfg ->> 'reg_ap_trib_sn')::int, 'reg_esp_trib', (cfg ->> 'reg_esp_trib')::int),
    'tomador', jsonb_build_object('documento', pe.documento, 'nome', pe.nome, 'logradouro', pe.logradouro,
      'numero', pe.numero, 'complemento', pe.complemento, 'bairro', pe.bairro, 'cidade', pe.cidade,
      'uf', pe.uf, 'cep', pe.cep, 'email', pe.emails[1]),
    'imovel', jsonb_build_object('logradouro', im.endereco, 'numero', im.numero, 'complemento', im.complemento,
      'bairro', im.bairro, 'cidade', im.cidade, 'uf', im.uf, 'cep', im.cep),
    'servico', jsonb_build_object('c_trib_nac', cfg ->> 'c_trib_nac', 'c_trib_mun', cfg ->> 'c_trib_mun',
      'c_nbs', cfg ->> 'c_nbs', 'descricao', cfg ->> 'descricao', 'c_loc_prestacao', cfg ->> 'c_mun'),
    'valores', jsonb_build_object('valor', r.taxa_administracao, 'p_tot_trib_sn', (cfg ->> 'p_tot_trib_sn')::numeric),
    'ibscbs', jsonb_build_object('c_ind_op', cfg ->> 'c_ind_op', 'cst', cfg ->> 'cst', 'c_class_trib', cfg ->> 'c_class_trib'));
end;
$$;

create or replace function public.baixar_cobranca(p_id uuid, p_data date, p_destino text, p_multa numeric default null,
  p_juros numeric default null, p_valor_pago numeric default null, p_motivo text default null)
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
  -- Pagamento parcial não é aceito (decisão do gestor e do contador, 04/12/2026).
  if v_pago < v_total - 0.05 then
    raise exception 'Pagamento parcial não é aceito: o valor pago (R$ %) é menor que o total (R$ %)',
      translate(to_char(v_pago, 'FM999,999,990.00'), ',.', '.,'), translate(to_char(v_total, 'FM999,999,990.00'), ',.', '.,');
  end if;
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
