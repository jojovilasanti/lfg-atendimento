// Match LFG: área pública em /match (docs/match/ESPECIFICACAO.md). Entrada
// própria do Vite, separada do painel: não carrega o código nem o login dele.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./match.css";

createRoot(document.getElementById("match")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
