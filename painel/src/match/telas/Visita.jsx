// Pedido de visita: resumo do imóvel, nome, WhatsApp, aceite da LGPD e tela de
// confirmação (docs/match-design/Contato.dc.html). O servidor cria o lead pela
// mesma porta do formulário do site (captador, rodízio, bolsão) e só responde "ok".
import { useState } from "react";
import { chamar } from "../api.js";
import { AvisoDeErro, BotaoVoltar, emMil, FotoInteira, Link, nomeDoImovel, Rodape, useTitulo } from "../comum.jsx";
import { useEstado } from "../estado.js";
import { tratarErroDeSessao } from "../fluxo.js";
import { caminho } from "../rotas.js";
import { Enfeite } from "../tema.jsx";
import Vila from "../Vila.jsx";

// (67) 9 9999-0000 enquanto a pessoa digita.
function mascaraDoWhatsapp(texto) {
  const d = texto.replace(/\D/g, "").slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : "";
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 3)} ${d.slice(3, 7)}-${d.slice(7)}`;
}

export default function Visita({ codigo }) {
  const { token, resultado } = useEstado();
  const imovel = [...(resultado?.matches ?? []), ...(resultado?.quase ?? [])].find((i) => i.codigo === codigo);
  const [nome, setNome] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [aceite, setAceite] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState(null);
  const [pronto, setPronto] = useState(false);
  useTitulo(pronto ? "Pedido recebido" : "Quero visitar");

  const digitos = whatsapp.replace(/\D/g, "");
  const valido = nome.trim().length >= 2 && digitos.length >= 10 && aceite;

  async function enviar(e) {
    e.preventDefault();
    if (!valido || enviando) return;
    setEnviando(true);
    setErro(null);
    try {
      const assunto = new URLSearchParams(window.location.search).get("assunto");
      await chamar("visita", { codigo, nome: nome.trim(), whatsapp: digitos, aceite_lgpd: true, ...(assunto ? { assunto } : {}) }, token);
      setPronto(true);
      window.scrollTo(0, 0);
    } catch (falha) {
      if (!tratarErroDeSessao(falha)) setErro(falha);
    } finally {
      setEnviando(false);
    }
  }

  if (pronto) {
    return (
      <div className="m-tela m-noite m-visita--pronto">
        <Enfeite nome="Neve" />
        <Vila />
        <section className="m-visita__recado">
          <span className="m-visita__ok" aria-hidden="true">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#003654" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </span>
          <h1 className="m-titulo">Pedido recebido!</h1>
          <p className="m-topo-escuro__texto">A LFG vai chamar você no WhatsApp para marcar o melhor horário.</p>
          <Link para={caminho("resultado")} className="m-botao">Ver meus outros matches</Link>
        </section>
        <Rodape escuro />
      </div>
    );
  }

  return (
    <div className="m-tela m-dupla m-visita">
      <section className="m-dupla__lado m-noite m-visita__topo">
        <Enfeite nome="Neve" />
        <BotaoVoltar para={imovel ? caminho("imovel", codigo) : caminho("resultado")} rotulo="Voltar ao imóvel" />
        <h1 className="m-titulo">Bora conhecer de perto?</h1>
        <p className="m-topo-escuro__texto">Deixe seu contato. A LFG chama você no WhatsApp para marcar o melhor horário.</p>
        {imovel && (
          <div className="m-visita__imovel">
            <FotoInteira src={imovel.foto} alt="" largura={420} altura={260} className="m-visita__foto" />
            <div>
              <span className="m-visita__nome">{nomeDoImovel(imovel)}</span>
              <span className="m-visita__resumo">{[imovel.bairro, emMil(imovel.preco)].filter(Boolean).join(", ")}</span>
              <span className="m-visita__nota">{imovel.nota} de match</span>
            </div>
          </div>
        )}
        <Vila />
      </section>

      <div className="m-dupla__corpo">
        <form className="m-formulario" onSubmit={enviar} noValidate>
          <div className="m-campo">
            <label htmlFor="m-nome" className="m-campo__rotulo">Seu nome</label>
            <input id="m-nome" className="m-campo__entrada" type="text" autoComplete="name" maxLength={80} placeholder="Como podemos te chamar" value={nome} onChange={(e) => setNome(e.target.value)} />
          </div>
          <div className="m-campo">
            <label htmlFor="m-whatsapp" className="m-campo__rotulo">WhatsApp</label>
            <input
              id="m-whatsapp" className="m-campo__entrada" type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="(67) 9 0000-0000"
              value={whatsapp} onChange={(e) => setWhatsapp(mascaraDoWhatsapp(e.target.value))}
            />
          </div>
          <label className="m-aceite">
            <input type="checkbox" checked={aceite} onChange={(e) => setAceite(e.target.checked)} />
            <span>
              Autorizo a LFG a usar minhas respostas e meu contato para me atender.{" "}
              <a href={caminho("privacidade")} target="_blank" rel="noopener">Ver a política de privacidade</a>
            </span>
          </label>
          <AvisoDeErro erro={erro} />
          <button type="submit" className="m-botao" disabled={!valido || enviando}>
            {enviando ? "Enviando…" : "Quero visitar"}
          </button>
          <span className="m-nota-pequena m-centro">Seus dados não são compartilhados com terceiros.</span>
        </form>
        <Vila className="m-vila--clara" />
        <Rodape />
      </div>
    </div>
  );
}
