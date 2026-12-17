// Aba "Público": cidade, idade, gênero e país de quem segue e de quem
// interagiu, no retrato mais recente que a Meta mandou (até 45 itens por lista).
import { useState } from "react";
import Segmento from "../base/Segmento.jsx";
import { numero } from "./analise.js";
import { BarraDividida, BarrasDoPublico, TabelaDoGrafico } from "./graficos.jsx";

const TIPOS = [
  { id: "seguidores", rotulo: "Quem segue" },
  { id: "engajados", rotulo: "Quem interagiu" },
];
const GENEROS = { F: "Mulheres", M: "Homens", U: "Não informado" };
const ORDEM_DAS_IDADES = ["13-17", "18-24", "25-34", "35-44", "45-54", "55-64", "65+"];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

let nomesDosPaises = null;
function nomeDoPais(codigo) {
  try {
    nomesDosPaises ??= new Intl.DisplayNames(["pt-BR"], { type: "region" });
    return nomesDosPaises.of(codigo) ?? codigo;
  } catch {
    return codigo;
  }
}
// A Meta escreve "Campo Grande, Mato Grosso do Sul" e "São Paulo, São Paulo (state)":
// no Brasil fica a sigla do estado ("Campo Grande, MS"); fora, o nome como veio.
const UF = {
  Acre: "AC", Alagoas: "AL", "Amapá": "AP", Amazonas: "AM", Bahia: "BA", "Ceará": "CE", "Distrito Federal": "DF", "Espírito Santo": "ES",
  "Goiás": "GO", "Maranhão": "MA", "Mato Grosso": "MT", "Mato Grosso do Sul": "MS", "Minas Gerais": "MG", "Pará": "PA", "Paraíba": "PB",
  "Paraná": "PR", Pernambuco: "PE", "Piauí": "PI", "Rio de Janeiro": "RJ", "Rio Grande do Norte": "RN", "Rio Grande do Sul": "RS",
  "Rondônia": "RO", Roraima: "RR", "Santa Catarina": "SC", "São Paulo": "SP", Sergipe: "SE", Tocantins: "TO",
};
function nomeDaCidade(texto) {
  const limpo = texto.replace(/\s*\(state\)/i, "");
  const virgula = limpo.lastIndexOf(", ");
  if (virgula < 0) return limpo;
  const estado = limpo.slice(virgula + 2);
  return UF[estado] ? `${limpo.slice(0, virgula)}, ${UF[estado]}` : limpo;
}

export default function Publico({ dados }) {
  const [tipo, setTipo] = useState("seguidores");
  const retratos = dados.publico.filter((p) => p.tipo === tipo);
  // O mais recente de cada recorte (a lista vem do mais novo para o mais velho).
  const recorte = (nome) => retratos.find((p) => p.recorte === nome);
  const cidade = recorte("cidade");
  const idade = recorte("idade");
  const genero = recorte("genero");
  const pais = recorte("pais");
  const online = dados.publico.filter((p) => p.recorte === "horario_online");

  const referencia = (cidade ?? idade)?.referencia;
  const quando = referencia ? `${MESES[Number(referencia.slice(5, 7)) - 1]} de ${referencia.slice(0, 4)}` : null;
  const totalIdade = (idade?.dados ?? []).reduce((s, i) => s + i.valor, 0);
  const totalPais = (pais?.dados ?? []).reduce((s, i) => s + i.valor, 0);
  const brasil = (pais?.dados ?? []).find((i) => i.chave === "BR")?.valor ?? 0;
  const foraDoBrasil = totalPais ? 1 - brasil / totalPais : 0;
  const idades = [...(idade?.dados ?? [])].sort((a, b) => ORDEM_DAS_IDADES.indexOf(a.chave) - ORDEM_DAS_IDADES.indexOf(b.chave));

  return (
    <>
      <div className="ig-filtros">
        <Segmento rotulo="De quem" opcoes={TIPOS} valor={tipo} aoMudar={setTipo} />
      </div>
      <p className="mudo pequeno" style={{ margin: 0 }}>
        {quando ? `Retrato de ${quando}, como a Meta mandou.` : "A Meta ainda não mandou este retrato."}
        {tipo === "engajados" ? " Quem interagiu: contas que curtiram, comentaram, salvaram ou compartilharam no período." : ""}
        {" "}A Meta só informa as 45 maiores cidades e países.
      </p>

      <div className="ig-grade-2">
        <section className="painel" aria-labelledby="t-ig-cid">
          <h3 id="t-ig-cid">Cidades</h3>
          {cidade ? (
            <>
              <BarrasDoPublico titulo="Cidades" itens={cidade.dados.map((i) => ({ chave: i.chave, nome: nomeDaCidade(i.chave), valor: i.valor }))} />
              <TabelaDoGrafico titulo="Cidades" colunas={["Cidade", "Contas"]} linhas={cidade.dados.map((i) => [nomeDaCidade(i.chave), numero(i.valor)])} />
            </>
          ) : <p className="mudo pequeno">Sem dados.</p>}
        </section>

        <section className="painel" aria-labelledby="t-ig-idade">
          <h3 id="t-ig-idade">Idade</h3>
          {idades.length ? (
            <>
              <BarrasDoPublico titulo="Idade" total={totalIdade} itens={idades.map((i) => ({ chave: i.chave, nome: `${i.chave.replace("-", " a ")} anos`, valor: i.valor }))} />
              <TabelaDoGrafico titulo="Idade" colunas={["Idade", "Contas"]} linhas={idades.map((i) => [i.chave, numero(i.valor)])} />
            </>
          ) : <p className="mudo pequeno">Sem dados.</p>}
          {genero && (
            <>
              <h4 className="ig-subtitulo-secao">Gênero</h4>
              <BarraDividida titulo="Gênero"
                partes={["F", "M", "U"].map((k) => ({ chave: k, nome: GENEROS[k], valor: genero.dados.find((i) => i.chave === k)?.valor ?? 0 }))} />
            </>
          )}
        </section>

        <section className="painel" aria-labelledby="t-ig-pais">
          <h3 id="t-ig-pais">Países</h3>
          {pais ? (
            <>
              <BarrasDoPublico titulo="Países" itens={pais.dados.map((i) => ({ chave: i.chave, nome: nomeDoPais(i.chave), valor: i.valor }))} limite={8} />
              {tipo === "seguidores" && foraDoBrasil > 0.1 && (
                <p className="pequeno ig-alerta-suave">
                  {Math.round(foraDoBrasil * 100)}% dos seguidores estão fora do Brasil. Para uma imobiliária de Campo Grande, isso costuma ser sinal
                  de perfis falsos ou robôs, que seguem mas não veem os posts e puxam o alcance para baixo. A limpeza de seguidores, uma das
                  próximas etapas, vai ajudar a achar esses perfis.
                </p>
              )}
              <TabelaDoGrafico titulo="Países" colunas={["País", "Contas"]} linhas={pais.dados.map((i) => [nomeDoPais(i.chave), numero(i.valor)])} />
            </>
          ) : <p className="mudo pequeno">Sem dados.</p>}
        </section>

        <section className="painel" aria-labelledby="t-ig-online">
          <h3 id="t-ig-online">Horários em que os seguidores ficam online</h3>
          {online.length ? (
            <p className="mudo pequeno">Recebido em {online.length} dias. O mapa entra na próxima versão desta aba.</p>
          ) : (
            <p className="mudo pequeno">
              A Meta ainda não mandou os horários online desta conta (ela só manda para contas com dados suficientes). Enquanto isso, o mapa de
              dia e horário da aba "O que funciona" mostra quando os posts da LFG renderam mais.
            </p>
          )}
        </section>
      </div>
    </>
  );
}
