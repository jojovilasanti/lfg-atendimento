// Prévia financeira: até quanto a pessoa pode buscar, a parcela e como se
// chegou nesse valor (docs/match-design/Previa.dc.html). Tudo vem do servidor.
import { useEffect } from "react";
import { registrar } from "../api.js";
import { BotaoVoltar, emMil, Link, reais, Rodape, useTitulo } from "../comum.jsx";
import { useEstado } from "../estado.js";
import { caminho, ir } from "../rotas.js";
import { Enfeite } from "../tema.jsx";
import Vila from "../Vila.jsx";

export default function Previa() {
  const { previa, token, respostas } = useEstado();
  useTitulo("Quanto você pode buscar");

  useEffect(() => {
    if (!token) ir(caminho(), { substituir: true });
    else if (!previa) ir(caminho("prova", 1), { substituir: true });
    else registrar("previa_vista", { capacidade: previa.capacidade }, token);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!previa) return null;
  const aVista = previa.limitada_por === "a_vista";
  const comFgts = respostas?.usa_fgts === true;
  const pct = previa.comprometimento_renda ? Math.round(previa.comprometimento_renda * 100) : null;
  const linhas = [
    [comFgts ? "Entrada com FGTS" : aVista ? "Dinheiro guardado" : "Entrada", previa.composicao.entrada],
    ...(previa.composicao.permuta > 0 ? [["Valor da troca", previa.composicao.permuta]] : []),
    ...(!aVista ? [["Financiamento", previa.composicao.financiamento]] : []),
  ];
  const editar = (n) => `${caminho("prova", n)}?voltar=previa`;

  return (
    <div className="m-tela m-dupla m-previa">
      <section className="m-dupla__lado m-noite m-previa__topo">
        <Enfeite nome="Neve" />
        <div className="m-faixa">
          <BotaoVoltar para={caminho("prova", 10)} />
          <span className="m-previa__selo">Prova concluída</span>
          <span className="m-espaco-44" aria-hidden="true" />
          <Enfeite nome="Luzes" />
        </div>
        <p className="m-previa__chamada">Você pode buscar imóveis de até</p>
        <p className="m-previa__valor">{emMil(previa.capacidade)}</p>
        {!aVista && previa.parcela_max !== null && (
          <div className="m-previa__parcela">
            <span>
              Parcela perto de <b>{reais(previa.parcela_max)}</b> por mês
            </span>
            {pct !== null && (
              <>
                <div className="m-medidor" aria-hidden="true">
                  <span style={{ width: `${Math.min(100, pct)}%` }} />
                </div>
                <span className="m-previa__nota">Ocupa {pct}% da renda que você informou, o limite que os bancos costumam usar.</span>
              </>
            )}
          </div>
        )}
        {aVista && <p className="m-previa__nota">Compra à vista: sem parcela, só o que você tem guardado{previa.composicao.permuta > 0 ? " e a troca" : ""}.</p>}
        <Vila />
      </section>

      <div className="m-dupla__corpo">
        <section className="m-previa__conta">
          <h2 className="m-subtitulo">Como chegamos nesse valor</h2>
          <dl className="m-lista-valores">
            {linhas.map(([rotulo, valor]) => (
              <div key={rotulo}>
                <dt>{rotulo}</dt>
                <dd>{emMil(valor)}</dd>
              </div>
            ))}
            {previa.prazo_meses && (
              <div>
                <dt>Prazo e sistema</dt>
                <dd>
                  {previa.prazo_meses} meses, {previa.sistema === "PRICE" ? "Price" : "SAC"}
                </dd>
              </div>
            )}
            {previa.custos_da_compra > 0 && (
              <div>
                <dt>ITBI e cartório, à parte</dt>
                <dd>cerca de {reais(previa.custos_da_compra)}</dd>
              </div>
            )}
          </dl>
        </section>

        <section className="m-previa__alem">
          <h2 className="m-previa__alem-titulo">Dá para ir além com</h2>
          <div className="m-chips">
            <Link para={editar(3)} className="m-chip">Mais entrada</Link>
            <Link para={editar(5)} className="m-chip">Algo na troca</Link>
            {!aVista && <Link para={editar(4)} className="m-chip">Outra renda</Link>}
          </div>
        </section>

        <p className="m-aviso-simulacao">{previa.aviso}</p>

        <div className="m-acoes-fim">
          <Link para={caminho("curtir")} className="m-botao">Ver imóveis para curtir</Link>
          <Link
            para={caminho("resultado")} className="m-botao-texto"
            onClick={() => registrar("swipe_pulado", { onde: "previa" }, token)}
          >
            Pular e ver meus matches
          </Link>
        </div>
        <Rodape />
      </div>
    </div>
  );
}
