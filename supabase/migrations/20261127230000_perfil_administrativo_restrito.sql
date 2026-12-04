-- Perfil administrativo mais restrito (pedido do gestor, 27/11/2026).
-- O administrativo deixa de ver e de mexer em:
--   * Bolsão, Não clientes e Plantão (fila e regras do rodízio);
--   * Configurações gerais (empresa, horário, marca d'água, chave da API);
--   * Regras do plantão (rodízio, horários e follow-up) e a Thais (campanhas);
--   * Integrações e Equipe e acessos.
-- Continua com Minha conta e Agenda de visitas, a Locação, os Imóveis,
-- os Empreendimentos e a Agenda.
-- No painel, a mesma lista fica em App.jsx (FORA_DO_ADMINISTRATIVO) e nas abas
-- de Configuracoes.jsx; senha e e-mail da equipe ficam na função "painel".
--
-- Também guarda os atalhos que cada pessoa escolhe para o próprio Início.

create or replace function interno.sou_administrativo()
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $$
  select exists (
    select 1 from public.corretores
    where usuario_id = (select auth.uid()) and ativo and papel = 'administrativo'
  );
$$;
revoke all on function interno.sou_administrativo() from public, anon;
grant execute on function interno.sou_administrativo() to authenticated;

-- Funções que liberavam a gestão inteira passam a liberar só o gestor.
do $$
declare
  v_nome text;
  v_def text;
begin
  foreach v_nome in array array[
    'salvar_empresa', 'situacao_chave_api', 'gerar_chave_api', 'desligar_chave_api',
    'salvar_regras_rodizio', 'salvar_campanha_ia', 'nao_clientes',
    'emails_da_equipe', 'gestor_atualizar_pessoa', 'gestor_definir_foto', 'definir_slug_corretor'
  ] loop
    select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = v_nome;
    if v_def is null or position('interno.sou_gestor()' in v_def) = 0 then
      raise exception 'Trecho não encontrado em %', v_nome;
    end if;
    execute replace(v_def, 'interno.sou_gestor()', 'interno.sou_gestor_pleno()');
  end loop;
end $$;

-- Bolsão, fila e regras do rodízio: o administrativo recebe vazio.
do $$
declare
  v_def text;
  v_novo text;
  v_trocas text[][] := array[
    ['leads_do_bolsao', 'and interno.meu_corretor_id() is not null', 'and interno.meu_corretor_id() is not null and not interno.sou_administrativo()'],
    ['bolsao_resumo', 'with eu as (select interno.meu_corretor_id() as id)', 'with eu as (select case when interno.sou_administrativo() then null else interno.meu_corretor_id() end as id)'],
    ['fila_do_rodizio', 'where interno.meu_corretor_id() is not null', 'where interno.meu_corretor_id() is not null and not interno.sou_administrativo()'],
    ['regras_do_rodizio', 'case when interno.meu_corretor_id() is null then null', 'case when interno.meu_corretor_id() is null or interno.sou_administrativo() then null']
  ];
begin
  for i in 1 .. array_length(v_trocas, 1) loop
    select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = v_trocas[i][1];
    v_novo := replace(v_def, v_trocas[i][2], v_trocas[i][3]);
    if v_def is null or v_novo = v_def then
      raise exception 'Trecho não encontrado em %', v_trocas[i][1];
    end if;
    execute v_novo;
  end loop;
end $$;

-- Assumir do Bolsão já recusava o administrativo; finalizar e excluir
-- (interno.tirar_do_bolsao) passam a ser só do gestor.
do $$
declare
  v_def text;
  v_novo text;
begin
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'interno' and p.proname = 'tirar_do_bolsao';
  v_novo := replace(replace(v_def, 'if not interno.sou_gestor() then', 'if not interno.sou_gestor_pleno() then'),
    'Só o gestor ou o administrativo finalizam ou excluem leads do bolsão', 'Só o gestor finaliza ou exclui leads do bolsão');
  if v_def is null or v_novo = v_def then
    raise exception 'Trecho não encontrado em interno.tirar_do_bolsao';
  end if;
  execute v_novo;
end $$;

-- Configurações: o administrativo lê e altera só as do trabalho dele.
drop policy if exists "Gestor vê as configurações; corretor só as do dia a dia" on public.configuracoes;
create policy "Gestor vê as configurações; corretor só as do dia a dia" on public.configuracoes for select to authenticated
  using (
    (select interno.sou_gestor_pleno())
    or chave = any (array['motivos_perda', 'prazo_rodizio_minutos', 'empresa'])
    or ((select interno.sou_gestor()) and chave = any (array['agenda_visitas', 'acompanhamento_minutos', 'locacao_padroes', 'irrf_tabela', 'site']))
  );
drop policy if exists "Gestor altera as configurações" on public.configuracoes;
create policy "Gestor altera as configurações" on public.configuracoes for update to authenticated
  using ((select interno.sou_gestor_pleno()) or ((select interno.sou_gestor()) and chave = any (array['agenda_visitas', 'locacao_padroes', 'irrf_tabela'])))
  with check ((select interno.sou_gestor_pleno()) or ((select interno.sou_gestor()) and chave = any (array['agenda_visitas', 'locacao_padroes', 'irrf_tabela'])));

-- Equipe e acessos: só o gestor altera o cadastro da equipe. Cada um muda o
-- próprio perfil por atualizar_meu_perfil (Minha conta).
drop policy if exists "Gestor altera a equipe" on public.corretores;
create policy "Gestor altera a equipe" on public.corretores for update to authenticated
  using ((select interno.sou_gestor_pleno()))
  with check ((select interno.sou_gestor_pleno()));

-- Atalhos do Início escolhidos pela própria pessoa (ids das telas do painel).
alter table public.corretores add column if not exists atalhos_inicio text[];

create or replace function public.salvar_meus_atalhos(p_atalhos text[])
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_eu uuid := interno.meu_corretor_id();
begin
  if v_eu is null then
    raise exception 'Sem acesso ao painel';
  end if;
  if cardinality(coalesce(p_atalhos, '{}')) > 16
     or exists (select 1 from unnest(coalesce(p_atalhos, '{}')) a where a !~ '^[a-z]{2,30}$') then
    raise exception 'Atalhos inválidos';
  end if;
  update public.corretores
  set atalhos_inicio = nullif(coalesce(p_atalhos, '{}'), '{}')
  where id = v_eu;
end;
$$;
revoke all on function public.salvar_meus_atalhos(text[]) from public, anon;
grant execute on function public.salvar_meus_atalhos(text[]) to authenticated;
