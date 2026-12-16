// Telas do match, escolhidas pelo endereço (rotas.js).
import { useEffect, useRef } from "react";
import { carregarVitrine } from "./fluxo.js";
import { useRota } from "./rotas.js";
import Curtir from "./telas/Curtir.jsx";
import Entrada from "./telas/Entrada.jsx";
import Imovel from "./telas/Imovel.jsx";
import Previa from "./telas/Previa.jsx";
import Privacidade from "./telas/Privacidade.jsx";
import Prova from "./telas/Prova.jsx";
import Resultado from "./telas/Resultado.jsx";
import Visita from "./telas/Visita.jsx";

function Tela() {
  const { tela, parametro } = useRota();
  switch (tela) {
    case "prova": return <Prova numero={Number(parametro)} />;
    case "previa": return <Previa />;
    case "curtir": return <Curtir />;
    case "resultado": return <Resultado />;
    case "imovel": return <Imovel codigo={parametro} />;
    case "visita": return <Visita codigo={parametro} />;
    case "privacidade": return <Privacidade />;
    default: return <Entrada />;
  }
}

// Para onde a tela nova entra: da direita quando avança, da esquerda quando volta.
const ORDEM = ["entrada", "prova", "previa", "curtir", "resultado", "imovel", "visita", "privacidade"];
const posicao = (tela, parametro) => ORDEM.indexOf(tela) * 100 + (tela === "prova" ? Number(parametro) || 0 : 0);

export default function App() {
  const { tela, parametro } = useRota();
  const chave = `${tela}/${parametro ?? ""}`;
  const passada = useRef(null);
  const aqui = posicao(tela, parametro);
  if (passada.current?.chave !== chave) {
    passada.current = { chave, aqui, entra: !passada.current ? "abre" : aqui >= passada.current.aqui ? "avanca" : "volta" };
  }
  // CRECI do rodapé e bairros da prova (vitrine em cache por 1 hora).
  useEffect(() => {
    carregarVitrine().catch(() => {});
  }, []);
  return (
    <main className={`m-app m-app--${tela} m-app--${passada.current.entra}`} key={chave}>
      <Tela />
    </main>
  );
}
