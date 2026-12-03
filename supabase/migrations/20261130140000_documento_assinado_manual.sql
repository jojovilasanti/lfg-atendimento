-- Documentos do contrato: anexar o PDF já assinado na D4Sign (fluxo manual,
-- enquanto o plano da LFG não tem a API da D4Sign).
-- * registrar_documento_contrato ganha p_assinado: true grava como "assinado".
-- * Documento assinado ou gerado pelo sistema: só o gestor apaga (caso alguém
--   marque por engano); o administrativo não.

drop function if exists public.registrar_documento_contrato(uuid, text, text, text, text, bigint, text);
create or replace function public.registrar_documento_contrato(
  p_contrato_id uuid, p_tipo text, p_nome text, p_descricao text, p_caminho text, p_tamanho bigint, p_mime text,
  p_assinado boolean default false)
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
  if coalesce(p_assinado, false) and coalesce(p_mime, '') <> 'application/pdf' then
    raise exception 'Documento assinado precisa ser o PDF baixado da D4Sign';
  end if;
  insert into public.contrato_documentos (contrato_id, tipo, nome, descricao, caminho, tamanho, mime, versao, origem, enviado_por)
  values (
    p_contrato_id, p_tipo, v_nome, nullif(trim(coalesce(p_descricao, '')), ''), p_caminho, p_tamanho, p_mime,
    coalesce((select max(d.versao) from public.contrato_documentos d
              where d.contrato_id = p_contrato_id and d.tipo = p_tipo and lower(d.nome) = lower(v_nome)), 0) + 1,
    case when coalesce(p_assinado, false) then 'assinado' else 'anexo' end, interno.meu_corretor_id()
  )
  returning * into v_doc;
  return v_doc;
end;
$$;
revoke all on function public.registrar_documento_contrato(uuid, text, text, text, text, bigint, text, boolean) from public, anon;
grant execute on function public.registrar_documento_contrato(uuid, text, text, text, text, bigint, text, boolean) to authenticated;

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
  if v_doc.origem <> 'anexo' and not interno.sou_gestor_pleno() then
    raise exception 'Documento assinado ou gerado pelo sistema: só o gestor apaga';
  end if;
  delete from public.contrato_documentos where id = p_id;
  return v_doc.caminho;
end;
$$;
revoke all on function public.excluir_documento_contrato(uuid) from public, anon;
grant execute on function public.excluir_documento_contrato(uuid) to authenticated;
