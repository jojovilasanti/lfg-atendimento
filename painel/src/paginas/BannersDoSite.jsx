// Site → Banners: carrossel em tela cheia no topo da página inicial. Cada banner
// mostra um empreendimento, um imóvel ou uma imagem própria. Com empreendimento
// ou imóvel, a foto, o nome e o link vêm do cadastro (dá para trocar a foto).
// A lista é salva inteira, na ordem da tela. Sem banner ligado, o site mostra a
// abertura normal.
import { useEffect, useState } from "react";
import { Carregando, Erro, Interruptor, useCarregar } from "../comum.jsx";
import { enviarImagemDoSite } from "../imagensDoSite.js";
import { useSessao } from "../sessao.jsx";
import { ETIQUETA_DO_STATUS } from "../siteTema.js";
import { exigir, mensagemDeErro, supabase } from "../supabase.js";

const NOVO = {
  ativo: true, origem: "empreendimento", empreendimento_id: "", imovel_codigo: "", referencia: "",
  etiqueta: "", imagem_url: "", imagem_celular_url: "", titulo: "", texto: "", botao: "", link: "",
};
const chave = () => Math.random().toString(36).slice(2);
const SUGESTOES_DE_ETIQUETA = ["LANÇAMENTO", "EM CONSTRUÇÃO", "PRONTO", "DESTAQUE", "OPORTUNIDADE"];
const ORIGENS = [
  ["empreendimento", "Empreendimento", "Foto, nome e link vêm do cadastro do empreendimento."],
  ["imovel", "Imóvel", "Foto, bairro e link vêm do imóvel, pela referência."],
  ["imagem", "Imagem própria", "Você envia a imagem e escreve o título e o link."],
];

export default function BannersDoSite({ whatsapp }) {
  const { versao } = useSessao();
  const { dados, erro } = useCarregar(async () => {
    const [banners, emps] = await Promise.all([
      supabase.from("banners_site").select("*").order("ordem"),
      supabase.from("empreendimentos").select("id, slug, nome, bairro, status, fotos, ativo").order("ordem"),
    ]);
    const lista = exigir(banners);
    // Referência de quem já está ligado a um imóvel (a gestão conhece a referência, não o código).
    const codigos = lista.map((b) => b.imovel_codigo).filter(Boolean);
    const imoveis = codigos.length ? exigir(await supabase.from("imoveis").select("codigo, referencia").in("codigo", codigos)) : [];
    return { banners: lista, emps: exigir(emps), referencias: new Map(imoveis.map((i) => [i.codigo, i.referencia])) };
  }, [versao]);
  const [lista, setLista] = useState(null);
  const [salvoComo, setSalvoComo] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);

  useEffect(() => {
    if (!dados || lista) return;
    const iniciais = dados.banners.map((b) => {
      const limpo = Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v ?? ""]));
      const origem = b.empreendimento_id ? "empreendimento" : b.imovel_codigo ? "imovel" : "imagem";
      return { ...NOVO, ...limpo, origem, referencia: dados.referencias.get(b.imovel_codigo) ?? b.imovel_codigo ?? "", chave: b.id };
    });
    setLista(iniciais);
    setSalvoComo(JSON.stringify(iniciais));
  }, [dados, lista]);

  if (!lista) return <><Erro mensagem={erro} /><Carregando /></>;
  const mudar = (n, mudanca) => { setAviso(null); setLista(lista.map((b, i) => (i === n ? { ...b, ...mudanca } : b))); };
  const mover = (de, para) => { const nova = [...lista]; const [b] = nova.splice(de, 1); nova.splice(para, 0, b); setLista(nova); };
  const naoSalvo = JSON.stringify(lista) !== salvoComo;
  const conversa = whatsapp ? `https://wa.me/${String(whatsapp).replace(/\D/g, "")}` : "";
  const empDe = (id) => dados.emps.find((m) => m.id === id);

  async function salvar() {
    setOcupado(true);
    setAviso(null);
    try {
      // Imóvel: a tela pede a referência; o banco guarda o código.
      const refs = [...new Set(lista.filter((b) => b.origem === "imovel" && b.referencia.trim()).map((b) => b.referencia.trim().toUpperCase()))];
      const achados = refs.length ? exigir(await supabase.from("imoveis").select("codigo, referencia, ativo").in("referencia", refs)) : [];
      const codigoDa = new Map(achados.map((i) => [i.referencia, i]));
      const itens = lista.map((b, n) => {
        const base = {
          ativo: b.ativo, etiqueta: b.etiqueta, imagem_url: b.imagem_url, imagem_celular_url: b.imagem_celular_url,
          titulo: b.titulo, texto: b.texto, botao: b.botao, link: b.link,
        };
        if (b.origem === "empreendimento") {
          if (!b.empreendimento_id) throw new Error(`Banner ${n + 1}: escolha o empreendimento.`);
          return { ...base, empreendimento_id: b.empreendimento_id };
        }
        if (b.origem === "imovel") {
          const ref = b.referencia.trim().toUpperCase();
          if (!ref) throw new Error(`Banner ${n + 1}: informe a referência do imóvel (ex.: CA00325).`);
          const imovel = codigoDa.get(ref);
          if (!imovel) throw new Error(`Banner ${n + 1}: não achei imóvel com a referência ${ref}.`);
          if (!imovel.ativo) throw new Error(`Banner ${n + 1}: o imóvel ${ref} não está ativo, então não aparece no site.`);
          return { ...base, imovel_codigo: imovel.codigo };
        }
        if (!b.imagem_url) throw new Error(`Banner ${n + 1}: envie a imagem para computador.`);
        return base;
      });
      exigir(await supabase.rpc("salvar_banners", { p_banners: itens }));
      setSalvoComo(JSON.stringify(lista));
      setAviso(["ok", "Banners salvos. O site muda em cerca de 1 minuto."]);
    } catch (e) {
      setAviso(["erro", mensagemDeErro(e)]);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="formulario">
      <div className="painel formulario">
        <p className="mudo pequeno" style={{ margin: 0 }}>
          Os banners ligados ocupam a tela inteira no topo da página inicial, na ordem abaixo, e passam sozinhos a cada 6 segundos. Têm setas nas laterais e, no celular, dá para arrastar. Sem nenhum banner ligado, o site mostra a abertura da aba Abertura.
        </p>
      </div>
      {lista.map((b, n) => {
        const emp = b.origem === "empreendimento" ? empDe(b.empreendimento_id) : null;
        return (
          <div key={b.chave} className="painel formulario banner-painel">
            <div className="cabeca-banner">
              <b>Banner {n + 1}</b>
              <div className="atalhos">
                <button type="button" className="botao secundario pequeno" aria-label={`Subir o banner ${n + 1}`} disabled={n === 0} onClick={() => mover(n, n - 1)}>↑</button>
                <button type="button" className="botao secundario pequeno" aria-label={`Descer o banner ${n + 1}`} disabled={n === lista.length - 1} onClick={() => mover(n, n + 1)}>↓</button>
                <button type="button" className="botao secundario pequeno" onClick={() => setLista(lista.filter((_, i) => i !== n))}>Tirar</button>
              </div>
            </div>
            <div className="linha-interruptor">
              <Interruptor ligado={!!b.ativo} aoMudar={(v) => mudar(n, { ativo: v })} rotulo={b.ativo ? "Desligar o banner" : "Ligar o banner"} />
              <span className="pequeno">{b.ativo ? "Ligado: aparece no site" : "Desligado: não aparece"}</span>
            </div>

            <div className="opcoes-radio" role="radiogroup" aria-label={`O que o banner ${n + 1} mostra`}>
              {ORIGENS.map(([id, nome, dica]) => (
                <label key={id} className={b.origem === id ? "marcado" : ""}>
                  <input type="radio" name={`origem-${b.chave}`} checked={b.origem === id} onChange={() => mudar(n, { origem: id })} />
                  <span><b>{nome}</b><br /><span className="mudo pequeno">{dica}</span></span>
                </label>
              ))}
            </div>

            {b.origem === "empreendimento" && (
              <label className="campo">Empreendimento
                <select
                  value={b.empreendimento_id}
                  onChange={(e) => {
                    const escolhido = empDe(e.target.value);
                    // Etiqueta sugerida pela situação da obra, se ainda estiver vazia.
                    mudar(n, { empreendimento_id: e.target.value, etiqueta: b.etiqueta || (escolhido ? ETIQUETA_DO_STATUS[escolhido.status] ?? "" : "") });
                  }}
                >
                  <option value="">Escolha…</option>
                  {dados.emps.map((m) => <option key={m.id} value={m.id}>{m.nome}{m.bairro ? ` · ${m.bairro}` : ""}{m.ativo ? "" : " (desligado)"}</option>)}
                </select>
                {emp && !emp.ativo && <small className="texto-alerta">Este empreendimento está desligado: o banner não aparece até ligar o empreendimento.</small>}
                {emp && !emp.fotos?.length && !b.imagem_url && <small className="texto-alerta">Este empreendimento ainda não tem fotos. Envie uma imagem abaixo.</small>}
              </label>
            )}
            {b.origem === "imovel" && (
              <label className="campo">Referência do imóvel
                <input value={b.referencia} onChange={(e) => mudar(n, { referencia: e.target.value.toUpperCase() })} placeholder="CA00325" maxLength={30} />
                <small className="mudo">A mesma referência que aparece no site e no estoque.</small>
              </label>
            )}

            <label className="campo">Etiqueta <small className="mudo">(pequena, acima do nome; opcional)</small>
              <input maxLength={30} value={b.etiqueta} onChange={(e) => mudar(n, { etiqueta: e.target.value.toUpperCase() })} placeholder="LANÇAMENTO" />
            </label>
            <div className="atalhos">
              <span className="mudo pequeno">Sugestões:</span>
              {SUGESTOES_DE_ETIQUETA.map((s) => <button key={s} type="button" className="link-botao pequeno" onClick={() => mudar(n, { etiqueta: s })}>{s}</button>)}
            </div>

            <div className="grade-prazos">
              <ImagemDoBanner
                rotulo={b.origem === "imagem" ? "Imagem para computador" : "Outra foto para computador (opcional)"}
                dica={b.origem === "imagem" ? "Horizontal, pelo menos 1920 × 1080 pixels." : "Sem ela, o site usa a primeira foto do cadastro."}
                url={b.imagem_url} aoMudar={(url) => mudar(n, { imagem_url: url })} aoFalhar={(m) => setAviso(["erro", m])}
              />
              <ImagemDoBanner rotulo="Imagem para celular" dica="Vertical, 1080 × 1350 pixels. Sem ela, o celular usa a de computador." url={b.imagem_celular_url} aoMudar={(url) => mudar(n, { imagem_celular_url: url })} aoFalhar={(m) => setAviso(["erro", m])} />
            </div>
            <label className="campo">{b.origem === "imagem" ? "Título" : "Outro nome"} <small className="mudo">({b.origem === "imagem" ? "opcional" : "sem ele, usa o nome do cadastro"})</small>
              <input maxLength={90} value={b.titulo} onChange={(e) => mudar(n, { titulo: e.target.value })} />
            </label>
            <label className="campo">Texto curto <small className="mudo">(opcional)</small><input maxLength={200} value={b.texto} onChange={(e) => mudar(n, { texto: e.target.value })} /></label>
            <div className="grade-prazos">
              <label className="campo">Texto do botão <small className="mudo">(sem botão, o banner inteiro vira link)</small><input maxLength={40} value={b.botao} onChange={(e) => mudar(n, { botao: e.target.value })} placeholder={b.origem === "imagem" ? "Conhecer" : "Ver mais"} /></label>
              <label className="campo">Link <small className="mudo">({b.origem === "imagem" ? "opcional" : "sem ele, abre a página do cadastro"})</small><input value={b.link} onChange={(e) => mudar(n, { link: e.target.value })} placeholder="/empreendimentos/ ou https://" /></label>
            </div>
            {b.origem === "imagem" && (
              <div className="atalhos">
                <span className="mudo pequeno">Atalhos do link:</span>
                {dados.emps.filter((m) => m.ativo).map((m) => (
                  <button key={m.slug} type="button" className="link-botao pequeno" onClick={() => mudar(n, { link: `/empreendimentos/${m.slug}/` })}>{m.nome}</button>
                ))}
                <button type="button" className="link-botao pequeno" onClick={() => mudar(n, { link: "/empreendimentos/" })}>Todos os empreendimentos</button>
                {conversa && <button type="button" className="link-botao pequeno" onClick={() => mudar(n, { link: conversa })}>WhatsApp da LFG</button>}
              </div>
            )}
          </div>
        );
      })}
      {lista.length < 12 && (
        <button type="button" className="botao secundario" style={{ alignSelf: "flex-start" }} onClick={() => setLista([...lista, { ...NOVO, chave: chave() }])}>+ Novo banner</button>
      )}
      {aviso && <p className={aviso[0] === "ok" ? "aviso-ok" : "aviso-erro"} role="status" style={{ margin: 0 }}>{aviso[1]}</p>}
      <div className={`barra-salvar-site ${naoSalvo ? "pendente" : ""}`}>
        <span className="pequeno mudo">{naoSalvo ? "Há alterações nos banners que ainda não foram salvas." : "Banners salvos."}</span>
        <div className="atalhos">
          {naoSalvo && <button type="button" className="botao secundario" disabled={ocupado} onClick={() => setLista(JSON.parse(salvoComo))}>Desfazer</button>}
          <button type="button" className="botao" disabled={ocupado || !naoSalvo} onClick={salvar}>{ocupado ? "Salvando…" : "Salvar banners"}</button>
        </div>
      </div>
    </div>
  );
}

function ImagemDoBanner({ rotulo, dica, url, aoMudar, aoFalhar }) {
  const [enviando, setEnviando] = useState(false);
  async function enviar(evento) {
    const arquivo = evento.target.files?.[0];
    evento.target.value = "";
    if (!arquivo) return;
    setEnviando(true);
    try {
      aoMudar(await enviarImagemDoSite(arquivo, "banners"));
    } catch (e) {
      aoFalhar(mensagemDeErro(e));
    } finally {
      setEnviando(false);
    }
  }
  return (
    <div className="campo-imagem">
      <span className="rotulo">{rotulo}</span>
      {url ? <img src={url} alt={rotulo} /> : null}
      <p className="mudo pequeno" style={{ margin: 0 }}>{dica}</p>
      <div className="atalhos">
        <label className="botao secundario pequeno">
          {enviando ? "Enviando…" : url ? "Trocar" : "Enviar imagem"}
          <input type="file" accept="image/jpeg,image/png,image/webp" className="invisivel" disabled={enviando} onChange={enviar} />
        </label>
        {url && <button type="button" className="botao secundario pequeno" onClick={() => aoMudar("")}>Tirar</button>}
      </div>
    </div>
  );
}
