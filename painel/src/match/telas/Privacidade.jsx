// Como o match usa os dados. Rascunho com o que o sistema faz de fato; o texto
// final da política é uma decisão em aberto do gestor (especificação).
import { BotaoVoltar, Rodape, useTitulo } from "../comum.jsx";
import { useEstado } from "../estado.js";
import { caminho } from "../rotas.js";

export default function Privacidade() {
  const { vitrine } = useEstado();
  const empresa = vitrine?.empresa?.nome ?? "LFG Imóveis";
  useTitulo("Privacidade");
  return (
    <div className="m-tela m-tela--clara m-privacidade">
      <header className="m-prova__topo">
        <div className="m-prova__linha">
          <BotaoVoltar para={caminho()} claro />
          <span className="m-prova__contagem">Privacidade</span>
          <span className="m-espaco-44" aria-hidden="true" />
        </div>
      </header>
      <article className="m-texto-longo">
        <h1 className="m-titulo">Como o Match usa seus dados</h1>
        <h2>O que guardamos</h2>
        <p>As respostas da prova e os imóveis que você curtiu. Renda, entrada e valor da troca são guardados só em faixas, nunca o valor exato. Nome e WhatsApp só entram se você pedir uma visita.</p>
        <h2>Para que usamos</h2>
        <p>Para calcular os imóveis que combinam com você e, se você pedir uma visita, para a {empresa} entrar em contato e atender você.</p>
        <h2>Por quanto tempo</h2>
        <p>Quem não pede visita tem as respostas apagadas depois de 30 dias. Quem pede visita vira um atendimento da {empresa}, como os pedidos feitos pelo site.</p>
        <h2>Com quem compartilhamos</h2>
        <p>Com ninguém fora da {empresa}. O link de resultado que você manda no WhatsApp mostra os imóveis, sem a sua renda nem a sua entrada.</p>
        <h2>Seus direitos</h2>
        <p>Você pode pedir para ver, corrigir ou apagar seus dados a qualquer momento, pelos contatos do site da {empresa}.</p>
      </article>
      <Rodape />
    </div>
  );
}
