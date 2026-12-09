// Prova: uma pergunta por tela, barra de 10 segmentos, Voltar e Continuar
// (docs/match-design/Prova.dc.html). Textos e opções vêm de prova.ts, o mesmo
// arquivo que o servidor usa para conferir as respostas.
import {
  FAIXAS_ENTRADA, FAIXAS_PERMUTA, FAIXAS_RENDA, FORMATOS, OBJETIVOS, PAGAMENTOS, PERGUNTAS, QUANDO_MUDAR, TIPOS_DE_TROCA, TROCA_ESPACO, TROCA_LAZER,
} from "@match-prova";
import { useEffect, useId, useState } from "react";
import { AvisoDeErro, BotaoVoltar, Link, useTitulo } from "../comum.jsx";
import { useEstado } from "../estado.js";
import { carregarVitrine, salvarRespostas, tratarErroDeSessao } from "../fluxo.js";
import { caminho, ir } from "../rotas.js";
import { Enfeite } from "../tema.jsx";
import Vila from "../Vila.jsx";

const pulaRenda = (r) => r.pagamento === "a_vista";
const proxima = (n, r) => (n === 3 && pulaRenda(r) ? 5 : n + 1);
const anterior = (n, r) => (n === 5 && pulaRenda(r) ? 3 : n - 1);

// Ajuda curta da pergunta 3 quando a pessoa vai usar o FGTS.
const AJUDA_COM_FGTS = "Pode somar o FGTS. Esse valor só serve para calcular o que cabe no seu bolso.";

function Opcoes({ opcoes, valor, aoEscolher, rotulo }) {
  return (
    <div role="radiogroup" aria-label={rotulo} className="m-opcoes">
      {opcoes.map((o) => (
        <button
          key={o.id} type="button" role="radio" aria-checked={valor === o.id}
          className={`m-opcao${valor === o.id ? " m-opcao--marcada" : ""}`} onClick={() => aoEscolher(o.id)}
        >
          <span className="m-opcao__marca" aria-hidden="true">
            {valor === o.id && (
              <svg className="m-opcao__certo" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#003654" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
            )}
          </span>
          {o.rotulo}
        </button>
      ))}
    </div>
  );
}

function Caixa({ marcado, aoMudar, children }) {
  return (
    <label className="m-caixa">
      <input type="checkbox" checked={marcado} onChange={(e) => aoMudar(e.target.checked)} />
      {children}
    </label>
  );
}

function SimOuNao({ rotulo, valor, aoMudar }) {
  return (
    <div className="m-simnao">
      <span className="m-simnao__rotulo">{rotulo}</span>
      <div className="m-simnao__botoes" role="radiogroup" aria-label={rotulo}>
        {[
          [true, "Sim"],
          [false, "Não"],
        ].map(([v, texto]) => (
          <button key={texto} type="button" role="radio" aria-checked={valor === v} className={`m-pilula${valor === v ? " m-pilula--marcada" : ""}`} onClick={() => aoMudar(v)}>
            {texto}
          </button>
        ))}
      </div>
    </div>
  );
}

const ICONES_DO_FORMATO = {
  casa: <path d="M3 11l9-7 9 7M5 10v10h14V10M10 20v-6h4v6" />,
  apartamento: <path d="M5 21V4h10v17M15 9h4v12M8 8h1M11 8h1M8 12h1M11 12h1M8 16h1M11 16h1M3 21h18" />,
  terrea: <path d="M2 20h20M4 20v-8l8-6 8 6v8" />,
  sobrado: <path d="M3 21h18M5 21V9l7-5 7 5v12M5 14h14M10 21v-4h4v4" />,
  condominio: <path d="M3 21V10l4-3 4 3v11M13 21V6l4-3 4 3v15M1 21h22" />,
  rua: <path d="M4 21L8 3M20 21L16 3M12 5v2M12 11v2M12 17v2" />,
};

function Formato({ valor, aoMudar }) {
  const grupos = [
    ["tipo", "Tipo"],
    ["andares", "Andares"],
    ["local", "Onde"],
  ];
  const alternar = (grupo, id) => {
    const atual = valor[grupo] ?? [];
    const novo = atual.includes(id) ? atual.filter((x) => x !== id) : [...atual, id];
    aoMudar({ ...valor, [grupo]: novo });
  };
  return (
    <div className="m-formato">
      {grupos.map(([grupo, titulo]) => (
        <fieldset key={grupo} className="m-formato__grupo">
          <legend className="m-formato__titulo">{titulo}</legend>
          <div className="m-formato__cartoes">
            {FORMATOS[grupo].map((o) => {
              const marcado = (valor[grupo] ?? []).includes(o.id);
              return (
                <button key={o.id} type="button" aria-pressed={marcado} className={`m-cartao-opcao${marcado ? " m-cartao-opcao--marcado" : ""}`} onClick={() => alternar(grupo, o.id)}>
                  <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    {ICONES_DO_FORMATO[o.id]}
                  </svg>
                  {o.rotulo}
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}

function Contador({ valor, aoMudar, minimo = 1, maximo = 10 }) {
  return (
    <div className="m-contador">
      <span className="m-contador__rotulo">Pessoas, contando você</span>
      <div className="m-contador__botoes">
        <button type="button" aria-label="Menos uma pessoa" disabled={valor <= minimo} onClick={() => aoMudar(valor - 1)}>
          −
        </button>
        <output aria-live="polite">{valor}</output>
        <button type="button" aria-label="Mais uma pessoa" disabled={valor >= maximo} onClick={() => aoMudar(valor + 1)}>
          +
        </button>
      </div>
    </div>
  );
}

// Estado inicial de cada pergunta a partir do que já foi respondido.
function rascunhoInicial(n, r) {
  switch (n) {
    case 1: return { objetivo: r.objetivo };
    case 2: return { pagamento: r.pagamento };
    case 3: return { entrada_faixa: r.entrada_faixa, usa_fgts: r.usa_fgts ?? r.pagamento === "financiamento_fgts" };
    case 4: return { renda_faixa: r.renda_faixa };
    case 5: return { permuta: { tipo: r.permuta?.tipo, valor_faixa: r.permuta?.valor_faixa, so_com_troca: r.permuta?.so_com_troca ?? false } };
    case 6: return { formato: r.formato ?? {} };
    case 7: return { familia: { pessoas: r.familia?.pessoas ?? 2, pet: r.familia?.pet ?? false, escada: r.familia?.escada ?? false } };
    case 8: return { troca_espaco: r.troca_espaco };
    case 9: return { troca_lazer: r.troca_lazer };
    case 10: return { rotina: { bairro: r.rotina?.bairro ?? "", mudar: r.rotina?.mudar } };
    default: return {};
  }
}

// O que vai para o servidor (sem campos vazios) e se dá para continuar.
function respostaPronta(n, d) {
  switch (n) {
    case 1: return d.objetivo ? { objetivo: d.objetivo } : null;
    case 2: return d.pagamento ? { pagamento: d.pagamento } : null;
    case 3: return d.entrada_faixa ? { entrada_faixa: d.entrada_faixa, usa_fgts: Boolean(d.usa_fgts) } : null;
    case 4: return d.renda_faixa ? { renda_faixa: d.renda_faixa } : null;
    case 5: {
      const p = d.permuta;
      if (!p.tipo) return null;
      if (p.tipo === "nao") return { permuta: { tipo: "nao" } };
      return p.valor_faixa ? { permuta: { tipo: p.tipo, valor_faixa: p.valor_faixa, so_com_troca: Boolean(p.so_com_troca) } } : null;
    }
    case 6: {
      const f = Object.fromEntries(Object.entries(d.formato).filter(([, v]) => v?.length));
      return { formato: f };
    }
    case 7: return { familia: d.familia };
    case 8: return d.troca_espaco ? { troca_espaco: d.troca_espaco } : null;
    case 9: return d.troca_lazer ? { troca_lazer: d.troca_lazer } : null;
    case 10: {
      const bairro = d.rotina.bairro.replace(/\s+/g, " ").trim().slice(0, 80);
      return d.rotina.mudar ? { rotina: { ...(bairro ? { bairro } : {}), mudar: d.rotina.mudar } } : null;
    }
    default: return null;
  }
}

function Corpo({ n, rascunho, mudar, bairros, idBairros }) {
  const pergunta = PERGUNTAS[n - 1];
  const campo = (chave) => (valor) => mudar({ ...rascunho, [chave]: valor });
  switch (n) {
    case 1: return <Opcoes opcoes={OBJETIVOS} valor={rascunho.objetivo} aoEscolher={campo("objetivo")} rotulo={pergunta.titulo} />;
    case 2: return <Opcoes opcoes={PAGAMENTOS} valor={rascunho.pagamento} aoEscolher={campo("pagamento")} rotulo={pergunta.titulo} />;
    case 3:
      return (
        <>
          <Opcoes opcoes={FAIXAS_ENTRADA} valor={rascunho.entrada_faixa} aoEscolher={campo("entrada_faixa")} rotulo="Valor da entrada" />
          <Caixa marcado={Boolean(rascunho.usa_fgts)} aoMudar={campo("usa_fgts")}>Vou usar o FGTS na entrada</Caixa>
        </>
      );
    case 4: return <Opcoes opcoes={FAIXAS_RENDA} valor={rascunho.renda_faixa} aoEscolher={campo("renda_faixa")} rotulo="Renda da família por mês" />;
    case 5: {
      const p = rascunho.permuta;
      const mudarTroca = (campos) => mudar({ ...rascunho, permuta: { ...p, ...campos } });
      return (
        <>
          <Opcoes opcoes={TIPOS_DE_TROCA} valor={p.tipo} aoEscolher={(tipo) => mudarTroca({ tipo })} rotulo={pergunta.titulo} />
          {p.tipo && p.tipo !== "nao" && (
            <div className="m-subpergunta">
              <h2 className="m-subpergunta__titulo">Quanto vale, mais ou menos?</h2>
              <Opcoes opcoes={FAIXAS_PERMUTA} valor={p.valor_faixa} aoEscolher={(valor_faixa) => mudarTroca({ valor_faixa })} rotulo="Valor aproximado da troca" />
              <Caixa marcado={Boolean(p.so_com_troca)} aoMudar={(so_com_troca) => mudarTroca({ so_com_troca })}>Só compro se aceitarem a troca</Caixa>
            </div>
          )}
        </>
      );
    }
    case 6: return <Formato valor={rascunho.formato} aoMudar={campo("formato")} />;
    case 7: {
      const f = rascunho.familia;
      const mudarFamilia = (campos) => mudar({ ...rascunho, familia: { ...f, ...campos } });
      return (
        <div className="m-familia">
          <Contador valor={f.pessoas} aoMudar={(pessoas) => mudarFamilia({ pessoas })} />
          <SimOuNao rotulo="Tem pet?" valor={f.pet} aoMudar={(pet) => mudarFamilia({ pet })} />
          <SimOuNao rotulo="Alguém tem dificuldade com escada?" valor={f.escada} aoMudar={(escada) => mudarFamilia({ escada })} />
        </div>
      );
    }
    case 8: return <Opcoes opcoes={TROCA_ESPACO} valor={rascunho.troca_espaco} aoEscolher={campo("troca_espaco")} rotulo={pergunta.titulo} />;
    case 9: return <Opcoes opcoes={TROCA_LAZER} valor={rascunho.troca_lazer} aoEscolher={campo("troca_lazer")} rotulo={pergunta.titulo} />;
    case 10: {
      const r = rascunho.rotina;
      const mudarRotina = (campos) => mudar({ ...rascunho, rotina: { ...r, ...campos } });
      return (
        <div className="m-rotina">
          <div className="m-campo">
            <label htmlFor="m-bairro" className="m-campo__rotulo">Bairro onde você trabalha ou estuda</label>
            <input
              id="m-bairro" className="m-campo__entrada" type="text" list={idBairros} autoComplete="off" maxLength={80}
              placeholder="Por exemplo, Centro" value={r.bairro} onChange={(e) => mudarRotina({ bairro: e.target.value })}
            />
            <datalist id={idBairros}>
              {bairros.map((b) => (
                <option key={b} value={b} />
              ))}
            </datalist>
            <span className="m-campo__ajuda">Se não quiser dizer, pode deixar em branco.</span>
          </div>
          <h2 className="m-subpergunta__titulo">Quando quer mudar?</h2>
          <Opcoes opcoes={QUANDO_MUDAR} valor={r.mudar} aoEscolher={(mudar) => mudarRotina({ mudar })} rotulo="Quando quer mudar" />
        </div>
      );
    }
    default: return null;
  }
}

export default function Prova({ numero }) {
  const { respostas, token, vitrine } = useEstado();
  const n = Number.isInteger(numero) && numero >= 1 && numero <= 10 ? numero : 1;
  const pergunta = PERGUNTAS[n - 1];
  const voltarParaPrevia = new URLSearchParams(window.location.search).get("voltar") === "previa";
  const [rascunho, setRascunho] = useState(() => rascunhoInicial(n, respostas));
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState(null);
  const idBairros = useId();
  useTitulo(`Pergunta ${n} de 10`);

  useEffect(() => {
    setRascunho(rascunhoInicial(n, respostas));
    setErro(null);
    // só ao trocar de pergunta
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n]);

  useEffect(() => {
    if (!token) ir(caminho(), { substituir: true });
  }, [token]);

  useEffect(() => {
    if (n === 10) carregarVitrine().catch(() => {});
  }, [n]);

  const pronta = respostaPronta(n, rascunho);

  async function continuar() {
    if (!pronta || salvando) return;
    setSalvando(true);
    setErro(null);
    try {
      const r = await salvarRespostas(pronta, n);
      // Perfil pronto: pula para a próxima pergunta ainda em branco.
      const seguinte = r.proxima_pergunta && r.proxima_pergunta > n ? r.proxima_pergunta : proxima(n, r.respostas);
      if ((voltarParaPrevia && r.previa) || n === 10 || r.proxima_pergunta === null) ir(caminho("previa"));
      else ir(caminho("prova", seguinte));
    } catch (e) {
      if (!tratarErroDeSessao(e)) setErro(e);
    } finally {
      setSalvando(false);
    }
  }

  const ajuda = n === 3 && rascunho.usa_fgts ? AJUDA_COM_FGTS : pergunta.ajuda;
  const voltar = n === 1 ? caminho() : voltarParaPrevia ? caminho("previa") : caminho("prova", anterior(n, respostas));

  return (
    <div className="m-tela m-dupla m-prova">
      <div className="m-dupla__lado m-noite">
        <Enfeite nome="Neve" />
        <header className="m-prova__topo">
          <div className="m-prova__linha">
            <BotaoVoltar para={voltar} claro />
            <span className="m-prova__contagem">Pergunta {n} de 10</span>
            <Link para={caminho()} className="m-link-discreto">
              Sair
            </Link>
          </div>
          <div role="progressbar" aria-label="Progresso da prova" aria-valuemin={1} aria-valuemax={10} aria-valuenow={n} className="m-progresso">
            {PERGUNTAS.map((p) => (
              <span key={p.numero} className={p.numero < n ? "m-progresso--feito" : p.numero === n ? "m-progresso--agora" : ""} />
            ))}
          </div>
        </header>
        <section className="m-prova__pergunta">
          <h1 className="m-titulo">{pergunta.titulo}</h1>
          <p className="m-ajuda">{ajuda}</p>
        </section>
        <Vila />
      </div>

      <div className="m-dupla__corpo">
        <div className="m-prova__corpo">
          <Corpo n={n} rascunho={rascunho} mudar={setRascunho} bairros={vitrine?.bairros ?? []} idBairros={idBairros} />
        </div>

        <Vila className="m-vila--clara" />
        <div className="m-prova__rodape">
          <AvisoDeErro erro={erro} />
          <button type="button" className="m-botao" disabled={!pronta || salvando} onClick={continuar}>
            {salvando ? "Salvando…" : voltarParaPrevia ? "Refazer a conta" : n === 10 ? "Ver o resultado da prova" : "Continuar"}
          </button>
        </div>
      </div>
    </div>
  );
}
