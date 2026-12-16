-- IRRF dos repasses igual ao Unilocweb (decisão do gestor, 30/11/2026).
-- Conferido no Unilocweb (Dados da Empresa → Impostos e Parâmetros): mesma
-- tabela de 5 faixas, sem o redutor de 2026, sem desconto simplificado, IRRF
-- pelo percentual de recebimento de cada locador e taxa de administração sem
-- dedução do IRRF. O redutor sai da tabela; ela fica marcada como confirmada.
-- Se o contador confirmar o redutor para o aluguel, volta aqui e no Unilocweb.

update public.configuracoes
set valor = (valor - 'redutor') || jsonb_build_object(
      'confirmado', true,
      'conferido_em', '2026-11-30',
      'origem', 'Igual ao Unilocweb (sem redutor de 2026)'),
    atualizado_em = now()
where chave = 'irrf_tabela';
