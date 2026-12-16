-- Match LFG, etapa 7: o pedido de visita vira lead pela mesma porta do
-- formulário do site (pedir_informacoes_site). Só a função "match" chama, com a
-- chave de serviço; ela já conferiu a sessão, o aceite, o imóvel do resultado e
-- o limite por sessão, e monta a ficha e o resumo (os valores vêm do servidor).
--
-- * Lead novo: origem 'match', interesse compra, imóvel escolhido, ficha.match.
-- * Lead que já existe: atualiza ficha.match e avisa que o WhatsApp foi
--   digitado no match (não confirmado). Lead excluído não volta ao rodízio.
-- * Distribuição normal (oferecer_lead): captador do imóvel, rodízio, bolsão;
--   fora do horário espera o próximo turno, como os outros leads.
-- * Limites: 3 pedidos por dia por lead e 60 por hora no total.
-- * Teste (p_teste, só quando a função recebe a chave do simulador): o lead
--   nasce como sim-match-<número>, igual aos leads do simulador, e não entra
--   na distribuição. Assim o teste nunca chega a um corretor.

create or replace function public.match_pedir_visita(
  p_sessao uuid, p_codigo text, p_nome text, p_whatsapp text, p_assunto text,
  p_ficha jsonb, p_resumo text, p_temperatura text, p_campanha text, p_teste boolean default false
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_nome text := left(trim(regexp_replace(coalesce(p_nome, ''), '\s+', ' ', 'g')), 80);
  v_tel text := case when p_teste then 'sim-match-' || regexp_replace(coalesce(p_whatsapp, ''), '[^0-9]', '', 'g') else interno.normalizar_whatsapp(p_whatsapp) end;
  v_temperatura public.lead_temperatura := case when p_temperatura in ('quente', 'morno', 'frio') then p_temperatura::public.lead_temperatura end;
  v_pedido text := case when p_assunto = 'simular' then 'quer simular o financiamento com um especialista' else 'quer visitar' end;
  v_lead public.leads;
  v_novo boolean := false;
  v_aviso text := '';
  v_oferta jsonb;
begin
  if not exists (select 1 from public.match_sessoes where id = p_sessao) then
    raise exception 'Sessão do match não encontrada';
  end if;
  if not exists (select 1 from public.imoveis where codigo = p_codigo) then
    raise exception 'Imóvel não encontrado';
  end if;
  if length(v_nome) < 2 then
    raise exception 'Informe seu nome';
  end if;
  if v_tel is null or v_tel = 'sim-match-' then
    raise exception 'Informe um WhatsApp com DDD, por exemplo (67) 99999-0000';
  end if;
  if (select count(*) from public.match_eventos where nome = 'visita_pedida' and criado_em > now() - interval '1 hour') >= 60 then
    raise exception 'Recebemos seu pedido. Se preferir, fale com a gente pelo WhatsApp.';
  end if;

  select * into v_lead from public.leads
  where case when p_teste then whatsapp = v_tel else whatsapp = any (interno.variantes_whatsapp(v_tel)) end
  limit 1 for update;
  if v_lead.id is not null and (
    select count(*) from public.match_eventos
    where nome = 'visita_pedida' and dados ->> 'lead_id' = v_lead.id::text and criado_em > now() - interval '1 day'
  ) >= 3 then
    raise exception 'Recebemos seu pedido. Se preferir, fale com a gente pelo WhatsApp.';
  end if;

  if v_lead.id is null then
    insert into public.leads (whatsapp, nome, origem, campanha, interesse, temperatura, imovel_codigo, resumo, ficha)
    values (v_tel, v_nome, 'match', left(p_campanha, 120), 'compra', v_temperatura, p_codigo, left(p_resumo, 1000),
            jsonb_build_object('match', p_ficha))
    returning * into v_lead;
    v_novo := true;
  elsif v_lead.excluido_em is not null then
    -- Lead excluído não volta sozinho: alguém pode ter digitado o telefone de outra pessoa.
    v_aviso := ' (Lead excluído: o pedido não voltou para o rodízio. Confira antes de retomar.)';
  else
    update public.leads set
      nome = coalesce(nome, v_nome),
      interesse = coalesce(interesse, 'compra'),
      temperatura = coalesce(temperatura, v_temperatura),
      imovel_codigo = case when status in ('novo', 'em_atendimento_ia', 'encerrado') then p_codigo else coalesce(imovel_codigo, p_codigo) end,
      resumo = coalesce(resumo, left(p_resumo, 1000)),
      ficha = coalesce(ficha, '{}'::jsonb) || jsonb_build_object('match', p_ficha)
    where id = v_lead.id
    returning * into v_lead;
    v_aviso := ' (WhatsApp digitado no Match, não confirmado.)';
  end if;

  insert into public.mensagens (lead_id, autor, conteudo)
  values (v_lead.id, 'sistema', left(
    'Pedido pelo Match LFG: ' || v_pedido || ' o imóvel ' || p_codigo || '. Nome: ' || v_nome || '. '
    || coalesce(p_resumo, '') || v_aviso, 2000));

  update public.match_sessoes set lead_id = v_lead.id where id = p_sessao;
  insert into public.match_eventos (sessao_id, nome, dados)
  values (p_sessao, 'visita_pedida', jsonb_build_object('codigo', p_codigo, 'lead_id', v_lead.id, 'novo', v_novo, 'assunto', coalesce(p_assunto, 'visita')));

  -- Distribuição normal: captador, corretor da vez ou bolsão (ou quem já atende).
  if not p_teste and v_lead.excluido_em is null and v_lead.status <> 'com_corretor' then
    v_oferta := public.oferecer_lead(v_lead.id);
  end if;

  -- Volta só o que a função precisa para avisar quem já atende. Nada disso vai ao cliente.
  return jsonb_build_object(
    'ok', true,
    'novo', v_novo,
    'lead_id', v_lead.id,
    'situacao', case when p_teste then 'teste' else coalesce(v_oferta ->> 'situacao', case when v_lead.excluido_em is not null then 'excluido' else v_lead.status::text end) end,
    'corretor_id', case when not p_teste and v_oferta is null and v_lead.excluido_em is null then v_lead.corretor_id end
  );
end;
$$;
revoke all on function public.match_pedir_visita(uuid, text, text, text, text, jsonb, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.match_pedir_visita(uuid, text, text, text, text, jsonb, text, text, text, boolean) to service_role;
