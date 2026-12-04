-- Etapa 14: vistorias (laudos com fotos), como o "Sistema Vistoria" do
-- Unilocweb: tipos captação, entrada, inspeção, manutenção, prevenção e saída;
-- situações agendada, em andamento, para aprovação, concluída.
-- * Ambientes → itens → estado, observação e fotos.
-- * A vistoria de saída copia os ambientes e itens da de entrada do contrato
--   (para comparar) e cada item pode ter custo de reparo. Ao concluir, o total
--   de danos do locatário entra sozinho na rescisão do contrato.
-- * Fotos num espaço privado (bucket "vistorias"): só a gestão vê.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('vistorias', 'vistorias', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "Gestão vê as fotos das vistorias" on storage.objects;
create policy "Gestão vê as fotos das vistorias" on storage.objects
  for select to authenticated using (bucket_id = 'vistorias' and (select interno.acessa_locacao()));
drop policy if exists "Gestão envia fotos das vistorias" on storage.objects;
create policy "Gestão envia fotos das vistorias" on storage.objects
  for insert to authenticated with check (bucket_id = 'vistorias' and (select interno.acessa_locacao()));
drop policy if exists "Gestão apaga fotos das vistorias" on storage.objects;
create policy "Gestão apaga fotos das vistorias" on storage.objects
  for delete to authenticated using (bucket_id = 'vistorias' and (select interno.acessa_locacao()));

create sequence if not exists public.locacao_vistoria_numero;

create table if not exists public.vistorias (
  id uuid primary key default gen_random_uuid(),
  numero bigint not null unique default nextval('public.locacao_vistoria_numero'),
  contrato_id uuid references public.contratos (id) on delete set null,
  imovel_codigo text not null references public.imoveis (codigo) on update cascade,
  tipo text not null check (tipo in ('captacao', 'entrada', 'inspecao', 'manutencao', 'prevencao', 'saida')),
  situacao text not null default 'agendada' check (situacao in ('agendada', 'em_andamento', 'para_aprovacao', 'concluida', 'cancelada')),
  agendada_para timestamptz,
  realizada_em date,
  vistoriador_id uuid references public.corretores (id) on delete set null,
  vistoria_entrada_id uuid references public.vistorias (id) on delete set null,
  medidores jsonb not null default '{}',
  chaves text,
  observacoes text,
  total_danos numeric(14,2) not null default 0,
  concluida_em timestamptz,
  concluida_por uuid references public.corretores (id) on delete set null,
  motivo_cancelamento text,
  criado_por uuid references public.corretores (id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
comment on table public.vistorias is 'Vistorias (Etapa 14): laudos de entrada, saída e outros, com ambientes, itens e fotos.';
create index if not exists vistorias_situacao on public.vistorias (situacao, agendada_para);
create index if not exists vistorias_contrato on public.vistorias (contrato_id, tipo);
alter table public.vistorias enable row level security;
revoke all on public.vistorias from anon;
drop policy if exists "Gestão vê as vistorias" on public.vistorias;
create policy "Gestão vê as vistorias" on public.vistorias for select to authenticated using ((select interno.acessa_locacao()));
drop policy if exists "Gestão altera as vistorias" on public.vistorias;
create policy "Gestão altera as vistorias" on public.vistorias for update to authenticated
  using ((select interno.acessa_locacao())) with check ((select interno.acessa_locacao()));
grant select, update on public.vistorias to authenticated;
create trigger vistorias_auditoria after insert or update or delete on public.vistorias for each row execute function interno.auditar_locacao();

create table if not exists public.vistoria_ambientes (
  id uuid primary key default gen_random_uuid(),
  vistoria_id uuid not null references public.vistorias (id) on delete cascade,
  ordem int not null default 0,
  nome text not null check (length(trim(nome)) > 0),
  observacoes text
);
create index if not exists vistoria_ambientes_vistoria on public.vistoria_ambientes (vistoria_id, ordem);

create table if not exists public.vistoria_itens (
  id uuid primary key default gen_random_uuid(),
  ambiente_id uuid not null references public.vistoria_ambientes (id) on delete cascade,
  ordem int not null default 0,
  nome text not null check (length(trim(nome)) > 0),
  estado text check (estado in ('novo', 'bom', 'regular', 'ruim', 'danificado', 'nao_se_aplica')),
  observacao text,
  fotos text[] not null default '{}',
  custo_reparo numeric(14,2) not null default 0 check (custo_reparo >= 0),
  responsavel text not null default 'locatario' check (responsavel in ('locatario', 'locador'))
);
create index if not exists vistoria_itens_ambiente on public.vistoria_itens (ambiente_id, ordem);

-- Ambientes e itens: a gestão lê e edita direto (muitas alterações pequenas),
-- só enquanto a vistoria não está concluída nem cancelada.
create or replace function interno.vistoria_editavel(p_vistoria uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select interno.acessa_locacao() and exists (
    select 1 from public.vistorias v where v.id = p_vistoria and v.situacao not in ('concluida', 'cancelada'));
$$;

alter table public.vistoria_ambientes enable row level security;
revoke all on public.vistoria_ambientes from anon;
drop policy if exists "Gestão vê os ambientes" on public.vistoria_ambientes;
create policy "Gestão vê os ambientes" on public.vistoria_ambientes for select to authenticated using ((select interno.acessa_locacao()));
drop policy if exists "Gestão edita os ambientes" on public.vistoria_ambientes;
create policy "Gestão edita os ambientes" on public.vistoria_ambientes for all to authenticated
  using (interno.vistoria_editavel(vistoria_id)) with check (interno.vistoria_editavel(vistoria_id));
grant select, insert, update, delete on public.vistoria_ambientes to authenticated;

alter table public.vistoria_itens enable row level security;
revoke all on public.vistoria_itens from anon;
drop policy if exists "Gestão vê os itens" on public.vistoria_itens;
create policy "Gestão vê os itens" on public.vistoria_itens for select to authenticated using ((select interno.acessa_locacao()));
drop policy if exists "Gestão edita os itens" on public.vistoria_itens;
create policy "Gestão edita os itens" on public.vistoria_itens for all to authenticated
  using (interno.vistoria_editavel((select a.vistoria_id from public.vistoria_ambientes a where a.id = ambiente_id)))
  with check (interno.vistoria_editavel((select a.vistoria_id from public.vistoria_ambientes a where a.id = ambiente_id)));
grant select, insert, update, delete on public.vistoria_itens to authenticated;

-- Vistoria concluída ou cancelada não muda mais (só a gestão pela função).
create or replace function interno.vistoria_travada() returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if old.situacao in ('concluida', 'cancelada') and current_setting('lfg.vistoria_liberada', true) is distinct from 'sim' then
    raise exception 'Vistoria % já está %: não pode ser alterada', old.numero, old.situacao;
  end if;
  new.atualizado_em := now();
  return new;
end;
$$;
create trigger vistorias_travada before update on public.vistorias for each row execute function interno.vistoria_travada();

-- 1. Criar: com os ambientes do modelo (pelo tipo do imóvel) ou, na saída,
--    copiando os da última vistoria de entrada concluída do contrato.
create or replace function public.criar_vistoria(p jsonb)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_id uuid;
  v_contrato uuid := nullif(p ->> 'contrato_id', '')::uuid;
  v_imovel text := nullif(p ->> 'imovel_codigo', '');
  v_tipo text := coalesce(nullif(p ->> 'tipo', ''), 'entrada');
  v_tipo_imovel text;
  v_entrada uuid;
  v_amb uuid;
  a record;
  v_item text;
  v_ambientes text[];
  v_itens text[] := array['Piso', 'Paredes e pintura', 'Teto', 'Portas e fechaduras', 'Janelas e vidros', 'Tomadas e interruptores', 'Iluminação'];
  v_nome text;
  n int := 0;
  m int;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if v_contrato is not null then
    select imovel_codigo into v_imovel from public.contratos where id = v_contrato;
  end if;
  if v_imovel is null then raise exception 'Escolha o contrato ou o imóvel'; end if;
  select upper(coalesce(tipo, '')) into v_tipo_imovel from public.imoveis where codigo = v_imovel;

  insert into public.vistorias (contrato_id, imovel_codigo, tipo, situacao, agendada_para, vistoriador_id, observacoes, criado_por)
  values (v_contrato, v_imovel, v_tipo, 'agendada', nullif(p ->> 'agendada_para', '')::timestamptz,
    coalesce(nullif(p ->> 'vistoriador_id', '')::uuid, interno.meu_corretor_id()), nullif(trim(p ->> 'observacoes'), ''), interno.meu_corretor_id())
  returning id into v_id;

  if v_tipo = 'saida' and v_contrato is not null then
    select id into v_entrada from public.vistorias
      where contrato_id = v_contrato and tipo = 'entrada' and situacao = 'concluida' order by realizada_em desc nulls last, criado_em desc limit 1;
  end if;

  if v_entrada is not null then
    update public.vistorias set vistoria_entrada_id = v_entrada where id = v_id;
    for a in select * from public.vistoria_ambientes where vistoria_id = v_entrada order by ordem loop
      insert into public.vistoria_ambientes (vistoria_id, ordem, nome) values (v_id, a.ordem, a.nome) returning id into v_amb;
      insert into public.vistoria_itens (ambiente_id, ordem, nome)
      select v_amb, x.ordem, x.nome from public.vistoria_itens x where x.ambiente_id = a.id order by x.ordem;
    end loop;
  else
    v_ambientes := case
      when v_tipo_imovel in ('SALA', 'SALAO', 'PONTO', 'COMERCIAL') then array['Fachada', 'Salão / sala principal', 'Banheiro', 'Copa', 'Área externa']
      when v_tipo_imovel in ('BARRACAO', 'GALPAO') then array['Fachada e portões', 'Galpão / área principal', 'Escritório', 'Banheiro', 'Área externa']
      when v_tipo_imovel in ('CHACARA', 'HARAS') then array['Área externa', 'Sala', 'Cozinha', 'Quarto 1', 'Banheiro', 'Área de lazer']
      else array['Fachada e área externa', 'Sala', 'Cozinha', 'Quarto 1', 'Quarto 2', 'Banheiro social', 'Área de serviço', 'Garagem'] end;
    foreach v_nome in array v_ambientes loop
      n := n + 1;
      insert into public.vistoria_ambientes (vistoria_id, ordem, nome) values (v_id, n, v_nome) returning id into v_amb;
      m := 0;
      foreach v_item in array (v_itens || case
          when v_nome ilike '%cozinha%' or v_nome ilike '%copa%' then array['Pia e torneira', 'Armários']
          when v_nome ilike '%banheiro%' then array['Vaso sanitário', 'Pia e torneira', 'Box / chuveiro']
          when v_nome ilike '%serviço%' then array['Tanque e torneira']
          else array[]::text[] end) loop
        m := m + 1;
        insert into public.vistoria_itens (ambiente_id, ordem, nome) values (v_amb, m, v_item);
      end loop;
    end loop;
  end if;
  return v_id;
end;
$$;
revoke all on function public.criar_vistoria(jsonb) from public, anon;
grant execute on function public.criar_vistoria(jsonb) to authenticated;

-- 2. Mudar a situação (iniciar, enviar para aprovação, concluir, cancelar).
create or replace function public.situacao_vistoria(p_id uuid, p_situacao text, p_motivo text default null)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v public.vistorias;
  v_total numeric;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  select * into v from public.vistorias where id = p_id for update;
  if v.id is null then raise exception 'Vistoria não encontrada'; end if;
  if v.situacao in ('concluida', 'cancelada') then raise exception 'Esta vistoria já está %', v.situacao; end if;
  if p_situacao not in ('agendada', 'em_andamento', 'para_aprovacao', 'concluida', 'cancelada') then raise exception 'Situação inválida'; end if;
  if p_situacao = 'cancelada' and coalesce(trim(p_motivo), '') = '' then raise exception 'Informe o motivo'; end if;
  if p_situacao = 'concluida' and exists (
      select 1 from public.vistoria_itens i join public.vistoria_ambientes a on a.id = i.ambiente_id
      where a.vistoria_id = p_id and i.estado is null) then
    raise exception 'Há itens sem estado: marque todos (ou "não se aplica") antes de concluir';
  end if;
  select coalesce(sum(i.custo_reparo), 0) into v_total
    from public.vistoria_itens i join public.vistoria_ambientes a on a.id = i.ambiente_id
    where a.vistoria_id = p_id and i.responsavel = 'locatario';
  update public.vistorias set
    situacao = p_situacao,
    realizada_em = case when p_situacao in ('em_andamento', 'para_aprovacao', 'concluida') then coalesce(realizada_em, (now() at time zone 'America/Campo_Grande')::date) else realizada_em end,
    total_danos = v_total,
    concluida_em = case when p_situacao = 'concluida' then now() end,
    concluida_por = case when p_situacao = 'concluida' then interno.meu_corretor_id() end,
    motivo_cancelamento = case when p_situacao = 'cancelada' then trim(p_motivo) end
  where id = p_id;
end;
$$;
revoke all on function public.situacao_vistoria(uuid, text, text) from public, anon;
grant execute on function public.situacao_vistoria(uuid, text, text) to authenticated;

-- 3. Rescisão: os danos da última vistoria de saída concluída entram como item.
do $$
declare
  v_def text := pg_get_functiondef('public.calcular_rescisao(uuid, date, boolean)'::regprocedure);
  v_novo text;
  v_trecho text := '  return jsonb_build_object(
    ''periodo''';
begin
  v_novo := replace(v_def, v_trecho,
'  -- Danos apontados na vistoria de saída (Etapa 14), por conta do locatário.
  if exists (select 1 from public.vistorias v where v.contrato_id = c.id and v.tipo = ''saida'' and v.situacao = ''concluida'' and v.total_danos > 0) then
    v_itens := v_itens || (select jsonb_build_object(''tipo'', ''vistoria'', ''conta_codigo'', ''3.1.20'',
        ''descricao'', format(''DANOS APONTADOS NA VISTORIA DE SAÍDA Nº %s'', v.numero),
        ''debito'', ''locatario'', ''credito'', ''locador'', ''valor'', v.total_danos, ''vencimento'', v_venc_final)
      from public.vistorias v where v.contrato_id = c.id and v.tipo = ''saida'' and v.situacao = ''concluida'' and v.total_danos > 0
      order by v.concluida_em desc limit 1);
  end if;

' || v_trecho);
  if v_novo = v_def then
    raise exception 'Trecho de calcular_rescisao não encontrado';
  end if;
  execute v_novo;
end $$;
