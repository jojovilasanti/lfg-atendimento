import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const raiz = (caminho) => fileURLToPath(new URL(caminho, import.meta.url));

// Match LFG (/match): página pública com entrada própria (match/index.html), para
// o código do match não pesar no painel. As telas usam endereços de verdade
// (/match/prova/3), então o servidor de desenvolvimento entrega match/index.html
// para qualquer endereço abaixo de /match (no ar, o Caddy faz o mesmo).
//
// O match fica desligado até a etapa 9. Para testar aqui, o servidor de
// desenvolvimento repassa /match-api para a função "match" com a chave do
// simulador, lida do .env.local na hora. A chave fica só neste computador:
// nunca vai para o navegador nem para o build.
function matchLocal() {
  const lerChave = () => {
    try {
      const linha = readFileSync(raiz("../.env.local"), "utf8").split(/\r?\n/).find((l) => l.startsWith("SIMULADOR_CHAVE="));
      return linha ? linha.slice("SIMULADOR_CHAVE=".length).trim() : "";
    } catch {
      return "";
    }
  };
  const repasse = {
    "/match-api": {
      target: "https://nlbonjxmzmwsyuirxnzu.supabase.co",
      changeOrigin: true,
      rewrite: () => "/functions/v1/match",
      configure: (proxy) => {
        proxy.on("proxyReq", (pedido) => {
          const chave = lerChave();
          if (chave) pedido.setHeader("x-simulador-chave", chave);
          pedido.removeHeader("origin");
        });
      },
    },
  };
  const entregarMatch = (servidor) => {
    servidor.middlewares.use((pedido, _resposta, seguir) => {
      const caminho = (pedido.url ?? "").split("?")[0];
      if (/^\/match(\/|$)/.test(caminho) && !/\.[a-z0-9]+$/i.test(caminho)) pedido.url = "/match/index.html";
      seguir();
    });
  };
  // Também no "vite preview", para medir o build de produção aqui (Lighthouse).
  return {
    name: "match-local",
    apply: "serve",
    config: () => ({ server: { proxy: repasse }, preview: { proxy: repasse } }),
    configureServer: entregarMatch,
    configurePreviewServer: entregarMatch,
  };
}

// MATCH_SO=1: monta só o Match, para o site (www.lfgimoveis.com.br/match), com os
// arquivos em /match/assets. scripts/publicar-match.sh usa este modo.
const soMatch = process.env.MATCH_SO === "1";

export default defineConfig({
  plugins: [react(), matchLocal()],
  ...(soMatch ? { base: "/match/", publicDir: false } : {}),
  // "@/" aponta para src/ (componentes do React Bits instalados pelo shadcn vão para src/efeitos).
  // "@match-prova" é a prova do match, a mesma que o servidor usa.
  resolve: {
    alias: {
      "@": raiz("./src"),
      "@match-prova": raiz("../supabase/functions/_shared/match/prova.ts"),
    },
  },
  server: { port: 5173, strictPort: true, fs: { allow: [raiz("."), raiz("../supabase/functions/_shared/match")] } },
  build: soMatch
    ? { outDir: "dist-match", emptyOutDir: true, rollupOptions: { input: { match: raiz("./match/index.html") } } }
    : { rollupOptions: { input: { painel: raiz("./index.html"), match: raiz("./match/index.html") } } },
});
