-- Etapa 13b: arquivo de remessa do Bradesco (CNAB 400, carteira 09), o mesmo
-- caminho do Unilocweb. Conferido no Unilocweb em 30/11/2026 (Configurações
-- Bancárias, só leitura): código da empresa 5354032, remessa nº 100.379,
-- nosso número até 4.033.
-- * Uma remessa reúne as cobranças emitidas que ainda não foram ao banco
--   (ocorrência 01, entrada de título), com multa e juros de cada contrato e o
--   desconto de pontualidade até o vencimento.
-- * Arquivo: header (0), um detalhe (1) por boleto e trailer (9), 400
--   posições por linha, terminadas em CR LF; nome CBDDMMnn.REM.
-- Enquanto "simulacao" estiver ligada, a remessa NÃO deve ir ao banco: a
-- numeração é própria (9.000.000 + nº), o nosso número é o mesmo do boleto
-- simulado e a tela avisa. Na virada (13e), "simulacao" vira false e a
-- numeração continua a do Unilocweb.

update public.configuracoes
set valor = valor || jsonb_build_object('codigo_empresa', '5354032', 'especie_titulo', '01'),
    atualizado_em = now()
where chave = 'cobranca_bradesco';

create sequence if not exists public.locacao_remessa_numero;

create table if not exists public.remessas (
  id uuid primary key default gen_random_uuid(),
  numero bigint not null unique default nextval('public.locacao_remessa_numero'),
  banco text not null default '237',
  simulacao boolean not null,
  sequencial_banco bigint not null,
  nome_arquivo text not null,
  conteudo text not null,
  quantidade int not null,
  valor_total numeric(14,2) not null,
  situacao text not null default 'gerada' check (situacao in ('gerada', 'cancelada')),
  gerada_em timestamptz not null default now(),
  gerada_por uuid references public.corretores (id) on delete set null,
  cancelada_em timestamptz,
  motivo_cancelamento text
);
comment on table public.remessas is 'Arquivos de remessa CNAB 400 do Bradesco (Etapa 13b).';
alter table public.remessas enable row level security;
revoke all on public.remessas from anon;
drop policy if exists "Gestão vê as remessas" on public.remessas;
create policy "Gestão vê as remessas" on public.remessas for select to authenticated using ((select interno.acessa_locacao()));
grant select on public.remessas to authenticated;
create trigger remessas_auditoria after insert or update or delete on public.remessas for each row execute function interno.auditar_locacao();

create table if not exists public.remessa_itens (
  id uuid primary key default gen_random_uuid(),
  remessa_id uuid not null references public.remessas (id) on delete cascade,
  cobranca_id uuid not null references public.cobrancas (id) on delete cascade,
  ocorrencia text not null default '01',
  nosso_numero text not null,
  vencimento date not null,
  valor numeric(14,2) not null
);
create index if not exists remessa_itens_remessa on public.remessa_itens (remessa_id);
create index if not exists remessa_itens_cobranca on public.remessa_itens (cobranca_id);
alter table public.remessa_itens enable row level security;
revoke all on public.remessa_itens from anon;
drop policy if exists "Gestão vê os itens das remessas" on public.remessa_itens;
create policy "Gestão vê os itens das remessas" on public.remessa_itens for select to authenticated using ((select interno.acessa_locacao()));
grant select on public.remessa_itens to authenticated;

-- Texto no padrão do banco: maiúsculas, sem acento, só letras, números e
-- pontuação simples, cortado/completado com espaços.
create or replace function interno.cnab_texto(p_texto text, p_tamanho int)
 returns text language sql immutable set search_path to '' as $$
  select rpad(regexp_replace(upper(translate(coalesce(p_texto, ''),
    'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑºª',
    'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCNoa')), '[^A-Z0-9 .,/&-]', ' ', 'g'), p_tamanho);
$$;

create or replace function interno.cnab_numero(p_valor numeric, p_tamanho int)
 returns text language sql immutable set search_path to '' as $$
  select lpad(round(coalesce(p_valor, 0) * 100)::bigint::text, p_tamanho, '0');
$$;

create or replace function interno.cnab_data(p_data date)
 returns text language sql immutable set search_path to '' as $$
  select case when p_data is null then '000000' else to_char(p_data, 'DDMMYY') end;
$$;

-- Gera a remessa com as cobranças marcadas (ou, sem lista, todas as emitidas
-- que ainda não foram em remessa). Ficam de fora, com o motivo: vencidas,
-- sem CPF/CNPJ ou sem CEP do locatário.
create or replace function public.gerar_remessa_bradesco(p_ids uuid[] default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  cfg jsonb := (select valor from public.configuracoes where chave = 'cobranca_bradesco');
  v_simulacao boolean := coalesce((cfg ->> 'simulacao')::boolean, true);
  v_hoje date := (now() at time zone 'America/Campo_Grande')::date;
  v_eu uuid := (select id from public.corretores where usuario_id = auth.uid());
  v_remessa public.remessas;
  v_numero bigint;
  v_seq_banco bigint;
  v_linhas text[] := '{}';
  v_linha text;
  v_ignoradas jsonb := '[]'::jsonb;
  v_qtd int := 0;
  v_total numeric := 0;
  v_itens jsonb := '[]'::jsonb;
  v_nn text;
  v_doc text;
  v_cep text;
  v_juros_dia numeric;
  r record;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if cfg is null or coalesce(cfg ->> 'codigo_empresa', '') = '' then
    raise exception 'Configure a conta do Bradesco antes de gerar a remessa';
  end if;

  for r in
    select c.*, ct.numero as contrato_numero, ct.multa_percentual, ct.juros_percentual, ct.juros_periodo,
           pe.nome as pagador_nome, pe.documento as pagador_doc, pe.cep as pagador_cep,
           concat_ws(', ', nullif(concat_ws(' ', pe.logradouro, pe.numero), ''), pe.complemento, pe.bairro) as pagador_endereco
    from public.cobrancas c
    join public.contratos ct on ct.id = c.contrato_id
    left join lateral (
      select p.* from public.contrato_partes cp join public.pessoas p on p.id = cp.pessoa_id
      where cp.contrato_id = c.contrato_id and cp.papel = 'locatario' order by cp.ordem limit 1
    ) pe on true
    where c.situacao = 'emitida'
      and (p_ids is null or c.id = any (p_ids))
      and not exists (
        select 1 from public.remessa_itens ri join public.remessas rm on rm.id = ri.remessa_id
        where ri.cobranca_id = c.id and rm.situacao = 'gerada')
    order by c.vencimento, c.numero
  loop
    v_doc := regexp_replace(coalesce(r.pagador_doc, ''), '\D', '', 'g');
    v_cep := regexp_replace(coalesce(r.pagador_cep, ''), '\D', '', 'g');
    if r.vencimento < v_hoje then
      v_ignoradas := v_ignoradas || jsonb_build_object('id', r.id, 'numero', r.numero, 'motivo', 'vencida');
      continue;
    elsif length(v_doc) not in (11, 14) then
      v_ignoradas := v_ignoradas || jsonb_build_object('id', r.id, 'numero', r.numero, 'motivo', 'locatário sem CPF/CNPJ');
      continue;
    elsif length(v_cep) <> 8 then
      v_ignoradas := v_ignoradas || jsonb_build_object('id', r.id, 'numero', r.numero, 'motivo', 'locatário sem CEP');
      continue;
    end if;

    -- Mesmo nosso número do boleto (boleto_da_cobranca).
    v_nn := case when v_simulacao then '9' || lpad(r.numero::text, 10, '0')
                 else lpad(regexp_replace(coalesce(r.nosso_numero, ''), '\D', '', 'g'), 11, '0') end;
    v_juros_dia := round(r.total * coalesce(r.juros_percentual, 0) / 100
                   / case when r.juros_periodo = 'mes' then 30 else 1 end, 2);
    v_qtd := v_qtd + 1;
    v_total := v_total + r.total;

    v_linha := '1'
      || repeat('0', 19)                                                    -- 002-020 débito automático (não usa)
      || '0' || lpad(cfg ->> 'carteira', 3, '0') || lpad(cfg ->> 'agencia', 5, '0')
         || lpad(cfg ->> 'conta', 7, '0') || (cfg ->> 'conta_dv')             -- 021-037 identificação da empresa
      || rpad(r.numero::text, 25)                                           -- 038-062 controle do participante
      || '000'                                                              -- 063-065 banco débito automático
      || case when coalesce(r.multa_percentual, 0) > 0 then '2' else '0' end -- 066 multa
      || interno.cnab_numero(r.multa_percentual, 4)                         -- 067-070 % de multa
      || v_nn || interno.bradesco_dv_nosso_numero(cfg ->> 'carteira', v_nn) -- 071-082 nosso número + DV
      || repeat('0', 10)                                                    -- 083-092 desconto por dia
      || '2'                                                                -- 093 boleto emitido pela empresa
      || 'N'                                                                -- 094 débito automático
      || repeat(' ', 10) || ' ' || '2' || '  '                              -- 095-108 operação, rateio, aviso, parcelas
      || '01'                                                               -- 109-110 ocorrência: entrada
      || rpad(r.numero::text, 10)                                           -- 111-120 nº do documento
      || interno.cnab_data(r.vencimento)                                    -- 121-126 vencimento
      || interno.cnab_numero(r.total, 13)                                   -- 127-139 valor
      || '000' || '00000'                                                   -- 140-147 banco/agência cobradora
      || lpad(coalesce(cfg ->> 'especie_titulo', '01'), 2, '0')             -- 148-149 espécie
      || 'N'                                                                -- 150 aceite
      || interno.cnab_data(coalesce((r.emitida_em at time zone 'America/Campo_Grande')::date, v_hoje)) -- 151-156 emissão
      || '00' || '00'                                                       -- 157-160 instruções
      || interno.cnab_numero(v_juros_dia, 13)                               -- 161-173 juros por dia
      || case when r.desconto_pontualidade > 0 then interno.cnab_data(r.vencimento) else '000000' end -- 174-179 limite desconto
      || interno.cnab_numero(greatest(r.desconto_pontualidade, 0), 13)      -- 180-192 desconto
      || repeat('0', 13) || repeat('0', 13)                                 -- 193-218 IOF, abatimento
      || case when length(v_doc) = 11 then '01' else '02' end               -- 219-220 tipo de inscrição
      || lpad(v_doc, 14, '0')                                               -- 221-234 CPF/CNPJ
      || interno.cnab_texto(r.pagador_nome, 40)                             -- 235-274 pagador
      || interno.cnab_texto(r.pagador_endereco, 40)                         -- 275-314 endereço
      || repeat(' ', 12)                                                    -- 315-326 1ª mensagem
      || v_cep                                                              -- 327-334 CEP
      || repeat(' ', 60)                                                    -- 335-394 sacador / 2ª mensagem
      || lpad((v_qtd + 1)::text, 6, '0');                                   -- 395-400 sequencial
    if length(v_linha) <> 400 then
      raise exception 'Linha da cobrança % com % posições', r.numero, length(v_linha);
    end if;
    v_linhas := v_linhas || v_linha;
    v_itens := v_itens || jsonb_build_object('cobranca_id', r.id, 'nosso_numero', v_nn, 'vencimento', r.vencimento, 'valor', r.total);
  end loop;

  if v_qtd = 0 then
    return jsonb_build_object('remessa', null, 'ignoradas', v_ignoradas);
  end if;

  v_numero := nextval('public.locacao_remessa_numero');
  v_seq_banco := case when v_simulacao then 9000000 + v_numero else v_numero end;
  -- Header e trailer.
  v_linhas := ('0' || '1' || 'REMESSA' || '01' || rpad('COBRANCA', 15)
      || lpad(cfg ->> 'codigo_empresa', 20, '0')
      || interno.cnab_texto(cfg ->> 'beneficiario', 30)
      || '237' || rpad('BRADESCO', 15)
      || interno.cnab_data(v_hoje)
      || repeat(' ', 8) || 'MX'
      || lpad(v_seq_banco::text, 7, '0')
      || repeat(' ', 277) || '000001') || v_linhas;
  v_linhas := v_linhas || ('9' || repeat(' ', 393) || lpad((v_qtd + 2)::text, 6, '0'));
  if length(v_linhas[1]) <> 400 or length(v_linhas[array_length(v_linhas, 1)]) <> 400 then
    raise exception 'Header ou trailer fora das 400 posições';
  end if;

  insert into public.remessas (numero, simulacao, sequencial_banco, nome_arquivo, conteudo, quantidade, valor_total, gerada_por)
  values (v_numero, v_simulacao, v_seq_banco,
          (case when v_simulacao then 'SIMULACAO-' else '' end) || 'CB' || to_char(v_hoje, 'DDMM') || lpad((v_numero % 100)::text, 2, '0') || '.REM',
          array_to_string(v_linhas, E'\r\n') || E'\r\n', v_qtd, v_total, v_eu)
  returning * into v_remessa;

  insert into public.remessa_itens (remessa_id, cobranca_id, nosso_numero, vencimento, valor)
  select v_remessa.id, (i ->> 'cobranca_id')::uuid, i ->> 'nosso_numero', (i ->> 'vencimento')::date, (i ->> 'valor')::numeric
  from jsonb_array_elements(v_itens) i;

  return jsonb_build_object(
    'remessa', jsonb_build_object('id', v_remessa.id, 'numero', v_remessa.numero, 'nome_arquivo', v_remessa.nome_arquivo,
                                  'quantidade', v_qtd, 'valor_total', v_total, 'simulacao', v_simulacao),
    'ignoradas', v_ignoradas);
end;
$$;
revoke all on function public.gerar_remessa_bradesco(uuid[]) from public, anon;
grant execute on function public.gerar_remessa_bradesco(uuid[]) to authenticated;

-- Cancelar uma remessa que não foi (ou não será) enviada: as cobranças voltam
-- a poder entrar numa próxima.
create or replace function public.cancelar_remessa(p_id uuid, p_motivo text)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $$
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then
    raise exception 'Informe o motivo do cancelamento';
  end if;
  update public.remessas set situacao = 'cancelada', cancelada_em = now(), motivo_cancelamento = trim(p_motivo)
  where id = p_id and situacao = 'gerada';
  if not found then
    raise exception 'Remessa não encontrada ou já cancelada';
  end if;
end;
$$;
revoke all on function public.cancelar_remessa(uuid, text) from public, anon;
grant execute on function public.cancelar_remessa(uuid, text) to authenticated;
