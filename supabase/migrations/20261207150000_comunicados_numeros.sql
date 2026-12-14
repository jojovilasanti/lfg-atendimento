-- Comunicado aos inquilinos: o gestor confere os números de cada inquilino,
-- inclui números a mais e exclui os que não devem receber. A escolha fica
-- guardada para os próximos comunicados, sem mexer no cadastro da pessoa.
--
-- Regra de quem recebe, por inquilino:
--   1º WhatsApp válido do cadastro: recebe, a não ser que tenha sido excluído;
--   outros WhatsApp do cadastro: só recebem se o gestor incluir;
--   número adicionado pelo gestor: recebe.
-- O mesmo número em dois inquilinos recebe uma vez só (fica com o primeiro em
-- ordem alfabética). Cada número vira uma linha em comunicado_destinatarios.

create table public.comunicado_numeros (
  id bigint generated always as identity primary key,
  pessoa_id uuid not null references public.pessoas (id) on delete cascade,
  telefone text not null check (telefone ~ '^55\d{11}$'),
  situacao text not null check (situacao in ('incluido', 'excluido')),
  criado_por uuid references public.corretores (id),
  criado_em timestamptz not null default now(),
  unique (pessoa_id, telefone)
);
alter table public.comunicado_numeros enable row level security;
create policy "Só o gestor vê números do comunicado" on public.comunicado_numeros for select to authenticated using ((select interno.sou_gestor_pleno()));
revoke all on public.comunicado_numeros from anon;
revoke insert, update, delete on public.comunicado_numeros from authenticated;

-- Um inquilino pode receber em mais de um número.
alter table public.comunicado_destinatarios drop constraint comunicado_destinatarios_comunicado_id_pessoa_id_key;
alter table public.comunicado_destinatarios add constraint comunicado_destinatarios_comunicado_telefone_key unique (comunicado_id, telefone);

create or replace function public.inquilinos_para_comunicado()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v jsonb;
begin
  if not interno.sou_gestor_pleno() then
    raise exception 'Só o gestor usa os comunicados';
  end if;
  with partes as (
    select cp.pessoa_id, c.id as contrato_id, c.numero,
           concat_ws(', ', nullif(trim(concat_ws(', ', i.endereco, i.numero)), ''), nullif(trim(i.complemento), ''), nullif(trim(i.bairro), '')) as endereco
    from public.contratos c
    join public.contrato_partes cp on cp.contrato_id = c.id and cp.papel = 'locatario'
    left join public.imoveis i on i.codigo = c.imovel_codigo
    where c.situacao = 'ativo'
  ), pessoas as (
    select p.id, coalesce(nullif(trim(p.nome_fantasia), ''), p.nome) as nome, p.telefones,
           -- Na mensagem: primeiro nome da pessoa física; empresa vai com o nome todo.
           case when p.tipo = 'pj' then coalesce(nullif(trim(p.nome_fantasia), ''), p.nome)
                else initcap(split_part(trim(p.nome), ' ', 1)) end as nome_mensagem,
           array_agg(pt.contrato_id order by pt.numero) as contratos,
           array_agg(pt.numero order by pt.numero) as numeros,
           string_agg(distinct pt.endereco, ' e ') as endereco
    from partes pt join public.pessoas p on p.id = pt.pessoa_id
    group by p.id
  ), do_cadastro as (
    select pe.id as pessoa_id, w as telefone, min(u.o) as ordem, (array_agg(u.t order by u.o))[1] as original
    from pessoas pe
    cross join lateral unnest(pe.telefones) with ordinality u(t, o)
    cross join lateral interno.whatsapp_do_cadastro(u.t) w
    where w is not null
    group by pe.id, w
  ), contatos as (
    select c.pessoa_id, c.telefone, 'cadastro'::text as origem, c.original,
           row_number() over (partition by c.pessoa_id order by c.ordem) as ordem,
           n.situacao
    from do_cadastro c
    left join public.comunicado_numeros n on n.pessoa_id = c.pessoa_id and n.telefone = c.telefone
    union all
    select n.pessoa_id, n.telefone, 'adicionado', null, 1000 + n.id, n.situacao
    from public.comunicado_numeros n
    join pessoas pe on pe.id = n.pessoa_id
    where n.situacao = 'incluido'
      and not exists (select 1 from do_cadastro c where c.pessoa_id = n.pessoa_id and c.telefone = n.telefone)
  ), marcados as (
    select ct.*,
           case when ct.origem = 'adicionado' then true
                when ct.ordem = 1 then coalesce(ct.situacao, 'incluido') = 'incluido'
                else ct.situacao is not distinct from 'incluido' end as ativo
    from contatos ct
  ), donos as (
    select m.telefone, (array_agg(m.pessoa_id order by pe.nome, pe.id))[1] as dono
    from marcados m join pessoas pe on pe.id = m.pessoa_id
    where m.ativo
    group by m.telefone
  ), lista as (
    select m.pessoa_id,
           jsonb_agg(jsonb_build_object(
             'telefone', m.telefone, 'origem', m.origem, 'original', m.original, 'principal', m.origem = 'cadastro' and m.ordem = 1,
             'ativo', m.ativo,
             'repetido_de', case when m.ativo and d.dono <> m.pessoa_id then (select pe.nome from pessoas pe where pe.id = d.dono) end,
             'saiu_da_divulgacao', exists (select 1 from public.descadastros x where x.telefone = any(interno.variantes_whatsapp(m.telefone)))
           ) order by m.ordem) as contatos,
           array_agg(m.telefone order by m.ordem) filter (where m.ativo and d.dono = m.pessoa_id) as enviar,
           bool_or(m.ativo) as tem_ativo
    from marcados m left join donos d on d.telefone = m.telefone
    group by m.pessoa_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'pessoa_id', pe.id, 'nome', pe.nome, 'nome_mensagem', pe.nome_mensagem, 'endereco', pe.endereco,
      'contratos', pe.contratos, 'numeros', pe.numeros,
      'contatos', coalesce(l.contatos, '[]'::jsonb),
      'telefones', coalesce(to_jsonb(l.enviar), '[]'::jsonb),
      'telefone', l.enviar[1],
      -- Telefones do cadastro que não são WhatsApp (fixo, incompleto...).
      'invalidos', coalesce((select jsonb_agg(t) from unnest(pe.telefones) t where interno.whatsapp_do_cadastro(t) is null and trim(t) <> ''), '[]'::jsonb),
      'motivo', case
        when l.enviar is not null then null
        when l.pessoa_id is null and coalesce(array_length(pe.telefones, 1), 0) = 0 then 'sem telefone no cadastro'
        when l.pessoa_id is null then 'só telefone fixo ou número inválido'
        when not l.tem_ativo then 'todos os números foram excluídos'
        else 'mesmo número de outro inquilino'
      end,
      'saiu_da_divulgacao', l.enviar is not null and exists (
        select 1 from public.descadastros x, unnest(l.enviar) e where x.telefone = any(interno.variantes_whatsapp(e)))
    ) order by pe.nome), '[]'::jsonb)
  into v
  from pessoas pe left join lista l on l.pessoa_id = pe.id;
  return v;
end;
$$;

-- Incluir ou excluir um número de um inquilino com contrato ativo.
create function public.mudar_numero_comunicado(p_pessoa uuid, p_telefone text, p_acao text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_tel text := interno.whatsapp_do_cadastro(p_telefone);
begin
  if not interno.sou_gestor_pleno() then
    raise exception 'Só o gestor usa os comunicados';
  end if;
  if p_acao not in ('incluir', 'excluir') then raise exception 'Ação inválida'; end if;
  if v_tel is null then
    raise exception 'Número inválido. Use DDD e celular, por exemplo (67) 99999-0000';
  end if;
  if not exists (
    select 1 from public.contrato_partes cp join public.contratos c on c.id = cp.contrato_id
    where cp.pessoa_id = p_pessoa and cp.papel = 'locatario' and c.situacao = 'ativo'
  ) then
    raise exception 'Esta pessoa não é inquilino com contrato ativo';
  end if;
  insert into public.comunicado_numeros (pessoa_id, telefone, situacao, criado_por)
  values (p_pessoa, v_tel, case p_acao when 'incluir' then 'incluido' else 'excluido' end, interno.meu_corretor_id())
  on conflict (pessoa_id, telefone) do update
    set situacao = excluded.situacao, criado_por = excluded.criado_por, criado_em = now();
end;
$$;

-- Envio geral: uma linha por número que vai receber.
create or replace function public.iniciar_comunicado(p_id uuid, p_pessoas uuid[])
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v public.comunicados;
  v_qtd integer;
  v_pessoas integer;
begin
  if not interno.sou_gestor_pleno() then
    raise exception 'Só o gestor usa os comunicados';
  end if;
  select * into v from public.comunicados where id = p_id for update;
  if not found then raise exception 'Comunicado não encontrado'; end if;
  if v.situacao <> 'aprovado' then raise exception 'O comunicado só pode ser enviado depois de aprovado pela Meta'; end if;
  if coalesce(array_length(p_pessoas, 1), 0) = 0 then raise exception 'Marque pelo menos um inquilino'; end if;

  insert into public.comunicado_destinatarios (comunicado_id, pessoa_id, contratos, nome, nome_mensagem, endereco, telefone)
  select p_id, (i ->> 'pessoa_id')::uuid,
         array(select jsonb_array_elements_text(i -> 'contratos'))::uuid[],
         i ->> 'nome', i ->> 'nome_mensagem', i ->> 'endereco', t.tel
  from jsonb_array_elements(public.inquilinos_para_comunicado()) i
  cross join lateral jsonb_array_elements_text(i -> 'telefones') t(tel)
  where (i ->> 'pessoa_id')::uuid = any(p_pessoas);
  get diagnostics v_qtd = row_count;
  if v_qtd = 0 then raise exception 'Nenhum dos inquilinos marcados tem WhatsApp válido'; end if;
  select count(distinct pessoa_id) into v_pessoas from public.comunicado_destinatarios where comunicado_id = p_id;

  update public.comunicados set situacao = 'enviando', enviado_por = interno.meu_corretor_id(),
    iniciado_em = now(), motivo = null, atualizado_em = now()
  where id = p_id;
  return jsonb_build_object('na_fila', v_qtd, 'inquilinos', v_pessoas);
end;
$$;

revoke execute on function public.mudar_numero_comunicado(uuid, text, text) from public, anon;
grant execute on function public.mudar_numero_comunicado(uuid, text, text) to authenticated;
