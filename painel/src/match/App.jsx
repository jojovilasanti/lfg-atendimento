// Telas do match, escolhidas pelo endereço (rotas.js).
import { useEffect } from "react";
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

export default function App() {
  const { tela, parametro } = useRota();
  // CRECI do rodapé e bairros da prova (vitrine em cache por 1 hora).
  useEffect(() => {
    carregarVitrine().catch(() => {});
  }, []);
  return (
    <main className={`m-app m-app--${tela}`} key={`${tela}/${parametro ?? ""}`}>
      <Tela />
    </main>
  );
}
