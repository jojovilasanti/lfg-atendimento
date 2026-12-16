-- Locação: imóvel alugado que também está à venda continua no ar só para venda.
-- Antes (Etapa 4b), contrato ativo deixava o imóvel "alugado" e inativo, e ele
-- sumia do site, dos portais e da Thais, mesmo estando à venda.
-- Agora, com contrato ativo:
--   * à venda: fica ativo, com "locacao" desligada (sai só o anúncio de
--     aluguel). locacao_suspensa guarda que foi o contrato que desligou;
--   * só para alugar: continua como antes (alugado e inativo).
-- Quando não há mais contrato ativo, o anúncio de aluguel volta sozinho
-- (locacao religada). Para imóvel do Univen, a sincronização a cada 15 min
-- traz venda e locação do XML e este gatilho refaz a conta.
-- Site, portais e Thais já decidem pela coluna "locacao": nada muda neles.

alter table public.imoveis add column if not exists locacao_suspensa boolean not null default false;
comment on column public.imoveis.locacao_suspensa is
  'Anúncio de aluguel desligado por contrato de locação ativo (imóvel também à venda). Volta quando o contrato deixa de estar ativo.';

create or replace function interno.acertar_situacao_do_imovel() returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if new.origem = 'univen' then
    new.situacao := case when new.ativo then 'disponivel' else 'inativo' end;
  else
    -- Imóvel próprio que só estava "alugado" por causa do contrato e é de venda
    -- volta a disponível (o anúncio de venda continua).
    if new.situacao = 'alugado' and new.venda
       and exists (select 1 from public.contratos c where c.imovel_codigo = new.codigo and c.situacao = 'ativo') then
      new.situacao := 'disponivel';
    end if;
    new.ativo := new.situacao = 'disponivel';
    new.inativado_em := case when new.ativo then null else coalesce(new.inativado_em, now()) end;
  end if;

  if exists (select 1 from public.contratos c where c.imovel_codigo = new.codigo and c.situacao = 'ativo') then
    if new.venda then
      -- Sai só o anúncio de aluguel.
      if new.locacao then
        new.locacao_suspensa := true;
      end if;
      new.locacao := false;
    else
      new.situacao := 'alugado';
      new.ativo := false;
      new.inativado_em := coalesce(new.inativado_em, now());
    end if;
  elsif new.locacao_suspensa then
    -- Sem contrato ativo: o anúncio de aluguel volta.
    new.locacao := true;
    new.locacao_suspensa := false;
  end if;
  return new;
end;
$$;

-- Refaz a conta dos imóveis com contrato ativo.
update public.imoveis i set situacao = i.situacao
where exists (select 1 from public.contratos c where c.imovel_codigo = i.codigo and c.situacao = 'ativo');
