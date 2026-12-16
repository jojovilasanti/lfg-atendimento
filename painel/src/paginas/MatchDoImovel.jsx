// Match LFG na ficha do imóvel (etapa 2): etiquetas que o match usa no swipe e
// na nota, se aceita permuta e se o imóvel aparece no match. O sistema marca as
// etiquetas sozinho pelas características do Univen; o captador, o gestor e o
// administrativo revisam (salvar_perfil_do_match). Os outros só consultam.
import { useState } from "react";
import { Erro, useCarregar } from "../comum.jsx";
import { useSessao } from "../sessao.jsx";
import { exigir, mensagemDeErro, supabase } from "../supabase.js";

// Mesma lista de interno.etiquetas_validas_do_match(), na ordem da tela.
export const ETIQUETAS_DO_MATCH = [
  ["terrea", "Térrea"],
  ["sobrado", "Sobrado"],
  ["condominio", "Casa em condomínio"],
  ["quintal", "Quintal"],
  ["piscina", "Piscina"],
  ["area_gourmet", "Área gourmet ou churrasqueira"],
  ["lazer_completo", "Lazer completo no condomínio"],
  ["suite_master", "Suíte master"],
  ["ar_condicionado", "Ar-condicionado"],
  ["mobiliado", "Mobiliado"],
  ["aceita_pet", "Aceita pet"],
];

const TIPOS_DE_PERMUTA = [
  ["imovel", "Imóvel"],
  ["carro", "Carro"],
  ["terreno", "Terreno"],
];

// Terreno, chácara, barracão e comercial ficam fora do match no MVP.
const RESIDENCIAIS = new Set(["CASA", "APARTAMENTO", "TWO STORY HOUSE"]);

const dataCurta = (iso) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });

export function MatchDoImovel({ imovel, podeEditar }) {
  const { versao } = useSessao();
  const [rodada, setRodada] = useState(0);
  const { dados, erro } = useCarregar(
    async () => exigir(await supabase.from("match_imovel_perfil")
      .select("etiquetas, aceita_permuta, tipos_permuta, ativo_no_match, revisado_por, atualizado_em, revisor:corretores(nome)")
      .eq("codigo", imovel.codigo).maybeSingle()),
    [imovel.codigo, versao, rodada],
  );
  const [campos, setCampos] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);

  if (!imovel.venda) return null;
  if (dados === undefined && !erro) return null;

  const cabeca = <h3 style={{ margin: 0 }}>Match</h3>;
  if (!RESIDENCIAIS.has(imovel.tipo)) {
    return (
      <div className="painel">
        {cabeca}
        <p className="pequeno mudo" style={{ margin: "8px 0 0" }}>Terrenos, chácaras, barracões e imóveis comerciais ainda não entram no Match LFG.</p>
      </div>
    );
  }
  if (!dados) {
    return (
      <div className="painel">
        {cabeca}
        <Erro mensagem={erro} />
        <p className="pequeno mudo" style={{ margin: "8px 0 0" }}>As etiquetas do match aparecem até 1 hora depois que o imóvel fica disponível para venda.</p>
      </div>
    );
  }

  const atual = campos ?? {
    etiquetas: dados.etiquetas ?? [],
    aceita_permuta: dados.aceita_permuta,
    tipos_permuta: dados.tipos_permuta ?? [],
    ativo_no_match: dados.ativo_no_match,
  };
  const mudar = (mudancas) => { setCampos({ ...atual, ...mudancas }); setAviso(null); };
  const alternar = (lista, valor) => (lista.includes(valor) ? lista.filter((v) => v !== valor) : [...lista, valor]);
  const revisado = Boolean(dados.revisado_por);

  async function gravar(automatico) {
    setOcupado(true);
    setAviso(null);
    try {
      exigir(await supabase.rpc("salvar_perfil_do_match", {
        p_codigo: imovel.codigo,
        p_etiquetas: atual.etiquetas,
        p_aceita_permuta: atual.aceita_permuta,
        p_tipos_permuta: atual.tipos_permuta,
        p_ativo_no_match: atual.ativo_no_match,
        p_automatico: automatico,
      }));
      setAviso(["ok", automatico ? "Pronto. As etiquetas voltaram a seguir as características do Univen." : "Salvo. O match passa a usar estas etiquetas."]);
      setCampos(null);
      setRodada((n) => n + 1);
    } catch (e) {
      setAviso(["erro", mensagemDeErro(e)]);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <form className="painel formulario" onSubmit={(evento) => { evento.preventDefault(); gravar(false); }}>
      {cabeca}
      <p className="pequeno mudo" style={{ margin: 0 }}>
        {revisado
          ? `Etiquetas revisadas${dados.revisor?.nome ? ` por ${dados.revisor.nome}` : ""} em ${dataCurta(dados.atualizado_em)}. O sistema não muda mais sozinho.`
          : "Etiquetas marcadas pelo sistema a partir das características do Univen. Confira e corrija o que estiver errado."}
      </p>
      <Erro mensagem={erro} />
      <fieldset disabled={!podeEditar || ocupado} style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 12 }}>
        <legend className="pequeno" style={{ padding: 0, marginBottom: 6 }}><b>O imóvel tem</b></legend>        <div className="grade-marcar">
          {ETIQUETAS_DO_MATCH.map(([id, nome]) => (
            <label key={id}><input type="checkbox" checked={atual.etiquetas.includes(id)} onChange={() => mudar({ etiquetas: alternar(atual.etiquetas, id) })} />{nome}</label>
          ))}
        </div>
        <b className="pequeno" style={{ marginTop: 4 }}>Condições</b>
        <div className="grade-marcar">
          <label><input type="checkbox" checked={atual.aceita_permuta} onChange={(e) => mudar({ aceita_permuta: e.target.checked })} />Aceita permuta</label>
        </div>
        {atual.aceita_permuta && (
          <div className="grade-marcar" role="group" aria-label="O que aceita na permuta">
            {TIPOS_DE_PERMUTA.map(([id, nome]) => (
              <label key={id}><input type="checkbox" checked={atual.tipos_permuta.includes(id)} onChange={() => mudar({ tipos_permuta: alternar(atual.tipos_permuta, id) })} />{nome}</label>
            ))}
          </div>
        )}
        <div className="grade-marcar">
          <label><input type="checkbox" checked={atual.ativo_no_match} onChange={(e) => mudar({ ativo_no_match: e.target.checked })} />Mostrar no match</label>
        </div>
      </fieldset>
      {aviso && <p className={aviso[0] === "ok" ? "aviso-ok" : "aviso-erro"} role="status" style={{ margin: 0 }}>{aviso[1]}</p>}
      {podeEditar && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
          <button type="submit" className="botao secundario" disabled={ocupado}>{ocupado ? "Salvando…" : "Salvar match"}</button>
          {revisado && <button type="button" className="link-botao" disabled={ocupado} onClick={() => gravar(true)}>Voltar às etiquetas automáticas</button>}
        </div>
      )}
      {!podeEditar && <p className="pequeno mudo" style={{ margin: 0 }}>Só o captador do imóvel, o gestor e o administrativo mudam o match.</p>}
    </form>
  );
}
