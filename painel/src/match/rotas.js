// Endereços do match: /match, /match/prova/3, /match/previa, /match/curtir,
// /match/resultado, /match/imovel/<código>, /match/visita/<código> e
// /match/privacidade. Usa o histórico do navegador, sem biblioteca.
import { useSyncExternalStore } from "react";

const BASE = "/match";

function rotaAtual() {
  const caminho = window.location.pathname.replace(/\/+$/, "");
  const partes = caminho.startsWith(BASE) ? caminho.slice(BASE.length).split("/").filter(Boolean) : [];
  return { tela: partes[0] ?? "entrada", parametro: partes[1] ? decodeURIComponent(partes[1]) : null, busca: new URLSearchParams(window.location.search) };
}

let atual = rotaAtual();
const ouvintes = new Set();
const avisar = () => {
  atual = rotaAtual();
  ouvintes.forEach((f) => f());
};
window.addEventListener("popstate", avisar);

export const caminho = (tela = "", parametro = null) => `${BASE}${tela ? `/${tela}` : ""}${parametro !== null ? `/${encodeURIComponent(parametro)}` : ""}`;

// Troca de tela: sobe para o topo, como uma página nova.
export function ir(destino, { substituir = false } = {}) {
  if (destino === window.location.pathname + window.location.search) return;
  window.history[substituir ? "replaceState" : "pushState"](null, "", destino);
  window.scrollTo(0, 0);
  avisar();
}

export function useRota() {
  return useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => ouvintes.delete(f);
    },
    () => atual,
  );
}

// Clique num link interno sem recarregar a página (Ctrl/Cmd abre em outra aba).
export function aoClicarNoLink(evento, destino) {
  if (evento.defaultPrevented || evento.button !== 0 || evento.metaKey || evento.ctrlKey || evento.shiftKey || evento.altKey) return;
  evento.preventDefault();
  ir(destino);
}
