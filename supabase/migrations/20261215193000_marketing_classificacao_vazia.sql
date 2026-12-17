-- Corrige 20261215190000_marketing_classificacao: a coluna classificacao já
-- existia desde a Fase 1.1 (20261214210000_marketing_analise) como
-- "not null default '{}'", e o "add column if not exists" não a mudou.
-- O painel e a função tratam vazio (null) como "a IA ainda não classificou";
-- com '{}' o painel mostrava todos os posts como classificados.

alter table public.mkt_posts
  alter column classificacao drop not null,
  alter column classificacao drop default;

update public.mkt_posts set classificacao = null where classificacao = '{}'::jsonb;
