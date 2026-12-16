// Imóvel do resultado: fotos, nota, preço, ficha, custo para morar, dinheiro na
// mão, tempo até o lugar informado e por que deu match
// (docs/match-design/Imovel.dc.html). Os números vêm do resultado do servidor.
import { useEffect, useRef, useState } from "react";
import { AnelDaNota, AvisoDeErro, BotaoVoltar, Carregando, FotoInteira, Link, linkDoImovelNoSite, nomeDoImovel, reais, Rodape, useTitulo } from "../comum.jsx";
import { useEstado } from "../estado.js";
import { carregarResultado, tratarErroDeSessao } from "../fluxo.js";
import { caminho, ir } from "../rotas.js";
import { Motivos } from "./Resultado.jsx";

const CORES = { parcela: "#003654", condominio: "#5a9bc0", iptu: "#94bf0b" };

function BarraDoCusto({ custo, sistema }) {
  const partes = [
    ["parcela", custo.parcela > 0 ? `1ª parcela${sistema ? ` (${sistema})` : ""}` : null, custo.parcela],
    ["condominio", "Condomínio", custo.condominio],
    ["iptu", "IPTU", custo.iptu_mensal],
  ].filter(([, rotulo]) => rotulo);
  const conhecidas = partes.filter(([, , v]) => v > 0);
  const soma = conhecidas.reduce((t, [, , v]) => t + v, 0);
  const descricao = partes.map(([, rotulo, v]) => `${rotulo} ${v === null ? "não informado" : reais(v)}`).join(", ");
  return (
    <>
      {soma > 0 && (
        <div className="m-barra-custo" role="img" aria-label={descricao}>
          {conhecidas.map(([id, , v]) => (
            <span key={id} style={{ width: `${Math.max(3, (v / soma) * 100)}%`, background: CORES[id] }} />
          ))}
        </div>
      )}
      {(custo.condominio === null || custo.iptu_mensal === null) && (
        <p className="m-nota-pequena">
          {custo.condominio === null && custo.iptu_mensal === null ? "Condomínio e IPTU não foram informados" : custo.condominio === null ? "O condomínio não foi informado" : "O IPTU não foi informado"}: o valor por mês pode ser maior. O corretor confirma na visita.
        </p>
      )}
      <dl className="m-legenda-custo">
        {partes.map(([id, rotulo, v]) => (
          <div key={id}>
            <span className="m-legenda-custo__ponto" style={{ background: CORES[id] }} aria-hidden="true" />
            <dt>{rotulo}</dt>
            <dd>{v === null ? <span className="m-nao-informado">não informado</span> : reais(v)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function Galeria({ imovel }) {
  const fotos = (imovel.fotos?.length ? imovel.fotos : [imovel.foto]).filter(Boolean);
  const trilho = useRef(null);
  const [vista, setVista] = useState(0);
  const suave = () => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
  const mostrar = (n) => trilho.current?.scrollTo({ left: n * trilho.current.clientWidth, behavior: suave() });
  const aoRolar = (e) => setVista(Math.round(e.currentTarget.scrollLeft / (e.currentTarget.clientWidth || 1)));
  return (
    <div className="m-galeria">
      <div className="m-galeria__trilho" ref={trilho} onScroll={aoRolar} tabIndex={0} aria-label="Fotos do imóvel">
        {fotos.length === 0 && <FotoInteira src={null} alt="Imóvel sem foto" />}
        {fotos.map((f, n) => (
          <FotoInteira key={f} src={f} alt={`Foto ${n + 1} de ${fotos.length}`} largura={640} altura={480} prioridade={n === 0} className="m-galeria__foto" />
        ))}
      </div>
      {fotos.length > 1 && (
        <div className="m-galeria__miniaturas">
          {fotos.map((f, n) => (
            <button key={f} type="button" className={n === vista ? "vista" : ""} aria-label={`Ver a foto ${n + 1} de ${fotos.length}`} aria-pressed={n === vista} onClick={() => mostrar(n)}>
              <img src={f} alt="" width="96" height="72" loading="lazy" decoding="async" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Imovel({ codigo }) {
  const { token, resultado, respostas, previa, vitrine } = useEstado();
  const [erro, setErro] = useState(null);
  const lista = [...(resultado?.matches ?? []), ...(resultado?.quase ?? [])];
  const imovel = lista.find((i) => i.codigo === codigo);
  useTitulo(imovel ? `${nomeDoImovel(imovel)} no ${imovel.bairro ?? "Campo Grande"}` : "Imóvel");

  useEffect(() => {
    if (!token) {
      ir(caminho(), { substituir: true });
      return;
    }
    if (!resultado) {
      carregarResultado().catch((e) => {
        if (!tratarErroDeSessao(e)) setErro(e);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!resultado) {
    return (
      <div className="m-tela m-tela--clara">
        <Carregando />
        <AvisoDeErro erro={erro} aoTentar={() => window.location.reload()} />
      </div>
    );
  }

  if (!imovel) {
    return (
      <div className="m-tela m-tela--clara m-sem-imovel">
        <h1 className="m-titulo">Esse imóvel não está nos seus matches</h1>
        <p className="m-ajuda">Pode ser que ele tenha sido vendido ou que suas respostas tenham mudado.</p>
        <Link para={caminho("resultado")} className="m-botao">Ver meus matches</Link>
      </div>
    );
  }

  const c = imovel.custo;
  const sistema = previa?.sistema === "PRICE" ? "Price" : previa?.sistema === "SAC" ? "SAC" : null;
  const ficha = [
    [imovel.dormitorios, imovel.dormitorios === 1 ? "quarto" : "quartos"],
    [imovel.suites, imovel.suites === 1 ? "suíte" : "suítes"],
    [imovel.vagas, imovel.vagas === 1 ? "vaga" : "vagas"],
    [imovel.area_construida ? Math.round(imovel.area_construida) : null, "m²"],
  ].filter(([v]) => v);
  const linkNoSite = linkDoImovelNoSite(vitrine?.empresa, imovel.codigo);

  async function compartilhar() {
    const dados = { title: `${nomeDoImovel(imovel)} no ${imovel.bairro ?? "Campo Grande"}`, text: "Olha este imóvel da LFG Imóveis:", url: linkNoSite };
    try {
      if (navigator.share) await navigator.share(dados);
      else window.open(`https://wa.me/?text=${encodeURIComponent(`${dados.text} ${dados.url}`)}`, "_blank", "noopener");
    } catch {
      // a pessoa fechou a janela de compartilhar
    }
  }

  return (
    <div className="m-tela m-imovel">
      <div className="m-imovel__fotos">
        <Galeria imovel={imovel} />
        <span className="m-imovel__voltar">
          <BotaoVoltar para={caminho("resultado")} rotulo="Voltar aos matches" claro />
        </span>
      </div>

      <div className="m-imovel__dados">
        <section className="m-imovel__cabeca">
          <div className="m-imovel__nome">
            <div>
              <h1 className="m-titulo m-titulo--medio">{nomeDoImovel(imovel)}</h1>
              <span className="m-imovel__bairro">{[imovel.bairro, imovel.cidade].filter(Boolean).join(", ")}</span>
            </div>
            <AnelDaNota nota={imovel.nota} tamanho={64} fundo={false} />
          </div>
          <p className="m-imovel__preco">{reais(imovel.preco)}</p>
          {imovel.grupo === "quase" && imovel.acima_do_limite && <p className="m-quase__acima">{imovel.acima_do_limite}% acima do seu limite</p>}
          {ficha.length > 0 && (
            <div className="m-ficha" style={{ gridTemplateColumns: `repeat(${ficha.length}, minmax(0, 1fr))` }}>
              {ficha.map(([v, rotulo]) => (
                <div key={rotulo}>
                  <span className="m-ficha__numero">{v}</span>
                  <span className="m-ficha__rotulo">{rotulo}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="m-imovel__custo">
          <div className="m-imovel__custo-topo">
            <h2 className="m-subtitulo">Para morar aqui</h2>
            <span className="m-imovel__mes">
              {reais(c.custo_mensal)}
              <span> /mês</span>
            </span>
          </div>
          <BarraDoCusto custo={c} sistema={sistema} />
        </section>

        <section className="m-caixa-cinza">
          <h2 className="m-caixa-cinza__titulo">Na mão, na hora da compra</h2>
          {c.entrada_usada > 0 && (
            <div className="m-caixa-cinza__linha">
              <span>{respostas?.usa_fgts ? "Entrada com FGTS" : respostas?.pagamento === "a_vista" ? "Pagamento à vista" : "Entrada"}</span>
              <b>{reais(c.entrada_usada)}</b>
            </div>
          )}
          <div className="m-caixa-cinza__linha">
            <span>ITBI, escritura e registro</span>
            <b>{reais(c.itbi + c.cartorio)}</b>
          </div>
          <div className="m-caixa-cinza__linha m-caixa-cinza__total">
            <span>Total</span>
            <b>{reais(c.dinheiro_na_mao)}</b>
          </div>
        </section>

        {imovel.minutos !== null && (
          <section className="m-caixa-cinza m-imovel__tempo">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#005d92" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" />
              <circle cx="12" cy="10" r="2.4" />
            </svg>
            <div>
              <span className="m-imovel__tempo-titulo">
                Cerca de {imovel.minutos} min do {resultado.bairro_informado ?? "lugar que você informou"}
              </span>
              <span className="m-imovel__tempo-texto">
                De carro, em horário comercial{imovel.localizacao_aproximada ? ". Localização aproximada, pelo centro do bairro." : "."}
              </span>
            </div>
          </section>
        )}

      </div>

      {(imovel.motivos?.a_favor?.length > 0 || imovel.motivos?.contra) && (
        <section className="m-por-que">
          <h2 className="m-por-que__titulo">Por que deu match</h2>
          <Motivos motivos={imovel.motivos} escuro />
        </section>
      )}

      <div className="m-imovel__fim">
        <p className="m-aviso-simulacao">{resultado.aviso}</p>
        <div className="m-acoes-fim">
          <Link para={caminho("visita", imovel.codigo)} className="m-botao">Quero visitar</Link>
          <div className="m-acoes-fim__linha">
            <Link para={`${caminho("visita", imovel.codigo)}?assunto=simular`} className="m-botao-borda">Simular com especialista</Link>
            <button type="button" className="m-botao-borda m-botao-borda--curto" onClick={compartilhar}>Compartilhar</button>
          </div>
          <a href={linkNoSite} target="_blank" rel="noopener" className="m-botao-texto">Ver no site da LFG</a>
        </div>
      </div>
      <Rodape />
    </div>
  );
}
