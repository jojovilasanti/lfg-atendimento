-- Etapa 13a: boleto do Bradesco (carteira 09), igual ao que o Unilocweb emite.
-- Conta conferida no Unilocweb em 30/11/2026 (Configurações Bancárias). A conta
-- foi validada com um boleto real do Unilocweb (nosso número 4023, vencimento
-- 10/11/2026, R$ 7.485,00): mesma linha digitável, dígito por dígito.
-- * Código de barras (44 posições) e linha digitável no padrão FEBRABAN.
-- * Campo livre do Bradesco: agência (4) + carteira (2) + nosso número (11) +
--   conta (7) + 0.
-- * Dígito do nosso número: módulo 11, base 7, sobre carteira + nosso número
--   (resto 1 = "P"; resto 0 = "0").
-- * Fator de vencimento: dias desde 07/10/1997; a partir de 22/02/2025 a
--   contagem recomeçou em 1000.
-- Enquanto o Unilocweb for o oficial, "simulacao" fica ligada: o nosso número
-- usa uma faixa própria (começa com 9) e o boleto sai como "não pagar".

insert into public.configuracoes (chave, valor)
values ('cobranca_bradesco', jsonb_build_object(
  'banco', '237', 'agencia', '5247', 'agencia_dv', '7', 'conta', '142871', 'conta_dv', '3',
  'carteira', '09', 'beneficiario', 'LFG IMOVEIS', 'cnpj', '22593721000195',
  'local_pagamento', 'Pagável preferencialmente na Rede Bradesco ou Bradesco Expresso',
  'instrucoes', 'Após o vencimento, cobrar multa e juros conforme o contrato.',
  'simulacao', true))
on conflict (chave) do nothing;

-- Módulo 10 (campos da linha digitável).
create or replace function interno.modulo10(p_numero text)
 returns int language plpgsql immutable set search_path to '' as $$
declare
  v_soma int := 0;
  v_peso int := 2;
  v_parcial int;
begin
  for i in reverse length(p_numero) .. 1 loop
    v_parcial := substr(p_numero, i, 1)::int * v_peso;
    v_soma := v_soma + (v_parcial / 10) + (v_parcial % 10);
    v_peso := case when v_peso = 2 then 1 else 2 end;
  end loop;
  return (10 - v_soma % 10) % 10;
end;
$$;

-- Módulo 11 do código de barras (pesos 2 a 9; resto que dá 0, 10 ou 11 vira 1).
create or replace function interno.modulo11_barras(p_numero text)
 returns int language plpgsql immutable set search_path to '' as $$
declare
  v_soma int := 0;
  v_peso int := 2;
  v_dv int;
begin
  for i in reverse length(p_numero) .. 1 loop
    v_soma := v_soma + substr(p_numero, i, 1)::int * v_peso;
    v_peso := case when v_peso = 9 then 2 else v_peso + 1 end;
  end loop;
  v_dv := 11 - v_soma % 11;
  return case when v_dv in (0, 10, 11) then 1 else v_dv end;
end;
$$;

-- Dígito do nosso número do Bradesco (módulo 11, base 7).
create or replace function interno.bradesco_dv_nosso_numero(p_carteira text, p_nosso_numero text)
 returns text language plpgsql immutable set search_path to '' as $$
declare
  v_numero text := lpad(p_carteira, 2, '0') || lpad(p_nosso_numero, 11, '0');
  v_soma int := 0;
  v_peso int := 2;
  v_resto int;
begin
  for i in reverse length(v_numero) .. 1 loop
    v_soma := v_soma + substr(v_numero, i, 1)::int * v_peso;
    v_peso := case when v_peso = 7 then 2 else v_peso + 1 end;
  end loop;
  v_resto := v_soma % 11;
  return case when v_resto = 0 then '0' when v_resto = 1 then 'P' else (11 - v_resto)::text end;
end;
$$;

create or replace function interno.fator_vencimento(p_vencimento date)
 returns int language sql immutable set search_path to '' as $$
  select case when p_vencimento >= date '2025-02-22'
    then 1000 + (p_vencimento - date '2025-02-22')
    else p_vencimento - date '1997-10-07' end;
$$;

-- Código de barras e linha digitável de um boleto do Bradesco.
create or replace function interno.boleto_bradesco_codigos(
  p_agencia text, p_carteira text, p_nosso_numero text, p_conta text, p_vencimento date, p_valor numeric)
 returns jsonb language plpgsql immutable set search_path to '' as $$
declare
  v_livre text := lpad(p_agencia, 4, '0') || lpad(p_carteira, 2, '0') || lpad(p_nosso_numero, 11, '0') || lpad(p_conta, 7, '0') || '0';
  v_fator text := lpad(interno.fator_vencimento(p_vencimento)::text, 4, '0');
  v_valor text := lpad(round(p_valor * 100)::bigint::text, 10, '0');
  v_sem_dv text := '2379' || v_fator || v_valor || v_livre;
  v_dv text := interno.modulo11_barras(v_sem_dv)::text;
  v_barras text := '2379' || v_dv || v_fator || v_valor || v_livre;
  c1 text := '2379' || substr(v_livre, 1, 5);
  c2 text := substr(v_livre, 6, 10);
  c3 text := substr(v_livre, 16, 10);
  v_linha text;
begin
  if length(v_livre) <> 25 or length(v_valor) > 10 then
    raise exception 'Dados do boleto inválidos';
  end if;
  v_linha := substr(c1, 1, 5) || '.' || substr(c1, 6) || interno.modulo10(c1) || ' '
          || substr(c2, 1, 5) || '.' || substr(c2, 6) || interno.modulo10(c2) || ' '
          || substr(c3, 1, 5) || '.' || substr(c3, 6) || interno.modulo10(c3) || ' '
          || v_dv || ' ' || v_fator || v_valor;
  return jsonb_build_object('codigo_barras', v_barras, 'linha_digitavel', v_linha);
end;
$$;

-- Dados do boleto de uma cobrança (para o PDF). Na simulação, o nosso número
-- é "9" + número da cobrança, fora da faixa do Unilocweb (até 99.999).
create or replace function public.boleto_da_cobranca(p_id uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $$
declare
  c public.cobrancas;
  cfg jsonb := (select valor from public.configuracoes where chave = 'cobranca_bradesco');
  v_simulacao boolean := coalesce((cfg ->> 'simulacao')::boolean, true);
  v_nn text;
  v_pagador jsonb;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  select * into c from public.cobrancas where id = p_id;
  if c.id is null then
    raise exception 'Cobrança não encontrada';
  end if;
  if c.situacao not in ('emitida', 'paga') then
    raise exception 'Emita a cobrança antes de gerar o boleto';
  end if;
  v_nn := case when v_simulacao then '9' || lpad(c.numero::text, 10, '0') else lpad(regexp_replace(coalesce(c.nosso_numero, ''), '\D', '', 'g'), 11, '0') end;
  -- Pagador: o primeiro locatário do contrato.
  select jsonb_build_object('nome', pe.nome, 'documento', pe.documento,
           'endereco', concat_ws(', ', nullif(concat_ws(', ', pe.logradouro, pe.numero), ''), pe.complemento, pe.bairro),
           'cidade', concat_ws(' - ', pe.cidade, pe.uf), 'cep', pe.cep)
    into v_pagador
  from public.contrato_partes cp join public.pessoas pe on pe.id = cp.pessoa_id
  where cp.contrato_id = c.contrato_id and cp.papel = 'locatario'
  order by cp.ordem limit 1;
  return jsonb_build_object(
    'simulacao', v_simulacao,
    'banco', cfg ->> 'banco', 'agencia', cfg ->> 'agencia', 'agencia_dv', cfg ->> 'agencia_dv',
    'conta', cfg ->> 'conta', 'conta_dv', cfg ->> 'conta_dv', 'carteira', cfg ->> 'carteira',
    'beneficiario', cfg ->> 'beneficiario', 'cnpj', cfg ->> 'cnpj',
    'local_pagamento', cfg ->> 'local_pagamento', 'instrucoes', cfg ->> 'instrucoes',
    'nosso_numero', v_nn, 'nosso_numero_dv', interno.bradesco_dv_nosso_numero(cfg ->> 'carteira', v_nn),
    'valor', c.total, 'desconto_pontualidade', c.desconto_pontualidade, 'vencimento', c.vencimento,
    'numero_documento', c.numero, 'emitida_em', c.emitida_em,
    'contrato_numero', (select ct.numero from public.contratos ct where ct.id = c.contrato_id),
    'referencia', to_char(c.periodo_inicio, 'MM/YYYY'),
    'pagador', coalesce(v_pagador, '{}'::jsonb)
  ) || interno.boleto_bradesco_codigos(cfg ->> 'agencia', cfg ->> 'carteira', v_nn, cfg ->> 'conta', c.vencimento, c.total);
end;
$$;
revoke all on function public.boleto_da_cobranca(uuid) from public, anon;
grant execute on function public.boleto_da_cobranca(uuid) to authenticated;
