-- Etapa 4b: imóvel com contrato de locação ativo fica "alugado" e inativo.
-- Site, Thais e portais só mostram imóveis com ativo = true, então ele some de
-- todos. Vale também para imóvel do Univen: a sincronização marca ativo = true
-- a cada 15 min, mas o gatilho abaixo devolve para inativo enquanto houver
-- contrato ativo. Quando o contrato deixa de estar ativo, o imóvel do Univen
-- volta na próxima sincronização; o próprio continua "alugado" até alguém
-- mudar a situação (a rescisão da Etapa 11 fará isso).

create or replace function interno.acertar_situacao_do_imovel() returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if new.origem = 'univen' then
    new.situacao := case when new.ativo then 'disponivel' else 'inativo' end;
  else
    new.ativo := new.situacao = 'disponivel';
    new.inativado_em := case when new.ativo then null else coalesce(new.inativado_em, now()) end;
  end if;

  if exists (select 1 from public.contratos c where c.imovel_codigo = new.codigo and c.situacao = 'ativo') then
    new.situacao := 'alugado';
    new.ativo := false;
    new.inativado_em := coalesce(new.inativado_em, now());
  end if;
  return new;
end;
$$;

-- Quando um contrato entra ou sai de "ativo" (ou troca de imóvel), refaz a
-- situação do imóvel na hora, sem esperar a sincronização.
create or replace function interno.contrato_acerta_imovel() returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if tg_op = 'UPDATE'
     and new.situacao is not distinct from old.situacao
     and new.imovel_codigo is not distinct from old.imovel_codigo then
    return null;
  end if;
  -- Basta "tocar" o imóvel: o gatilho acertar_situacao_do_imovel faz a conta.
  update public.imoveis i
     set situacao = i.situacao
   where i.codigo in (
     select x from unnest(array[
       case when tg_op <> 'INSERT' then old.imovel_codigo end,
       case when tg_op <> 'DELETE' then new.imovel_codigo end]) x
     where x is not null);
  return null;
end;
$$;

create trigger contratos_acerta_imovel
after insert or update of situacao, imovel_codigo or delete on public.contratos
for each row execute function interno.contrato_acerta_imovel();

-- Acerta os imóveis que já têm contrato ativo (os importados do Unilocweb).
update public.imoveis i set situacao = i.situacao
where exists (select 1 from public.contratos c where c.imovel_codigo = i.codigo and c.situacao = 'ativo');
