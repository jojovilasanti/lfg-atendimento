-- Gerador de PDF (Etapa 5c): a função "documentos" manda a página para o
-- serviço da VPS (vps/pdf) e guarda o PDF na ficha do contrato.
-- * Token do serviço no Vault ("pdf_token"), criado aqui com valor aleatório:
--   ninguém precisa ver. A VPS guarda só o hash (scripts/instalar-pdf.sh).
-- * Só o servidor (service_role) lê o token e registra documento gerado.

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'pdf_token') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'pdf_token', 'Token do gerador de PDF da VPS (vps/pdf)');
  end if;
end $$;

create or replace function public.segredo_pdf()
 returns text
 language sql
 stable security definer
 set search_path to ''
as $$ select decrypted_secret from vault.decrypted_secrets where name = 'pdf_token' $$;
revoke all on function public.segredo_pdf() from public, anon, authenticated;
grant execute on function public.segredo_pdf() to service_role;

-- Registra o PDF que a função "documentos" acabou de guardar no bucket.
-- Gerado pelo sistema: não pode ser apagado pela tela (excluir_documento_contrato).
create or replace function public.registrar_documento_gerado(
  p_contrato_id uuid, p_tipo text, p_nome text, p_descricao text, p_caminho text, p_tamanho bigint, p_corretor_id uuid)
 returns public.contrato_documentos
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_doc public.contrato_documentos;
  v_nome text := regexp_replace(trim(coalesce(p_nome, '')), '\s+', ' ', 'g');
begin
  if not exists (select 1 from storage.objects o where o.bucket_id = 'contratos' and o.name = p_caminho) then
    raise exception 'O PDF não foi guardado';
  end if;
  if coalesce(p_caminho, '') not like p_contrato_id::text || '/%' then
    raise exception 'Arquivo fora da pasta do contrato';
  end if;
  insert into public.contrato_documentos (contrato_id, tipo, nome, descricao, caminho, tamanho, mime, versao, origem, enviado_por)
  values (
    p_contrato_id, p_tipo, v_nome, nullif(trim(coalesce(p_descricao, '')), ''), p_caminho, p_tamanho, 'application/pdf',
    coalesce((select max(d.versao) from public.contrato_documentos d
              where d.contrato_id = p_contrato_id and d.tipo = p_tipo and lower(d.nome) = lower(v_nome)), 0) + 1,
    'gerado', p_corretor_id
  )
  returning * into v_doc;
  return v_doc;
end;
$$;
revoke all on function public.registrar_documento_gerado(uuid, text, text, text, text, bigint, uuid) from public, anon, authenticated;
grant execute on function public.registrar_documento_gerado(uuid, text, text, text, text, bigint, uuid) to service_role;
