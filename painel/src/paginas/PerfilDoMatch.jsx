// Match LFG na tela do lead (etapa 7): o que a pessoa respondeu na prova, quanto
// pode buscar, o que curtiu no swipe e os imóveis do resultado com a nota. Vem
// de leads.ficha.match, que a função "match" grava no pedido de visita. Quem vê
// é quem já pode ver o lead (gestor, ou o corretor do lead).
import { Fragment } from "react";
import { reais } from "../comum.jsx";

const ROTULOS = [
  ["objetivo", "Objetivo"],
  ["pagamento", "Pagamento"],
  ["entrada", "Entrada"],
  ["usa_fgts", "Usa FGTS"],
  ["renda_familiar", "Renda da família"],
  ["parcela_que_cabe", "Parcela que cabe"],
  ["troca", "Troca"],
  ["tipo", "Tipo"],
  ["andares", "Andares"],
  ["local", "Onde"],
  ["pessoas", "Pessoas"],
  ["pet", "Tem pet"],
  ["evita_escada", "Evita escada"],
  ["prefere", "Prefere"],
  ["bairro_da_rotina", "Bairro da rotina"],
  ["quando_quer_mudar", "Quer mudar"],
  ["bairros_preferidos", "Bairros que gosta"],
];

const texto = (v) => (v === true ? "Sim" : v === false ? "Não" : String(v));

const quando = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", " às")
    : null;
};

export default function PerfilDoMatch({ match }) {
  if (!match || typeof match !== "object") return null;
  const respostas = match.respostas ?? {};
  const linhas = [
    ["Pode buscar até", match.capacidade > 0 ? reais(match.capacidade) : null],
    ["Parcela máxima", match.parcela_max != null ? `${reais(match.parcela_max)}/mês` : null],
    ...ROTULOS.map(([chave, rotulo]) => [rotulo, respostas[chave] != null && respostas[chave] !== "" ? texto(respostas[chave]) : null]),
    ["Curtiu no swipe", match.curtiu_no_swipe?.length ? match.curtiu_no_swipe.join(", ") : null],
    ["Perfil pronto", match.perfil_pronto],
  ].filter(([, v]) => v != null && v !== "");
  const escolhido = match.imovel_escolhido;
  const pedido = [match.pedido === "simular financiamento" ? "Pediu simulação" : "Pediu visita", quando(match.pedido_em)].filter(Boolean).join(" em ");

  return (
    <div className="perfil-match" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <span className="rotulo">Perfil do Match</span>
      <p className="pequeno mudo" style={{ margin: 0 }}>{pedido}</p>
      {escolhido && (
        <p className="pequeno" style={{ margin: 0 }}>
          <b>Escolheu o {escolhido.codigo}</b> · nota {escolhido.nota}
          {escolhido.custo_mensal != null && <> · {reais(escolhido.custo_mensal)}/mês para morar</>}
          {escolhido.grupo === "quase" && <span className="mudo"> (passa um pouco do limite)</span>}
        </p>
      )}
      {escolhido?.motivos?.length > 0 && (
        <ul className="lista pequeno" style={{ margin: 0 }}>
          {escolhido.motivos.map((m) => <li key={m}>{m}</li>)}
        </ul>
      )}
      {linhas.length > 0 && <dl className="pares">{linhas.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}</dl>}
      {match.resultado?.length > 0 && (
        <>
          <span className="rotulo">Imóveis do resultado</span>
          <ul className="lista pequeno" style={{ margin: 0 }}>
            {match.resultado.map((r) => (
              <li key={r.codigo} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <span>{r.codigo}{r.grupo === "quase" && <span className="mudo"> · quase</span>}</span>
                <span>nota {r.nota}{r.custo_mensal != null && <span className="mudo"> · {reais(r.custo_mensal)}/mês</span>}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="pequeno mudo" style={{ margin: 0 }}>Valores simulados pelo Match, sem consulta ao banco: não são aprovação de crédito.</p>
    </div>
  );
}
