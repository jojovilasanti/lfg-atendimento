-- Referência e tipo dos imóveis importados do Unilocweb (lidos da Pesquisa de
-- Contratos do Unilocweb em 26/11/2026, só leitura).
-- 1. Imóveis "UL…": recebem o tipo e a referência (ex.: CASA · CA00334).
-- 2. Quando a referência já existe como imóvel do Univen, o contrato passa a
--    apontar para o imóvel do Univen (a troca desce em cascata para
--    imovel_locadores e contratos) e o "UL…" que sobrou é apagado. Assim a regra
--    da Etapa 4b tira esse imóvel do site, da Thais e dos portais.

create temporary table imoveis_unilocweb (contrato bigint, tipo text, referencia text) on commit drop;
insert into imoveis_unilocweb (contrato, tipo, referencia) values
  ('11138', 'BARRACAO', 'BA00003'),
  ('19402', 'APARTAMENTO', 'AP00074'),
  ('27316', 'CASA', 'CA00192'),
  ('28850', 'APARTAMENTO', 'AP00029'),
  ('35927', 'CASA', 'CA00241'),
  ('36211', 'CASA', 'CA00238'),
  ('38103', 'SALAO', 'SL00014'),
  ('38656', 'CASA', 'CA00262'),
  ('44274', 'SALA', 'SA00004'),
  ('44284', 'SALAO', 'SL00016'),
  ('44296', 'SALA', 'SA00005'),
  ('44302', 'SALA', 'SA00007'),
  ('44659', 'APARTAMENTO', 'AP00166'),
  ('47070', 'BARRACAO', 'BA00006'),
  ('48689', 'GALPAO', 'GL00004'),
  ('55059', 'BARRACAO', 'BA00007'),
  ('55900', 'CASA', 'CA00307'),
  ('57445', 'CASA', 'CA00321'),
  ('58495', 'CASA', 'CA00236'),
  ('59254', 'SALA', 'SA00010'),
  ('59283', 'SALAO', 'SL00021'),
  ('62246', 'CHACARA', 'CH00011'),
  ('65846', 'SALAO', 'SL00022'),
  ('67804', 'GALPAO', 'GL00003'),
  ('76924', 'CASA', 'CA00450'),
  ('78965', 'CASA', 'CA00486'),
  ('79170', 'CASA', 'CA00434'),
  ('81922', 'CASA', 'CA00255'),
  ('83027', 'CASA', 'CA00418'),
  ('83586', 'APARTAMENTO', 'AP00032'),
  ('91640', 'PONTO', 'PT00002'),
  ('92792', 'CASA', 'CA00344'),
  ('93820', 'CASA', 'CA00396'),
  ('93916', 'APARTAMENTO', 'AP00216'),
  ('94141', 'CASA', 'CA00303'),
  ('96470', 'CASA', 'CA00557'),
  ('99814', 'SALA', 'SA00017'),
  ('99819', 'SALAO', 'SL00027'),
  ('101930', 'BARRACAO', 'BA00010'),
  ('104336', 'CASA', 'CA00169'),
  ('105698', 'CASA', 'CA00118'),
  ('108137', 'CASA', 'CA00242'),
  ('108198', 'BARRACAO', 'BA00013'),
  ('108240', 'SALAO', 'SL00035'),
  ('110155', 'SALA', 'SA00006'),
  ('111275', 'CASA', 'CA00414'),
  ('111912', 'SALA', 'SA00009'),
  ('113035', 'CASA', 'CA00633'),
  ('116600', 'BARRACAO', 'BA00005'),
  ('116746', 'CASA', 'CA00334'),
  ('117003', 'CASA', 'CA00341'),
  ('118366', 'SALAO', 'SL00038'),
  ('119595', 'CASA', 'CA00558'),
  ('119701', 'CASA', 'CA00398'),
  ('120548', 'SALAO', 'SL00030'),
  ('121571', 'CASA', 'CA00410'),
  ('122135', 'CASA', 'CA00611'),
  ('122385', 'APARTAMENTO', 'AP00188'),
  ('122456', 'CASA', 'CA00208'),
  ('122458', 'CASA', 'CA00636'),
  ('122712', 'APARTAMENTO', 'AP00063'),
  ('122722', 'SALAO', 'SL00007'),
  ('124840', 'CASA', 'CA00390'),
  ('125620', 'APARTAMENTO', 'AP00156'),
  ('127252', 'CASA', 'CA00099'),
  ('127277', 'SALAO', 'SL00017'),
  ('129089', 'CASA', 'CA00135'),
  ('129545', 'CASA', 'CA00631'),
  ('130047', 'APARTAMENTO', 'AP00271'),
  ('130453', 'SALA', 'SA00001'),
  ('132285', 'CASA', 'CA00682'),
  ('132838', 'CASA', 'CA00659'),
  ('133540', 'CASA', 'CA00680'),
  ('133783', 'CASA', 'CA00485'),
  ('133886', 'SALA', 'SA00025'),
  ('134096', 'CASA', 'CA00481'),
  ('134249', 'CASA', 'CA00393'),
  ('134288', 'CASA', 'CA00458'),
  ('134291', 'CASA', 'CA00463'),
  ('134305', 'CASA', 'CA00400'),
  ('134307', 'CASA', 'CA00538'),
  ('134308', 'APARTAMENTO', 'AP00187'),
  ('134309', 'CASA', 'CA00401'),
  ('134310', 'SALAO', 'SL00023'),
  ('134477', 'APARTAMENTO', 'AP00174'),
  ('134500', 'CASA', 'CA00694'),
  ('134695', 'CASA', 'CA00194'),
  ('134697', 'CASA', 'CA00702'),
  ('135606', 'APARTAMENTO', 'AP00167'),
  ('135961', 'CASA', 'CA00681'),
  ('136363', 'BARRACAO', 'BA00018'),
  ('136367', 'APARTAMENTO', 'AP00272'),
  ('136509', 'APARTAMENTO', 'AP00267'),
  ('137583', 'CASA', 'CA00433'),
  ('138024', 'APARTAMENTO', 'AP00248'),
  ('139064', 'CASA', 'CA00729'),
  ('140243', 'CASA', 'CA00728'),
  ('140359', 'SALA', 'SA00028'),
  ('140843', 'APARTAMENTO', 'AP00221'),
  ('140844', 'APARTAMENTO', 'AP00143'),
  ('141192', 'APARTAMENTO', 'AP00209'),
  ('141535', 'APARTAMENTO', 'AP00290'),
  ('141634', 'GALPAO', 'GL00001'),
  ('141837', 'APARTAMENTO', 'AP00148'),
  ('141931', 'CASA', 'CA00731'),
  ('142738', 'CASA', 'CA00627'),
  ('142966', 'GALPAO', 'GL00006'),
  ('143023', 'HARAS', 'HA00001'),
  ('143338', 'CASA', 'CA00330'),
  ('143340', 'BARRACAO', 'BA00019'),
  ('143580', 'CASA', 'CA00720'),
  ('143710', 'APARTAMENTO', 'AP00252');

do $$
declare
  r record;
  v_ligados int := 0;
  v_atualizados int := 0;
begin
  -- 2. Ligar ao imóvel do Univen.
  for r in
    select c.imovel_codigo as ul, u.codigo as univen
    from imoveis_unilocweb d
    join public.contratos c on c.numero = d.contrato and c.origem = 'unilocweb'
    join public.imoveis u on upper(u.referencia) = d.referencia and u.origem = 'univen'
    where c.imovel_codigo like 'UL%'
      and not exists (select 1 from public.imoveis_locacao a where a.imovel_codigo = u.codigo)
      -- CA00720 está anunciada para venda no Univen: o gestor pediu para não
      -- mexer (26/11/2026). Ela continua separada do contrato 143580.
      and d.referencia <> 'CA00720'
  loop
    update public.imoveis_locacao set imovel_codigo = r.univen where imovel_codigo = r.ul;
    delete from public.imoveis where codigo = r.ul;
    v_ligados := v_ligados + 1;
  end loop;

  -- 1. Tipo e referência nos que continuam "UL…" (a referência só quando
  --    nenhum outro imóvel já usa a mesma).
  update public.imoveis i set
    tipo = d.tipo,
    referencia = case
      when exists (select 1 from public.imoveis o where upper(o.referencia) = d.referencia and o.codigo <> i.codigo) then i.referencia
      else d.referencia end
  from imoveis_unilocweb d
  join public.contratos c on c.numero = d.contrato and c.origem = 'unilocweb'
  where i.codigo = c.imovel_codigo and i.codigo like 'UL%';
  get diagnostics v_atualizados = row_count;

  raise notice 'Imóveis ligados ao Univen: %, imóveis UL com tipo e referência: %', v_ligados, v_atualizados;
end $$;
