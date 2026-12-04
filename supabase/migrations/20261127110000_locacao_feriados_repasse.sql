-- Locação: feriados e repasse em 5 dias úteis (gestor, 26/11).
-- * Repasse padrão: 5 dias úteis após o recebimento; prazo padrão 30 meses.
-- * Dia útil = segunda a sexta que não é feriado. Se a conta cair num
--   feriado, o repasse vai para o próximo dia útil.
-- * Tabela de feriados: nacionais (fixos e os que dependem da Páscoa),
--   dias sem expediente bancário (Carnaval, Sexta-feira Santa, Corpus
--   Christi), estadual de MS e municipais de Campo Grande. Gerados de 2026 a
--   2040; a gestão pode incluir ou tirar datas.

create table if not exists public.feriados (
  data date primary key,
  nome text not null,
  abrangencia text not null check (abrangencia in ('nacional', 'bancario', 'estadual', 'municipal')),
  criado_em timestamptz not null default now()
);
alter table public.feriados enable row level security;
revoke all on public.feriados from anon;
drop policy if exists "Equipe vê os feriados" on public.feriados;
create policy "Equipe vê os feriados" on public.feriados for select to authenticated using (true);

-- Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher).
create or replace function interno.pascoa(p_ano int)
 returns date language plpgsql immutable set search_path to '' as $$
declare
  a int := p_ano % 19; b int := p_ano / 100; c int := p_ano % 100;
  d int := b / 4; e int := b % 4; f int := (b + 8) / 25; g int := (b - f + 1) / 3;
  h int := (19 * a + b - d - g + 15) % 30; i int := c / 4; k int := c % 4;
  l int := (32 + 2 * e + 2 * i - h - k) % 7; m int := (a + 11 * h + 22 * l) / 451;
  mes int := (h + l - 7 * m + 114) / 31; dia int := ((h + l - 7 * m + 114) % 31) + 1;
begin
  return make_date(p_ano, mes, dia);
end;
$$;

insert into public.feriados (data, nome, abrangencia)
select x.data, x.nome, x.abrangencia
from generate_series(2026, 2040) as ano,
lateral (values
  (make_date(ano, 1, 1), 'Confraternização Universal', 'nacional'),
  (interno.pascoa(ano) - 48, 'Carnaval (segunda-feira)', 'bancario'),
  (interno.pascoa(ano) - 47, 'Carnaval (terça-feira)', 'bancario'),
  (interno.pascoa(ano) - 2, 'Sexta-feira Santa', 'nacional'),
  (make_date(ano, 4, 21), 'Tiradentes', 'nacional'),
  (make_date(ano, 5, 1), 'Dia do Trabalho', 'nacional'),
  (interno.pascoa(ano) + 60, 'Corpus Christi', 'bancario'),
  (make_date(ano, 6, 13), 'Santo Antônio (padroeiro de Campo Grande)', 'municipal'),
  (make_date(ano, 8, 26), 'Aniversário de Campo Grande', 'municipal'),
  (make_date(ano, 9, 7), 'Independência do Brasil', 'nacional'),
  (make_date(ano, 10, 11), 'Criação do Estado de Mato Grosso do Sul', 'estadual'),
  (make_date(ano, 10, 12), 'Nossa Senhora Aparecida', 'nacional'),
  (make_date(ano, 11, 2), 'Finados', 'nacional'),
  (make_date(ano, 11, 15), 'Proclamação da República', 'nacional'),
  (make_date(ano, 11, 20), 'Dia Nacional de Zumbi e da Consciência Negra', 'nacional'),
  (make_date(ano, 12, 25), 'Natal', 'nacional')
) as x(data, nome, abrangencia)
on conflict (data) do nothing;

-- Histórico das mudanças feitas depois da carga inicial.
drop trigger if exists feriados_auditoria on public.feriados;
create trigger feriados_auditoria after insert or update or delete on public.feriados for each row execute function interno.auditar_locacao();

create or replace function interno.dia_util(p_data date)
 returns boolean language sql stable set search_path to '' as $$
  select extract(isodow from p_data) < 6 and not exists (select 1 from public.feriados f where f.data = p_data);
$$;

-- `p_data` + `p_dias` dias úteis (pula sábado, domingo e feriados).
create or replace function interno.somar_dias_uteis(p_data date, p_dias int)
 returns date language plpgsql stable set search_path to '' as $$
declare
  v date := p_data;
  v_falta int := greatest(coalesce(p_dias, 0), 0);
begin
  while v_falta > 0 loop
    v := v + 1;
    if interno.dia_util(v) then
      v_falta := v_falta - 1;
    end if;
  end loop;
  return v;
end;
$$;

-- O cálculo dos períodos passa a ler os feriados (stable em vez de immutable).
alter function interno.calcular_periodos(jsonb) stable;

-- Padrões: repasse 5 dias úteis após o recebimento; prazo 30 meses.
update public.configuracoes
set valor = valor || jsonb_build_object('dia_repasse', 5, 'repasse_referencia', 'dias_uteis_recebimento', 'prazo_meses', 30),
    atualizado_em = now()
where chave = 'locacao_padroes';
