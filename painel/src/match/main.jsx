// Match LFG: área pública em /match (docs/match/ESPECIFICACAO.md). Entrada
// própria do Vite, separada do painel: não carrega o código nem o login dele.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { carregarVitrine } from "./fluxo.js";
import "./match.css";
import { prepararTema } from "./tema.jsx";

// A vitrine já sai pedindo enquanto a tela é montada: a foto da entrada chega antes.
carregarVitrine().catch(() => {});
prepararTema();
// As letras da marca entram sem travar a abertura (match/index.html); até lá valem as de reserva, com a mesma largura.
document.getElementById("fontes")?.setAttribute("media", "all");

createRoot(document.getElementById("match")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
