// Match LFG: a prova de 10 perguntas, as faixas de valor e os perfis prontos
// (docs/match/ESPECIFICACAO.md, "Prova e perfis prontos"). Mudar textos ou
// faixas aqui não mexe nas telas nem no motor.
//
// LGPD: renda, entrada e valor da troca são sempre faixas. Para a conta vale o
// ponto médio da faixa; a última faixa usa o limite de baixo.

export type Faixa = { id: string; rotulo: string; min: number; max: number | null };
export type Opcao = { id: string; rotulo: string };

export const FAIXAS_ENTRADA: Faixa[] = [
  { id: "ate_50", rotulo: "Até R$ 50 mil", min: 0, max: 50_000 },
  { id: "50_100", rotulo: "De R$ 50 mil a R$ 100 mil", min: 50_000, max: 100_000 },
  { id: "100_200", rotulo: "De R$ 100 mil a R$ 200 mil", min: 100_000, max: 200_000 },
  { id: "200_400", rotulo: "De R$ 200 mil a R$ 400 mil", min: 200_000, max: 400_000 },
  { id: "mais_400", rotulo: "Mais de R$ 400 mil", min: 400_000, max: null },
];

export const FAIXAS_RENDA: Faixa[] = [
  { id: "ate_3", rotulo: "Até R$ 3 mil", min: 0, max: 3_000 },
  { id: "3_5", rotulo: "De R$ 3 mil a R$ 5 mil", min: 3_000, max: 5_000 },
  { id: "5_8", rotulo: "De R$ 5 mil a R$ 8 mil", min: 5_000, max: 8_000 },
  { id: "8_12", rotulo: "De R$ 8 mil a R$ 12 mil", min: 8_000, max: 12_000 },
  { id: "12_18", rotulo: "De R$ 12 mil a R$ 18 mil", min: 12_000, max: 18_000 },
  { id: "18_25", rotulo: "De R$ 18 mil a R$ 25 mil", min: 18_000, max: 25_000 },
  { id: "mais_25", rotulo: "Mais de R$ 25 mil", min: 25_000, max: null },
];

// Alternativa à renda na pergunta 4 (decisão em aberto): a parcela que cabe no mês.
export const FAIXAS_PARCELA: Faixa[] = [
  { id: "ate_1500", rotulo: "Até R$ 1.500", min: 0, max: 1_500 },
  { id: "1500_2500", rotulo: "De R$ 1.500 a R$ 2.500", min: 1_500, max: 2_500 },
  { id: "2500_4000", rotulo: "De R$ 2.500 a R$ 4.000", min: 2_500, max: 4_000 },
  { id: "4000_6000", rotulo: "De R$ 4.000 a R$ 6.000", min: 4_000, max: 6_000 },
  { id: "mais_6000", rotulo: "Mais de R$ 6.000", min: 6_000, max: null },
];

// Valor aproximado do que vai na troca: as mesmas faixas da entrada.
export const FAIXAS_PERMUTA = FAIXAS_ENTRADA;

export const valorDaFaixa = (faixas: Faixa[], id: string | undefined | null): number | null => {
  const faixa = faixas.find((f) => f.id === id);
  if (!faixa) return null;
  return faixa.max === null ? faixa.min : (faixa.min + faixa.max) / 2;
};

export const OBJETIVOS: Opcao[] = [
  { id: "morar", rotulo: "Morar" },
  { id: "investir", rotulo: "Investir ou alugar" },
  { id: "os_dois", rotulo: "Os dois" },
];
export const PAGAMENTOS: Opcao[] = [
  { id: "financiamento", rotulo: "Financiamento" },
  { id: "financiamento_fgts", rotulo: "Financiamento com FGTS" },
  { id: "a_vista", rotulo: "À vista" },
  { id: "nao_sei", rotulo: "Ainda não sei" },
];
export const TIPOS_DE_TROCA: Opcao[] = [
  { id: "nao", rotulo: "Não" },
  { id: "imovel", rotulo: "Imóvel" },
  { id: "carro", rotulo: "Carro" },
  { id: "terreno", rotulo: "Terreno" },
];
export const FORMATOS = {
  tipo: [{ id: "casa", rotulo: "Casa" }, { id: "apartamento", rotulo: "Apartamento" }],
  andares: [{ id: "terrea", rotulo: "Térrea" }, { id: "sobrado", rotulo: "Sobrado" }],
  local: [{ id: "condominio", rotulo: "Em condomínio" }, { id: "rua", rotulo: "Na rua" }],
} satisfies Record<string, Opcao[]>;
export const TROCA_ESPACO: Opcao[] = [
  { id: "espaco", rotulo: "3 quartos, mesmo mais longe" },
  { id: "perto", rotulo: "2 quartos, perto do trabalho" },
];
export const TROCA_LAZER: Opcao[] = [
  { id: "lazer", rotulo: "Área de lazer" },
  { id: "valor", rotulo: "Um valor mais baixo" },
];
export const QUANDO_MUDAR: Opcao[] = [
  { id: "ja", rotulo: "Já" },
  { id: "6_meses", rotulo: "Em até 6 meses" },
  { id: "1_ano", rotulo: "Em até 1 ano" },
];

// Textos da prova, na ordem. As 5 primeiras definem o dinheiro e eliminam
// imóveis; as outras 5 só mudam a nota.
export const PERGUNTAS = [
  { numero: 1, chave: "objetivo", titulo: "Para que é o imóvel?", ajuda: "Assim a gente sabe se olha mais para a sua rotina ou para o retorno do aluguel.", opcoes: OBJETIVOS },
  { numero: 2, chave: "pagamento", titulo: "Como pretende pagar?", ajuda: "Com isso a gente calcula até quanto você pode buscar.", opcoes: PAGAMENTOS },
  { numero: 3, chave: "entrada_faixa", titulo: "Quanto você tem para a entrada?", ajuda: "O banco financia só uma parte do imóvel. A entrada define o restante. Basta a faixa, não o valor exato.", opcoes: FAIXAS_ENTRADA },
  { numero: 4, chave: "renda_faixa", titulo: "Qual a renda da família por mês?", ajuda: "A parcela do financiamento pode ocupar só uma parte da renda. Basta a faixa, não o valor exato.", opcoes: FAIXAS_RENDA },
  { numero: 5, chave: "permuta", titulo: "Tem algo para dar na troca?", ajuda: "Alguns proprietários aceitam imóvel, carro ou terreno como parte do pagamento.", opcoes: TIPOS_DE_TROCA },
  { numero: 6, chave: "formato", titulo: "Casa ou apartamento? Condomínio ou rua?", ajuda: "Pode marcar mais de um.", opcoes: [...FORMATOS.tipo, ...FORMATOS.andares, ...FORMATOS.local] },
  { numero: 7, chave: "familia", titulo: "Quantas pessoas vão morar?", ajuda: "Com isso a gente sabe quantos quartos procurar.", opcoes: [] },
  { numero: 8, chave: "troca_espaco", titulo: "O que pesa mais para você?", ajuda: "Não tem resposta certa. Isso muda a ordem dos imóveis.", opcoes: TROCA_ESPACO },
  { numero: 9, chave: "troca_lazer", titulo: "E agora, o que pesa mais?", ajuda: "Não tem resposta certa. Isso muda a ordem dos imóveis.", opcoes: TROCA_LAZER },
  { numero: 10, chave: "rotina", titulo: "Onde você passa o dia? Quando quer mudar?", ajuda: "Com o bairro a gente calcula o tempo até lá.", opcoes: QUANDO_MUDAR },
] as const;

export type Respostas = {
  objetivo?: string;
  pagamento?: string;
  entrada_faixa?: string;
  usa_fgts?: boolean;
  renda_faixa?: string;
  parcela_faixa?: string;
  permuta?: { tipo: string; valor_faixa?: string; so_com_troca?: boolean };
  formato?: { tipo?: string[]; andares?: string[]; local?: string[] };
  familia?: { pessoas: number; pet?: boolean; escada?: boolean };
  troca_espaco?: string;
  troca_lazer?: string;
  rotina?: { bairro?: string; mudar?: string };
  bairros_preferidos?: string[];
};

// Perfis prontos: pré-preenchem e levam à primeira pergunta em branco.
export const PERFIS: Record<string, { rotulo: string; respostas: Respostas }> = {
  primeiro: { rotulo: "Primeiro imóvel", respostas: { objetivo: "morar", pagamento: "financiamento_fgts", usa_fgts: true } },
  familia: { rotulo: "A família cresceu", respostas: { objetivo: "morar", familia: { pessoas: 4 }, troca_espaco: "espaco" } },
  troca: { rotulo: "Trocar de imóvel", respostas: { objetivo: "morar", permuta: { tipo: "imovel" } } },
  investir: { rotulo: "Investir", respostas: { objetivo: "investir", pagamento: "a_vista" } },
};

// Exemplos da página de entrada (seção "veja um exemplo"): respostas completas
// de cada perfil, só para ilustrar. O visitante não é ligado a elas.
export const EXEMPLOS: Record<string, Respostas> = {
  primeiro: {
    objetivo: "morar", pagamento: "financiamento_fgts", usa_fgts: true, entrada_faixa: "50_100", renda_faixa: "5_8",
    permuta: { tipo: "nao" }, familia: { pessoas: 2 }, formato: { tipo: ["casa"] },
  },
  familia: {
    objetivo: "morar", pagamento: "financiamento", entrada_faixa: "100_200", renda_faixa: "12_18",
    permuta: { tipo: "nao" }, familia: { pessoas: 4 }, troca_espaco: "espaco",
  },
  troca: {
    objetivo: "morar", pagamento: "financiamento", entrada_faixa: "50_100", renda_faixa: "8_12",
    permuta: { tipo: "imovel", valor_faixa: "100_200", so_com_troca: false }, familia: { pessoas: 3 },
  },
  investir: {
    objetivo: "investir", pagamento: "a_vista", entrada_faixa: "mais_400", permuta: { tipo: "nao" },
    familia: { pessoas: 1 }, formato: { tipo: ["apartamento"] }, troca_lazer: "valor",
  },
};

const respondida = (r: Respostas, chave: string): boolean => {
  switch (chave) {
    case "renda_faixa": return r.pagamento === "a_vista" || Boolean(r.renda_faixa || r.parcela_faixa);
    case "permuta": return Boolean(r.permuta?.tipo) && (r.permuta?.tipo === "nao" || Boolean(r.permuta?.valor_faixa));
    case "rotina": return Boolean(r.rotina?.mudar);
    default: return (r as Record<string, unknown>)[chave] !== undefined;
  }
};

export function primeiraPerguntaEmBranco(r: Respostas): number | null {
  const pergunta = PERGUNTAS.find((p) => !respondida(r, p.chave));
  return pergunta ? pergunta.numero : null;
}

// As 5 perguntas do dinheiro estão completas: já dá para mostrar a prévia.
export const financeiroCompleto = (r: Respostas): boolean =>
  ["objetivo", "pagamento", "entrada_faixa", "renda_faixa", "permuta"].every((chave) => respondida(r, chave));

// Validação do que o navegador manda: tipos, opções da prova e tamanhos.
// Devolve as respostas limpas ou a lista de erros. Chave desconhecida é erro.
export function validarRespostas(entrada: unknown): { ok: true; respostas: Respostas } | { ok: false; erros: string[] } {
  const erros: string[] = [];
  if (typeof entrada !== "object" || entrada === null || Array.isArray(entrada)) return { ok: false, erros: ["respostas: esperado um objeto"] };
  const e = entrada as Record<string, unknown>;
  const r: Respostas = {};
  const ids = (lista: { id: string }[]) => new Set(lista.map((o) => o.id));
  const escolha = (chave: keyof Respostas, lista: { id: string }[]) => {
    if (e[chave] === undefined) return;
    if (typeof e[chave] === "string" && ids(lista).has(e[chave] as string)) (r as Record<string, unknown>)[chave] = e[chave];
    else erros.push(`${chave}: opção inválida`);
  };
  const objeto = (chave: string): Record<string, unknown> | null => {
    const v = e[chave];
    if (v === undefined) return null;
    if (typeof v === "object" && v !== null && !Array.isArray(v)) return v as Record<string, unknown>;
    erros.push(`${chave}: esperado um objeto`);
    return null;
  };
  const sobra = (obj: Record<string, unknown>, chave: string, permitidas: string[]) => {
    for (const k of Object.keys(obj)) if (!permitidas.includes(k)) erros.push(`${chave}.${k}: campo desconhecido`);
  };
  const texto = (v: unknown, limite: number): string | null => (typeof v === "string" && v.trim().length > 0 && v.length <= limite ? v.replace(/\s+/g, " ").trim() : null);

  const conhecidas = ["objetivo", "pagamento", "entrada_faixa", "usa_fgts", "renda_faixa", "parcela_faixa", "permuta", "formato", "familia", "troca_espaco", "troca_lazer", "rotina", "bairros_preferidos"];
  for (const k of Object.keys(e)) if (!conhecidas.includes(k)) erros.push(`${k}: campo desconhecido`);

  escolha("objetivo", OBJETIVOS);
  escolha("pagamento", PAGAMENTOS);
  escolha("entrada_faixa", FAIXAS_ENTRADA);
  escolha("renda_faixa", FAIXAS_RENDA);
  escolha("parcela_faixa", FAIXAS_PARCELA);
  escolha("troca_espaco", TROCA_ESPACO);
  escolha("troca_lazer", TROCA_LAZER);
  if (e.usa_fgts !== undefined) {
    if (typeof e.usa_fgts === "boolean") r.usa_fgts = e.usa_fgts;
    else erros.push("usa_fgts: esperado sim ou não");
  }

  const permuta = objeto("permuta");
  if (permuta) {
    sobra(permuta, "permuta", ["tipo", "valor_faixa", "so_com_troca"]);
    if (!ids(TIPOS_DE_TROCA).has(permuta.tipo as string)) erros.push("permuta.tipo: opção inválida");
    else if (permuta.tipo === "nao") r.permuta = { tipo: "nao" };
    else {
      r.permuta = { tipo: permuta.tipo as string };
      if (permuta.valor_faixa !== undefined) {
        if (ids(FAIXAS_PERMUTA).has(permuta.valor_faixa as string)) r.permuta.valor_faixa = permuta.valor_faixa as string;
        else erros.push("permuta.valor_faixa: opção inválida");
      }
      if (permuta.so_com_troca !== undefined) {
        if (typeof permuta.so_com_troca === "boolean") r.permuta.so_com_troca = permuta.so_com_troca;
        else erros.push("permuta.so_com_troca: esperado sim ou não");
      }
    }
  }

  const formato = objeto("formato");
  if (formato) {
    sobra(formato, "formato", ["tipo", "andares", "local"]);
    r.formato = {};
    for (const dimensao of ["tipo", "andares", "local"] as const) {
      const v = formato[dimensao];
      if (v === undefined) continue;
      const validos = ids(FORMATOS[dimensao]);
      if (Array.isArray(v) && v.length <= validos.size && v.every((x) => validos.has(x as string))) r.formato[dimensao] = [...new Set(v as string[])];
      else erros.push(`formato.${dimensao}: opção inválida`);
    }
  }

  const familia = objeto("familia");
  if (familia) {
    sobra(familia, "familia", ["pessoas", "pet", "escada"]);
    const pessoas = familia.pessoas;
    if (!Number.isInteger(pessoas) || (pessoas as number) < 1 || (pessoas as number) > 10) erros.push("familia.pessoas: de 1 a 10");
    else {
      r.familia = { pessoas: pessoas as number };
      for (const k of ["pet", "escada"] as const) {
        if (familia[k] === undefined) continue;
        if (typeof familia[k] === "boolean") r.familia[k] = familia[k] as boolean;
        else erros.push(`familia.${k}: esperado sim ou não`);
      }
    }
  }

  const rotina = objeto("rotina");
  if (rotina) {
    sobra(rotina, "rotina", ["bairro", "mudar"]);
    r.rotina = {};
    if (rotina.bairro !== undefined) {
      const bairro = texto(rotina.bairro, 80);
      if (bairro) r.rotina.bairro = bairro;
      else erros.push("rotina.bairro: até 80 letras");
    }
    if (rotina.mudar !== undefined) {
      if (ids(QUANDO_MUDAR).has(rotina.mudar as string)) r.rotina.mudar = rotina.mudar as string;
      else erros.push("rotina.mudar: opção inválida");
    }
  }

  if (e.bairros_preferidos !== undefined) {
    const lista = e.bairros_preferidos;
    const limpos = Array.isArray(lista) && lista.length <= 10 ? lista.map((b) => texto(b, 80)) : null;
    if (limpos && limpos.every(Boolean)) r.bairros_preferidos = limpos as string[];
    else erros.push("bairros_preferidos: até 10 bairros de até 80 letras");
  }

  return erros.length ? { ok: false, erros } : { ok: true, respostas: r };
}

// Temperatura do lead pela pergunta "quando quer mudar".
export const temperaturaDoLead = (mudar: string | undefined): "quente" | "morno" | "frio" | null =>
  mudar === "ja" ? "quente" : mudar === "6_meses" ? "morno" : mudar === "1_ano" ? "frio" : null;
