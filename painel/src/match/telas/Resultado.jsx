// Resultado: "Deu match com N imóveis", cartões com anel da nota, preço, custo
// por mês, motivos e ponto fraco; "Quase dentro do orçamento"; mandar no
// WhatsApp (docs/match-design/Resultado.dc.html).
import { useEffect, useState } from "react";
import { registrar } from "../api.js";
import {
  AnelDaNota, AvisoDeErro, Carregando, emMil, Foto, FotoInteira, IconeAtencao, IconeCerto, Link, linkDoImovelNoSite, Marca, nomeDoImovel, reais, resumoDoImovel, Rodape, useTitulo,
} from "../comum.jsx";
import { lerEstado, mudarEstado, useEstado } from "../estado.js";
import { carregarResultado, tratarErroDeSessao } from "../fluxo.js";
import { caminho, ir } from "../rotas.js";
import { Enfeite } from "../tema.jsx";
import Vila from "../Vila.jsx";
import Celebracao from "./Celebracao.jsx";

function CartaoDoMatch({ imovel, posicao, melhor }) {
  const destino = caminho("imovel", imovel.codigo);
  return (
    <Link para={destino} className={`m-match${melhor ? " m-match--melhor" : ""}`} onClick={() => registrar("imovel_aberto", { codigo: imovel.codigo, posicao, nota: imovel.nota }, lerEstado().token)}>
      <FotoInteira src={imovel.foto} alt={`${nomeDoImovel(imovel)} no ${imovel.bairro ?? ""}`} largura={358} altura={224} prioridade={posicao === 1} className="m-match__foto" />
      <div className="m-match__corpo">
        <div className="m-match__cabeca">
          <div className="m-match__nome">
            {melhor && <span className="m-match__selo">Seu melhor match</span>}
            <span className="m-match__titulo">{nomeDoImovel(imovel)}</span>
            <span className="m-match__resumo">{resumoDoImovel(imovel)}</span>
          </div>
          <AnelDaNota nota={imovel.nota} fundo={false} />
        </div>
        <div className="m-match__valores">
          <div>
            <span className="m-rotulo-pequeno">Preço</span>
            <span className="m-valor">{emMil(imovel.preco)}</span>
          </div>
          <div className="m-match__mes">
            <span className="m-rotulo-pequeno m-rotulo-pequeno--verde">Para morar, por mês</span>
            <span className="m-valor">{reais(imovel.custo.custo_mensal)}</span>
          </div>
        </div>
        <Motivos motivos={imovel.motivos} />
      </div>
    </Link>
  );
}

export function Motivos({ motivos, escuro = false }) {
  const aFavor = motivos?.a_favor ?? [];
  if (!aFavor.length && !motivos?.contra) return null;
  return (
    <ul className={`m-motivos${escuro ? " m-motivos--escuro" : ""}`}>
      {aFavor.map((m) => (
        <li key={m.bloco}>
          <IconeCerto cor={escuro ? "#b9e03a" : "#5c7a10"} />
          {m.texto}
        </li>
      ))}
      {motivos.contra && (
        <li className="m-motivos__contra">
          <IconeAtencao cor={escuro ? "#f0b84d" : "#a06a00"} />
          {motivos.contra.texto}
        </li>
      )}
    </ul>
  );
}

function CartaoQuase({ imovel, posicao }) {
  return (
    <Link para={caminho("imovel", imovel.codigo)} className="m-quase" onClick={() => registrar("imovel_aberto", { codigo: imovel.codigo, posicao, nota: imovel.nota, grupo: "quase" }, lerEstado().token)}>
      <Foto src={imovel.foto} alt="" largura={92} altura={80} className="m-quase__foto" />
      <div className="m-quase__texto">
        <span className="m-quase__titulo">{nomeDoImovel(imovel)}</span>
        <span className="m-quase__resumo">
          {[imovel.bairro, emMil(imovel.preco)].filter(Boolean).join(", ")}
        </span>
        {imovel.acima_do_limite && <span className="m-quase__acima">{imovel.acima_do_limite}% acima do seu limite</span>}
      </div>
    </Link>
  );
}

// Texto para o WhatsApp: os imóveis e o link do site, sem renda nem entrada.
function textoParaCompartilhar(lista, empresa) {
  const linhas = lista.map((i) => `• ${nomeDoImovel(i)} no ${i.bairro ?? "Campo Grande"}, ${emMil(i.preco)} (${i.nota} de match)\n${linkDoImovelNoSite(empresa, i.codigo)}`);
  return `Meus matches na LFG Imóveis:\n\n${linhas.join("\n\n")}\n\nFaça o seu: ${window.location.origin}${caminho()}`;
}

export default function Resultado() {
  const { token, previa, resultado, vitrine, celebrado } = useEstado();
  const [erro, setErro] = useState(null);
  const [carregando, setCarregando] = useState(!resultado);
  const total = resultado ? resultado.matches.length : 0;
  useTitulo(resultado ? `Deu match com ${total} ${total === 1 ? "imóvel" : "imóveis"}` : "Seus matches");

  async function carregar(refazer = false) {
    setCarregando(true);
    setErro(null);
    try {
      await carregarResultado({ refazer });
    } catch (e) {
      if (!tratarErroDeSessao(e)) setErro(e);
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    if (!token) ir(caminho(), { substituir: true });
    else if (!previa) ir(caminho("prova", 1), { substituir: true });
    else carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const matches = resultado?.matches ?? [];
  const quase = resultado?.quase ?? [];
  const vazio = resultado && matches.length === 0;
  let titulo = "Seus matches";
  let subtitulo = "";
  if (resultado) {
    if (matches.length > 0) {
      titulo = `Deu match com ${matches.length} ${matches.length === 1 ? "imóvel" : "imóveis"}`;
      subtitulo = resultado.parcela_max !== null
        ? `${matches.length === 1 ? "Ele cabe" : "Todos cabem"} na sua parcela de até ${reais(resultado.parcela_max)} por mês.`
        : `${matches.length === 1 ? "Ele cabe" : "Todos cabem"} no valor de até ${emMil(resultado.capacidade)}.`;
    } else if (quase.length > 0) {
      titulo = "Ainda não deu match";
      subtitulo = `Nenhum imóvel bateu tudo o que você pediu até ${emMil(resultado.capacidade)}. Mas ${quase.length === 1 ? "este chega" : "estes chegam"} perto.`;
    } else {
      titulo = "Ainda não deu match";
      subtitulo = `Não achamos, agora, um imóvel da LFG até ${emMil(resultado.capacidade)} com o que você pediu.`;
    }
  }

  function compartilhar() {
    registrar("matches_compartilhados", { matches: matches.length }, token);
    const texto = textoParaCompartilhar(matches.length ? matches : quase, vitrine?.empresa);
    window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, "_blank", "noopener");
  }

  // Resultado novo: comemora uma vez e depois mostra a lista.
  if (matches.length > 0 && !carregando && celebrado !== resultado.calculado_em) {
    return (
      <Celebracao
        imovel={matches[0]} total={matches.length}
        aoContinuar={() => {
          mudarEstado({ celebrado: resultado.calculado_em });
          window.scrollTo(0, 0);
        }}
      />
    );
  }

  return (
    <div className="m-tela m-resultado">
      <section className="m-noite m-resultado__topo">
        <Enfeite nome="Neve" />
        <div className="m-faixa">
          <Marca largura={96} />
          <Link para={caminho("prova", 1)} className="m-link-discreto m-link-discreto--escuro">
            Refazer a prova
          </Link>
          <Enfeite nome="Luzes" />
        </div>
        <h1 className="m-titulo m-titulo--grande">{titulo}</h1>
        {subtitulo && <p className="m-topo-escuro__texto">{subtitulo}</p>}
        {resultado?.parametros_de_teste && <p className="m-teste">Teste interno: taxas de exemplo, não são as da LFG.</p>}
      </section>

      <div className="m-resultado__lista">
        {carregando && <Carregando texto="Calculando seus matches" />}
        <AvisoDeErro erro={erro} aoTentar={() => carregar(true)} />
        {matches.map((m, n) => (
          <CartaoDoMatch key={m.codigo} imovel={m} posicao={n + 1} melhor={n === 0} />
        ))}
        {vazio && quase.length === 0 && (
          <div className="m-vazio">
            <p>Dá para tentar com mais entrada, um imóvel na troca ou outro formato de imóvel. A gente também avisa quando entrar um imóvel com o seu perfil.</p>
            <Link para={`${caminho("prova", 3)}?voltar=previa`} className="m-botao">Mudar minhas respostas</Link>
          </div>
        )}
        {resultado?.bairro_informado && resultado.bairro_encontrado === false && (
          <p className="m-nota-pequena">Não encontramos o bairro “{resultado.bairro_informado}” no mapa, então o tempo até lá ficou de fora da nota.</p>
        )}
      </div>

      {quase.length > 0 && (
        <section className="m-resultado__quase">
          <h2 className="m-subtitulo">Quase dentro do orçamento</h2>
          <p className="m-resultado__quase-texto">Com um pouco mais de entrada, {quase.length === 1 ? "este também entra" : "estes também entram"}.</p>
          <div className="m-resultado__quase-lista">
            {quase.map((q, n) => (
              <CartaoQuase key={q.codigo} imovel={q} posicao={matches.length + n + 1} />
            ))}
          </div>
        </section>
      )}

      {resultado && (matches.length > 0 || quase.length > 0) && (
        <div className="m-acoes-fim">
          <button type="button" className="m-botao m-botao--escuro" onClick={compartilhar}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7" />
              <path d="M12 3v12M7 8l5-5 5 5" />
            </svg>
            Mandar meus matches no WhatsApp
          </button>
          <span className="m-nota-pequena m-centro">Notas e custos são estimativas a partir das suas respostas.</span>
        </div>
      )}
      {matches.length + quase.length === 0 && <Vila className="m-vila--clara" />}
      <Rodape />
    </div>
  );
}
