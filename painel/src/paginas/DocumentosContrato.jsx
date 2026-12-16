// Locação → ficha do contrato → Documentos (Etapa 5a).
// Contrato, aditivos, laudos, documentos das partes, comprovantes e garantia,
// guardados no espaço privado "contratos" (só a gestão vê). O mesmo nome e tipo
// enviado de novo vira uma nova versão; as anteriores ficam em "versões
// anteriores". Regras e permissões no banco (migração locacao_documentos_contrato).
// Assinatura pela D4Sign, sem integração (o plano da LFG não tem a API): o PDF é
// baixado daqui, assinado na D4Sign e anexado de volta marcado como "assinado".
import { useMemo, useRef, useState } from "react";
import { useAviso } from "../base/Avisos.jsx";
import { Carregando, dataHora, Erro, useCarregar } from "../comum.jsx";
import { reduzirFoto } from "../imoveis.js";
import { useSessao } from "../sessao.jsx";
import { exigir, mensagemDeErro, supabase } from "../supabase.js";

export const TIPOS_DE_DOCUMENTO = [
  ["contrato", "Contrato"],
  ["aditivo", "Aditivo"],
  ["laudo", "Laudo e vistoria"],
  ["documento_pessoal", "Documento das partes"],
  ["comprovante", "Comprovante"],
  ["garantia", "Garantia (apólice, caução)"],
  ["outro", "Outro"],
];
const NOME_DO_TIPO = Object.fromEntries(TIPOS_DE_DOCUMENTO);
const ACEITOS = ".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx";
const LIMITE_MB = 25;
// Foto de documento grande (celular) é reduzida antes de enviar.
const FOTO_MAIOR_LADO = 2400;

const tamanhoLegivel = (b) => (b == null ? "" : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} MB`);
// Nome do arquivo no bucket: só letras simples, números e hífen.
const nomeSeguro = (nome) => nome.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9.]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").toLowerCase().slice(-80) || "arquivo";
const ehImagem = (mime) => /^image\//.test(mime ?? "");
const ehPdf = (mime) => mime === "application/pdf";

function IconeArquivo({ mime }) {
  return (
    <svg className="icone-arquivo" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      {ehImagem(mime)
        ? <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="m21 16-5-5-9 9" /></>
        : <><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4" />{ehPdf(mime) && <path d="M9.5 13h5M9.5 16.5h5" />}</>}
    </svg>
  );
}

export default function DocumentosContrato({ contratoId }) {
  const avisar = useAviso();
  const { versao, souGestorPleno } = useSessao();
  const [assinado, setAssinado] = useState(false);
  const [rodada, setRodada] = useState(0);
  const { dados, erro } = useCarregar(async () => exigir(await supabase
    .from("contrato_documentos")
    .select("*, quem:corretores!contrato_documentos_enviado_por_fkey(nome)")
    .eq("contrato_id", contratoId)
    .order("criado_em", { ascending: false })), [contratoId, versao, rodada]);

  const [tipo, setTipo] = useState("contrato");
  const [descricao, setDescricao] = useState("");
  const [enviando, setEnviando] = useState(null); // "2 de 3"
  const [erroEnvio, setErroEnvio] = useState(null);
  const [arrastando, setArrastando] = useState(false);
  const [apagando, setApagando] = useState(null);
  const [abertas, setAbertas] = useState(() => new Set()); // grupos com versões anteriores à vista
  const entrada = useRef(null);

  // Agrupa por tipo; dentro, cada nome mostra a versão mais nova e guarda as anteriores.
  const grupos = useMemo(() => {
    const porTipo = new Map(TIPOS_DE_DOCUMENTO.map(([id]) => [id, new Map()]));
    for (const d of dados ?? []) {
      const chave = d.nome.toLowerCase();
      const doTipo = porTipo.get(d.tipo) ?? porTipo.get("outro");
      if (!doTipo.has(chave)) doTipo.set(chave, []);
      doTipo.get(chave).push(d);
    }
    return [...porTipo.entries()]
      .map(([id, nomes]) => [id, [...nomes.values()].map((v) => v.sort((a, b) => b.versao - a.versao))])
      .filter(([, itens]) => itens.length);
  }, [dados]);

  async function enviar(arquivos) {
    const lista = [...arquivos];
    if (!lista.length) return;
    setErroEnvio(null);
    let enviados = 0;
    try {
      for (const [n, original] of lista.entries()) {
        setEnviando(`${n + 1} de ${lista.length}`);
        let arquivo = original;
        if (ehImagem(arquivo.type) && arquivo.type !== "image/webp" && arquivo.size > 1.5 * 1024 * 1024) {
          arquivo = await reduzirFoto(arquivo, FOTO_MAIOR_LADO, 0.85);
        }
        if (arquivo.size > LIMITE_MB * 1024 * 1024) throw new Error(`"${original.name}" passa de ${LIMITE_MB} MB.`);
        if (assinado && !ehPdf(arquivo.type || original.type)) throw new Error(`"${original.name}" não é PDF. O documento assinado é o PDF baixado da D4Sign.`);
        const mime = arquivo.type || original.type;
        const caminho = `${contratoId}/${Date.now()}-${nomeSeguro(original.name)}`;
        exigir(await supabase.storage.from("contratos").upload(caminho, arquivo, { contentType: mime }));
        try {
          exigir(await supabase.rpc("registrar_documento_contrato", {
            p_contrato_id: contratoId, p_tipo: tipo, p_nome: original.name, p_descricao: descricao,
            p_caminho: caminho, p_tamanho: arquivo.size, p_mime: mime, p_assinado: assinado,
          }));
        } catch (e) {
          // Sem o registro o arquivo ficaria solto no bucket: desfaz.
          await supabase.storage.from("contratos").remove([caminho]);
          throw e;
        }
        enviados += 1;
      }
      setDescricao("");
      setAssinado(false);
      avisar(enviados === 1 ? "Documento guardado." : `${enviados} documentos guardados.`);
    } catch (e) {
      setErroEnvio(`${enviados ? `${enviados} enviado(s). ` : ""}${mensagemDeErro(e)}`);
    } finally {
      setEnviando(null);
      if (entrada.current) entrada.current.value = "";
      setRodada((r) => r + 1);
    }
  }

  async function abrir(d, baixar = false) {
    try {
      const { data, error } = await supabase.storage.from("contratos").createSignedUrl(d.caminho, 600, baixar ? { download: d.nome } : undefined);
      if (error) throw error;
      window.open(data.signedUrl, "_blank", "noopener");
    } catch (e) {
      setErroEnvio(mensagemDeErro(e));
    }
  }

  async function apagar(d) {
    try {
      const caminho = exigir(await supabase.rpc("excluir_documento_contrato", { p_id: d.id }));
      await supabase.storage.from("contratos").remove([caminho]);
      avisar("Documento apagado.");
    } catch (e) {
      setErroEnvio(mensagemDeErro(e));
    } finally {
      setApagando(null);
      setRodada((r) => r + 1);
    }
  }

  const linha = (d, anterior = false) => (
    <li key={d.id} className={`documento${anterior ? " anterior" : ""}`}>
      <IconeArquivo mime={d.mime} />
      <div className="documento-info">
        <b title={d.nome}>{d.nome}</b>
        <span className="mudo pequeno">
          v{d.versao}{d.tamanho != null ? ` · ${tamanhoLegivel(d.tamanho)}` : ""} · {dataHora(d.criado_em)}{d.quem?.nome ? ` · ${d.quem.nome.split(" ")[0]}` : ""}
          {d.origem !== "anexo" && <span className="etiqueta pronto" style={{ marginLeft: 6 }}>{d.origem === "assinado" ? "Assinado" : "Gerado pelo sistema"}</span>}
        </span>
        {d.descricao && <span className="pequeno">{d.descricao}</span>}
      </div>
      <div className="documento-acoes">
        <button type="button" className="botao secundario pequeno" onClick={() => abrir(d)}>Abrir</button>
        <button type="button" className="botao secundario pequeno" onClick={() => abrir(d, true)}>Baixar</button>
        {(d.origem === "anexo" || souGestorPleno) && (apagando === d.id ? (
          <>
            <button type="button" className="botao perigo pequeno" onClick={() => apagar(d)}>Confirmar</button>
            <button type="button" className="botao secundario pequeno" onClick={() => setApagando(null)}>Não</button>
          </>
        ) : (
          <button type="button" className="botao secundario pequeno" onClick={() => setApagando(d.id)} aria-label={`Apagar ${d.nome}`}>Apagar</button>
        ))}
      </div>
    </li>
  );

  return (
    <div className="documentos-contrato">
      <div
        className={`envio-documento${arrastando ? " arrastando" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
        onDragLeave={() => setArrastando(false)}
        onDrop={(e) => { e.preventDefault(); setArrastando(false); if (!enviando) enviar(e.dataTransfer.files); }}
      >
        <div className="grade-prazos">
          <label className="campo">
            Tipo
            <select value={tipo} onChange={(e) => setTipo(e.target.value)} disabled={!!enviando}>
              {TIPOS_DE_DOCUMENTO.map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}
            </select>
          </label>
          <label className="campo">
            Descrição <small className="mudo">(opcional)</small>
            <input maxLength={500} value={descricao} onChange={(e) => setDescricao(e.target.value)} disabled={!!enviando} placeholder="Ex.: RG do locatário, apólice 2026" />
          </label>
        </div>
        <label className="linha-marcar">
          <input type="checkbox" checked={assinado} disabled={!!enviando} onChange={(e) => setAssinado(e.target.checked)} />
          Documento assinado (PDF baixado da D4Sign)
        </label>
        <div className="envio-documento-acao">
          <label className={`botao${enviando ? " desativado" : ""}`}>
            {enviando ? `Enviando ${enviando}…` : assinado ? "Escolher o PDF assinado" : "Escolher arquivos"}
            <input ref={entrada} type="file" multiple={!assinado} accept={assinado ? ".pdf" : ACEITOS} className="invisivel" disabled={!!enviando} onChange={(e) => enviar(e.target.files)} />
          </label>
          <span className="mudo pequeno">PDF, foto ou Word, até {LIMITE_MB} MB cada. No computador, dá para arrastar os arquivos para cá.</span>
        </div>
        <p className="mudo pequeno" style={{ margin: 0 }}>
          Para assinar: baixe o PDF aqui, envie pela <a href="https://secure.d4sign.com.br" target="_blank" rel="noopener noreferrer">D4Sign</a> e, depois de assinado, anexe o PDF que a D4Sign devolve marcando a opção acima. Ele fica marcado como assinado e só o gestor apaga.
        </p>
      </div>

      <Erro mensagem={erroEnvio || erro} />
      {!dados ? <Carregando linhas={2} /> : !grupos.length ? (
        <p className="mudo" style={{ margin: 0 }}>Nenhum documento guardado ainda.</p>
      ) : grupos.map(([idTipo, itens]) => (
        <div key={idTipo} className="grupo-documentos">
          <h4>{NOME_DO_TIPO[idTipo]} <span className="mudo pequeno">({itens.length})</span></h4>
          <ul className="lista-documentos entra-lista">
            {itens.map((versoes) => {
              const [atual, ...anteriores] = versoes;
              const chave = `${idTipo}:${atual.nome.toLowerCase()}`;
              const mostrar = abertas.has(chave);
              return [
                linha(atual),
                anteriores.length > 0 && (
                  <li key={`${chave}-anteriores`} className="versoes-anteriores">
                    <button type="button" className="link-botao pequeno" aria-expanded={mostrar} onClick={() => setAbertas((a) => {
                      const nova = new Set(a);
                      if (nova.has(chave)) nova.delete(chave);
                      else nova.add(chave);
                      return nova;
                    })}>
                      {mostrar ? "Esconder" : "Ver"} {anteriores.length === 1 ? "a versão anterior" : `as ${anteriores.length} versões anteriores`}
                    </button>
                  </li>
                ),
                ...(mostrar ? anteriores.map((d) => linha(d, true)) : []),
              ];
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
