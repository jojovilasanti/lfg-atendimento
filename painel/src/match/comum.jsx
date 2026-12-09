// Peças repetidas nas telas do match: links, botões, anel da nota, fotos,
// rodapé com o CRECI e o jeito de escrever valores.
import { useEffect, useState, useSyncExternalStore } from "react";
import { useEstado } from "./estado.js";
import { aoClicarNoLink, caminho } from "./rotas.js";
import { Enfeite } from "./tema.jsx";

// --- Textos e valores --------------------------------------------------------
// O navegador só formata o que o servidor calculou.

export const reais = (valor) => `R$\u00a0${Math.round(Number(valor) || 0).toLocaleString("pt-BR")}`;

export function emMil(valor) {
  const v = Number(valor) || 0;
  if (v >= 1_000_000) {
    const milhoes = (v / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
    return `R$ ${milhoes} ${v >= 2_000_000 ? "milhões" : "milhão"}`;
  }
  return `R$ ${Math.round(v / 1_000).toLocaleString("pt-BR")} mil`;
}

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

// "Casa térrea em condomínio", "Apartamento", "Sobrado".
export function nomeDoImovel(i) {
  const etiquetas = new Set((i.etiquetas ?? []).map((e) => (typeof e === "string" ? e : e.id)));
  if (i.tipo === "APARTAMENTO") return "Apartamento";
  const forma = etiquetas.has("sobrado") || i.tipo === "TWO STORY HOUSE" ? "Sobrado" : etiquetas.has("terrea") ? "Casa térrea" : "Casa";
  return etiquetas.has("condominio") ? `${forma} em condomínio` : forma;
}

// "Vila Morumbi, 3 quartos, 2 vagas"
export function resumoDoImovel(i, { bairro = true } = {}) {
  const partes = [];
  if (bairro && i.bairro) partes.push(i.bairro);
  if (i.dormitorios) partes.push(plural(i.dormitorios, "quarto", "quartos"));
  if (i.vagas) partes.push(plural(i.vagas, "vaga", "vagas"));
  return partes.join(", ");
}

// Imóveis dos exemplos da vitrine, "A família cresceu" primeiro.
const ORDEM_DOS_EXEMPLOS = ["familia", "primeiro", "troca", "investir"];
export function imoveisDosExemplos(vitrine) {
  return ORDEM_DOS_EXEMPLOS.flatMap((p) => (vitrine?.exemplos?.[p]?.imoveis ?? []).map((i) => ({ ...i, perfil: p })));
}

// O imóvel da ficha do topo: de preferência um financiado (o custo por mês
// inclui a parcela).
export function imovelEmDestaque(vitrine) {
  const imoveis = imoveisDosExemplos(vitrine);
  return imoveis.find((i) => i.foto && i.custo && i.custo.parcela > 0) ?? imoveis.find((i) => i.foto) ?? null;
}

// --- Navegação ----------------------------------------------------------------

export function Link({ para, children, onClick, ...resto }) {
  return (
    <a
      href={para} {...resto}
      onClick={(e) => {
        onClick?.(e);
        aoClicarNoLink(e, para);
      }}
    >
      {children}
    </a>
  );
}

const SETA = <path d="M15 6l-6 6 6 6" />;

export function BotaoVoltar({ para, rotulo = "Voltar", claro = false, aoClicar }) {
  const conteudo = (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {SETA}
    </svg>
  );
  const classe = `m-voltar${claro ? " m-voltar--claro" : ""}`;
  if (aoClicar) {
    return (
      <button type="button" className={classe} aria-label={rotulo} onClick={aoClicar}>
        {conteudo}
      </button>
    );
  }
  return (
    <Link para={para} className={classe} aria-label={rotulo}>
      {conteudo}
    </Link>
  );
}

// Logo branca da LFG (no Natal, com o gorrinho do site).
export function Marca({ largura = 80 }) {
  return (
    <span className="m-marca">
      <img src="/logo-lfg-branca.png" alt="LFG Imóveis" width={largura} height={Math.round(largura * 0.4)} />
      <Enfeite nome="Gorro" />
    </span>
  );
}

// --- Nota, fotos e ícones -------------------------------------------------------

// Anel da nota (spec: círculo r = 23, circunferência 145, girado −90°).
export function AnelDaNota({ nota, tamanho = 56, fundo = true }) {
  const forte = nota >= 80;
  return (
    <span className={`m-anel${fundo ? " m-anel--fundo" : ""}`} style={{ width: tamanho + 8, height: tamanho + 8 }} role="img" aria-label={`Nota ${nota} de 100`}>
      <svg width={tamanho} height={tamanho} viewBox="0 0 56 56" aria-hidden="true">
        <circle cx="28" cy="28" r="23" fill="none" stroke="#e3ebf0" strokeWidth="5" />
        <circle
          cx="28" cy="28" r="23" fill="none" stroke={forte ? "#94bf0b" : "#7fa3b8"} strokeWidth="5" strokeLinecap="round"
          strokeDasharray={`${(nota * 1.45).toFixed(1)} 145`} transform="rotate(-90 28 28)"
        />
      </svg>
      <span className="m-anel__nota" aria-hidden="true">{nota}</span>
    </span>
  );
}

// Foto do Univen com tamanho fixo (sem pular a tela) e um fundo enquanto carrega.
export function Foto({ src, alt = "", largura, altura, prioridade = false, className = "", aoCarregar }) {
  const [falhou, setFalhou] = useState(false);
  if (!src || falhou) return <span className={`m-foto m-foto--vazia ${className}`} role="img" aria-label={alt || "Imóvel sem foto"} />;
  return (
    <img
      className={`m-foto ${className}`} src={src} alt={alt} width={largura} height={altura}
      loading={prioridade ? "eager" : "lazy"} decoding="async" fetchPriority={prioridade ? "high" : "auto"}
      onError={() => setFalhou(true)} onLoad={aoCarregar}
    />
  );
}

// Foto que não corta o imóvel: quando o formato dela é muito diferente do quadro
// (foto em pé num quadro deitado, por exemplo), aparece inteira, com a própria
// foto desfocada no fundo.
const CORTE_ACEITO = 0.34;
export function FotoInteira({ className = "", ...foto }) {
  const [inteira, setInteira] = useState(false);
  function conferir(e) {
    const { naturalWidth, naturalHeight, clientWidth, clientHeight } = e.currentTarget;
    if (!naturalWidth || !clientHeight) return;
    const proporcao = naturalWidth / naturalHeight / (clientWidth / clientHeight);
    setInteira(1 - Math.min(proporcao, 1 / proporcao) > CORTE_ACEITO);
  }
  return (
    <span className={`m-quadro ${className}`}>
      {inteira && <img className="m-quadro__fundo" src={foto.src} alt="" aria-hidden="true" />}
      <Foto {...foto} className={inteira ? "m-foto--inteira" : ""} aoCarregar={conferir} />
    </span>
  );
}

export const IconeCerto = ({ cor = "#5c7a10" }) => (
  <svg className="m-icone-motivo" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={cor} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);

export const IconeAtencao = ({ cor = "#a06a00" }) => (
  <svg className="m-icone-motivo" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={cor} strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
    <path d="M12 6v8M12 18.5v.01" />
  </svg>
);

// A ficha do topo da entrada: um imóvel de verdade, com a nota e o custo.
export function FichaDoMatch({ imovel }) {
  return (
    <div className="m-ficha-match">
      <div className="m-ficha-match__foto">
        {imovel && <Foto key={imovel.codigo} src={imovel.foto} alt={`${nomeDoImovel(imovel)} no ${imovel.bairro ?? "Campo Grande"}`} largura={560} altura={350} prioridade />}
      </div>
      <div className="m-ficha-match__texto">
        <div>
          <b>{imovel ? nomeDoImovel(imovel) : "\u00a0"}</b>
          <span>{imovel ? `${imovel.bairro ?? "Campo Grande"}, ${emMil(imovel.preco)}` : "\u00a0"}</span>
        </div>
        {imovel && (
          <div>
            <b>{imovel.custo ? reais(imovel.custo.custo_mensal) : `Nota ${imovel.nota}`}</b>
            <span>{imovel.custo ? "por mês para morar" : "de 100"}</span>
          </div>
        )}
      </div>
    </div>
  );
}

// --- Estados da tela ------------------------------------------------------------

export function Carregando({ texto = "Carregando…", escuro = false }) {
  return (
    <div className={`m-carregando${escuro ? " m-carregando--escuro" : ""}`} role="status">
      <span className="m-carregando__pontos" aria-hidden="true"><i /><i /><i /><i /></span>
      {texto}
    </div>
  );
}

export function AvisoDeErro({ erro, aoTentar, escuro = false }) {
  if (!erro) return null;
  return (
    <div className={`m-erro${escuro ? " m-erro--escuro" : ""}`} role="alert">
      <span>{erro.message ?? String(erro)}</span>
      {aoTentar && (
        <button type="button" className="m-erro__botao" onClick={aoTentar}>
          Tentar de novo
        </button>
      )}
    </div>
  );
}

// Rodapé de todas as telas: CRECI (LGPD e CRECI visíveis, como pede a especificação).
export function Rodape({ escuro = false }) {
  const { vitrine } = useEstado();
  const empresa = vitrine?.empresa;
  return (
    <footer className={`m-rodape${escuro ? " m-rodape--escuro" : ""}`}>
      <span>{[empresa?.nome ?? "LFG Imóveis", empresa?.creci].filter(Boolean).join(", ")}</span>
      <Link para={caminho("privacidade")}>Privacidade</Link>
    </footer>
  );
}

// Título da aba do navegador de cada tela.
export function useTitulo(titulo) {
  useEffect(() => {
    document.title = titulo ? `${titulo} — Match LFG` : "Match LFG — Descubra o imóvel ideal para a sua vida";
  }, [titulo]);
}

export const ENDERECO_DO_SITE = "https://www.lfgimoveis.com.br";

// A partir de 960 px a entrada vira a página desktop; as outras telas se abrem
// em duas colunas pelo CSS.
const TELA_LARGA = "(min-width: 960px)";
export function useTelaLarga() {
  return useSyncExternalStore(
    (f) => {
      const consulta = window.matchMedia(TELA_LARGA);
      consulta.addEventListener("change", f);
      return () => consulta.removeEventListener("change", f);
    },
    () => window.matchMedia(TELA_LARGA).matches,
  );
}

// Link do imóvel no site da LFG.
export const linkDoImovelNoSite = (empresa, codigo) => `${empresa?.endereco_site ?? ENDERECO_DO_SITE}/comprar/imovel/${encodeURIComponent(codigo)}/`;
