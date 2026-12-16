-- Locação, Etapa 5a: documentos do contrato.
-- Contrato, aditivos, laudos, documentos das partes, comprovantes e garantia
-- ficam guardados na ficha do contrato, num espaço privado (bucket "contratos").
-- Só a gestão (gestor e administrativo) vê, envia e apaga.
-- Um arquivo enviado de novo com o mesmo nome e tipo vira uma nova versão
-- (v1, v2...); as anteriores continuam guardadas.
-- Os documentos gerados pelo sistema e os assinados (Etapas 5c e 5d) não podem
-- ser apagados pela tela.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('contratos', 'contratos', false, 26214400, array[
  'application/pdf', 'image/jpeg', 'image/png', 'image/webp',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
])
on conflict (id) do nothing;

drop policy if exists "Gestão vê os documentos dos contratos" on storage.objects;
create policy "Gestão vê os documentos dos contratos" on storage.objects
  for select to authenticated using (bucket_id = 'contratos' and (select interno.acessa_locacao()));
drop policy if exists "Gestão envia documentos dos contratos" on storage.objects;
create policy "Gestão envia documentos dos contratos" on storage.objects
  for insert to authenticated with check (bucket_id = 'contratos' and (select interno.acessa_locacao()));
drop policy if exists "Gestão apaga documentos dos contratos" on storage.objects;
create policy "Gestão apaga documentos dos contratos" on storage.objects
  for delete to authenticated using (bucket_id = 'contratos' and (select interno.acessa_locacao()));

create table if not exists public.contrato_documentos (
  id uuid primary key default gen_random_uuid(),
  contrato_id uuid not null references public.contratos (id) on delete cascade,
  tipo text not null check (tipo in ('contrato', 'aditivo', 'laudo', 'documento_pessoal', 'comprovante', 'garantia', 'outro')),
  nome text not null check (length(trim(nome)) between 1 and 200),
  descricao text check (descricao is null or length(descricao) <= 500),
  caminho text not null unique,
  tamanho bigint check (tamanho is null or tamanho >= 0),
  mime text,
  versao integer not null default 1 check (versao >= 1),
  origem text not null default 'anexo' check (origem in ('anexo', 'gerado', 'assinado')),
  enviado_por uuid references public.corretores (id) on delete set null,
  criado_em timestamptz not null default now()
);
create index if not exists contrato_documentos_contrato_idx on public.contrato_documentos (contrato_id, tipo, criado_em desc);

alter table public.contrato_documentos enable row level security;
revoke all on public.contrato_documentos from anon;
drop policy if exists "Gestão vê os documentos" on public.contrato_documentos;
create policy "Gestão vê os documentos" on public.contrato_documentos for select to authenticated using ((select interno.acessa_locacao()));
grant select on public.contrato_documentos to authenticated;
drop trigger if exists contrato_documentos_auditoria on public.contrato_documentos;
create trigger contrato_documentos_auditoria after insert or update or delete on public.contrato_documentos
  for each row execute function interno.auditar_locacao();

-- Registra o arquivo que o painel acabou de enviar ao bucket.
create or replace function public.registrar_documento_contrato(
  p_contrato_id uuid, p_tipo text, p_nome text, p_descricao text, p_caminho text, p_tamanho bigint, p_mime text)
 returns public.contrato_documentos
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_doc public.contrato_documentos;
  v_nome text := regexp_replace(trim(coalesce(p_nome, '')), '\s+', ' ', 'g');
begin
  if not interno.acessa_locacao() then
    raise exception 'Só a gestão envia documentos dos contratos';
  end if;
  if not exists (select 1 from public.contratos c where c.id = p_contrato_id) then
    raise exception 'Contrato não encontrado';
  end if;
  -- O arquivo precisa estar na pasta do contrato e existir no bucket.
  if coalesce(p_caminho, '') not like p_contrato_id::text || '/%' then
    raise exception 'Arquivo fora da pasta do contrato';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'contratos' and o.name = p_caminho) then
    raise exception 'O arquivo não chegou. Envie de novo.';
  end if;
  insert into public.contrato_documentos (contrato_id, tipo, nome, descricao, caminho, tamanho, mime, versao, origem, enviado_por)
  values (
    p_contrato_id, p_tipo, v_nome, nullif(trim(coalesce(p_descricao, '')), ''), p_caminho, p_tamanho, p_mime,
    coalesce((select max(d.versao) from public.contrato_documentos d
              where d.contrato_id = p_contrato_id and d.tipo = p_tipo and lower(d.nome) = lower(v_nome)), 0) + 1,
    'anexo', interno.meu_corretor_id()
  )
  returning * into v_doc;
  return v_doc;
end;
$$;
revoke all on function public.registrar_documento_contrato(uuid, text, text, text, text, bigint, text) from public, anon;
grant execute on function public.registrar_documento_contrato(uuid, text, text, text, text, bigint, text) to authenticated;

-- Apaga o registro e devolve o caminho, para o painel tirar o arquivo do bucket.
create or replace function public.excluir_documento_contrato(p_id uuid)
 returns text
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_doc public.contrato_documentos;
begin
  if not interno.acessa_locacao() then
    raise exception 'Só a gestão apaga documentos dos contratos';
  end if;
  select * into v_doc from public.contrato_documentos where id = p_id for update;
  if v_doc.id is null then
    raise exception 'Documento não encontrado';
  end if;
  if v_doc.origem <> 'anexo' then
    raise exception 'Contrato gerado ou assinado pelo sistema não pode ser apagado';
  end if;
  delete from public.contrato_documentos where id = p_id;
  return v_doc.caminho;
end;
$$;
revoke all on function public.excluir_documento_contrato(uuid) from public, anon;
grant execute on function public.excluir_documento_contrato(uuid) to authenticated;
