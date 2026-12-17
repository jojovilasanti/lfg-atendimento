-- Central do Instagram (tela "Instagram" do grupo Marketing, só o gestor).
-- Fase 0: a ligação com a Meta.
--   * mkt_config: uma linha só, com a conta do Instagram e a Página do Facebook
--     ligadas ao token (segredo INSTAGRAM_TOKEN das funções), as permissões
--     concedidas e a etapa de liberação do atendimento (desligado por padrão).
--   * mkt_log: tudo o que o sistema e a Thais fazem no Instagram, para o gestor
--     revisar.
-- Leitura só do gestor (sou_gestor_pleno). Toda gravação é feita pela função
-- "marketing", com a chave de servidor. Todas as tabelas do módulo têm o
-- prefixo mkt_.

create table if not exists public.mkt_config (
  id boolean primary key default true check (id),
  situacao text not null default 'nao_conectado' check (situacao in ('nao_conectado', 'conectado', 'incompleto', 'erro')),
  pagina_id text,
  pagina_nome text,
  instagram_id text,
  usuario text,
  nome text,
  foto_url text,
  seguidores integer,
  posts integer,
  permissoes text[] not null default '{}',
  faltando text[] not null default '{}',
  conectado_em timestamptz,
  conferido_em timestamptz,
  conferido_por uuid references public.corretores (id) on delete set null,
  ultimo_erro text,
  -- Atendimento no Instagram (Frente 3): desligado → teste → noite (22h–08h) → 24h.
  etapa_atendimento text not null default 'desligado' check (etapa_atendimento in ('desligado', 'teste', 'noite', '24h')),
  comentarios_ativos boolean not null default false,
  respostas_publicas boolean not null default false,
  ajustes jsonb not null default '{}'::jsonb
);
insert into public.mkt_config (id) values (true) on conflict (id) do nothing;
alter table public.mkt_config enable row level security;
drop policy if exists "Gestor vê a conexão do Instagram" on public.mkt_config;
create policy "Gestor vê a conexão do Instagram" on public.mkt_config for select to authenticated
  using ((select interno.sou_gestor_pleno()));

create table if not exists public.mkt_log (
  id bigint generated always as identity primary key,
  criado_em timestamptz not null default now(),
  tipo text not null,
  resumo text not null,
  detalhe jsonb not null default '{}'::jsonb,
  quem uuid references public.corretores (id) on delete set null,
  lead_id uuid references public.leads (id) on delete set null
);
create index if not exists mkt_log_recentes on public.mkt_log (criado_em desc);
create index if not exists mkt_log_tipo on public.mkt_log (tipo, criado_em desc);
alter table public.mkt_log enable row level security;
drop policy if exists "Gestor vê o log do Instagram" on public.mkt_log;
create policy "Gestor vê o log do Instagram" on public.mkt_log for select to authenticated
  using ((select interno.sou_gestor_pleno()));

-- Ninguém grava direto pelo painel: só a função (chave de servidor).
revoke insert, update, delete, truncate on public.mkt_config, public.mkt_log from anon, authenticated;
revoke all on public.mkt_config, public.mkt_log from anon;
