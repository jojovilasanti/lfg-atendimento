// Bairros escritos de jeitos diferentes viram um só (igual ao site, vps/site/gerar.py).
// Maiúsculas, acentos e espaços a chave já ignora; nomes realmente diferentes vêm
// da tabela bairros_equivalentes (o gestor junta em Imóveis). O imóvel não muda.

const MINUSCULAS_NO_NOME = new Set(["de", "da", "do", "das", "dos", "e"]);
const ROMANO = /^(?:i{1,3}|iv|vi{0,3}|ix|x)$/;

const limpar = (nome) => String(nome ?? "").replace(/\s+/g, " ").trim();

export function slugDoBairro(nome) {
  return String(nome ?? "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}

export function nomeEmTitulo(nome) {
  return limpar(nome).toLowerCase().split(" ")
    .map((p, n) => (ROMANO.test(p) ? p.toUpperCase() : n && MINUSCULAS_NO_NOME.has(p) ? p : p.slice(0, 1).toUpperCase() + p.slice(1)))
    .join(" ");
}

// equivalentes: linhas da tabela ({ de_chave, para_nome }).
// Devolve { chaveDe(nome), nomeDe(chave), lista: [{ chave, nome, grafias, qtd }] }.
export function montarBairros(imoveis, equivalentes = []) {
  const troca = new Map();
  const preferidos = new Map();
  for (const item of equivalentes) {
    const de = slugDoBairro(item.de_chave ?? item.de);
    const para = slugDoBairro(item.para_nome ?? item.para);
    if (de && para && de !== para) {
      troca.set(de, para);
      preferidos.set(para, limpar(item.para_nome ?? item.para));
    }
  }
  const chaveDe = (nome) => {
    let chave = slugDoBairro(nome);
    for (let n = 0; n < 3 && troca.has(chave); n += 1) chave = troca.get(chave);
    return chave;
  };
  const formas = new Map();
  for (const imovel of imoveis) {
    const nome = limpar(imovel.bairro);
    if (!nome) continue;
    const chave = chaveDe(nome);
    if (!formas.has(chave)) formas.set(chave, new Map());
    const grafias = formas.get(chave);
    grafias.set(nome, (grafias.get(nome) ?? 0) + 1);
  }
  const maisUsada = (pares) => pares.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1))[0][0];
  const nomes = new Map();
  for (const [chave, grafias] of formas) {
    const pares = [...grafias];
    const boas = pares.filter(([n]) => n !== n.toUpperCase());
    const preferido = preferidos.get(chave);
    if (preferido && preferido !== preferido.toUpperCase()) nomes.set(chave, preferido);
    else if (boas.length) nomes.set(chave, maisUsada(boas));
    else nomes.set(chave, nomeEmTitulo(maisUsada(pares)));
  }
  const lista = [...formas].map(([chave, grafias]) => ({
    chave,
    nome: nomes.get(chave),
    grafias: [...grafias.keys()],
    qtd: [...grafias.values()].reduce((a, b) => a + b, 0),
  })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const nomeDe = (chave) => nomes.get(chave) ?? chave;
  return { chaveDe, nomeDe, lista };
}
