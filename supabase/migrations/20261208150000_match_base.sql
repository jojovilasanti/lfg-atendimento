-- Match LFG, etapa 1 (docs/match/ESPECIFICACAO.md): tabelas próprias do match,
-- regras de acesso, parâmetros em configuracoes (desligado) e limpeza diária.
--
-- O match lê imoveis e grava em leads, sem colunas novas nelas. O que é dele fica
-- nas tabelas match_. O visitante (sem login) nunca lê essas tabelas: tudo passa
-- pela função do servidor, com a chave de serviço e o token da sessão.
-- Equipe: o gestor vê tudo; o corretor vê o match dos leads que pode ver. O
-- administrativo não vê, porque não vê leads (decisão de 08/12/2026).

-- Etiquetas de cada imóvel para o swipe e a nota. Fica fora de imoveis porque a
-- sincronização com o Univen sobrescreve aquela tabela. Gravação pela função da
-- etapa 2 (captador do imóvel ou gestor), como salvar_imovel.
create table if not exists public.match_imovel_perfil (
  codigo text primary key references public.imoveis(codigo) on delete cascade,
  etiquetas text[] not null default '{}' check (cardinality(etiquetas) <= 30),
  aceita_permuta boolean not null default false,
  tipos_permuta text[] not null default '{}' check (tipos_permuta <@ array['imovel', 'carro', 'terreno']::text[]),
  ativo_no_match boolean not null default true,
  revisado_por uuid references public.corretores(id) on delete set null,
  atualizado_em timestamptz not null default now()
);
comment on table public.match_imovel_perfil is 'Match LFG: etiquetas do imóvel (geradas das características e revisadas pelo captador) e se aceita permuta.';

-- Uma visita ao match, do começo da prova ao pedido de visita. Renda e entrada só
-- em faixas (LGPD). O navegador guarda o token; aqui fica só o hash.
create table if not exists public.match_sessoes (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null check (token_hash ~ '^[0-9a-f]{64}$'),
  perfil text check (perfil in ('primeiro', 'familia', 'troca', 'investir')),
  respostas jsonb not null default '{}',
  capacidade numeric check (capacidade >= 0),
  parcela_max numeric check (parcela_max >= 0),
  pesos jsonb,
  preferencias jsonb,
  origem text check (length(origem) <= 60),
  lead_id uuid references public.leads(id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  expira_em timestamptz not null default now() + interval '30 days'
);
comment on table public.match_sessoes is 'Match LFG: respostas da prova (em faixas), capacidade de compra e gosto do swipe. Sem lead, apagada depois de expira_em.';
create unique index if not exists match_sessoes_token on public.match_sessoes (token_hash);
create index if not exists match_sessoes_lead on public.match_sessoes (lead_id) where lead_id is not null;
create index if not exists match_sessoes_expiradas on public.match_sessoes (expira_em) where lead_id is null;

drop trigger if exists match_sessoes_atualizado_em on public.match_sessoes;
create trigger match_sessoes_atualizado_em
  before update on public.match_sessoes
  for each row execute function interno.tocar_atualizado_em();

-- Gestos do swipe: um por imóvel em cada sessão.
create table if not exists public.match_swipes (
  id bigint generated always as identity primary key,
  sessao_id uuid not null references public.match_sessoes(id) on delete cascade,
  imovel_codigo text not null references public.imoveis(codigo) on delete cascade,
  acao text not null check (acao in ('passar', 'curtir', 'amei')),
  ordem smallint not null check (ordem between 1 and 30),
  criado_em timestamptz not null default now(),
  unique (sessao_id, imovel_codigo)
);
comment on table public.match_swipes is 'Match LFG: curtir (+1), amei (+2) e passar (-1) de cada cartão do swipe.';

-- Imóveis recomendados a cada sessão, com a nota de cada bloco e os motivos.
create table if not exists public.match_resultados (
  id bigint generated always as identity primary key,
  sessao_id uuid not null references public.match_sessoes(id) on delete cascade,
  imovel_codigo text not null references public.imoveis(codigo) on delete cascade,
  nota smallint not null check (nota between 0 and 100),
  notas_bloco jsonb not null,
  motivos jsonb not null,
  custo_mensal numeric check (custo_mensal >= 0),
  dinheiro_na_mao numeric check (dinheiro_na_mao >= 0),
  posicao smallint not null check (posicao between 1 and 20),
  grupo text not null check (grupo in ('match', 'quase')),
  clicou boolean not null default false,
  criado_em timestamptz not null default now(),
  unique (sessao_id, imovel_codigo)
);
comment on table public.match_resultados is 'Match LFG: resultado de cada sessão (matches e "quase dentro do orçamento").';

-- Funil do painel do gestor (entrada, prova, resultado, visita...).
create table if not exists public.match_eventos (
  id bigint generated always as identity primary key,
  sessao_id uuid references public.match_sessoes(id) on delete cascade,
  nome text not null check (nome ~ '^[a-z_]{3,40}$'),
  dados jsonb,
  criado_em timestamptz not null default now()
);
comment on table public.match_eventos is 'Match LFG: eventos do funil (entrada_vista, prova_iniciada, visita_pedida...).';
create index if not exists match_eventos_sessao on public.match_eventos (sessao_id);
create index if not exists match_eventos_nome on public.match_eventos (nome, criado_em);

-- Regras de acesso (RLS) ------------------------------------------------------
-- Ninguém sem login lê ou grava. A equipe só lê; quem grava é a função do
-- servidor (chave de serviço) e, nas etiquetas, a função da etapa 2.

alter table public.match_imovel_perfil enable row level security;
alter table public.match_sessoes enable row level security;
alter table public.match_swipes enable row level security;
alter table public.match_resultados enable row level security;
alter table public.match_eventos enable row level security;

revoke all on public.match_imovel_perfil, public.match_sessoes, public.match_swipes, public.match_resultados, public.match_eventos from anon, authenticated;
grant select on public.match_imovel_perfil, public.match_sessoes, public.match_swipes, public.match_resultados, public.match_eventos to authenticated;

drop policy if exists "Equipe vê as etiquetas do match" on public.match_imovel_perfil;
create policy "Equipe vê as etiquetas do match" on public.match_imovel_perfil for select to authenticated
  using ((select interno.meu_corretor_id()) is not null);

-- posso_ver_lead: o gestor, o corretor do lead ou quem tem a oferta aberta.
drop policy if exists "Gestor e corretor do lead veem a sessão" on public.match_sessoes;
create policy "Gestor e corretor do lead veem a sessão" on public.match_sessoes for select to authenticated
  using ((select interno.sou_gestor_pleno()) or (lead_id is not null and interno.posso_ver_lead(lead_id)));

drop policy if exists "Gestor e corretor do lead veem o swipe" on public.match_swipes;
create policy "Gestor e corretor do lead veem o swipe" on public.match_swipes for select to authenticated
  using ((select interno.sou_gestor_pleno()) or exists (
    select 1 from public.match_sessoes s
    where s.id = sessao_id and s.lead_id is not null and interno.posso_ver_lead(s.lead_id)
  ));

drop policy if exists "Gestor e corretor do lead veem o resultado" on public.match_resultados;
create policy "Gestor e corretor do lead veem o resultado" on public.match_resultados for select to authenticated
  using ((select interno.sou_gestor_pleno()) or exists (
    select 1 from public.match_sessoes s
    where s.id = sessao_id and s.lead_id is not null and interno.posso_ver_lead(s.lead_id)
  ));

drop policy if exists "Gestor vê os eventos do match" on public.match_eventos;
create policy "Gestor vê os eventos do match" on public.match_eventos for select to authenticated
  using ((select interno.sou_gestor_pleno()));

-- Parâmetros ------------------------------------------------------------------
-- Desligado até o piloto (etapa 9). Valores nulos são os que o gestor ainda vai
-- definir; sem eles o motor não calcula. As regras atuais de configuracoes já
-- deixam só o gestor ler e alterar esta chave.
insert into public.configuracoes (chave, valor, descricao)
values (
  'match',
  jsonb_build_object(
    'ativo', false,
    'texto_menu', 'Encontre seu imóvel ideal',
    'taxa_juros_anual', null,
    'sistema', 'SAC',
    'prazo_meses', 360,
    'financiado_max', null,
    'comprometimento_renda', 0.30,
    'itbi_aliquota', null,
    'cartorio_estimativa', null,
    'minutos_por_km', null,
    'pesos', jsonb_build_object('bolso', 30, 'localizacao', 20, 'formato', 20, 'tamanho', 15, 'gosto', 15)
  ),
  'Match LFG: liga e desliga, texto do menu e parâmetros da simulação (só o gestor).'
)
on conflict (chave) do nothing;

-- Limpeza diária --------------------------------------------------------------
-- Sessão que não virou lead sai depois de expira_em (30 dias), com swipes,
-- resultados e eventos (cascata). Sessão com lead fica com o lead.
create or replace function interno.limpar_sessoes_do_match() returns integer
language sql security definer set search_path = ''
as $$
  with apagadas as (
    delete from public.match_sessoes
    where lead_id is null and expira_em < now()
    returning 1
  )
  select count(*)::integer from apagadas;
$$;
revoke all on function interno.limpar_sessoes_do_match() from public, anon, authenticated;

-- 03:37 em Campo Grande (o cron do banco usa UTC).
select cron.schedule('limpar-match', '37 7 * * *', 'select interno.limpar_sessoes_do_match()');
