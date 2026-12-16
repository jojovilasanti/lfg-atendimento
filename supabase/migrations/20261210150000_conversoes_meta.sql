-- Conversões do WhatsApp para a Meta: quando um cliente que veio de anúncio é
-- passado pela Thais a um corretor, a Meta recebe "QualifiedLead" com o código
-- do clique no anúncio (ctwa_clid). Não vão nome, telefone nem conversa.
-- Nasce desligado: configuracoes.conversoes_meta.ativo = false.

-- Último clique em anúncio de cada número (quem grava é a função whatsapp).
create table public.anuncio_cliques (
  whatsapp text primary key,
  ctwa_clid text not null,
  anuncio_id text,
  clicado_em timestamptz not null default now()
);

-- Fila do que vai para a Meta. Cada clique manda cada evento uma vez só.
create table public.conversoes_meta (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads (id) on delete cascade,
  ctwa_clid text not null,
  evento text not null,
  ocorrido_em timestamptz not null,
  situacao text not null default 'pendente' check (situacao in ('pendente', 'enviando', 'enviada', 'falhou')),
  tentativas smallint not null default 0,
  erro text,
  enviado_em timestamptz,
  criado_em timestamptz not null default now(),
  unique (ctwa_clid, evento)
);
create index conversoes_meta_lead on public.conversoes_meta (lead_id);
create index conversoes_meta_pendentes on public.conversoes_meta (criado_em) where situacao = 'pendente';

-- Só o servidor lê e grava (sem política nenhuma para o painel).
alter table public.anuncio_cliques enable row level security;
alter table public.conversoes_meta enable row level security;
revoke all on public.anuncio_cliques, public.conversoes_meta from public, anon, authenticated;
grant select, insert, update, delete on public.anuncio_cliques, public.conversoes_meta to service_role;

insert into public.configuracoes (chave, valor, descricao)
values ('conversoes_meta', '{"ativo": false, "dataset_id": null, "codigo_de_teste": null}'::jsonb,
  'Avisa a Meta quando um lead de anúncio vira lead qualificado (função conversoes).')
on conflict (chave) do nothing;

-- Lead qualificado: a Thais passou o cliente ao corretor depois do clique, ele
-- mandou pelo menos 2 mensagens e não é empresa, reclamação nem assunto
-- administrativo. Proprietário que quer anunciar o imóvel conta.
create function interno.coletar_conversoes()
returns integer language plpgsql security definer set search_path to '' as $$
declare
  v_novas integer;
begin
  insert into public.conversoes_meta (lead_id, ctwa_clid, evento, ocorrido_em)
  select l.id, c.ctwa_clid, 'QualifiedLead', p.passou_em
  from public.anuncio_cliques c
  -- O mesmo número pode estar com ou sem o 9 na frente: confere o DDD e os 8 finais.
  join public.leads l on left(l.whatsapp, 4) = left(c.whatsapp, 4) and right(l.whatsapp, 8) = right(c.whatsapp, 8)
  cross join lateral (
    select min(m.criado_em) as passou_em
    from public.mensagens m
    where m.lead_id = l.id and m.autor = 'sistema' and m.criado_em >= c.clicado_em
      and m.conteudo ~ '^IA passou o atendimento \((?!administrativo|reclamacao|nao_verificado)'
  ) p
  where c.clicado_em > now() - interval '30 days'
    and p.passou_em > now() - interval '6 days'  -- a Meta só aceita eventos de até 7 dias
    and l.excluido_em is null
    and not coalesce(interno.eh_nao_cliente(l.categoria), false)
    and (select count(*) from public.mensagens m where m.lead_id = l.id and m.autor = 'cliente' and m.criado_em >= c.clicado_em) >= 2
  on conflict (ctwa_clid, evento) do nothing;
  get diagnostics v_novas = row_count;
  return v_novas;
end;
$$;

-- A cada 10 minutos: com a opção desligada, só apaga os cliques antigos.
create function interno.processar_conversoes()
returns void language plpgsql security definer set search_path to '' as $$
begin
  delete from public.anuncio_cliques where clicado_em < now() - interval '90 days';
  if coalesce((select c.valor ->> 'ativo' from public.configuracoes c where c.chave = 'conversoes_meta'), 'false') <> 'true' then
    return;
  end if;
  perform interno.coletar_conversoes();
  if not exists (select 1 from public.conversoes_meta where situacao = 'pendente') then
    return;
  end if;
  perform net.http_post(
    url := 'https://nlbonjxmzmwsyuirxnzu.supabase.co/functions/v1/conversoes',
    body := '{"acao": "enviar"}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-avisos-chave', (select decrypted_secret from vault.decrypted_secrets where name = 'avisos_chave')
    ),
    timeout_milliseconds := 30000
  );
end;
$$;
revoke all on function interno.coletar_conversoes(), interno.processar_conversoes() from public, anon, authenticated;

select cron.schedule('enviar-conversoes', '*/10 * * * *', 'select interno.processar_conversoes()');
