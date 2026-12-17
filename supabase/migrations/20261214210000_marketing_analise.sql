-- Central do Instagram, Fase 1 (Análise): os dados que a coleta guarda.
--   * mkt_posts: cada post e Reel do @lfg_imoveis, com as métricas mais
--     recentes (as da Meta valem por 2 anos; os mais antigos ficam só com
--     curtidas e comentários).
--   * mkt_metricas_post: fotos das métricas dos primeiros 30 dias de cada post,
--     para ver a curva de cada um.
--   * mkt_conta_diaria: um dia por linha, no fuso da empresa. Seguidores, seguindo
--     e posts vêm da foto do perfil (a curva começa no dia em que a coleta ligou);
--     alcance, visualizações, interações e quem seguiu ou deixou de seguir vêm da
--     Meta (até 30 dias para trás).
--   * mkt_publico: idade, cidade, país e gênero de quem segue e de quem
--     interagiu, um retrato por mês, e os horários em que os seguidores ficam
--     online.
--   * mkt_config.coleta: quando cada parte foi coletada e o último resumo.
-- Leitura só do gestor (sou_gestor_pleno). Quem grava é a função "marketing",
-- com a chave de servidor. O cron "instagram-coleta" chama a função de hora em hora.

alter table public.mkt_config add column if not exists coleta jsonb not null default '{}'::jsonb;

create table if not exists public.mkt_posts (
  id text primary key,                     -- id da mídia no Instagram
  tipo text not null,                      -- IMAGE, VIDEO ou CAROUSEL_ALBUM
  produto text,                            -- FEED ou REELS
  publicado_em timestamptz not null,
  legenda text,
  link text,
  codigo text,                             -- o código curto do link (shortcode)
  miniatura_url text,                      -- endereço temporário da Meta, renovado na coleta
  filhos smallint,                         -- fotos e vídeos de um carrossel
  no_feed boolean,                         -- Reel que também aparece na grade
  curtidas integer,
  comentarios integer,
  salvamentos integer,
  compartilhamentos integer,
  visualizacoes integer,
  imovel_referencia text,                  -- "CA00742" achado na legenda
  metricas jsonb not null default '{}'::jsonb,
  metricas_em timestamptz,
  sem_metricas text,                       -- por que a Meta não devolveu métricas
  sem_metricas_ate timestamptz,            -- só tenta de novo depois desta data
  classificacao jsonb not null default '{}'::jsonb,
  removido_em timestamptz,                 -- sumiu da conta (apagado ou arquivado)
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists mkt_posts_recentes on public.mkt_posts (publicado_em desc);
create index if not exists mkt_posts_imovel on public.mkt_posts (imovel_referencia) where imovel_referencia is not null;

create table if not exists public.mkt_metricas_post (
  id bigint generated always as identity primary key,
  post_id text not null references public.mkt_posts (id) on delete cascade,
  coletado_em timestamptz not null default now(),
  dados jsonb not null default '{}'::jsonb
);
create index if not exists mkt_metricas_post_post on public.mkt_metricas_post (post_id, coletado_em);

create table if not exists public.mkt_conta_diaria (
  dia date primary key,
  seguidores integer,
  seguindo integer,
  posts integer,
  metricas jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);

create table if not exists public.mkt_publico (
  tipo text not null check (tipo in ('seguidores', 'engajados')),
  recorte text not null check (recorte in ('idade', 'cidade', 'pais', 'genero', 'horario_online')),
  referencia date not null,                -- 1º dia do mês do retrato (horário online: o dia)
  periodo text,                            -- janela que a Meta usou (ex.: this_month)
  dados jsonb not null default '[]'::jsonb,
  coletado_em timestamptz not null default now(),
  primary key (tipo, recorte, referencia)
);

do $$
declare
  t text;
begin
  foreach t in array array['mkt_posts', 'mkt_metricas_post', 'mkt_conta_diaria', 'mkt_publico'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "Gestor vê %s" on public.%I', t, t);
    execute format('create policy "Gestor vê %s" on public.%I for select to authenticated using ((select interno.sou_gestor_pleno()))', t, t);
    execute format('revoke insert, update, delete, truncate on public.%I from anon, authenticated', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end
$$;

-- De hora em hora, a função "marketing" coleta o que estiver vencido (perfil,
-- posts novos, métricas, conta e público). Sem conta conectada, não chama.
create or replace function interno.coletar_instagram()
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $$
begin
  if not exists (
    select 1 from public.mkt_config
    where instagram_id is not null and situacao in ('conectado', 'incompleto')
  ) then
    return;
  end if;
  perform net.http_post(
    url := 'https://nlbonjxmzmwsyuirxnzu.supabase.co/functions/v1/marketing',
    body := '{"acao": "coletar_automatico"}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-avisos-chave', (select decrypted_secret from vault.decrypted_secrets where name = 'avisos_chave')
    ),
    timeout_milliseconds := 150000
  );
end;
$$;
revoke all on function interno.coletar_instagram() from public, anon, authenticated;

select cron.schedule('instagram-coleta', '23 * * * *', 'select interno.coletar_instagram()');
