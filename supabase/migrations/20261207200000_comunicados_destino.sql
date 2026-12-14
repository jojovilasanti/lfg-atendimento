-- Para quem vai cada comunicado: inquilinos, proprietários ou os dois. O gestor
-- escolhe ao escrever e pode trocar até o envio; a lista do envio já abre
-- com essa escolha. Não muda o texto nem a aprovação da Meta.

alter table public.comunicados
  add column destino text not null default 'inquilino' check (destino in ('inquilino', 'proprietario', 'todos'));

create function public.mudar_destino_comunicado(p_id uuid, p_destino text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not interno.sou_gestor_pleno() then
    raise exception 'Só o gestor usa os comunicados';
  end if;
  if p_destino not in ('inquilino', 'proprietario', 'todos') then raise exception 'Escolha inquilinos, proprietários ou os dois'; end if;
  update public.comunicados set destino = p_destino, atualizado_em = now()
  where id = p_id and situacao in ('rascunho', 'recusado', 'em_aprovacao', 'aprovado');
  if not found then raise exception 'Este comunicado já foi enviado; o público não muda mais'; end if;
end;
$$;
revoke execute on function public.mudar_destino_comunicado(uuid, text) from public, anon;
grant execute on function public.mudar_destino_comunicado(uuid, text) to authenticated;
