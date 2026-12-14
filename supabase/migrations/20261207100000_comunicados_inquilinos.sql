-- Comunicado aos inquilinos (só o gestor). Função nova e separada dos Disparos:
-- não mexe em campanhas, campanha_destinatarios nem descadastros.
--
-- Fluxo: o gestor escreve o texto (com {nome_inquilino} e {endereco_imovel}) e
-- um anexo opcional; a função "comunicados" manda o modelo para a Meta aprovar
-- (categoria Utilidade); depois de aprovado, sai o teste e o envio, aos poucos.
-- Respostas dos inquilinos ficam em comunicado_respostas e não viram lead.

-- Telefone do cadastro da locação (vindo do Unilocweb sem DDD) para WhatsApp.
-- Sem DDD, usa o 67 de Campo Grande. Celular antigo de 8 dígitos ganha o 9.
-- Fixo (começa com 2 a 5) não tem WhatsApp: fica de fora.
create function interno.whatsapp_do_cadastro(p_telefone text)
returns text
language plpgsql immutable set search_path = ''
as $$
declare
  d text := regexp_replace(coalesce(p_telefone, ''), '\D', '', 'g');
begin
  if d ~ '^55\d{10,11}$' then d := substr(d, 3); end if;
  d := regexp_replace(d, '^0', '');
  if length(d) = 8 then d := '67' || d; end if;
  if length(d) = 9 then d := '67' || d; end if;
  if length(d) = 10 then
    if substr(d, 3, 1) not in ('6', '7', '8', '9') then return null; end if;
    d := substr(d, 1, 2) || '9' || substr(d, 3);
  end if;
  if length(d) <> 11 or substr(d, 3, 1) <> '9' then return null; end if;
  return '55' || d;
end;
$$;

create table public.comunicados (
  id uuid primary key default gen_random_uuid(),
  titulo text not null check (length(trim(titulo)) between 3 and 80),
  texto text not null check (length(trim(texto)) between 20 and 900),
  anexo_caminho text,
  anexo_tipo text check (anexo_tipo in ('image', 'document')),
  anexo_nome text,
  anexo_midia_id text,
  anexo_midia_em timestamptz,
  modelo text,
  situacao text not null default 'rascunho'
    check (situacao in ('rascunho', 'em_aprovacao', 'aprovado', 'recusado', 'enviando', 'pausado', 'concluido', 'cancelado')),
  motivo text,
  criado_por uuid references public.corretores (id),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  enviado_por uuid references public.corretores (id),
  iniciado_em timestamptz,
  concluido_em timestamptz,
  constraint comunicados_anexo_completo check ((anexo_caminho is null) = (anexo_tipo is null))
);

create table public.comunicado_destinatarios (
  id bigint generated always as identity primary key,
  comunicado_id uuid not null references public.comunicados (id) on delete cascade,
  pessoa_id uuid not null references public.pessoas (id),
  contratos uuid[] not null default '{}',
  nome text,
  nome_mensagem text,
  endereco text,
  telefone text not null,
  status text not null default 'na_fila'
    check (status in ('na_fila', 'enviado', 'entregue', 'lido', 'respondeu', 'falhou', 'ignorado')),
  whatsapp_id text,
  erro text,
  enviado_em timestamptz,
  atualizado_em timestamptz not null default now(),
  unique (comunicado_id, pessoa_id)
);
create index comunicado_destinatarios_fila on public.comunicado_destinatarios (comunicado_id, status);
create index comunicado_destinatarios_whatsapp on public.comunicado_destinatarios (whatsapp_id) where whatsapp_id is not null;
create index comunicado_destinatarios_telefone on public.comunicado_destinatarios (telefone, enviado_em desc);

create table public.comunicado_respostas (
  id bigint generated always as identity primary key,
  comunicado_id uuid not null references public.comunicados (id) on delete cascade,
  destinatario_id bigint not null references public.comunicado_destinatarios (id) on delete cascade,
  autor text not null check (autor in ('inquilino', 'equipe')),
  corretor_id uuid references public.corretores (id),
  tipo text not null default 'texto',
  conteudo text,
  midia_caminho text,
  midia_tipo text,
  whatsapp_id text,
  lida boolean not null default false,
  criado_em timestamptz not null default now()
);
create index comunicado_respostas_destinatario on public.comunicado_respostas (destinatario_id, criado_em);

alter table public.comunicados enable row level security;
alter table public.comunicado_destinatarios enable row level security;
alter table public.comunicado_respostas enable row level security;
-- Só leitura pelo painel, e só o gestor (o administrativo não tem acesso).
-- Toda gravação passa pelas funções abaixo ou pela função "comunicados".
create policy "Só o gestor vê comunicados" on public.comunicados for select to authenticated using ((select interno.sou_gestor_pleno()));
create policy "Só o gestor vê destinatários do comunicado" on public.comunicado_destinatarios for select to authenticated using ((select interno.sou_gestor_pleno()));
create policy "Só o gestor vê respostas do comunicado" on public.comunicado_respostas for select to authenticated using ((select interno.sou_gestor_pleno()));
revoke all on public.comunicados, public.comunicado_destinatarios, public.comunicado_respostas from anon;
revoke insert, update, delete on public.comunicados, public.comunicado_destinatarios, public.comunicado_respostas from authenticated;

-- Anexos (imagem JPG/PNG até 5 MB ou PDF até 10 MB): bucket privado, só o gestor.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comunicados', 'comunicados', false, 10485760, array['image/jpeg', 'image/png', 'application/pdf'])
on conflict (id) do nothing;
create policy "Gestor lê anexos de comunicado" on storage.objects for select to authenticated
  using (bucket_id = 'comunicados' and (select interno.sou_gestor_pleno()));
create policy "Gestor sobe anexos de comunicado" on storage.objects for insert to authenticated
  with check (bucket_id = 'comunicados' and (select interno.sou_gestor_pleno()));
create policy "Gestor apaga anexos de comunicado" on storage.objects for delete to authenticated
  using (bucket_id = 'comunicados' and (select interno.sou_gestor_pleno()));

-- Inquilinos com contrato ATIVO, uma linha por pessoa (e um telefone só uma
-- vez). Quem tem dois contratos ativos recebe uma mensagem, com os dois endereços.
create function public.inquilinos_para_comunicado()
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
           string_agg(distinct pt.endereco, ' e ') as endereco,
           (select w from unnest(p.telefones) with ordinality u(t, o), interno.whatsapp_do_cadastro(u.t) w
             where w is not null order by u.o limit 1) as whatsapp
    from partes pt join public.pessoas p on p.id = pt.pessoa_id
    group by p.id
  ), numerados as (
    select *, row_number() over (partition by whatsapp order by nome) as ordem from pessoas
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'pessoa_id', n.id, 'nome', n.nome, 'nome_mensagem', n.nome_mensagem, 'endereco', n.endereco,
      'contratos', n.contratos, 'numeros', n.numeros,
      'telefone', case when n.whatsapp is not null and n.ordem = 1 then n.whatsapp end,
      'telefone_cadastro', n.telefones[1],
      'motivo', case
        when n.whatsapp is null and coalesce(array_length(n.telefones, 1), 0) = 0 then 'sem telefone no cadastro'
        when n.whatsapp is null then 'só telefone fixo ou número inválido'
        when n.ordem > 1 then 'mesmo telefone de outro inquilino'
      end,
      'saiu_da_divulgacao', n.whatsapp is not null and exists (
        select 1 from public.descadastros d where d.telefone = any(interno.variantes_whatsapp(n.whatsapp)))
    ) order by n.nome), '[]'::jsonb)
  into v
  from numerados n;
  return v;
end;
$$;

-- Novo comunicado ou edição de um rascunho/recusado. Mudar o texto ou o anexo
-- de um recusado volta para rascunho (precisa de nova aprovação).
create function public.salvar_comunicado(p_id uuid, p_titulo text, p_texto text,
  p_anexo_caminho text default null, p_anexo_tipo text default null, p_anexo_nome text default null)
returns public.comunicados
language plpgsql security definer set search_path = ''
as $$
declare
  v public.comunicados;
  v_texto text := trim(coalesce(p_texto, ''));
begin
  if not interno.sou_gestor_pleno() then
    raise exception 'Só o gestor usa os comunicados';
  end if;
  if length(trim(coalesce(p_titulo, ''))) < 3 then raise exception 'Dê um título para o comunicado'; end if;
  if length(v_texto) < 20 or length(v_texto) > 900 then raise exception 'O texto precisa ter entre 20 e 900 caracteres'; end if;
  if v_texto ~ '\{(?!nome_inquilino\}|endereco_imovel\})[^}]*\}' then
    raise exception 'Use só {nome_inquilino} e {endereco_imovel} como campos variáveis';
  end if;
  if v_texto ~ '^\{(nome_inquilino|endereco_imovel)\}' or v_texto ~ '\{(nome_inquilino|endereco_imovel)\}[.!?]?$' then
    raise exception 'A Meta não aceita mensagem que começa ou termina com um campo variável. Escreva algo antes e depois dele';
  end if;
  if p_anexo_caminho is not null and p_anexo_tipo not in ('image', 'document') then raise exception 'Anexo inválido'; end if;

  if p_id is null then
    insert into public.comunicados (titulo, texto, anexo_caminho, anexo_tipo, anexo_nome, criado_por)
    values (trim(p_titulo), v_texto, p_anexo_caminho, p_anexo_tipo, left(p_anexo_nome, 120), interno.meu_corretor_id())
    returning * into v;
  else
    select * into v from public.comunicados where id = p_id for update;
    if not found then raise exception 'Comunicado não encontrado'; end if;
    if v.situacao not in ('rascunho', 'recusado') then
      raise exception 'Este comunicado já foi para a Meta. Para mudar o texto, crie outro';
    end if;
    update public.comunicados set titulo = trim(p_titulo), texto = v_texto,
      anexo_caminho = p_anexo_caminho, anexo_tipo = p_anexo_tipo, anexo_nome = left(p_anexo_nome, 120),
      anexo_midia_id = case when p_anexo_caminho is distinct from v.anexo_caminho then null else anexo_midia_id end,
      situacao = 'rascunho', motivo = null, modelo = null, atualizado_em = now()
    where id = p_id returning * into v;
  end if;
  return v;
end;
$$;

-- Envio geral: grava a lista conferida pelo gestor e põe na fila. Só sai com o
-- modelo aprovado pela Meta. A lista é montada de novo aqui, a partir dos
-- contratos ativos, para ninguém de fora entrar.
create function public.iniciar_comunicado(p_id uuid, p_pessoas uuid[])
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v public.comunicados;
  v_qtd integer;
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
         i ->> 'nome', i ->> 'nome_mensagem', i ->> 'endereco', i ->> 'telefone'
  from jsonb_array_elements(public.inquilinos_para_comunicado()) i
  where (i ->> 'pessoa_id')::uuid = any(p_pessoas) and i ->> 'telefone' is not null;
  get diagnostics v_qtd = row_count;
  if v_qtd = 0 then raise exception 'Nenhum dos inquilinos marcados tem WhatsApp válido'; end if;

  update public.comunicados set situacao = 'enviando', enviado_por = interno.meu_corretor_id(),
    iniciado_em = now(), motivo = null, atualizado_em = now()
  where id = p_id;
  return jsonb_build_object('na_fila', v_qtd);
end;
$$;

-- Pausar, retomar, cancelar, reenviar para quem falhou ou excluir um rascunho.
create function public.mudar_comunicado(p_id uuid, p_acao text)
returns public.comunicados
language plpgsql security definer set search_path = ''
as $$
declare
  v public.comunicados;
  v_qtd integer;
begin
  if not interno.sou_gestor_pleno() then
    raise exception 'Só o gestor usa os comunicados';
  end if;
  select * into v from public.comunicados where id = p_id for update;
  if not found then raise exception 'Comunicado não encontrado'; end if;
  if p_acao = 'pausar' then
    if v.situacao <> 'enviando' then raise exception 'Só dá para pausar um comunicado que está enviando'; end if;
    update public.comunicados set situacao = 'pausado', motivo = 'Pausado pelo gestor', atualizado_em = now() where id = p_id returning * into v;
  elsif p_acao = 'retomar' then
    if v.situacao <> 'pausado' then raise exception 'Este comunicado não está pausado'; end if;
    update public.comunicados set situacao = 'enviando', motivo = null, atualizado_em = now() where id = p_id returning * into v;
  elsif p_acao = 'reenviar_falhas' then
    if v.situacao not in ('concluido', 'pausado', 'enviando') then raise exception 'Este comunicado ainda não foi enviado'; end if;
    update public.comunicado_destinatarios set status = 'na_fila', erro = null, whatsapp_id = null, atualizado_em = now()
    where comunicado_id = p_id and status = 'falhou';
    get diagnostics v_qtd = row_count;
    if v_qtd = 0 then raise exception 'Nenhum envio falhou neste comunicado'; end if;
    update public.comunicados set situacao = 'enviando', motivo = null, concluido_em = null, atualizado_em = now() where id = p_id returning * into v;
  elsif p_acao = 'cancelar' then
    if v.situacao in ('concluido', 'cancelado') then raise exception 'Este comunicado já terminou'; end if;
    update public.comunicado_destinatarios set status = 'ignorado', atualizado_em = now() where comunicado_id = p_id and status = 'na_fila';
    update public.comunicados set situacao = 'cancelado', concluido_em = now(), atualizado_em = now() where id = p_id returning * into v;
  elsif p_acao = 'excluir' then
    if v.situacao not in ('rascunho', 'recusado', 'em_aprovacao', 'aprovado') or exists (select 1 from public.comunicado_destinatarios where comunicado_id = p_id) then
      raise exception 'Só dá para excluir um comunicado que ainda não foi enviado';
    end if;
    delete from public.comunicados where id = p_id;
  else
    raise exception 'Ação inválida';
  end if;
  return v;
end;
$$;

-- Usado pelo webhook do WhatsApp: a mensagem é resposta a um comunicado?
-- Sim quando cita a mensagem do comunicado, ou quando chega até 7 dias depois
-- dele e a pessoa não está num atendimento de lead em andamento.
create function public.resposta_de_comunicado(p_telefones text[], p_cita text default null)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_id bigint;
  v_enviado timestamptz;
begin
  if p_cita is not null then
    select id into v_id from public.comunicado_destinatarios where whatsapp_id = p_cita limit 1;
    if v_id is not null then return v_id; end if;
  end if;
  select id, enviado_em into v_id, v_enviado
  from public.comunicado_destinatarios
  where telefone = any(p_telefones) and status in ('enviado', 'entregue', 'lido', 'respondeu')
    and enviado_em > now() - interval '7 days'
  order by enviado_em desc limit 1;
  if v_id is null then return null; end if;
  if exists (
    select 1 from public.leads l
    where l.whatsapp = any(p_telefones) and l.excluido_em is null
      and l.status <> 'encerrado' and l.etapa not in ('fechado', 'perdido')
      and l.ultima_mensagem_em > v_enviado
  ) then
    return null;
  end if;
  return v_id;
end;
$$;
revoke execute on function public.resposta_de_comunicado(text[], text) from public, anon, authenticated;

-- O gestor marca as respostas como lidas ao abrir.
create function public.marcar_respostas_lidas(p_destinatario bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not interno.sou_gestor_pleno() then
    raise exception 'Só o gestor usa os comunicados';
  end if;
  update public.comunicado_respostas set lida = true where destinatario_id = p_destinatario and not lida;
end;
$$;

revoke execute on function public.inquilinos_para_comunicado(), public.salvar_comunicado(uuid, text, text, text, text, text),
  public.iniciar_comunicado(uuid, uuid[]), public.mudar_comunicado(uuid, text), public.marcar_respostas_lidas(bigint) from public, anon;
grant execute on function public.inquilinos_para_comunicado(), public.salvar_comunicado(uuid, text, text, text, text, text),
  public.iniciar_comunicado(uuid, uuid[]), public.mudar_comunicado(uuid, text), public.marcar_respostas_lidas(bigint) to authenticated;
revoke execute on function interno.whatsapp_do_cadastro(text) from public, anon, authenticated;

-- Envio aos poucos: a cada minuto o banco chama a função "comunicados".
create function interno.processar_comunicados() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.comunicados where situacao = 'enviando') then
    return;
  end if;
  perform net.http_post(
    url := 'https://nlbonjxmzmwsyuirxnzu.supabase.co/functions/v1/comunicados',
    body := jsonb_build_object('acao', 'enviar_lote'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-avisos-chave', (select decrypted_secret from vault.decrypted_secrets where name = 'avisos_chave')
    ),
    timeout_milliseconds := 55000
  );
end;
$$;

select cron.schedule('enviar-comunicados', '* * * * *', 'select interno.processar_comunicados()');
