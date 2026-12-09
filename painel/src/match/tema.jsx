// TEMA DE NATAL DO MATCH — a única configuração.
// Para desligar: troque NATAL_LIGADO para false e publique o Match.
// Mesmo ligado, ele some sozinho depois de NATAL_ATE (a mesma data do site).
export const NATAL_LIGADO = true;
export const NATAL_ATE = "2027-01-04";

// Daqui para baixo não precisa mexer. Os enfeites ficam em natal/ e só são
// baixados depois que a página abriu; sem eles, o Match fica no layout normal.
import { useSyncExternalStore } from "react";

function natalAtivo() {
  if (import.meta.env.DEV && new URLSearchParams(window.location.search).get("natal") === "0") return false;
  return NATAL_LIGADO && Date.now() <= new Date(`${NATAL_ATE}T23:59:59-04:00`).getTime();
}

let enfeites = null;
const ouvintes = new Set();

function baixar() {
  import("./natal/enfeites.jsx")
    .then((m) => {
      enfeites = m;
      document.documentElement.dataset.tema = "natal";
      ouvintes.forEach((f) => f());
    })
    .catch(() => {
      // sem os enfeites, segue o layout normal
    });
}

export function prepararTema() {
  if (!natalAtivo()) return;
  const quandoDer = () => (window.requestIdleCallback ? window.requestIdleCallback(baixar, { timeout: 1500 }) : setTimeout(baixar, 300));
  if (document.readyState === "complete") quandoDer();
  else window.addEventListener("load", quandoDer, { once: true });
}

function useEnfeites() {
  return useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => ouvintes.delete(f);
    },
    () => enfeites,
  );
}

// Lugar de um enfeite nas telas: "Luzes", "Neve" ou "Gorro". Fora do Natal, nada.
export function Enfeite({ nome }) {
  const Peca = useEnfeites()?.[nome];
  return Peca ? <Peca /> : null;
}
