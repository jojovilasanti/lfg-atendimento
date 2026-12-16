-- Etapa 13d-1: prévia da nota fiscal de serviço (NFS-e) de cada repasse, no
-- padrão do Emissor Nacional. NADA é enviado ao governo nesta parte: a função
-- "nfse" monta a DPS pelo serviço da VPS (vps/nfse), confere com o esquema
-- oficial e guarda a prévia. Assinar e enviar é a 13d-2 (certificado A1).
-- Configuração tirada da nota real nº 1 da LFG (04/11/2026, portal nacional):
-- Simples Nacional ME/EPP, serviço 10.02.02 / municipal 006 / NBS 1.1001.12.90,
-- ISS tributável não retido, IBS/CBS CST 000 / classe 000001 / operação 020301.
-- "p_tot_trib_sn" (percentual aproximado de tributos do Simples) e a série da
-- DPS ficam para o contador e para a 13d-2 confirmarem.

insert into public.configuracoes (chave, valor)
values ('nfse', jsonb_build_object(
  'ambiente', 2,                  -- 2 = testes (produção restrita); 1 = produção, só na virada
  'serie', '1',                   -- série da DPS pela API (o portal usa 70000); confirmar na 13d-2
  'cnpj', '22593721000195', 'fone', '6733816057', 'email', 'CONTRATOS@LFGIMOVEIS.COM.BR',
  'c_mun', '5002704',             -- Campo Grande (IBGE)
  'op_simp_nac', 3, 'reg_ap_trib_sn', 1, 'reg_esp_trib', 0,
  'c_trib_nac', '100202', 'c_trib_mun', '006', 'c_nbs', '110011290',
  'descricao', 'Taxa de administração do imóvel',
  'p_tot_trib_sn', 10.03,
  'c_ind_op', '020301', 'cst', '000', 'c_class_trib', '000001',
  'origem', 'Nota real nº 1 de 04/11/2026 (Emissor Nacional)'))
on conflict (chave) do nothing;

-- Token do serviço da VPS no Vault, com valor aleatório que ninguém precisa
-- ver. A VPS guarda só o hash (scripts/instalar-nfse.sh).
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'nfse_token') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'nfse_token', 'Token do serviço de NFS-e da VPS (vps/nfse)');
  end if;
end $$;

create or replace function public.segredo_nfse()
 returns text
 language sql
 stable security definer
 set search_path to ''
as $$ select decrypted_secret from vault.decrypted_secrets where name = 'nfse_token' $$;
revoke all on function public.segredo_nfse() from public, anon, authenticated;
grant execute on function public.segredo_nfse() to service_role;

create table if not exists public.notas_fiscais (
  id uuid primary key default gen_random_uuid(),
  repasse_id uuid not null references public.repasses (id) on delete cascade,
  contrato_id uuid not null references public.contratos (id) on delete cascade,
  tomador_id uuid not null references public.pessoas (id),
  competencia date not null,
  valor numeric(14,2) not null,
  situacao text not null default 'previa' check (situacao in ('previa', 'enviada', 'autorizada', 'rejeitada', 'cancelada')),
  ambiente int not null,
  serie text,
  n_dps bigint,
  id_dps text,
  dps_xml text,
  valido boolean not null default false,
  erros jsonb not null default '[]'::jsonb,
  avisos jsonb not null default '[]'::jsonb,
  numero_nfse text,
  chave text,
  nfse_xml text,
  criado_em timestamptz not null default now(),
  criado_por uuid references public.corretores (id) on delete set null,
  atualizado_em timestamptz not null default now()
);
comment on table public.notas_fiscais is 'NFS-e dos repasses (Etapa 13d). Na 13d-1 só há prévias.';
create unique index if not exists notas_fiscais_uma_por_repasse on public.notas_fiscais (repasse_id) where situacao <> 'cancelada';
create index if not exists notas_fiscais_contrato on public.notas_fiscais (contrato_id, competencia);
alter table public.notas_fiscais enable row level security;
revoke all on public.notas_fiscais from anon;
drop policy if exists "Gestão vê as notas fiscais" on public.notas_fiscais;
create policy "Gestão vê as notas fiscais" on public.notas_fiscais for select to authenticated using ((select interno.acessa_locacao()));
grant select on public.notas_fiscais to authenticated;
create trigger notas_fiscais_auditoria after insert or update or delete on public.notas_fiscais for each row execute function interno.auditar_locacao();

-- Dados da nota de um repasse: a LFG presta o serviço (taxa de administração)
-- ao locador do repasse. Só o servidor (função "nfse") chama.
create or replace function public.dados_nfse_do_repasse(p_id uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $$
declare
  cfg jsonb := (select valor from public.configuracoes where chave = 'nfse');
  r public.repasses;
  pe public.pessoas;
  im record;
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
    'competencia', coalesce(r.pago_em, (now() at time zone 'America/Campo_Grande')::date),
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
revoke all on function public.dados_nfse_do_repasse(uuid) from public, anon, authenticated;
grant execute on function public.dados_nfse_do_repasse(uuid) to service_role;

-- Guarda (ou troca) a prévia da nota de um repasse. Só o servidor chama.
create or replace function public.registrar_previa_nfse(p_dados jsonb, p_resultado jsonb, p_corretor_id uuid)
 returns public.notas_fiscais
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_nota public.notas_fiscais;
  v_repasse uuid := (p_dados ->> 'repasse_id')::uuid;
begin
  if exists (select 1 from public.notas_fiscais where repasse_id = v_repasse and situacao not in ('previa', 'cancelada')) then
    raise exception 'Este repasse já tem nota enviada';
  end if;
  delete from public.notas_fiscais where repasse_id = v_repasse and situacao = 'previa';
  insert into public.notas_fiscais (repasse_id, contrato_id, tomador_id, competencia, valor, ambiente, serie, n_dps,
    id_dps, dps_xml, valido, erros, avisos, criado_por)
  values (v_repasse, (p_dados ->> 'contrato_id')::uuid, (p_dados ->> 'tomador_id')::uuid, (p_dados ->> 'competencia')::date,
    coalesce((p_dados -> 'valores' ->> 'valor')::numeric, 0), (p_dados ->> 'ambiente')::int, p_dados ->> 'serie', null,
    p_resultado ->> 'id', p_resultado ->> 'xml', coalesce((p_resultado ->> 'valido')::boolean, false),
    coalesce(p_resultado -> 'erros', '[]'::jsonb), coalesce(p_resultado -> 'avisos', '[]'::jsonb), p_corretor_id)
  returning * into v_nota;
  return v_nota;
end;
$$;
revoke all on function public.registrar_previa_nfse(jsonb, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.registrar_previa_nfse(jsonb, jsonb, uuid) to service_role;
