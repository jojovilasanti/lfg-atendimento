// Site → Match (só o gestor): liga e desliga o Match LFG, o texto do menu e os
// parâmetros da simulação; e o painel com o funil, as portas de entrada e as
// buscas sem resultado. O banco confere cada valor (conferir_config_do_match) e
// só o gestor lê e grava (regras de configuracoes e match_painel).
import { useEffect, useState } from "react";
import { Carregando, Erro, Interruptor, useCarregar } from "../comum.jsx";
import Contador from "../base/Contador.jsx";
import Segmento from "../base/Segmento.jsx";
import { useSessao } from "../sessao.jsx";
import { exigir, mensagemDeErro, supabase } from "../supabase.js";

const PESOS = [
  ["bolso", "Bolso", "Parcela e dinheiro na mão"],
  ["localizacao", "Localização", "Distância da rotina"],
  ["formato", "Formato", "Casa, apartamento, quartos"],
  ["tamanho", "Tamanho", "Área e vagas"],
  ["gosto", "Gosto", "O que curtiu no swipe"],
];
const PERIODOS = [
  { id: "7", rotulo: "7 dias" },
  { id: "30", rotulo: "30 dias" },
  { id: "90", rotulo: "90 dias" },
];

// Os percentuais aparecem como 11 (%) e vão ao banco como 0,11.
const emTexto = (n, fator = 1) => (n === null || n === undefined ? "" : String(Math.round(n * fator * 1000) / 1000).replace(".", ","));
const emNumero = (texto, fator = 1) => {
  // "5.000" e "5.000,50" são milhar; "2.5" e "2,5" são decimal.
  const bruto = String(texto ?? "").trim().replace(/\s/g, "");
  const limpo = bruto.includes(",") ? bruto.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(bruto) ? bruto.replace(/\./g, "") : bruto;
  if (limpo === "") return null;
  const n = Number(limpo);
  return Number.isFinite(n) ? Math.round((n / fator) * 1e6) / 1e6 : NaN;
};

function camposDe(v) {
  return {
    ativo: !!v.ativo,
    texto_menu: v.texto_menu ?? "Encontre seu imóvel ideal",
    sistema: v.sistema === "PRICE" ? "PRICE" : "SAC",
    prazo_meses: emTexto(v.prazo_meses),
    taxa_juros_anual: emTexto(v.taxa_juros_anual, 100),
    financiado_max: emTexto(v.financiado_max, 100),
    comprometimento_renda: emTexto(v.comprometimento_renda, 100),
    itbi_aliquota: emTexto(v.itbi_aliquota, 100),
    cartorio_estimativa: emTexto(v.cartorio_estimativa),
    minutos_por_km: emTexto(v.minutos_por_km),
    pesos: Object.fromEntries(PESOS.map(([k]) => [k, emTexto(v.pesos?.[k] ?? 0)])),
  };
}

function valorDe(c) {
  return {
    ativo: c.ativo,
    texto_menu: c.texto_menu.trim(),
    sistema: c.sistema,
    prazo_meses: emNumero(c.prazo_meses),
    taxa_juros_anual: emNumero(c.taxa_juros_anual, 100),
    financiado_max: emNumero(c.financiado_max, 100),
    comprometimento_renda: emNumero(c.comprometimento_renda, 100),
    itbi_aliquota: emNumero(c.itbi_aliquota, 100),
    cartorio_estimativa: emNumero(c.cartorio_estimativa),
    minutos_por_km: emNumero(c.minutos_por_km),
    pesos: Object.fromEntries(PESOS.map(([k]) => [k, emNumero(c.pesos[k]) ?? 0])),
  };
}

const FALTAM = ["taxa_juros_anual", "financiado_max", "itbi_aliquota", "cartorio_estimativa", "minutos_por_km"];

function Numero({ rotulo, dica, valor, aoMudar, sufixo }) {
  return (
    <label className="campo">{rotulo}
      <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <input inputMode="decimal" value={valor} placeholder="definir" onChange={(e) => aoMudar(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
        {sufixo && <span className="mudo pequeno">{sufixo}</span>}
      </span>
      {dica && <span className="mudo pequeno">{dica}</span>}
    </label>
  );
}

function Parametros() {
  const { versao } = useSessao();
  const { dados, erro } = useCarregar(async () => exigir(await supabase.from("configuracoes").select("valor").eq("chave", "match").maybeSingle())?.valor ?? null, [versao]);
  const [campos, setCampos] = useState(null);
  const [salvoComo, setSalvoComo] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);
  const [falha, setFalha] = useState(null);

  useEffect(() => {
    if (!dados || campos) return;
    const c = camposDe(dados);
    setCampos(c);
    setSalvoComo(JSON.stringify(c));
  }, [dados, campos]);

  if (dados === null) return <Erro mensagem="A configuração do Match não foi encontrada." />;
  if (!campos) return <><Erro mensagem={erro} /><Carregando /></>;

  const definir = (k) => (v) => { setAviso(null); setFalha(null); setCampos((c) => ({ ...c, [k]: v })); };
  const definirPeso = (k) => (v) => { setAviso(null); setFalha(null); setCampos((c) => ({ ...c, pesos: { ...c.pesos, [k]: v } })); };
  const valor = valorDe(campos);
  const somaPesos = PESOS.reduce((t, [k]) => t + (Number.isFinite(valor.pesos[k]) ? valor.pesos[k] : 0), 0);
  const faltando = FALTAM.filter((k) => valor[k] === null);
  const naoSalvo = JSON.stringify(campos) !== salvoComo;

  async function salvar() {
    setFalha(null);
    setAviso(null);
    const invalido = Object.entries(valor).find(([, v]) => typeof v === "number" && Number.isNaN(v))
      ?? PESOS.find(([k]) => Number.isNaN(valor.pesos[k]));
    if (invalido) return setFalha("Há um número que não deu para ler. Use só algarismos e vírgula.");
    if (valor.ativo && faltando.length) return setFalha("Preencha todos os parâmetros antes de ligar o Match.");
    if (somaPesos !== 100) return setFalha(`Os pesos precisam somar 100 (hoje somam ${somaPesos}).`);
    setOcupado(true);
    try {
      const salvo = exigir(await supabase.from("configuracoes").update({ valor }).eq("chave", "match").select("valor").single());
      const c = camposDe(salvo.valor);
      setCampos(c);
      setSalvoComo(JSON.stringify(c));
      setAviso(salvo.valor.ativo ? "Salvo. O Match está ligado." : "Salvo. O Match continua desligado.");
    } catch (e) {
      setFalha(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="painel formulario">
      <h3 style={{ margin: 0 }}>Ligar o Match</h3>
      <div className="linha-interruptor">
        <Interruptor ligado={campos.ativo} aoMudar={definir("ativo")} rotulo={campos.ativo ? "Desligar o Match" : "Ligar o Match"} desativado={!campos.ativo && faltando.length > 0} />
        <span className="pequeno">
          {campos.ativo ? "Ligado: o Match aparece para os visitantes." : faltando.length ? `Desligado. Para ligar, preencha: ${faltando.length} parâmetro${faltando.length > 1 ? "s" : ""} abaixo.` : "Desligado: só a equipe consegue testar."}
        </span>
      </div>
      <label className="campo">Texto do item no menu do site
        <input maxLength={40} value={campos.texto_menu} onChange={(e) => definir("texto_menu")(e.target.value)} />
      </label>

      <h3 style={{ margin: "8px 0 0" }}>Simulação do financiamento</h3>
      <p className="mudo pequeno" style={{ margin: 0 }}>Valores que o Match usa para estimar quanto a pessoa pode comprar e quanto vai pagar por mês. Em branco, o Match não calcula.</p>
      <div className="grade-campos">
        <Numero rotulo="Juros ao ano" sufixo="%" valor={campos.taxa_juros_anual} aoMudar={definir("taxa_juros_anual")} dica="Ex.: 11 (de 1 a 30)" />
        <label className="campo">Sistema
          <select value={campos.sistema} onChange={(e) => definir("sistema")(e.target.value)}>
            <option value="SAC">SAC (parcela cai com o tempo)</option>
            <option value="PRICE">Price (parcela fixa)</option>
          </select>
        </label>
        <Numero rotulo="Prazo" sufixo="meses" valor={campos.prazo_meses} aoMudar={definir("prazo_meses")} dica="De 60 a 420" />
        <Numero rotulo="Quanto o banco financia" sufixo="%" valor={campos.financiado_max} aoMudar={definir("financiado_max")} dica="Ex.: 80 (de 10 a 95)" />
        <Numero rotulo="Parcela máxima da renda" sufixo="%" valor={campos.comprometimento_renda} aoMudar={definir("comprometimento_renda")} dica="Ex.: 30 (de 10 a 50)" />
        <Numero rotulo="ITBI" sufixo="%" valor={campos.itbi_aliquota} aoMudar={definir("itbi_aliquota")} dica="Alíquota de Campo Grande" />
        <Numero rotulo="Escritura e registro" sufixo="R$" valor={campos.cartorio_estimativa} aoMudar={definir("cartorio_estimativa")} dica="Estimativa por compra" />
        <Numero rotulo="Minutos por km" sufixo="min" valor={campos.minutos_por_km} aoMudar={definir("minutos_por_km")} dica="Para estimar o tempo de carro (0,5 a 10)" />
      </div>

      <h3 style={{ margin: "8px 0 0" }}>Pesos da nota</h3>
      <p className="mudo pequeno" style={{ margin: 0 }}>Quanto cada parte vale na nota de 0 a 100 de cada imóvel. A soma precisa dar 100.</p>
      <div className="grade-campos">
        {PESOS.map(([k, nome, dica]) => (
          <Numero key={k} rotulo={nome} dica={dica} valor={campos.pesos[k]} aoMudar={definirPeso(k)} />
        ))}
      </div>
      <p className={somaPesos === 100 ? "mudo pequeno" : "aviso-erro"} style={{ margin: 0 }}>Soma dos pesos: {somaPesos}</p>

      <Erro mensagem={falha || erro} />
      {aviso && <p className="aviso-ok" role="status" style={{ margin: 0 }}>{aviso}</p>}
      <div className={`barra-salvar-site ${naoSalvo ? "pendente" : ""}`}>
        <span className="pequeno mudo">{naoSalvo ? "Há alterações que ainda não foram salvas." : "Tudo salvo."}</span>
        <div className="atalhos">
          {naoSalvo && <button type="button" className="botao secundario" disabled={ocupado} onClick={() => { setCampos(JSON.parse(salvoComo)); setFalha(null); }}>Desfazer</button>}
          <button type="button" className="botao" disabled={ocupado || !naoSalvo} onClick={salvar}>{ocupado ? "Salvando…" : "Salvar"}</button>
        </div>
      </div>
    </div>
  );
}

const porcento = (parte, todo) => (todo > 0 ? `${Math.round((parte / todo) * 100)}%` : "—");
const nomeDaPorta = (o) => (o === "direto" ? "Direto (sem origem)" : o);

function hojeEm(dias) {
  const fmt = (d) => d.toLocaleDateString("en-CA", { timeZone: "America/Campo_Grande" });
  const ate = new Date();
  const desde = new Date(ate.getTime() - (dias - 1) * 86_400_000);
  return [fmt(desde), fmt(ate)];
}

function Funil({ funil }) {
  const etapas = [
    ["Entraram no Match", funil.entradas],
    ["Terminaram a prova", funil.prova],
    ["Viram o resultado", funil.resultado],
    ["Pediram visita", funil.pedidas],
    ["Visita marcada", funil.marcadas],
  ];
  const topo = Math.max(1, ...etapas.map(([, n]) => n));
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {etapas.map(([nome, n], i) => (
        <div key={nome}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }} className="pequeno">
            <span>{nome}</span>
            <span><b><Contador valor={n} /></b>{i > 0 && <span className="mudo"> · {porcento(n, etapas[i - 1][1])} da etapa anterior</span>}</span>
          </div>
          <div style={{ height: 8, borderRadius: 4, background: "var(--painel-2)", overflow: "hidden", marginTop: 4 }}>
            <div style={{ height: "100%", width: `${(n / topo) * 100}%`, background: i === etapas.length - 1 ? "var(--limao)" : "var(--azul)", borderRadius: 4 }} />
          </div>
        </div>
      ))}
      <p className="mudo pequeno" style={{ margin: 0 }}>{funil.sessoes} {funil.sessoes === 1 ? "pessoa começou" : "pessoas começaram"} a prova. Testes da equipe não entram na conta.</p>
    </div>
  );
}

function PainelDoMatch() {
  const [periodo, setPeriodo] = useState("30");
  const { dados, erro } = useCarregar(async () => {
    const [desde, ate] = hojeEm(Number(periodo));
    return exigir(await supabase.rpc("match_painel", { p_desde: desde, p_ate: ate }));
  }, [periodo]);

  const c = dados?.comparacao;
  return (
    <div className="painel formulario">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <h3 style={{ margin: 0 }}>Como o Match está indo</h3>
        <Segmento opcoes={PERIODOS} valor={periodo} aoMudar={setPeriodo} rotulo="Período" pequeno />
      </div>
      <Erro mensagem={erro} />
      {!dados ? <Carregando /> : <>
        <Funil funil={dados.funil} />

        <h4 style={{ margin: "8px 0 0" }}>Lead do Match que vira visita</h4>
        <p className="pequeno" style={{ margin: 0 }}>
          Match: <b>{porcento(c.match_com_visita, c.match_leads)}</b> ({c.match_com_visita} de {c.match_leads} leads) ·
          outros leads de compra: <b>{porcento(c.outros_com_visita, c.outros_leads)}</b> ({c.outros_com_visita} de {c.outros_leads})
        </p>

        <h4 style={{ margin: "8px 0 0" }}>Portas de entrada</h4>
        {dados.portas.length === 0 ? <p className="mudo pequeno" style={{ margin: 0 }}>Ninguém entrou no período.</p> : (
          <div className="tabela-caixa">
            <table>
              <thead><tr><th>Origem</th><th>Entradas</th><th>Prova</th><th>Pediram visita</th><th>Conversão</th></tr></thead>
              <tbody>
                {dados.portas.map((p) => (
                  <tr key={p.origem}>
                    <td>{nomeDaPorta(p.origem)}</td>
                    <td>{p.entradas}</td>
                    <td>{p.prova}</td>
                    <td>{p.pedidas}</td>
                    <td>{porcento(p.pedidas, Math.max(p.entradas, p.sessoes))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mudo pequeno" style={{ margin: 0 }}>A origem vem do link: lfgimoveis.com.br/match?origem=instagram.</p>

        <h4 style={{ margin: "8px 0 0" }}>Buscas sem resultado</h4>
        <p className="mudo pequeno" style={{ margin: 0 }}>Pessoas que não acharam nenhum imóvel no orçamento: mostra o que falta captar.</p>
        {dados.sem_resultado.length === 0 ? <p className="mudo pequeno" style={{ margin: 0 }}>Nenhuma no período.</p> : (
          <div className="tabela-caixa">
            <table>
              <thead><tr><th>Faixa de preço</th><th>Bairro</th><th>Buscas</th></tr></thead>
              <tbody>
                {dados.sem_resultado.map((s) => (
                  <tr key={`${s.faixa}-${s.bairro}`}><td>{s.faixa}</td><td>{s.bairro}</td><td>{s.buscas}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </>}
    </div>
  );
}

export default function MatchDoSite() {
  return (
    <>
      <Parametros />
      <PainelDoMatch />
    </>
  );
}
