-- Etapa 7: lançamentos dos contratos (IPTU, condomínio, seguros, acordos,
-- consumo, reparos, descontos...). Mesmo modelo do Unilocweb: cada lançamento
-- tem a conta do plano de contas, o débito de quem e o crédito para quem, o
-- vencimento e o valor; parcelado vira vários lançamentos do mesmo grupo.
-- A cobrança (Etapa 8) e o repasse (Etapa 10) leem estes lançamentos.

-- 1. Plano de contas (mesmos códigos do Unilocweb, para os relatórios baterem).
create table if not exists public.plano_contas (
  codigo text primary key,
  pai text references public.plano_contas (codigo),
  nome text not null,
  nivel int not null,
  analitica boolean not null default true,
  ordem int not null,
  ativo boolean not null default true
);
comment on table public.plano_contas is 'Plano de contas da locação (5 grupos, códigos do Unilocweb). Lançamentos de contrato usam o grupo 3.';
alter table public.plano_contas enable row level security;
revoke all on public.plano_contas from anon;
drop policy if exists "Gestão vê o plano de contas" on public.plano_contas;
create policy "Gestão vê o plano de contas" on public.plano_contas for select to authenticated using ((select interno.acessa_locacao()));
grant select on public.plano_contas to authenticated;

insert into public.plano_contas (codigo, pai, nome, nivel, analitica, ordem) values
  ('1', null, 'Receitas', 1, false, 1),
  ('1.1', '1', 'Receitas com Locação', 2, false, 2),
  ('1.1.1', '1.1', 'Aluguel Recebido de Inquilino', 3, true, 3),
  ('1.1.2', '1.1', 'Taxa de Administração', 3, true, 4),
  ('1.1.3', '1.1', 'Taxa de Locação (Intermediação)', 3, true, 5),
  ('1.1.4', '1.1', 'Taxa de Administração Temporada', 3, true, 6),
  ('1.1.5', '1.1', 'Multa Rescisória - Prestação de Serviço', 3, true, 7),
  ('1.1.6', '1.1', 'Comissão sobre Venda de Seguros', 3, true, 8),
  ('1.1.7', '1.1', 'Honorários por Cobrança Judicial / Extrajudicial', 3, true, 9),
  ('1.1.8', '1.1', 'Receita com Benfeitorias Geridas', 3, true, 10),
  ('1.1.9', '1.1', 'Outras Receitas com Locação', 3, true, 11),
  ('1.2', '1', 'Receitas Financeiras', 2, false, 12),
  ('1.2.1', '1.2', 'Juros Recebidos por Atraso', 3, true, 13),
  ('1.2.2', '1.2', 'Multas Contratuais por Atraso', 3, true, 14),
  ('1.2.3', '1.2', 'Atualizações Monetárias', 3, true, 15),
  ('1.2.4', '1.2', 'Rendimentos de Aplicações Financeiras', 3, true, 16),
  ('1.2.5', '1.2', 'Outras Receitas Financeiras', 3, true, 17),
  ('1.3', '1', 'Receitas Operacionais Diversas da Imobiliária', 2, false, 18),
  ('1.3.1', '1.3', 'Taxa de Vistoria / Laudo', 3, true, 19),
  ('1.3.2', '1.3', 'Taxa de Análise de Crédito', 3, true, 20),
  ('1.3.3', '1.3', 'Taxa de Segunda Via / Emissão Especial', 3, true, 21),
  ('1.3.4', '1.3', 'Taxas Bancárias Reembolsadas', 3, true, 22),
  ('1.3.5', '1.3', 'Reembolso de Despesas Operacionais', 3, true, 23),
  ('1.3.6', '1.3', 'Taxa de Aditamento Contratual', 3, true, 24),
  ('1.3.9', '1.3', 'Outras Receitas Operacionais', 3, true, 25),
  ('1.4', '1', 'Receitas Não Operacionais', 2, false, 26),
  ('1.4.1', '1.4', 'Venda de Ativos', 3, true, 27),
  ('1.4.2', '1.4', 'Indenizações Recebidas', 3, true, 28),
  ('1.4.9', '1.4', 'Outras Receitas Não Operacionais', 3, true, 29),
  ('2', null, 'Despesas', 1, false, 30),
  ('2.1', '2', 'Despesas com Locação', 2, false, 31),
  ('2.1.1', '2.1', 'Aluguel Contratual', 3, true, 32),
  ('2.1.2', '2.1', 'Condomínio', 3, true, 33),
  ('2.1.3', '2.1', 'IPTU', 3, true, 34),
  ('2.1.4', '2.1', 'Água', 3, true, 35),
  ('2.1.5', '2.1', 'Energia Elétrica', 3, true, 36),
  ('2.1.6', '2.1', 'Gás', 3, true, 37),
  ('2.1.7', '2.1', 'Seguro Fiança', 3, true, 38),
  ('2.1.8', '2.1', 'Seguro Incêndio', 3, true, 39),
  ('2.1.9', '2.1', 'Multa Contratual', 3, true, 40),
  ('2.1.10', '2.1', 'Juros por Atraso', 3, true, 41),
  ('2.1.11', '2.1', 'Benfeitorias / Reparos', 3, true, 42),
  ('2.1.12', '2.1', 'Caução (Recebimento ou Devolução)', 3, true, 43),
  ('2.1.13', '2.1', 'Honorários de Cobrança Judicial', 3, true, 44),
  ('2.1.14', '2.1', 'Custas Processuais', 3, true, 45),
  ('2.1.15', '2.1', 'Outros Encargos do Contrato', 3, true, 46),
  ('2.1.16', '2.1', 'IRRF de Proprietário Pessoa Física', 3, true, 47),
  ('2.1.17', '2.1', 'IRRF de Proprietário Pessoa Jurídica', 3, true, 48),
  ('2.1.18', '2.1', 'Estornos / Acertos de Rescisão', 3, true, 49),
  ('2.1.19', '2.1', 'Pagamento de Acordo (Entrada ou Parcelas)', 3, true, 50),
  ('2.1.20', '2.1', 'Outros IRRF', 3, true, 51),
  ('2.2', '2', 'Impostos e Obrigações', 2, false, 52),
  ('2.2.1', '2.2', 'ISSQN', 3, true, 53),
  ('2.2.2', '2.2', 'IRRF sobre Aluguel Próprio', 3, true, 54),
  ('2.2.3', '2.2', 'INSS sobre Pró-Labore', 3, true, 55),
  ('2.2.4', '2.2', 'DAS (Simples Nacional)', 3, true, 56),
  ('2.2.5', '2.2', 'IOF', 3, true, 57),
  ('2.2.6', '2.2', 'Alvarás e Licenças', 3, true, 58),
  ('2.2.7', '2.2', 'IPVA / IPTU de bens próprios', 3, true, 59),
  ('2.2.9', '2.2', 'Outros Impostos', 3, true, 60),
  ('2.3', '2', 'Despesas Financeiras', 2, false, 61),
  ('2.3.1', '2.3', 'Tarifas Bancárias de Cobrança', 3, true, 62),
  ('2.3.2', '2.3', 'Tarifas por DOC/TED/PIX', 3, true, 63),
  ('2.3.3', '2.3', 'Tarifas de Cartões de Crédito', 3, true, 64),
  ('2.3.4', '2.3', 'Juros e Encargos Financeiros', 3, true, 65),
  ('2.3.5', '2.3', 'Anuidade Bancária / Cesta PJ', 3, true, 66),
  ('2.3.9', '2.3', 'Outras Despesas Financeiras', 3, true, 67),
  ('2.4', '2', 'Despesas com Pessoal', 2, false, 68),
  ('2.4.1', '2.4', 'Salários', 3, true, 69),
  ('2.4.2', '2.4', 'Comissões sobre Locação', 3, true, 70),
  ('2.4.3', '2.4', 'FGTS / INSS / IRRF', 3, true, 71),
  ('2.4.5', '2.4', 'Vale-alimentação / Vale-transporte', 3, true, 72),
  ('2.4.6', '2.4', 'Pró-labore', 3, true, 73),
  ('2.4.7', '2.4', 'Exames Admissionais / Demissionais', 3, true, 74),
  ('2.4.8', '2.4', 'Premiações e Bonificações', 3, true, 75),
  ('2.4.9', '2.4', 'Outras Despesas com Pessoal', 3, true, 76),
  ('2.5', '2', 'Administrativas e Operacionais', 2, false, 77),
  ('2.5.1', '2.5', 'Contabilidade / Fiscal', 3, true, 78),
  ('2.5.2', '2.5', 'Consultorias Jurídicas', 3, true, 79),
  ('2.5.3', '2.5', 'Licenças de Software / ERP', 3, true, 80),
  ('2.5.4', '2.5', 'Material de Escritório', 3, true, 81),
  ('2.5.5', '2.5', 'Correios / Cartório / Chaves / Placas', 3, true, 82),
  ('2.5.6', '2.5', 'Limpeza / Manutenção Interna', 3, true, 83),
  ('2.5.7', '2.5', 'Telefone / Internet / Celular Corporativo', 3, true, 84),
  ('2.5.8', '2.5', 'Outras Administrativas', 3, true, 85),
  ('2.6', '2', 'Marketing e Prospecção', 2, false, 86),
  ('2.6.1', '2.6', 'Publicidade Online', 3, true, 87),
  ('2.6.2', '2.6', 'Impressos / Placas / Panfletos', 3, true, 88),
  ('2.6.3', '2.6', 'Brindes e Uniformes', 3, true, 89),
  ('2.6.4', '2.6', 'Feiras / Eventos / Parcerias', 3, true, 90),
  ('2.6.5', '2.6', 'Outras Despesas de Marketing', 3, true, 91),
  ('2.7', '2', 'Veículos e Transporte', 2, false, 92),
  ('2.7.1', '2.7', 'Combustível', 3, true, 93),
  ('2.7.2', '2.7', 'Manutenção de Veículos', 3, true, 94),
  ('2.7.3', '2.7', 'Uber / Táxi / Locação', 3, true, 95),
  ('2.7.4', '2.7', 'Estacionamentos', 3, true, 96),
  ('2.7.5', '2.7', 'Outras Despesas com Transporte', 3, true, 97),
  ('2.8', '2', 'Manutenção e Infraestrutura', 2, false, 98),
  ('2.8.1', '2.8', 'Manutenção Predial (escritório)', 3, true, 99),
  ('2.8.2', '2.8', 'Equipamentos e Móveis', 3, true, 100),
  ('2.8.3', '2.8', 'TI e Computadores', 3, true, 101),
  ('2.8.9', '2.8', 'Outras Manutenções', 3, true, 102),
  ('3', null, 'Lançamentos por contrato (transitórios)', 1, false, 103),
  ('3.1', '3', 'Itens Cobrados por Lançamento de Contrato', 2, false, 104),
  ('3.1.1', '3.1', 'Aluguel Contratual', 3, true, 105),
  ('3.1.2', '3.1', 'Condomínio', 3, true, 106),
  ('3.1.3', '3.1', 'IPTU', 3, false, 107),
  ('3.1.3.1', '3.1.3', 'Multa sobre IPTU', 4, true, 108),
  ('3.1.3.2', '3.1.3', 'Juros sobre IPTU', 4, true, 109),
  ('3.1.3.3', '3.1.3', 'Correção Monetária sobre IPTU', 4, true, 110),
  ('3.1.3.4', '3.1.3', 'Taxa Administrativa sobre IPTU', 4, true, 111),
  ('3.1.4', '3.1', 'Energia Elétrica', 3, true, 112),
  ('3.1.5', '3.1', 'Água', 3, true, 113),
  ('3.1.6', '3.1', 'Gás', 3, true, 114),
  ('3.1.7', '3.1', 'Seguro Fiança', 3, true, 115),
  ('3.1.8', '3.1', 'Seguro Incêndio', 3, true, 116),
  ('3.1.9', '3.1', 'Benfeitorias', 3, true, 117),
  ('3.1.10', '3.1', 'Caução', 3, true, 118),
  ('3.1.11', '3.1', 'Honorários Jurídicos', 3, true, 119),
  ('3.1.12', '3.1', 'Acordos e Parcelamentos', 3, true, 120),
  ('3.1.13', '3.1', 'Custas Processuais', 3, true, 121),
  ('3.1.14', '3.1', 'Outros Itens Contratuais', 3, true, 122),
  ('3.1.15', '3.1', 'IRRF Retido de Proprietário PF', 3, true, 123),
  ('3.1.16', '3.1', 'IRRF Retido de Proprietário PJ', 3, true, 124),
  ('3.1.17', '3.1', 'Internet', 3, true, 125),
  ('3.1.18', '3.1', 'Taxa de Locação (Lançamento Complementar)', 3, true, 126),
  ('3.1.19', '3.1', 'Multa Rescisória (Lançamento Complementar)', 3, true, 127),
  ('3.1.20', '3.1', 'Vistoria', 3, true, 128),
  ('3.1.21', '3.1', 'Despesas de Cartório', 3, true, 129),
  ('3.1.22', '3.1', 'Protesto', 3, true, 130),
  ('3.1.23', '3.1', 'Sistema de Alarme', 3, true, 131),
  ('3.1.24', '3.1', 'AVCB', 3, true, 132),
  ('3.1.25', '3.1', 'Outros Itens', 3, true, 133),
  ('3.2', '3', 'Multa, Juros, Correção e Tx. Adm. por Lançamento', 2, false, 134),
  ('3.2.1', '3.2', 'Multa sobre Lançamentos', 3, true, 135),
  ('3.2.2', '3.2', 'Juros sobre Lançamentos', 3, true, 136),
  ('3.2.3', '3.2', 'Correção Monetária sobre Lançamentos', 3, true, 137),
  ('3.2.4', '3.2', 'Taxa Administrativa sobre Lançamentos', 3, true, 138),
  ('4', null, 'Repasses a proprietários', 1, false, 139),
  ('4.1', '4', 'Conta de Repasse a Proprietários', 2, false, 140),
  ('4.1.1', '4.1', 'Repasse de Aluguel', 3, true, 141),
  ('4.1.2', '4.1', 'Repasse de Encargos Contratuais', 3, true, 142),
  ('4.1.3', '4.1', 'Repasse de Caução', 3, true, 143),
  ('4.1.4', '4.1', 'Repasse de Reembolso de Despesas', 3, true, 144),
  ('4.1.9', '4.1', 'Outros Repasses', 3, true, 145),
  ('4.2', '4', 'Acréscimos sobre Repasse (separados do valor original)', 2, false, 146),
  ('4.2.1', '4.2', 'Multa sobre Repasse', 3, true, 147),
  ('4.2.2', '4.2', 'Juros sobre Repasse', 3, true, 148),
  ('4.2.3', '4.2', 'Correção Monetária sobre Repasse', 3, true, 149),
  ('4.2.4', '4.2', 'Taxa Administrativa sobre Repasse', 3, true, 150),
  ('5', null, 'Movimentação financeira', 1, false, 151),
  ('5.1', '5', 'Bancos', 2, false, 152),
  ('5.1.1', '5.1', 'Conta Corrente Principal', 3, true, 153),
  ('5.1.2', '5.1', 'Conta PJ para Recebíveis', 3, true, 154),
  ('5.1.3', '5.1', 'Conta de Pagamentos e Despesas', 3, true, 155),
  ('5.1.4', '5.1', 'Conta para Cauções', 3, true, 156),
  ('5.1.9', '5.1', 'Outras Contas Bancárias', 3, true, 157),
  ('5.2', '5', 'Caixa Interno', 2, false, 158),
  ('5.2.1', '5.2', 'Caixa Escritório', 3, true, 159),
  ('5.2.2', '5.2', 'Caixa para Pequenas Despesas', 3, true, 160),
  ('5.2.9', '5.2', 'Outros Valores em Caixa', 3, true, 161),
  ('5.3', '5', 'Transferências e Ajustes', 2, false, 162),
  ('5.3.1', '5.3', 'Transferência entre Contas', 3, true, 163),
  ('5.3.2', '5.3', 'Ajustes de Divergência Bancária', 3, true, 164),
  ('5.3.3', '5.3', 'Baixa Manual / Reclassificação', 3, true, 165),
  ('5.3.9', '5.3', 'Outros Ajustes Financeiros', 3, true, 166)
on conflict (codigo) do nothing;

-- 2. Lançamentos.
create table if not exists public.contrato_lancamentos (
  id uuid primary key default gen_random_uuid(),
  contrato_id uuid not null references public.contratos (id) on delete cascade,
  conta_codigo text not null references public.plano_contas (codigo),
  tipo text not null default 'avulso' check (tipo in ('avulso', 'iptu', 'condominio', 'seguro_incendio', 'seguro_fianca', 'acordo', 'consumo', 'reparo', 'desconto')),
  descricao text not null check (length(trim(descricao)) > 0),
  vencimento date not null,
  valor numeric(14,2) not null check (valor > 0),
  debito text not null check (debito in ('locatario', 'locador', 'imobiliaria')),
  credito text not null check (credito in ('locatario', 'locador', 'imobiliaria', 'terceiro')),
  cobrar boolean not null default true,
  incide_taxa boolean not null default false,
  parcela int not null default 1,
  parcelas int not null default 1,
  grupo_id uuid not null default gen_random_uuid(),
  dados jsonb not null default '{}',
  situacao text not null default 'aberto' check (situacao in ('aberto', 'cancelado')),
  motivo_cancelamento text,
  cancelado_em timestamptz,
  cancelado_por uuid references public.corretores (id) on delete set null,
  observacoes text,
  criado_por uuid references public.corretores (id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  check (debito <> credito),
  check (parcela between 1 and parcelas)
);
comment on column public.contrato_lancamentos.debito is 'Quem paga: locatario (entra na cobrança), locador (desconta no repasse) ou imobiliaria.';
comment on column public.contrato_lancamentos.credito is 'Quem recebe: locador (soma no repasse), locatario (desconto na cobrança), imobiliaria ou terceiro (prefeitura, condomínio, seguradora: a imobiliária paga).';
comment on column public.contrato_lancamentos.cobrar is 'Entra na cobrança/repasse do mês do vencimento (Etapas 8 e 10).';
comment on column public.contrato_lancamentos.incide_taxa is 'A taxa de administração incide sobre este valor.';
create index if not exists contrato_lancamentos_contrato on public.contrato_lancamentos (contrato_id, vencimento);
create index if not exists contrato_lancamentos_situacao on public.contrato_lancamentos (situacao, vencimento);
create index if not exists contrato_lancamentos_grupo on public.contrato_lancamentos (grupo_id);
alter table public.contrato_lancamentos enable row level security;
revoke all on public.contrato_lancamentos from anon;
drop policy if exists "Gestão vê os lançamentos" on public.contrato_lancamentos;
create policy "Gestão vê os lançamentos" on public.contrato_lancamentos for select to authenticated using ((select interno.acessa_locacao()));
grant select on public.contrato_lancamentos to authenticated;
create trigger contrato_lancamentos_auditoria after insert or update or delete on public.contrato_lancamentos for each row execute function interno.auditar_locacao();

-- 3. Criar (com parcelas). p: {contrato_id, conta_codigo, tipo, descricao,
--    primeiro_vencimento, valor, valor_modo: total|parcela, parcelas, debito,
--    credito, cobrar, incide_taxa, dados, observacoes}. Devolve o grupo.
create or replace function public.criar_lancamentos(p jsonb)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_contrato public.contratos;
  v_conta public.plano_contas;
  v_n int := coalesce(nullif(p ->> 'parcelas', '')::int, 1);
  v_valor numeric := nullif(p ->> 'valor', '')::numeric;
  v_modo text := coalesce(nullif(p ->> 'valor_modo', ''), 'total');
  v_primeiro date := nullif(p ->> 'primeiro_vencimento', '')::date;
  v_descricao text := trim(coalesce(p ->> 'descricao', ''));
  v_grupo uuid := gen_random_uuid();
  v_cada numeric;
  v_resto numeric;
  i int;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  select * into v_contrato from public.contratos where id = (p ->> 'contrato_id')::uuid;
  if v_contrato.id is null then raise exception 'Contrato não encontrado'; end if;
  if v_contrato.situacao <> 'ativo' then raise exception 'Só contrato ativo recebe lançamentos'; end if;
  select * into v_conta from public.plano_contas where codigo = p ->> 'conta_codigo' and ativo;
  if v_conta.codigo is null or v_conta.codigo not like '3.%' or v_conta.nivel < 3 then
    raise exception 'Escolha uma conta do grupo 3 (lançamentos por contrato)';
  end if;
  if v_descricao = '' then raise exception 'Informe a descrição'; end if;
  if v_primeiro is null then raise exception 'Informe o vencimento'; end if;
  if v_valor is null or v_valor <= 0 then raise exception 'Informe um valor maior que zero'; end if;
  if v_n < 1 or v_n > 120 then raise exception 'Parcelas: de 1 a 120'; end if;
  if v_modo not in ('total', 'parcela') then raise exception 'Forma do valor inválida'; end if;
  if coalesce(p ->> 'debito', '') = '' or coalesce(p ->> 'credito', '') = '' then raise exception 'Informe o débito e o crédito'; end if;
  if p ->> 'debito' = p ->> 'credito' then raise exception 'Débito e crédito precisam ser de pessoas diferentes'; end if;

  if v_modo = 'total' then
    v_cada := trunc(v_valor / v_n, 2);
    v_resto := v_valor - v_cada * v_n;
  else
    v_cada := round(v_valor, 2);
    v_resto := 0;
  end if;
  if v_cada <= 0 then raise exception 'O valor de cada parcela ficou zero'; end if;

  for i in 1 .. v_n loop
    insert into public.contrato_lancamentos (contrato_id, conta_codigo, tipo, descricao, vencimento, valor, debito, credito,
      cobrar, incide_taxa, parcela, parcelas, grupo_id, dados, observacoes, criado_por)
    values (v_contrato.id, v_conta.codigo, coalesce(nullif(p ->> 'tipo', ''), 'avulso'),
      v_descricao || case when v_n > 1 then format(' (%s/%s)', i, v_n) else '' end,
      (v_primeiro + make_interval(months => i - 1))::date,
      v_cada + case when i = v_n then v_resto else 0 end,
      p ->> 'debito', p ->> 'credito',
      coalesce((p ->> 'cobrar')::boolean, true), coalesce((p ->> 'incide_taxa')::boolean, false),
      i, v_n, v_grupo, coalesce(p -> 'dados', '{}'), nullif(trim(p ->> 'observacoes'), ''), interno.meu_corretor_id());
  end loop;
  return v_grupo;
end;
$$;
revoke all on function public.criar_lancamentos(jsonb) from public, anon;
grant execute on function public.criar_lancamentos(jsonb) to authenticated;

-- 4. Editar um lançamento em aberto.
create or replace function public.editar_lancamento(p_id uuid, p jsonb)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  l public.contrato_lancamentos;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  select * into l from public.contrato_lancamentos where id = p_id for update;
  if l.id is null then raise exception 'Lançamento não encontrado'; end if;
  if l.situacao <> 'aberto' then raise exception 'Só lançamento em aberto pode ser alterado'; end if;
  update public.contrato_lancamentos set
    descricao = coalesce(nullif(trim(p ->> 'descricao'), ''), descricao),
    vencimento = coalesce(nullif(p ->> 'vencimento', '')::date, vencimento),
    valor = coalesce(nullif(p ->> 'valor', '')::numeric, valor),
    debito = coalesce(nullif(p ->> 'debito', ''), debito),
    credito = coalesce(nullif(p ->> 'credito', ''), credito),
    cobrar = coalesce((p ->> 'cobrar')::boolean, cobrar),
    incide_taxa = coalesce((p ->> 'incide_taxa')::boolean, incide_taxa),
    dados = coalesce(p -> 'dados', dados),
    observacoes = case when p ? 'observacoes' then nullif(trim(p ->> 'observacoes'), '') else observacoes end,
    atualizado_em = now()
  where id = p_id;
end;
$$;
revoke all on function public.editar_lancamento(uuid, jsonb) from public, anon;
grant execute on function public.editar_lancamento(uuid, jsonb) to authenticated;

-- 5. Cancelar (não apaga: fica no histórico com o motivo).
create or replace function public.cancelar_lancamentos(p_ids uuid[], p_motivo text)
returns int
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_n int;
begin
  if not interno.acessa_locacao() then
    raise exception 'Sem acesso à Locação';
  end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Informe o motivo do cancelamento'; end if;
  update public.contrato_lancamentos set
    situacao = 'cancelado', motivo_cancelamento = trim(p_motivo), cancelado_em = now(),
    cancelado_por = interno.meu_corretor_id(), atualizado_em = now()
  where id = any (p_ids) and situacao = 'aberto';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.cancelar_lancamentos(uuid[], text) from public, anon;
grant execute on function public.cancelar_lancamentos(uuid[], text) to authenticated;
