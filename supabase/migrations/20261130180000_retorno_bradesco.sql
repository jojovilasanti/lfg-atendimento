-- Etapa 13c: arquivo de retorno do Bradesco (CNAB 400), como a "Baixa
-- Automática via Arquivo CNAB" do Unilocweb. Em dois passos:
-- 1. ler_retorno_bradesco: guarda o arquivo e mostra a prévia de cada linha
--    (a baixar, já paga, não encontrada, rejeitada, informativo). Nada é baixado.
-- 2. processar_retorno: dá baixa nas linhas "a baixar" com a data e o valor
--    pagos no banco (destino: conta), usando a mesma baixar_cobranca da tela.
-- O "juros de mora" do banco traz multa + juros juntos: a multa do contrato
-- sai primeiro e o resto vira juros. Valor diferente do calculado vira aviso.
-- Cobranças são achadas pelo nosso número que foi na remessa; sem remessa,
-- pela mesma regra do boleto. Um arquivo não pode ser lido duas vezes.

create table if not exists public.retornos (
  id uuid primary key default gen_random_uuid(),
  banco text not null default '237',
  nome_arquivo text not null,
  conteudo text not null,
  hash text not null unique,
  data_arquivo date,
  aviso_bancario text,
  quantidade int not null,
  situacao text not null default 'lido' check (situacao in ('lido', 'processado')),
  lido_em timestamptz not null default now(),
  lido_por uuid references public.corretores (id) on delete set null,
  processado_em timestamptz,
  processado_por uuid references public.corretores (id) on delete set null
);
comment on table public.retornos is 'Arquivos de retorno CNAB 400 do Bradesco (Etapa 13c).';
alter table public.retornos enable row level security;
revoke all on public.retornos from anon;
drop policy if exists "Gestão vê os retornos" on public.retornos;
create policy "Gestão vê os retornos" on public.retornos for select to authenticated using ((select interno.acessa_locacao()));
grant select on public.retornos to authenticated;
create trigger retornos_auditoria after insert or update or delete on public.retornos for each row execute function interno.auditar_locacao();

create table if not exists public.retorno_itens (
  id uuid primary key default gen_random_uuid(),
  retorno_id uuid not null references public.retornos (id) on delete cascade,
  linha int not null,
  nosso_numero text not null,
  ocorrencia text not null,
  ocorrencia_texto text not null,
  motivos text,
  data_ocorrencia date,
  data_credito date,
  vencimento date,
  valor_titulo numeric(14,2) not null default 0,
  valor_pago numeric(14,2) not null default 0,
  juros_mora numeric(14,2) not null default 0,
  desconto numeric(14,2) not null default 0,
  abatimento numeric(14,2) not null default 0,
  tarifa numeric(14,2) not null default 0,
  cobranca_id uuid references public.cobrancas (id) on delete set null,
  resultado text not null check (resultado in ('a_baixar', 'baixada', 'ja_paga', 'nao_encontrada', 'rejeitada', 'informativo', 'erro')),
  mensagem text
);
create index if not exists retorno_itens_retorno on public.retorno_itens (retorno_id, linha);
create index if not exists retorno_itens_cobranca on public.retorno_itens (cobranca_id);
alter table public.retorno_itens enable row level security;
revoke all on public.retorno_itens from anon;
drop policy if exists "Gestão vê os itens dos retornos" on public.retorno_itens;
create policy "Gestão vê os itens dos retornos" on public.retorno_itens for select to authenticated using ((select interno.acessa_locacao()));
grant select on public.retorno_itens to authenticated;

-- DDMMAA -> data ("000000" ou branco = sem data).
create or replace function interno.cnab_ler_data(p_texto text)
 returns date language sql immutable set search_path to '' as $$
  select case when coalesce(trim(p_texto), '') ~ '^\d{6}$' and p_texto <> '000000'
    then make_date(2000 + substr(p_texto, 5, 2)::int, substr(p_texto, 3, 2)::int, substr(p_texto, 1, 2)::int) end;
$$;

create or replace function interno.cnab_ler_valor(p_texto text)
 returns numeric language sql immutable set search_path to '' as $$
  select case when coalesce(trim(p_texto), '') ~ '^\d+$' then trim(p_texto)::numeric / 100 else 0 end;
$$;

-- Ocorrências do retorno do Bradesco (as mais comuns).
create or replace function interno.bradesco_ocorrencia(p_codigo text)
 returns text language sql immutable set search_path to '' as $$
  select case p_codigo
    when '02' then 'Entrada confirmada'
    when '03' then 'Entrada rejeitada'
    when '06' then 'Liquidação normal'
    when '09' then 'Baixado automaticamente'
    when '10' then 'Baixado conforme instrução'
    when '11' then 'Em ser (títulos em aberto)'
    when '12' then 'Abatimento concedido'
    when '13' then 'Abatimento cancelado'
    when '14' then 'Vencimento alterado'
    when '15' then 'Liquidação em cartório'
    when '16' then 'Título pago em cheque, vinculado'
    when '17' then 'Liquidação após baixa ou título não registrado'
    when '18' then 'Acerto de depositária'
    when '19' then 'Instrução de protesto confirmada'
    when '20' then 'Instrução de sustar protesto confirmada'
    when '22' then 'Título com pagamento cancelado'
    when '23' then 'Entrada do título em cartório'
    when '24' then 'Entrada rejeitada por CEP irregular'
    when '27' then 'Baixa rejeitada'
    when '28' then 'Débito de tarifas/custas'
    when '30' then 'Alteração de outros dados rejeitada'
    when '32' then 'Instrução rejeitada'
    when '33' then 'Confirmação de pedido de alteração de outros dados'
    when '34' then 'Retirado de cartório e manutenção carteira'
    when '35' then 'Desagendamento do débito automático'
    else 'Ocorrência ' || p_codigo end;
$$;

-- Acha a cobrança do nosso número: primeiro pela remessa, depois pela regra
-- do boleto (simulação: "9" + número da cobrança; oficial: nosso_numero).
create or replace function interno.cobranca_do_nosso_numero(p_nn text)
 returns uuid language sql stable set search_path to '' as $$
  select coalesce(
    (select ri.cobranca_id from public.remessa_itens ri join public.remessas rm on rm.id = ri.remessa_id
      where ri.nosso_numero = p_nn order by rm.numero desc limit 1),
    (select c.id from public.cobrancas c
      where (p_nn like '9%' and c.numero = (p_nn::numeric - 90000000000))
         or lpad(nullif(regexp_replace(coalesce(c.nosso_numero, ''), '\D', '', 'g'), ''), 11, '0') = p_nn
      order by c.criado_em desc limit 1));
$$;

-- Passo 1: lê o arquivo e monta a prévia. Não baixa nada.
create or replace function public.ler_retorno_bradesco(p_nome text, p_conteudo text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  cfg jsonb := (select valor from public.configuracoes where chave = 'cobranca_bradesco');
  v_linhas text[];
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
  v_data date;
  v_n int := 0;
  v_hoje date := (now() at time zone 'America/Campo_Grande')::date;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  v_linhas := array_remove(regexp_split_to_array(coalesce(p_conteudo, ''), E'\r?\n'), '');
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
  v_hash := md5(p_conteudo);
  select * into v_existente from public.retornos where hash = v_hash;
  if v_existente.id is not null then
    raise exception 'Este arquivo já foi lido em %', to_char(v_existente.lido_em at time zone 'America/Campo_Grande', 'DD/MM/YYYY HH24:MI');
  end if;

  insert into public.retornos (nome_arquivo, conteudo, hash, data_arquivo, aviso_bancario, quantidade, lido_por)
  values (left(coalesce(nullif(trim(p_nome), ''), 'retorno.ret'), 120), p_conteudo, v_hash,
          interno.cnab_ler_data(substr(v_header, 95, 6)), nullif(ltrim(substr(v_header, 109, 5), '0'), ''), 0, interno.meu_corretor_id())
  returning * into v_ret;

  for i in 2 .. coalesce(array_length(v_linhas, 1), 0) loop
    v_l := v_linhas[i];
    continue when substr(v_l, 1, 1) <> '1';
    v_n := v_n + 1;
    v_nn := substr(v_l, 71, 11);
    v_oc := substr(v_l, 109, 2);
    v_data := interno.cnab_ler_data(substr(v_l, 111, 6));
    v_pago := interno.cnab_ler_valor(substr(v_l, 254, 13));
    v_mora := interno.cnab_ler_valor(substr(v_l, 267, 13));
    v_cob := null;
    select * into v_cob from public.cobrancas where id = interno.cobranca_do_nosso_numero(v_nn);
    v_msg := null;
    if v_oc in ('06', '15', '17') then
      if v_cob.id is null then
        v_res := 'nao_encontrada';
        v_msg := 'Nenhuma cobrança com este nosso número';
      elsif v_cob.situacao = 'paga' then
        v_res := 'ja_paga';
        v_msg := 'Já estava paga em ' || to_char(v_cob.pago_em, 'DD/MM/YYYY');
      elsif v_cob.situacao = 'cancelada' then
        v_res := 'erro';
        v_msg := 'A cobrança está cancelada: confira e dê a baixa manual';
      elsif v_data is null or v_data > v_hoje then
        v_res := 'erro';
        v_msg := 'Data do pagamento inválida no arquivo';
      else
        v_res := 'a_baixar';
        v_calc := public.calcular_baixa(v_cob.id, v_data);
        if abs(v_pago - (v_calc ->> 'total')::numeric) > 0.05 then
          v_msg := format('Pago R$ %s; o sistema calcula R$ %s', to_char(v_pago, 'FM999G999G990D00'), to_char((v_calc ->> 'total')::numeric, 'FM999G999G990D00'));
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
      interno.cnab_ler_valor(substr(v_l, 153, 13)), v_pago, v_mora,
      interno.cnab_ler_valor(substr(v_l, 241, 13)), interno.cnab_ler_valor(substr(v_l, 228, 13)),
      interno.cnab_ler_valor(substr(v_l, 176, 13)), v_cob.id, v_res, v_msg);
  end loop;

  if v_n = 0 then
    raise exception 'O arquivo não tem nenhum título';
  end if;
  update public.retornos set quantidade = v_n where id = v_ret.id;
  return jsonb_build_object('id', v_ret.id, 'quantidade', v_n,
    'resumo', (select jsonb_object_agg(resultado, n) from (select resultado, count(*) n from public.retorno_itens where retorno_id = v_ret.id group by resultado) x));
end;
$$;
revoke all on function public.ler_retorno_bradesco(text, text) from public, anon;
grant execute on function public.ler_retorno_bradesco(text, text) to authenticated;

-- Passo 2: dá baixa nas linhas "a baixar". Cada linha é independente: se uma
-- falhar, ela fica como "erro" com o motivo e as outras seguem.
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
  select * into v_ret from public.retornos where id = p_id for update;
  if v_ret.id is null then raise exception 'Retorno não encontrado'; end if;
  if v_ret.situacao = 'processado' then raise exception 'Este retorno já foi processado'; end if;

  for it in select * from public.retorno_itens where retorno_id = p_id and resultado = 'a_baixar' order by linha loop
    begin
      v_calc := public.calcular_baixa(it.cobranca_id, it.data_ocorrencia);
      -- Juros de mora do banco = multa + juros: a multa do contrato primeiro.
      v_multa := least((v_calc ->> 'multa')::numeric, it.juros_mora);
      perform public.baixar_cobranca(it.cobranca_id, it.data_ocorrencia, 'conta', v_multa, it.juros_mora - v_multa, it.valor_pago);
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
