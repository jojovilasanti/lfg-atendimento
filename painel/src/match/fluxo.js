// Passos do match que mexem na sessão: começar, salvar respostas, swipe,
// resultado. Cada um chama o servidor e guarda a resposta no navegador.
import { chamar } from "./api.js";
import { esquecerSessao, lerEstado, mudarEstado } from "./estado.js";
import { caminho, ir } from "./rotas.js";

export const ORIGEM_VALIDA = /^[a-z0-9-]{1,60}$/;

// Vitrine: total de imóveis, fotos da entrada, CRECI e bairros para a pergunta 10.
let vitrineEmAndamento = null;
export function carregarVitrine() {
  const { vitrine } = lerEstado();
  if (vitrine && vitrine.guardada_em > Date.now() - 3_600_000) return Promise.resolve(vitrine);
  vitrineEmAndamento ??= chamar("vitrine")
    .then((v) => {
      const guardada = { ...v, guardada_em: Date.now() };
      mudarEstado({ vitrine: guardada });
      return guardada;
    })
    .finally(() => {
      vitrineEmAndamento = null;
    });
  return vitrineEmAndamento;
}

export async function comecar(perfil = null) {
  const { origem } = lerEstado();
  const r = await chamar("sessao_criar", { ...(perfil ? { perfil } : {}), ...(origem ? { origem } : {}) });
  esquecerSessao();
  mudarEstado({ token: r.token, sessao_id: r.sessao_id, respostas: r.respostas ?? {} });
  ir(caminho("prova", r.proxima_pergunta ?? 1));
}

// O servidor grava prova_iniciada e pergunta_respondida junto com a resposta.
export async function salvarRespostas(parcial, numero) {
  const { token } = lerEstado();
  const r = await chamar("respostas_salvar", { respostas: parcial, numero }, token);
  mudarEstado({ respostas: r.respostas, previa: r.previa ?? null, resultado: null, swipe: null });
  return r;
}

export async function carregarResultado({ refazer = false } = {}) {
  const { token, resultado } = lerEstado();
  if (resultado && !refazer) return resultado;
  const r = await chamar("resultado", {}, token);
  mudarEstado({ resultado: { ...r, calculado_em: Date.now() } });
  return r;
}

// Sessão vencida ou apagada: volta para a entrada.
export function tratarErroDeSessao(erro) {
  if (erro?.status === 401) {
    esquecerSessao();
    ir(`${caminho()}?expirou=1`, { substituir: true });
    return true;
  }
  return false;
}
