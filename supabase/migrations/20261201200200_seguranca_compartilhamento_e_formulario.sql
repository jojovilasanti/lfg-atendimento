-- Segurança do atendimento (auditoria de 01/12/2026, falhas 11 e 12).
-- * Código de compartilhamento "(código: REF/slug)": qualquer cliente podia
--   digitar o código e ir direto para o corretor que escolhesse. Agora só vale
--   se aquele corretor compartilhou aquele imóvel pelo painel nos últimos 180
--   dias (tabela compartilhamentos). Se não confere, o atendimento segue normal.
-- * Formulário do site (pedir_informacoes_site, anônimo): quem sabe o telefone
--   de alguém não restaura mais um lead excluído nem o põe de novo no rodízio.
--   O pedido fica registrado na conversa, marcado para conferir. Em lead que
--   já existe, a mensagem avisa que o telefone não foi confirmado.

create or replace function public.lead_por_compartilhamento(p_lead_id uuid, p_referencia text, p_corretor text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_lead public.leads;
  v_corretor public.corretores;
  v_codigo text;
begin
  select * into v_lead from public.leads where id = p_lead_id for update;
  if v_lead.id is null then
    return jsonb_build_object('situacao', 'sem_lead');
  end if;
  select i.codigo into v_codigo from public.imoveis i where upper(i.referencia) = upper(trim(p_referencia)) limit 1;
  select * into v_corretor from public.corretores c
  where c.ativo and c.papel::text <> 'administrativo' and c.slug is not null and c.slug = lower(trim(coalesce(p_corretor, ''))) limit 1;

  -- O código só vale se este corretor compartilhou este imóvel pelo painel.
  if v_corretor.id is null or v_codigo is null or not exists (
    select 1 from public.compartilhamentos s
    where s.corretor_id = v_corretor.id and s.imovel_codigo = v_codigo and s.criado_em > now() - interval '180 days'
  ) then
    update public.leads set imovel_codigo = coalesce(imovel_codigo, v_codigo) where id = p_lead_id;
    insert into public.mensagens (lead_id, autor, conteudo)
    values (p_lead_id, 'sistema', 'O cliente mandou um código de compartilhamento que não confere com nenhum envio do painel. O atendimento segue normal.');
    return jsonb_build_object('situacao', 'codigo_nao_confere');
  end if;

  -- Cliente que já está com um corretor (ou com oferta aberta) não muda de mão.
  if v_lead.corretor_id is not null
     or exists (select 1 from public.atribuicoes a where a.lead_id = p_lead_id and a.status = 'pendente')
     or (v_lead.status = 'aguardando_corretor' and v_lead.bolsao_desde is not null) then
    update public.leads set imovel_codigo = coalesce(imovel_codigo, v_codigo) where id = p_lead_id;
    return jsonb_build_object('situacao', 'ja_tem_corretor');
  end if;

  update public.leads set
    origem = 'compartilhamento',
    campanha = coalesce(campanha, 'Compartilhamento' || coalesce(' de ' || split_part(v_corretor.nome, ' ', 1), '')),
    imovel_codigo = coalesce(v_codigo, imovel_codigo),
    indicado_por = v_corretor.id
  where id = p_lead_id;

  update public.atribuicoes set status = 'cancelada', respondida_em = now() where lead_id = p_lead_id and status = 'pendente';
  update public.leads set corretor_id = v_corretor.id, status = 'com_corretor', ia_ativa = false, bolsao_desde = null
  where id = p_lead_id;
  insert into public.mensagens (lead_id, autor, conteudo)
  values (p_lead_id, 'sistema', format('Cliente chegou pelo link de compartilhamento de %s%s e foi direto para %s.',
    v_corretor.nome, coalesce(' (imóvel ' || p_referencia || ')', ''), split_part(v_corretor.nome, ' ', 1)));
  return jsonb_build_object('situacao', 'atribuido', 'corretor_id', v_corretor.id);
end;
$$;
revoke all on function public.lead_por_compartilhamento(uuid, text, text) from public, anon, authenticated;
grant execute on function public.lead_por_compartilhamento(uuid, text, text) to service_role;

create or replace function public.pedir_informacoes_site(
  p_empreendimento text, p_nome text, p_telefone text, p_email text default null,
  p_mensagem text default null, p_visitante text default null
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_emp public.empreendimentos;
  v_nome text := left(trim(regexp_replace(coalesce(p_nome, ''), '\s+', ' ', 'g')), 80);
  v_tel text := interno.normalizar_whatsapp(p_telefone);
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_msg text := nullif(left(trim(coalesce(p_mensagem, '')), 500), '');
  v_visitante text := nullif(left(regexp_replace(coalesce(p_visitante, ''), '[^A-Za-z0-9-]', '', 'g'), 40), '');
  v_origem text;
  v_lead public.leads;
  v_novo boolean := false;
  v_aviso text := '';
begin
  select * into v_emp from public.empreendimentos where slug = lower(trim(coalesce(p_empreendimento, ''))) and ativo;
  if v_emp.id is null then
    raise exception 'Empreendimento não encontrado';
  end if;
  if length(v_nome) < 2 then
    raise exception 'Informe seu nome';
  end if;
  if v_tel is null then
    raise exception 'Informe um telefone com DDD, por exemplo (67) 99999-0000';
  end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Confira o e-mail';
  end if;
  -- Limites contra robôs e envios repetidos.
  if (select count(*) from public.pedidos_site where telefone = v_tel and criado_em > now() - interval '1 day') >= 3
     or (v_visitante is not null and (select count(*) from public.pedidos_site where visitante = v_visitante and criado_em > now() - interval '1 hour') >= 5)
     or (select count(*) from public.pedidos_site where criado_em > now() - interval '1 hour') >= 60 then
    raise exception 'Recebemos seu pedido. Se preferir, fale com a gente pelo WhatsApp.';
  end if;

  v_origem := 'Site – Empreendimento ' || v_emp.nome;
  select * into v_lead from public.leads where whatsapp = any (interno.variantes_whatsapp(v_tel)) limit 1;
  if v_lead.id is null then
    insert into public.leads (whatsapp, nome, email, origem, campanha, campanha_ia_id, resumo, ficha)
    values (
      v_tel, v_nome, v_email, 'site', v_origem, v_emp.campanha_ia_id,
      'Pediu informações do empreendimento ' || v_emp.nome || ' pelo formulário do site.',
      jsonb_build_object('empreendimento', v_emp.nome)
    )
    returning * into v_lead;
    v_novo := true;
  elsif v_lead.excluido_em is not null then
    -- Lead excluído não volta sozinho: alguém pode ter digitado o telefone de outra pessoa.
    v_aviso := ' (Lead excluído: o pedido não voltou para o rodízio. Confira antes de retomar.)';
  else
    update public.leads set
      nome = coalesce(nome, v_nome),
      email = coalesce(email, v_email),
      campanha_ia_id = coalesce(campanha_ia_id, v_emp.campanha_ia_id)
    where id = v_lead.id
    returning * into v_lead;
    v_aviso := ' (Telefone digitado no formulário, não confirmado.)';
  end if;

  insert into public.mensagens (lead_id, autor, conteudo)
  values (v_lead.id, 'sistema',
    'Pedido pelo site: quer receber informações do empreendimento ' || v_emp.nome || '.'
    || ' Nome: ' || v_nome || '.' || coalesce(' E-mail: ' || v_email || '.', '') || coalesce(' Mensagem: ' || v_msg, '') || v_aviso);
  insert into public.pedidos_site (empreendimento_id, lead_id, telefone, visitante) values (v_emp.id, v_lead.id, v_tel, v_visitante);

  -- Distribuição normal: corretor da vez (ou quem já atende o cliente).
  if v_lead.excluido_em is null and v_lead.status <> 'com_corretor' then
    perform public.oferecer_lead(v_lead.id);
  end if;
  return jsonb_build_object('ok', true, 'novo', v_novo);
end;
$$;
revoke all on function public.pedir_informacoes_site(text, text, text, text, text, text) from public;
grant execute on function public.pedir_informacoes_site(text, text, text, text, text, text) to anon, authenticated;
