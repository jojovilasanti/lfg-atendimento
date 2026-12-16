import { useState } from "react";
import { Erro } from "../comum.jsx";
import { Janela } from "../crm.jsx";
import { montarBairros, slugDoBairro } from "../bairros.js";
import { exigir, mensagemDeErro, supabase } from "../supabase.js";

// Só o gestor: junta bairros com nomes diferentes que são o mesmo lugar
// (ex.: "Montevidéu" e "Jardim Montevidéu"). O imóvel não muda (o Univen
// sobrescreve); a junção vale na busca do painel e do site.
export default function BairrosEquivalentes({ imoveis, equivalentes, aoFechar, aoMudar }) {
  const [de, setDe] = useState("");
  const [para, setPara] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState(null);

  // Cada grafia já juntada por maiúsculas/acentos, sem as equivalências.
  const { lista } = montarBairros(imoveis, []);
  const jaJuntados = new Set(equivalentes.map((q) => q.de_chave));
  const livres = lista.filter((b) => !jaJuntados.has(b.chave));
  const destinos = lista.filter((b) => b.chave !== de && !jaJuntados.has(b.chave));
  const nomeDe = (chave) => lista.find((b) => b.chave === chave)?.nome ?? chave;

  // Sugestões: um nome que aparece inteiro dentro de outro ("rita-vieira" em
  // "parque-residencial-rita-vieira"). O gestor confirma cada uma.
  const sugestoes = [];
  for (const curto of livres) {
    for (const longo of lista) {
      if (curto.chave === longo.chave || jaJuntados.has(longo.chave)) continue;
      if (`-${longo.chave}-`.includes(`-${curto.chave}-`)) sugestoes.push([curto, longo]);
    }
  }

  async function juntar(chaveDe, chavePara) {
    setSalvando(true);
    setErro(null);
    try {
      exigir(await supabase.from("bairros_equivalentes").insert({
        de_chave: slugDoBairro(chaveDe),
        de_nome: nomeDe(chaveDe),
        para_nome: nomeDe(chavePara),
      }));
      setDe("");
      setPara("");
      aoMudar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setSalvando(false);
    }
  }
  async function separar(chave) {
    setSalvando(true);
    setErro(null);
    try {
      exigir(await supabase.from("bairros_equivalentes").delete().eq("de_chave", chave));
      aoMudar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Janela titulo="Bairros com nomes diferentes" aoFechar={aoFechar}>
      <p className="mudo">
        Quando o mesmo bairro vem escrito de dois jeitos, junte aqui. Maiúsculas e acentos o sistema já junta sozinho.
        O imóvel não muda no Univen: a junção vale nas buscas do painel e do site.
      </p>
      <Erro mensagem={erro} />

      <h4 className="bairros-eq-titulo">Já juntados</h4>
      {equivalentes.length ? (
        <ul className="bairros-eq-lista">
          {equivalentes.map((q) => (
            <li key={q.de_chave}>
              <span><b>{q.de_nome}</b> conta como <b>{q.para_nome}</b></span>
              <button type="button" className="link-botao pequeno" disabled={salvando} onClick={() => separar(q.de_chave)}>Separar</button>
            </li>
          ))}
        </ul>
      ) : <p className="mudo">Nenhum ainda.</p>}

      {sugestoes.length > 0 && (
        <>
          <h4 className="bairros-eq-titulo">Podem ser o mesmo bairro (confira antes de juntar)</h4>
          <ul className="bairros-eq-lista">
            {sugestoes.map(([curto, longo]) => (
              <li key={`${curto.chave}>${longo.chave}`}>
                <span><b>{curto.nome}</b> ({curto.qtd}) e <b>{longo.nome}</b> ({longo.qtd})</span>
                <button type="button" className="botao secundario pequeno" disabled={salvando} onClick={() => juntar(curto.chave, longo.chave)}>Juntar</button>
              </li>
            ))}
          </ul>
        </>
      )}

      <h4 className="bairros-eq-titulo">Juntar outro</h4>
      <div className="bairros-eq-form">
        <label className="campo">Este nome
          <select value={de} onChange={(e) => { setDe(e.target.value); if (e.target.value === para) setPara(""); }}>
            <option value="">Escolha</option>
            {livres.map((b) => <option key={b.chave} value={b.chave}>{b.nome} ({b.qtd})</option>)}
          </select>
        </label>
        <label className="campo">é o mesmo bairro que
          <select value={para} onChange={(e) => setPara(e.target.value)}>
            <option value="">Escolha</option>
            {destinos.map((b) => <option key={b.chave} value={b.chave}>{b.nome} ({b.qtd})</option>)}
          </select>
        </label>
        <button type="button" className="botao" disabled={!de || !para || salvando} onClick={() => juntar(de, para)}>
          {salvando ? "Salvando…" : "Juntar"}
        </button>
      </div>
    </Janela>
  );
}
