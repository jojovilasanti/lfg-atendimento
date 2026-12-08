// Entrada do match. No celular (docs/match-design/Main.dc.html): título, leque
// de fotos, Começar agora, perfis prontos e como funciona. A partir de 960 px,
// a página desktop (EntradaDesktop.jsx, docs/match-design/Desktop.dc.html).
import { useEffect, useState } from "react";
import { registrar } from "../api.js";
import { AvisoDeErro, ENDERECO_DO_SITE, Foto, fotosDoLeque, Link, Rodape, useTitulo, useTelaLarga } from "../comum.jsx";
import { mudarEstado, useEstado } from "../estado.js";
import { carregarVitrine, comecar, ORIGEM_VALIDA } from "../fluxo.js";
import { caminho } from "../rotas.js";
import EntradaDesktop from "./EntradaDesktop.jsx";

const PERFIS_DA_ENTRADA = [
  { id: "primeiro", titulo: "Primeiro imóvel", texto: "Com financiamento e FGTS", icone: <path d="M3 11l9-7 9 7M5 10v10h14V10" /> },
  { id: "familia", titulo: "A família cresceu", texto: "Mais quartos e mais espaço", icone: <><circle cx="8" cy="7" r="3" /><circle cx="17" cy="9" r="2.4" /><path d="M2.5 20c.6-3.6 2.8-5.5 5.5-5.5s4.9 1.9 5.5 5.5M13.5 16.2c.9-1.2 2.1-1.8 3.5-1.8 2.3 0 3.9 1.6 4.5 4.6" /></> },
  { id: "troca", titulo: "Trocar de imóvel", texto: "Dando o seu como parte", icone: <path d="M4 8h13l-3-3M20 16H7l3 3" /> },
  { id: "investir", titulo: "Investir", texto: "Comprar para alugar", icone: <path d="M3 17l6-6 4 4 8-8M15 7h6v6" /> },
];

// O que as duas versões da entrada fazem igual: guardar a origem, contar a
// visita, carregar a vitrine e começar a prova (livre ou por um perfil).
function useInicio() {
  const { vitrine, token, respostas } = useEstado();
  const [erro, setErro] = useState(null);
  const [comecando, setComecando] = useState(null);
  const busca = new URLSearchParams(window.location.search);
  const expirou = busca.get("expirou") === "1";

  useEffect(() => {
    const origem = (busca.get("origem") ?? "").toLowerCase();
    if (ORIGEM_VALIDA.test(origem)) mudarEstado({ origem });
    registrar("entrada_vista", ORIGEM_VALIDA.test(origem) ? { origem } : null);
    carregarVitrine().catch(setErro);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function iniciar(perfil = null) {
    if (comecando) return;
    setComecando(perfil ?? "livre");
    setErro(null);
    try {
      await comecar(perfil);
    } catch (e) {
      setErro(e);
      setComecando(null);
    }
  }

  const emAndamento = Boolean(token && Object.keys(respostas ?? {}).length > 0);
  return { vitrine, erro, comecando, iniciar, expirou, emAndamento };
}

export default function Entrada() {
  const larga = useTelaLarga();
  const inicio = useInicio();
  useTitulo(null);
  return larga ? <EntradaDesktop {...inicio} /> : <EntradaCelular {...inicio} />;
}

function EntradaCelular({ vitrine, erro, comecando, iniciar, expirou, emAndamento }) {
  const leque = fotosDoLeque(vitrine);

  return (
    <div className="m-tela m-tela--clara m-entrada">
      <section className="m-topo-escuro m-entrada__topo">
        <div className="m-linha-topo">
          <img src="/logo-lfg-branca.png" alt="LFG Imóveis" width="80" height="32" className="m-logo" />
          <a href={vitrine?.empresa?.endereco_site ?? ENDERECO_DO_SITE} className="m-link-discreto m-link-discreto--escuro">
            Voltar ao site
          </a>
        </div>
        <h1 className="m-entrada__titulo">Descubra o Imóvel Ideal para a sua vida!</h1>
        <p className="m-topo-escuro__texto">Responda dez perguntas, curta alguns imóveis e veja os da LFG que cabem no seu bolso, com o custo real por mês.</p>
        <div className="m-leque" aria-hidden="true">
          <span className="m-leque__foto m-leque__foto--esquerda"><Foto src={leque[1]?.foto} largura={180} altura={230} /></span>
          <span className="m-leque__foto m-leque__foto--direita"><Foto src={leque[2]?.foto} largura={180} altura={230} /></span>
          <span className="m-leque__foto m-leque__foto--meio"><Foto src={leque[0]?.foto} largura={200} altura={270} prioridade /></span>
          <span className="m-leque__selo">
            <span className="m-leque__nota">92</span>
            Combina com você
          </span>
        </div>
        {expirou && <p className="m-aviso-claro">Sua sessão terminou. Comece de novo: leva uns 4 minutos.</p>}
        <AvisoDeErro erro={erro} escuro />
        {emAndamento && (
          <Link para={caminho("resultado")} className="m-botao m-botao--borda-clara">Continuar de onde parei</Link>
        )}
        <button type="button" className="m-botao" onClick={() => iniciar()} disabled={Boolean(comecando)}>
          {comecando === "livre" ? "Abrindo…" : emAndamento ? "Começar de novo" : "Começar agora"}
        </button>
        <p className="m-entrada__nota">
          Sem cadastro. Leva uns 4 minutos.{vitrine?.total ? ` ${vitrine.total} imóveis da LFG à venda.` : ""}
        </p>
      </section>

      <section className="m-painel-claro m-entrada__perfis">
        <h2 className="m-subtitulo">Comece pelo seu momento</h2>
        <p className="m-ajuda">A prova já vem com as respostas certas para o seu caso.</p>
        <nav aria-label="Perfis" className="m-perfis">
          {PERFIS_DA_ENTRADA.map((p) => (
            <button key={p.id} type="button" className="m-perfil" onClick={() => iniciar(p.id)} disabled={Boolean(comecando)}>
              <span className="m-perfil__icone">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#005d92" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  {p.icone}
                </svg>
              </span>
              <span className="m-perfil__texto">
                <span className="m-perfil__titulo">{comecando === p.id ? "Abrindo…" : p.titulo}</span>
                <span className="m-perfil__descricao">{p.texto}</span>
              </span>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#7d93a2" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 6l6 6-6 6" />
              </svg>
            </button>
          ))}
        </nav>
      </section>

      <section className="m-entrada__como">
        <h2 className="m-subtitulo">Como funciona</h2>
        <ol className="m-passos">
          <li><span>1</span><p><b>Você responde</b> sobre dinheiro, família e rotina. Só faixas, nunca o valor exato.</p></li>
          <li><span>2</span><p><b>Você curte</b> as fotos que te agradam.</p></li>
          <li><span className="m-passos__verde">3</span><p><b>A gente mostra</b> os imóveis que dão match, com o custo real por mês.</p></li>
        </ol>
      </section>
      <Rodape />
    </div>
  );
}
