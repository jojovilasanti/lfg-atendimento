// Conversa com a função "match" do Supabase. O navegador não fala com as
// tabelas: só manda a ação e mostra o que o servidor calculou.
// No desenvolvimento, /match-api passa pelo vite.config.js (chave do simulador).
// VITE_MATCH_LOCAL=1 no build só para medir o build aqui com o "vite preview".
const ENDERECO = import.meta.env.DEV || import.meta.env.VITE_MATCH_LOCAL === "1" ? "/match-api" : "https://nlbonjxmzmwsyuirxnzu.supabase.co/functions/v1/match";
// Chave pública do projeto (a mesma do painel): pode ficar no navegador.
const CHAVE_PUBLICA = "sb_publishable_oKbJ2oePBC6Lc916feMfSQ_qlsizS69";

export class ErroDoMatch extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

export async function chamar(acao, dados = {}, token = null) {
  let resposta;
  try {
    resposta = await fetch(ENDERECO, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: CHAVE_PUBLICA, ...(token ? { "x-match-token": token } : {}) },
      body: JSON.stringify({ acao, ...dados }),
    });
  } catch {
    throw new ErroDoMatch(0, "Sem conexão. Confira a internet e tente de novo.");
  }
  let corpo = null;
  try {
    corpo = await resposta.json();
  } catch {
    // resposta sem corpo
  }
  if (!resposta.ok) throw new ErroDoMatch(resposta.status, corpo?.erro ?? "Algo deu errado. Tente de novo em instantes.");
  return corpo;
}

// Eventos do funil: não seguram a tela nem mostram erro.
export function registrar(nome, dados = null, token = null) {
  chamar("evento", { nome, ...(dados ? { dados } : {}) }, token).catch(() => {});
}
