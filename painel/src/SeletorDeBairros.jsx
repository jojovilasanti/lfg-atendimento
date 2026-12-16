import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BotaoFechar, useEhCelular, useFecharAoTocarFora, useFecharComEsc } from "./comum.jsx";
import { semAcento } from "./imoveis.js";

// Escolher vários bairros: etiquetas com X, pesquisa sem acento e caixas de marcar.
// Muda na hora (como o site); "Aplicar" só fecha. No celular abre de baixo para cima.
// opcoes: [{ chave, nome, qtd }]; valor: lista de chaves; contar(Set) → nº de imóveis.
export default function SeletorDeBairros({ opcoes, valor, aoMudar, contar, rotulo = "Bairros", vazio = "Todos os bairros" }) {
  const celular = useEhCelular();
  const [aberto, setAberto] = useState(false);
  const [termo, setTermo] = useState("");
  const raiz = useRef(null);
  const pesquisa = useRef(null);
  const botao = useRef(null);
  const id = useId();
  const escolhidos = new Set(valor);
  const nomeDe = (chave) => opcoes.find((o) => o.chave === chave)?.nome ?? chave;
  const lista = valor.filter((c) => opcoes.some((o) => o.chave === c));

  const fechar = (voltarFoco = true) => {
    setAberto(false);
    if (voltarFoco) botao.current?.focus();
  };
  useFecharComEsc(aberto, fechar);
  useFecharAoTocarFora(raiz, aberto && !celular, () => fechar(false));
  useEffect(() => {
    if (!aberto) return undefined;
    setTermo("");
    if (!celular) pesquisa.current?.focus();
    if (!celular) return undefined;
    document.body.classList.add("sem-rolagem");
    return () => document.body.classList.remove("sem-rolagem");
  }, [aberto, celular]);

  const trocar = (chave, marcado) => aoMudar(marcado ? [...lista, chave] : lista.filter((c) => c !== chave));
  const tirar = (chave) => aoMudar(lista.filter((c) => c !== chave));
  const filtro = semAcento(termo);
  const visiveis = opcoes.filter((o) => !filtro || semAcento(o.nome).includes(filtro));
  const quantos = contar ? contar(escolhidos) : null;

  const etiqueta = (chave) => (
    <span key={chave} className="seletor-etiqueta">
      <span>{nomeDe(chave)}</span>
      <button type="button" aria-label={`Tirar ${nomeDe(chave)}`} onClick={(e) => { e.stopPropagation(); tirar(chave); }}>×</button>
    </span>
  );

  const gaveta = (
    <>
      {celular && <div className="seletor-fundo" onClick={() => fechar()} />}
      <div className={`seletor-painel${celular ? " gaveta" : ""}`} role="dialog" aria-label="Escolher bairros">
          <div className="seletor-cabeca">
            <b>Bairros</b>
            <BotaoFechar aoFechar={() => fechar()} rotulo="Fechar bairros" />
          </div>
          <input
            ref={pesquisa}
            type="search"
            className="seletor-pesquisa"
            placeholder="Digite o nome do bairro"
            aria-label="Pesquisar bairro"
            value={termo}
            onChange={(e) => setTermo(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
          />
          {lista.length > 0 && (
            <div className="seletor-escolhidos">
              {lista.map(etiqueta)}
              <button type="button" className="seletor-limpar" onClick={() => aoMudar([])}>Limpar</button>
            </div>
          )}
          <ul className="seletor-lista">
            {visiveis.map((o) => (
              <li key={o.chave}>
                <label>
                  <input type="checkbox" checked={escolhidos.has(o.chave)} onChange={(e) => trocar(o.chave, e.target.checked)} />
                  <span>{o.nome}</span>
                  {o.qtd != null && <small>{o.qtd}</small>}
                </label>
              </li>
            ))}
          </ul>
          {!visiveis.length && <p className="seletor-nada">Nenhum bairro com esse nome.</p>}
          <div className="seletor-rodape">
            <button type="button" className="link-botao" disabled={!lista.length} onClick={() => aoMudar([])}>Limpar</button>
            <button type="button" className="botao seletor-aplicar" onClick={() => fechar()}>
              {quantos == null ? "Aplicar" : `Aplicar (${quantos} ${quantos === 1 ? "imóvel" : "imóveis"})`}
            </button>
          </div>
      </div>
    </>
  );

  return (
    <div className={`seletor-bairros${aberto ? " aberto" : ""}`} ref={raiz}>
      <span className="seletor-rotulo" id={`${id}-rotulo`}>{rotulo}</span>
      <div className="seletor-campo">
        {lista.length > 0 && (
          <span className="seletor-etiquetas">
            {etiqueta(lista[0])}
            {lista.length > 1 && <span className="seletor-mais">+{lista.length - 1}</span>}
          </span>
        )}
        <button
          type="button"
          ref={botao}
          className="seletor-abrir"
          aria-haspopup="dialog"
          aria-expanded={aberto}
          aria-labelledby={`${id}-rotulo`}
          onClick={() => (aberto ? fechar() : setAberto(true))}
        >
          <span>{lista.length ? "" : vazio}</span>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
        </button>
      </div>
      {aberto && (celular ? createPortal(<>{gaveta}</>, document.body) : gaveta)}
    </div>
  );
}
