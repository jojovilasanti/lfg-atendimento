// Progresso do match guardado no navegador (spec: "o progresso fica salvo no
// navegador até o pedido de visita"). Só o que o servidor devolveu: token da
// sessão, respostas, prévia, cartões do swipe e resultado.
import { useSyncExternalStore } from "react";

const CHAVE = "lfg-match";
const VAZIO = { token: null, sessao_id: null, respostas: {}, previa: null, swipe: null, resultado: null, origem: null, vitrine: null };

function ler() {
  try {
    const salvo = JSON.parse(localStorage.getItem(CHAVE) ?? "null");
    return salvo && typeof salvo === "object" ? { ...VAZIO, ...salvo } : { ...VAZIO };
  } catch {
    return { ...VAZIO };
  }
}

let atual = ler();
const ouvintes = new Set();

export function mudarEstado(campos) {
  atual = { ...atual, ...(typeof campos === "function" ? campos(atual) : campos) };
  try {
    localStorage.setItem(CHAVE, JSON.stringify(atual));
  } catch {
    // navegador sem espaço ou em modo privado: segue só na memória
  }
  ouvintes.forEach((f) => f());
}

// Começar de novo: apaga a sessão, mantém a origem e a vitrine.
export function esquecerSessao() {
  mudarEstado((e) => ({ ...VAZIO, origem: e.origem, vitrine: e.vitrine }));
}

export const lerEstado = () => atual;

export function useEstado() {
  return useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => ouvintes.delete(f);
    },
    () => atual,
  );
}
