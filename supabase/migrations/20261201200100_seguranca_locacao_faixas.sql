-- Segurança da Locação (auditoria de 01/12/2026, falhas 4c, 4d e 5).
-- * IRRF, parâmetros da Locação e dados do Bradesco ("irrf_tabela",
--   "locacao_padroes", "cobranca_bradesco") não podem mais ser alterados direto
--   na tabela configuracoes: só pelas funções que validam. Toda alteração
--   dessas três chaves passa a ficar na auditoria da Locação.
-- * Faixas do contrato conferidas ao salvar (multa, juros, taxas, comissão,
--   índice fixo, dias de carência). Confere só o campo que mudou: um contrato
--   antigo fora da faixa (hoje, o 27316 com juros de 2% ao dia) não trava
--   reajuste nem cobrança, só a edição daquele campo.
-- * Reajuste informado à mão: de -50% a 100%.
-- * Valores da cobrança nunca negativos.
-- * Importações do Unilocweb: só o gestor (antes, gestor e administrativo).
--   As funções originais vão para o schema interno (a de produção difere do
--   arquivo de 27/11) e as públicas passam a conferir o gestor antes.

-- 1. Configurações sensíveis só por função.
drop policy if exists "Gestor altera as configurações" on public.configuracoes;
create policy "Gestor altera as configurações" on public.configuracoes for update to authenticated
  using (((select interno.sou_gestor_pleno()) and chave <> all (array['irrf_tabela', 'locacao_padroes', 'cobranca_bradesco']))
         or ((select interno.sou_gestor()) and chave = 'agenda_visitas'))
  with check (((select interno.sou_gestor_pleno()) and chave <> all (array['irrf_tabela', 'locacao_padroes', 'cobranca_bradesco']))
              or ((select interno.sou_gestor()) and chave = 'agenda_visitas'));

drop trigger if exists configuracoes_locacao_auditoria on public.configuracoes;
create trigger configuracoes_locacao_auditoria after update on public.configuracoes
  for each row when (new.chave in ('locacao_padroes', 'irrf_tabela', 'cobranca_bradesco')) execute function interno.auditar_locacao();

-- 2. Faixas do contrato, com mensagem clara para a tela.
create or replace function interno.conferir_faixas_contrato()
 returns trigger language plpgsql set search_path to '' as $$
begin
  -- Confere só o que mudou (no insert, tudo): um contrato antigo fora da
  -- faixa não trava reajuste ou cobrança em lote, só a edição do campo.
  if new.multa_percentual is distinct from old.multa_percentual
     and (new.multa_percentual < 0 or new.multa_percentual > 20) then
    raise exception 'Multa do contrato fora da faixa (de 0%% a 20%%)';
  end if;
  if (new.juros_percentual is distinct from old.juros_percentual or new.juros_periodo is distinct from old.juros_periodo)
     and (new.juros_percentual < 0
          or (new.juros_periodo = 'dia' and new.juros_percentual > 1)
          or (new.juros_periodo = 'mes' and new.juros_percentual > 10)) then
    raise exception 'Juros do contrato fora da faixa (até 1%% ao dia ou 10%% ao mês)';
  end if;
  if (new.taxa_administracao is distinct from old.taxa_administracao or new.taxa_base is distinct from old.taxa_base)
     and new.taxa_administracao is not null and new.taxa_base <> 'valor_fixo' and new.taxa_administracao > 100 then
    raise exception 'Taxa de administração fora da faixa (de 0%% a 100%%)';
  end if;
  if (new.taxa_administracao is distinct from old.taxa_administracao or new.taxa_base is distinct from old.taxa_base)
     and new.taxa_administracao is not null and new.taxa_base = 'valor_fixo'
     and new.taxa_administracao > coalesce(new.valor_atual, new.valor_inicial, 0) then
    raise exception 'Taxa de administração fixa maior que o aluguel: confira';
  end if;
  if new.taxa_intermediacao is distinct from old.taxa_intermediacao and new.taxa_intermediacao > 100 then
    raise exception 'Taxa de intermediação fora da faixa (de 0%% a 100%%)';
  end if;
  if new.comissao_supervisor is distinct from old.comissao_supervisor
     and (new.comissao_supervisor < 0 or new.comissao_supervisor > 100) then
    raise exception 'Comissão do supervisor fora da faixa (de 0%% a 100%%)';
  end if;
  if new.indice_fixo is distinct from old.indice_fixo and (new.indice_fixo < -50 or new.indice_fixo > 100) then
    raise exception 'Índice fixo de reajuste fora da faixa (de -50%% a 100%%)';
  end if;
  if (new.multa_a_partir_dia is distinct from old.multa_a_partir_dia or new.juros_a_partir_dia is distinct from old.juros_a_partir_dia)
     and (new.multa_a_partir_dia not between 0 and 90 or new.juros_a_partir_dia not between 0 and 90) then
    raise exception 'Dias de carência de multa e juros fora da faixa (de 0 a 90)';
  end if;
  return new;
end;
$$;
drop trigger if exists contratos_faixas on public.contratos;
create trigger contratos_faixas before insert or update on public.contratos
  for each row execute function interno.conferir_faixas_contrato();

-- 3. Cobrança nunca com valor negativo (a tabela só é escrita pelas funções).
alter table public.cobrancas drop constraint if exists cobrancas_valores_validos;
alter table public.cobrancas add constraint cobrancas_valores_validos check (
  total >= 0 and coalesce(valor_pago, 1) > 0 and coalesce(multa, 0) >= 0
  and coalesce(juros, 0) >= 0 and coalesce(desconto_concedido, 0) >= 0);

-- 4. Reajuste informado à mão com faixa (aplicar_reajustes usa esta prévia).
create or replace function public.reajustes_previa(
  p_mes date, p_forma text default 'automatico', p_percentual numeric default null,
  p_usar_anterior boolean default false, p_contratos uuid[] default null)
returns table (
  contrato_id uuid, numero bigint, locadores text, locatarios text, data_reajuste date,
  indice text, mes_indice date, percentual numeric, valor_atual numeric, valor_novo numeric, situacao text)
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  c record;
  v_fim_mes date := (date_trunc('month', p_mes) + interval '1 month - 1 day')::date;
  v_pct numeric;
  v_mes date;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if p_forma not in ('automatico', 'percentual') then raise exception 'Forma de cálculo inválida'; end if;
  if p_forma = 'percentual' and p_percentual is null then raise exception 'Informe o percentual'; end if;
  if p_forma = 'percentual' and (p_percentual < -50 or p_percentual > 100) then raise exception 'Percentual de reajuste fora da faixa (de -50%% a 100%%): confira'; end if;

  for c in
    select k.* from public.contratos k
    where k.situacao = 'ativo' and k.proximo_reajuste is not null
      and (case when p_contratos is null then k.proximo_reajuste <= v_fim_mes else k.id = any (p_contratos) end)
    order by k.proximo_reajuste, k.numero
  loop
    contrato_id := c.id;
    numero := c.numero;
    data_reajuste := c.proximo_reajuste;
    valor_atual := c.valor_atual;
    select string_agg(p.nome, ', ' order by cp.ordem) into locadores
      from public.contrato_partes cp join public.pessoas p on p.id = cp.pessoa_id where cp.contrato_id = c.id and cp.papel = 'locador';
    select string_agg(p.nome, ', ' order by cp.ordem) into locatarios
      from public.contrato_partes cp join public.pessoas p on p.id = cp.pessoa_id where cp.contrato_id = c.id and cp.papel = 'locatario';

    v_pct := null;
    v_mes := null;
    if p_forma = 'percentual' then
      indice := 'Informado';
      v_pct := p_percentual;
    elsif c.indice = 'FIXO' then
      indice := 'Fixo';
      v_pct := c.indice_fixo;
    else
      indice := c.indice;
      v_mes := date_trunc('month', c.proximo_reajuste)::date;
      v_pct := interno.indice_acumulado(c.indice, v_mes);
      if v_pct is null and p_usar_anterior then
        v_mes := (v_mes - interval '1 month')::date;
        v_pct := interno.indice_acumulado(c.indice, v_mes);
      end if;
    end if;
    mes_indice := v_mes;
    percentual := v_pct;
    if v_pct is null then
      situacao := 'sem_indice';
      valor_novo := null;
    elsif v_pct <= 0 then
      situacao := 'negativo';
      valor_novo := c.valor_atual;
    else
      situacao := 'apto';
      valor_novo := round(c.valor_atual * (1 + v_pct / 100), 2);
    end if;
    return next;
  end loop;
end;
$$;

-- 5. Importações do Unilocweb: só o gestor. A original vai para o interno,
--    sem acesso de fora, e a pública confere o gestor antes de chamá-la.
alter function public.importar_unilocweb(jsonb, boolean) set schema interno;
revoke all on function interno.importar_unilocweb(jsonb, boolean) from public, anon, authenticated;
create function public.importar_unilocweb(p_contratos jsonb, p_gravar boolean default false)
 returns jsonb language plpgsql security definer set search_path to '' as $$
begin
  if not interno.sou_gestor_pleno() then
    raise exception 'Só o gestor importa dados do Unilocweb';
  end if;
  return interno.importar_unilocweb(p_contratos, p_gravar);
end;
$$;
revoke all on function public.importar_unilocweb(jsonb, boolean) from public, anon;
grant execute on function public.importar_unilocweb(jsonb, boolean) to authenticated;

alter function public.importar_lancamentos_unilocweb(jsonb, boolean) set schema interno;
revoke all on function interno.importar_lancamentos_unilocweb(jsonb, boolean) from public, anon, authenticated;
create function public.importar_lancamentos_unilocweb(p_itens jsonb, p_gravar boolean default false)
 returns jsonb language plpgsql security definer set search_path to '' as $$
begin
  if not interno.sou_gestor_pleno() then
    raise exception 'Só o gestor importa dados do Unilocweb';
  end if;
  return interno.importar_lancamentos_unilocweb(p_itens, p_gravar);
end;
$$;
revoke all on function public.importar_lancamentos_unilocweb(jsonb, boolean) from public, anon;
grant execute on function public.importar_lancamentos_unilocweb(jsonb, boolean) to authenticated;
