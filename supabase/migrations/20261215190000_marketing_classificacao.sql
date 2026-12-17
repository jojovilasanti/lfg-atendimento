-- Instagram, Fase 1.2 (abas da Análise): classificação dos posts pela IA e a
-- abertura da legenda, para o painel não precisar baixar as legendas inteiras.
-- A classificação é gravada pela função "marketing" (chave de serviço); o painel
-- só lê, pela política "Gestor vê mkt_posts" que já existe.

alter table public.mkt_posts
  add column if not exists classificacao jsonb,
  add column if not exists classificacao_versao smallint,
  add column if not exists classificado_em timestamptz,
  add column if not exists classificacao_erro text,
  add column if not exists abertura text
    generated always as (left(regexp_replace(btrim(legenda), '\s+', ' ', 'g'), 150)) stored;

comment on column public.mkt_posts.classificacao is
  'Classificação pela IA (_shared/instagram-classificar.ts): formato, gancho, tipo_imovel, negocio, bairro, cidade, preco, pessoa_na_capa, texto_na_capa, resumo, com_capa, versao.';
comment on column public.mkt_posts.classificacao_versao is
  'Versão da classificação. Posts com versão menor que a do código são classificados de novo.';
comment on column public.mkt_posts.classificacao_erro is
  'Por que o post ficou sem classificação (a IA recusou), quando for o caso.';
comment on column public.mkt_posts.abertura is
  'Início da legenda (150 caracteres, espaços juntados): o que aparece antes do "mais".';
