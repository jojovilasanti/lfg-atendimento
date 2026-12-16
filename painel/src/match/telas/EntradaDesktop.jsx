// Página de entrada no computador, com a cara do site: topo marinho com a ficha
// de um imóvel, vitrine, exemplos por perfil, os quatro passos, o custo real e
// o convite final.
// Fotos, notas e custos vêm da vitrine do servidor (estoque da LFG de hoje); o
// navegador só escolhe o que mostrar.
import { EXEMPLOS, FAIXAS_ENTRADA, FAIXAS_PERMUTA, FAIXAS_RENDA, FORMATOS, OBJETIVOS, PAGAMENTOS, PERGUNTAS, TIPOS_DE_TROCA, TROCA_ESPACO, TROCA_LAZER } from "@match-prova";
import { useState } from "react";
import { registrar } from "../api.js";
import { AnelDaNota, AvisoDeErro, emMil, ENDERECO_DO_SITE, FichaDoMatch, Foto, IconeCerto, imoveisDosExemplos, imovelEmDestaque, Link, linkDoImovelNoSite, Marca, nomeDoImovel, reais } from "../comum.jsx";
import { caminho } from "../rotas.js";
import { Enfeite } from "../tema.jsx";
import Vila from "../Vila.jsx";

const PERFIS = ["primeiro", "familia", "troca", "investir"];
const PERFIL_INICIAL = "familia";

const rotuloDe = (lista, id) => lista.find((o) => o.id === id)?.rotulo ?? null;

// "a casa térrea em condomínio", "o apartamento", "o sobrado"
function nomeComArtigo(i) {
  const nome = nomeDoImovel(i).toLowerCase();
  return `${/^(apartamento|sobrado)/.test(nome) ? "o" : "a"} ${nome}`;
}
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

// "3 quartos, 1 suíte, 2 vagas"
function detalheDoImovel(i) {
  const partes = [];
  if (i.dormitorios) partes.push(plural(i.dormitorios, "quarto", "quartos"));
  if (i.suites) partes.push(plural(i.suites, "suíte", "suítes"));
  if (i.vagas) partes.push(plural(i.vagas, "vaga", "vagas"));
  return partes.join(", ");
}

// As respostas prontas de cada perfil (prova.ts), em perguntas curtas.
function linhasDoExemplo(perfil) {
  const r = EXEMPLOS[perfil] ?? {};
  const linhas = [];
  const juntar = (lista, ids) => (ids ?? []).map((id) => rotuloDe(lista, id)).filter(Boolean).join(" ou ");
  if (r.objetivo) linhas.push(["Para que é o imóvel?", rotuloDe(OBJETIVOS, r.objetivo)]);
  if (r.pagamento) linhas.push(["Como vai pagar?", rotuloDe(PAGAMENTOS, r.pagamento)]);
  if (r.entrada_faixa) linhas.push(["Quanto tem de entrada?", rotuloDe(FAIXAS_ENTRADA, r.entrada_faixa)]);
  if (r.renda_faixa) linhas.push(["Renda da família por mês", rotuloDe(FAIXAS_RENDA, r.renda_faixa)]);
  if (r.permuta && r.permuta.tipo !== "nao") {
    linhas.push(["O que dá na troca?", [rotuloDe(TIPOS_DE_TROCA, r.permuta.tipo), rotuloDe(FAIXAS_PERMUTA, r.permuta.valor_faixa)?.toLowerCase()].filter(Boolean).join(", ")]);
  }
  if (r.familia?.pessoas) linhas.push(["Quantas pessoas vão morar?", plural(r.familia.pessoas, "pessoa", "pessoas")]);
  if (r.formato?.tipo?.length) linhas.push(["Casa ou apartamento?", juntar(FORMATOS.tipo, r.formato.tipo)]);
  if (r.troca_espaco) linhas.push(["O que pesa mais?", rotuloDe(TROCA_ESPACO, r.troca_espaco)]);
  else if (r.troca_lazer) linhas.push(["O que pesa mais?", rotuloDe(TROCA_LAZER, r.troca_lazer)]);
  return linhas.slice(0, 6);
}

function Topo({ vitrine, iniciar, comecando, erro, expirou, emAndamento, destaque }) {
  return (
    <section className="m-d-topo m-noite">
      <Enfeite nome="Neve" />
      <Vila />
      <nav aria-label="Principal" className="m-d-nav">
        <Marca largura={120} />
        <div className="m-d-nav__links">
          <a href="#imoveis">Imóveis</a>
          <a href="#exemplos">Exemplos</a>
          <a href="#como">Como funciona</a>
          <a href="#custo">O custo real</a>
          <a href={vitrine?.empresa?.endereco_site ?? ENDERECO_DO_SITE}>Voltar ao site</a>
        </div>
        <Enfeite nome="Luzes" />
      </nav>
      <div className="m-d-heroi">
        <div className="m-d-heroi__texto">
          <h1 className="m-d-heroi__titulo">Descubra o imóvel ideal para a sua vida</h1>
          <p className="m-d-heroi__apoio">Responda dez perguntas, curta alguns imóveis e veja os da LFG que cabem no seu bolso, com o custo real por mês.</p>
          {expirou && <p className="m-aviso-claro">Sua sessão terminou. Comece de novo: leva uns 4 minutos.</p>}
          <AvisoDeErro erro={erro} escuro />
          <div className="m-d-heroi__botoes">
            <button type="button" className="m-d-botao" onClick={() => iniciar()} disabled={Boolean(comecando)}>
              {comecando === "livre" ? "Abrindo…" : emAndamento ? "Começar de novo" : "Começar agora"}
            </button>
            {emAndamento ? (
              <Link para={caminho("resultado")} className="m-d-botao m-d-botao--borda">Continuar de onde parei</Link>
            ) : (
              <a href="#como" className="m-d-botao m-d-botao--borda">Ver como funciona</a>
            )}
          </div>
          <p className="m-d-heroi__nota">
            Sem cadastro. Leva uns 4 minutos.{vitrine?.total ? ` ${vitrine.total} imóveis da LFG à venda.` : ""}
          </p>
        </div>
        <FichaDoMatch imovel={destaque} />
      </div>
    </section>
  );
}

function Vitrine({ vitrine, iniciar }) {
  const faixa = vitrine?.faixa ?? [];
  return (
    <section id="imoveis" className="m-d-secao m-d-largura">
      <div className="m-d-cabeca m-d-cabeca--linha">
        <div>
          <h2 className="m-d-titulo">À venda na LFG agora</h2>
          <p className="m-d-apoio">A prova mostra quais destes cabem no seu bolso.</p>
        </div>
        <button type="button" className="m-d-link" onClick={() => iniciar()}>Descobrir os meus</button>
      </div>
      <div className="m-d-faixa">
          {(faixa.length ? faixa.slice(0, 8) : Array.from({ length: 4 }, () => null)).map((i, n) =>
            i ? (
              <a key={i.codigo} href={linkDoImovelNoSite(vitrine?.empresa, i.codigo)} className="m-d-cartao" target="_blank" rel="noopener">
                <Foto src={i.foto} alt={`${nomeDoImovel(i)} no ${i.bairro ?? "Campo Grande"}`} largura={320} altura={220} />
                <span className="m-d-cartao__texto">
                  <b>{nomeDoImovel(i)}</b>
                  <span>{[i.bairro, i.dormitorios ? plural(i.dormitorios, "quarto", "quartos") : null].filter(Boolean).join(", ")}</span>
                  <span className="m-d-cartao__preco">{emMil(i.preco)}</span>
                </span>
              </a>
            ) : (
              <span key={n} className="m-d-cartao m-d-cartao--vazio" aria-hidden="true" />
            ),
          )}
      </div>
    </section>
  );
}

function Exemplos({ vitrine, iniciar, comecando }) {
  const [perfil, setPerfil] = useState(PERFIL_INICIAL);
  const exemplo = vitrine?.exemplos?.[perfil];
  const imovel = exemplo?.imoveis?.[0];
  const linhas = linhasDoExemplo(perfil);

  function trocar(p) {
    if (p === perfil) return;
    setPerfil(p);
    registrar("exemplo_trocado", { perfil: p });
  }

  return (
    <section id="exemplos" className="m-d-secao m-d-largura">
      <div className="m-d-cabeca">
        <h2 className="m-d-titulo">Veja um exemplo antes de começar</h2>
        <p className="m-d-apoio">Escolha um perfil e veja como a prova vira uma recomendação.</p>
      </div>
      <div role="group" aria-label="Perfis de exemplo" className="m-d-perfis">
        {PERFIS.map((p) => (
          <button key={p} type="button" aria-pressed={p === perfil} className="m-d-perfil" onClick={() => trocar(p)}>
            {vitrine?.exemplos?.[p]?.rotulo ?? p}
          </button>
        ))}
      </div>
      <div className="m-d-painel">
        <div className="m-d-exemplos__respostas">
          <ol className="m-d-respostas">
            {linhas.map(([pergunta, resposta]) => (
              <li key={pergunta}>
                <span className="m-d-respostas__pergunta">{pergunta}</span>
                <span className="m-d-respostas__resposta">{resposta}</span>
              </li>
            ))}
          </ol>
          <p className="m-d-exemplos__mais">E mais: tipo de imóvel, bairros e tempo até o trabalho, para a nota sair certa.</p>
          <button type="button" className="m-d-botao m-d-botao--escuro" onClick={() => iniciar(perfil)} disabled={Boolean(comecando)}>
            {comecando === perfil ? "Abrindo…" : "Fazer a prova com este perfil"}
          </button>
        </div>

        <div className="m-d-recomendacao" aria-live="polite">
          {imovel ? (
            <>
              <div className="m-d-recomendacao__foto">
                <Foto key={imovel.codigo} src={imovel.foto} alt={`${nomeDoImovel(imovel)} no ${imovel.bairro ?? "Campo Grande"}`} largura={600} altura={272} />
              </div>
              <div className="m-d-recomendacao__corpo">
                <div className="m-d-recomendacao__linha">
                  <div>
                    <span className="m-d-recomendacao__titulo">{nomeDoImovel(imovel)}</span>
                    <span className="m-d-recomendacao__detalhe">{[imovel.bairro, detalheDoImovel(imovel)].filter(Boolean).join(", ")}</span>
                  </div>
                  <AnelDaNota nota={imovel.nota} fundo={false} />
                </div>
                <div className="m-d-recomendacao__valores">
                  {imovel.custo && <span><span>Custo por mês</span><b>{reais(imovel.custo.custo_mensal)}</b></span>}
                  <span><span>Preço</span><b>{emMil(imovel.preco)}</b></span>
                  {exemplo?.capacidade > 0 && <span><span>Pode buscar até</span><b>{emMil(exemplo.capacidade)}</b></span>}
                </div>
                {imovel.motivo && <p className="m-d-recomendacao__motivo"><IconeCerto />{imovel.motivo}</p>}
                <a href={linkDoImovelNoSite(vitrine?.empresa, imovel.codigo)} className="m-d-recomendacao__link" target="_blank" rel="noopener">
                  Ver este imóvel no site
                </a>
              </div>
            </>
          ) : (
            <p className="m-d-recomendacao__vazio">{vitrine ? "Nenhum imóvel do estoque encaixa neste exemplo agora." : "Carregando o exemplo…"}</p>
          )}
        </div>
      </div>
      <p className="m-d-letra-miuda">Exemplo com respostas prontas, calculado com os imóveis da LFG de hoje. {vitrine?.aviso ?? ""}</p>
    </section>
  );
}

const PASSOS = [
  { titulo: "Você responde a prova", texto: "Dez perguntas sobre dinheiro, família e rotina, uma por tela. Com isso o sistema calcula quanto cabe no seu bolso." },
  { titulo: "Você curte o que gosta", texto: "Passe ou curta fotos de imóveis da LFG. Cada curtida ensina ao sistema o seu gosto: piscina, quintal, condomínio." },
  { titulo: "Você recebe seus matches", texto: "Os imóveis do estoque da LFG que combinam com você, com nota de 0 a 100, o porquê e o custo para morar por mês." },
  { titulo: "A LFG chama você", texto: "Pediu visita? A equipe da LFG recebe o seu perfil e fala com você no WhatsApp, já sabendo o que você procura." },
];

// Telas de mentira dentro do celular, uma por passo.
function TelaDoCelular({ passo, vitrine, destaque }) {
  const curtir = (vitrine?.faixa ?? []).find((i) => i.foto && i.codigo !== destaque?.codigo);
  const pergunta = PERGUNTAS.find((p) => p.chave === "entrada_faixa");
  const telas = [
    <div key="prova" className="m-d-cel m-d-cel--prova">
      <span className="m-d-cel__barra" aria-hidden="true">{Array.from({ length: 10 }, (_, n) => <span key={n} className={n < 2 ? "feita" : n === 2 ? "atual" : ""} />)}</span>
      <span className="m-d-cel__pergunta">{pergunta?.titulo}</span>
      {FAIXAS_ENTRADA.slice(0, 4).map((f, n) => <span key={f.id} className={`m-d-cel__opcao${n === 2 ? " escolhida" : ""}`}>{f.rotulo}</span>)}
      <Vila className="m-vila--clara" />
      <span className="m-d-cel__botao">Continuar</span>
    </div>,
    <div key="curtir" className="m-d-cel m-d-cel--curtir">
      <span className="m-d-cel__curtiu">Curtiu?</span>
      <span className="m-d-cel__foto">
        <Foto src={curtir?.foto} largura={270} altura={390} />
        {curtir && <span className="m-d-cel__legenda"><b>{nomeDoImovel(curtir)}{curtir.dormitorios ? `, ${plural(curtir.dormitorios, "quarto", "quartos")}` : ""}</b><span>{curtir.bairro}</span></span>}
      </span>
      <span className="m-d-cel__gestos">
        <span className="m-d-cel__passar"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></span>
        <span className="m-d-cel__curtir"><svg width="22" height="22" viewBox="0 0 24 24" fill="#003654" aria-hidden="true"><path d="M12 20s-7.5-4.4-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.6-7.5 10-7.5 10z" /></svg></span>
      </span>
    </div>,
    <div key="matches" className="m-d-cel m-d-cel--matches">
      <span className="m-d-cel__topo">Deu match com {vitrine?.exemplos?.[destaque?.perfil]?.imoveis?.length ?? 3} imóveis</span>
      <span className="m-d-cel__match">
        <Foto src={destaque?.foto} largura={274} altura={150} />
        <span className="m-d-cel__match-corpo">
          <span className="m-d-cel__match-linha"><b>{destaque ? nomeDoImovel(destaque) : "Casa"}</b><span className="m-d-cel__nota">{destaque?.nota ?? ""}</span></span>
          {destaque?.custo && <span className="m-d-cel__custo">{reais(destaque.custo.custo_mensal)} por mês para morar</span>}
        </span>
      </span>
      <span className="m-d-cel__fantasma" />
    </div>,
    <div key="whatsapp" className="m-d-cel m-d-cel--whatsapp">
      <span className="m-d-cel__app">WhatsApp</span>
      <span className="m-d-cel__msg">Oi! Vi que {destaque ? `${nomeComArtigo(destaque)} no bairro ${destaque.bairro}` : "o imóvel"} deu match com você. Quer visitar no sábado de manhã?</span>
      <span className="m-d-cel__msg m-d-cel__msg--minha">Quero! 10h dá?</span>
      <span className="m-d-cel__msg">Fechado. Visita marcada para sábado às 10h.</span>
    </div>,
  ];
  return telas.map((tela, n) => (
    <div key={n} className={`m-d-cel__camada${n === passo ? " ativa" : n < passo ? " antes" : ""}`} aria-hidden={n !== passo}>
      {tela}
    </div>
  ));
}

function ComoFunciona({ vitrine, destaque }) {
  const [passo, setPasso] = useState(0);
  return (
    <section id="como" className="m-d-secao m-d-largura">
      <div className="m-d-cabeca">
        <h2 className="m-d-titulo">Do primeiro clique à visita</h2>
        <p className="m-d-apoio">Escolha um passo e veja a tela dele.</p>
      </div>
      <div className="m-d-como__grade">
        <div className="m-d-celular" aria-hidden="true">
          <div className="m-d-celular__tela">
            <TelaDoCelular passo={passo} vitrine={vitrine} destaque={destaque} />
          </div>
          <img src="/match/celular-lfg.png" alt="" width="330" height="662" loading="lazy" decoding="async" className="m-d-celular__moldura" />
        </div>
        <ol className="m-d-passos">
          {PASSOS.map((p, n) => (
            <li key={p.titulo}>
              <button type="button" className={`m-d-passo${n === passo ? " ativo" : ""}`} aria-pressed={n === passo} onClick={() => setPasso(n)}>
                <span className="m-d-passo__numero">{n + 1}</span>
                <b>{p.titulo}</b>
                <span className="m-d-passo__texto">{p.texto}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function CustoReal({ vitrine, exemplo }) {
  const c = exemplo?.custo;
  const partes = c
    ? [
      { nome: c.parcela > 0 ? "1ª parcela do financiamento" : "Parcela (compra à vista)", valor: c.parcela, cor: "#003654" },
      { nome: "Condomínio", valor: c.condominio, cor: "#7fa3b8" },
      { nome: "IPTU", valor: c.iptu_mensal, cor: "#94bf0b" },
    ]
    : [];
  const total = partes.reduce((t, p) => t + (p.valor ?? 0), 0);
  const conhecidas = partes.filter((p) => p.valor > 0);
  return (
    <section id="custo" className="m-d-secao">
      <div className="m-d-largura m-d-custo__grade">
        <div className="m-d-custo__texto">
          <h2 className="m-d-titulo">O preço é só o começo: veja quanto custa morar</h2>
          <p className="m-d-apoio">Cada imóvel vem com a parcela do financiamento, o condomínio e o IPTU somados num valor por mês. E com quanto você precisa ter na mão na hora da compra.</p>
        </div>
        <div className="m-d-custo__lado">
          <div className="m-d-custo__cartao">
            <div className="m-d-custo__total">
              <span>Para morar, por mês</span>
              <b>{c ? reais(c.custo_mensal) : "…"}</b>
            </div>
            <div role="img" aria-label={partes.map((p) => `${p.nome} ${p.valor === null ? "não informado" : reais(p.valor)}`).join(", ")} className="m-d-custo__barra">
              {conhecidas.map((p) => <span key={p.nome} style={{ flexGrow: p.valor / (total || 1), background: p.cor }} />)}
            </div>
            <dl className="m-d-custo__lista">
              {partes.map((p) => (
                <div key={p.nome}>
                  <dt><span className="m-d-custo__ponto" style={{ background: p.cor }} aria-hidden="true" />{p.nome}</dt>
                  <dd>{p.valor === null ? "Não informado" : p.valor === 0 ? "Não tem" : reais(p.valor)}</dd>
                </div>
              ))}
            </dl>
            <p className="m-d-custo__nota">
              {exemplo ? `Exemplo: ${nomeComArtigo(exemplo).slice(2)} de ${emMil(exemplo.preco)} no bairro ${exemplo.bairro}, para o perfil “${vitrine?.exemplos?.[exemplo.perfil]?.rotulo ?? ""}”. ` : ""}
              {vitrine?.aviso ?? "Simulação estimada. Os valores finais dependem da análise de crédito do banco."}
              {vitrine?.parametros_de_teste ? " Teste interno: taxas de exemplo, não são as da LFG." : ""}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

export default function EntradaDesktop(props) {
  const { vitrine, iniciar, comecando } = props;
  const imoveis = imoveisDosExemplos(vitrine);
  const destaque = imovelEmDestaque(vitrine);
  const exemploDeCusto = imoveis.find((i) => i.custo && i.custo.parcela > 0 && i.custo.condominio > 0 && i.custo.iptu_mensal > 0)
    ?? imoveis.find((i) => i.custo && i.custo.parcela > 0 && (i.custo.condominio > 0 || i.custo.iptu_mensal > 0))
    ?? imoveis.find((i) => i.custo)
    ?? null;
  const empresa = vitrine?.empresa;
  return (
    <div className="m-d">
      <Topo {...props} destaque={destaque} />
      <Vitrine vitrine={vitrine} iniciar={iniciar} />
      <Exemplos vitrine={vitrine} iniciar={iniciar} comecando={comecando} />
      <ComoFunciona vitrine={vitrine} destaque={destaque} />
      <CustoReal vitrine={vitrine} exemplo={exemploDeCusto} />
      <div className="m-d-fim">
      <section className="m-d-largura m-d-convite">
        <div>
          <h2 className="m-d-titulo">Bora achar o seu?</h2>
          <p className="m-d-apoio">Quatro minutos, sem cadastro. No fim, você escolhe se quer visitar.</p>
        </div>
        <button type="button" className="m-d-botao" onClick={() => iniciar()} disabled={Boolean(comecando)}>
          {comecando === "livre" ? "Abrindo…" : "Começar agora"}
        </button>
      </section>
      <footer className="m-d-rodape">
        <div className="m-d-largura">
          <span>{[empresa?.nome ?? "LFG Imóveis", empresa?.creci].filter(Boolean).join(", ")}. Campo Grande, MS.</span>
          <span className="m-d-rodape__links">
            <Link para={caminho("privacidade")}>Privacidade</Link>
            <a href={empresa?.endereco_site ?? ENDERECO_DO_SITE}>Site da LFG</a>
          </span>
        </div>
      </footer>
      </div>
    </div>
  );
}
