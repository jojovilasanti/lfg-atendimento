# Match LFG — especificação para o Claude Code

Dec 8, 2026 · @Joacyr

## Resumo para o Claude Code

Construir o **Match LFG**: uma página pública, aberta em nova janela a partir do site da LFG, em que o comprador faz uma prova de 10 perguntas, curte imóveis num swipe curto e recebe de 3 a 5 imóveis do estoque de venda da LFG com nota de compatibilidade (0 a 100), custo para morar por mês e o motivo da recomendação. O pedido de visita vira um lead no sistema que já existe, com o perfil completo.

O match é um módulo novo **dentro do sistema LFG Atendimento** (projeto Supabase lfg-atendimento, domínio lfg.jojodigitals.com). Ele lê a tabela imoveis e grava na tabela leads, sem criar um segundo cadastro de imóveis.

**Regras de trabalho**

- Antes de qualquer código, leia o repositório e confirme como o sistema já resolve rotas, autenticação, estilos, chamadas ao Supabase e envio para a Thais. Siga os padrões existentes.
- Não altere tabelas, funções ou telas do sistema fora do que este documento pede. Mudanças em tabelas existentes só por migração nova e só nas colunas listadas aqui.
- Trabalhe por etapas (seção "Plano de execução"), com uma migração e um commit por etapa, e pare ao fim de cada etapa para validação.
- Todo cálculo de dinheiro e nota roda no servidor. O navegador só mostra.
- Quando algo deste documento conflitar com o que existe no código, pergunte antes de decidir.

**Referências visuais**

- Canvas com as telas do celular e a página desktop: [Match LFG — telas do MVP](https://claude.ai/artifact/9ZtquNFu64NBWdpuZF3qsQ). Peça ao Joacyr para exportar o HTML de cada tela para a pasta docs/match-design do repositório, porque o link é privado.
- Plano do MVP com a lógica de negócio: [MVP — App de Match Imobiliário (LFG)](https://claude.ai/artifact/9dG1mqjhRn5zGt66WsV5pJ).
- Inspiração de produto: [Vollante](https://vollante.app/), que recomenda carros pelo custo mensal real.

## Onde o match entra no sistema

O match é uma área pública do sistema, sem login, em lfg.jojodigitals.com/match, que o site da LFG abre em nova janela. Usa o mesmo projeto Supabase (lfg-atendimento, ref nlbonjxmzmwsyuirxnzu) e o mesmo estoque.

| Item | Como fica |
| --- | --- |
| Endereço | /match (entrada), com as telas internas abaixo dele. Confirmar com o Joacyr se fica nesse caminho ou num subdomínio |
| Acesso | Público, sem conta. O progresso fica salvo no navegador até o pedido de visita |
| Portas de entrada no site | Item no menu, banner na página principal e botão na página de cada imóvel. Todos com target="\_blank" e parâmetro de origem (?origem=menu, banner, imovel-CODIGO, anuncio, qrcode) |
| Liga e desliga | Nova chave match na tabela configuracoes (jsonb): ativo, texto do botão do menu e parâmetros financeiros. Editável só pelo perfil Gestor, na tela de configuração de sites que já existe |
| Volta ao site | Logo da LFG e link "Voltar ao site" apontam para o site da LFG |
| Estoque | Leitura da tabela imoveis: ativo = true, venda = true, situacao = 'disponivel' e valor\_venda > 0 |

Hoje o estoque tem 223 imóveis de venda ativos, todos com preço, condomínio, IPTU, coordenadas e características preenchidos. Antes de usar, verificar quantos têm condomínio ou IPTU igual a zero e tratar zero como "não informado" quando o tipo for apartamento ou casa em condomínio.

## Escopo do MVP

O MVP cobre só compra, só imóveis da LFG em Campo Grande e só web (celular e desktop). Tudo o que fica fora espera a validação do piloto.

| Entra | Fica para depois |
| --- | --- |
| Página de entrada (celular e desktop) com vitrine animada, exemplos por perfil e rolagem "Do primeiro clique à visita" | App nas lojas |
| Prova de 10 perguntas + 4 perfis prontos | Prova que muda conforme as respostas |
| Prévia financeira (capacidade de compra e parcela) | Pré-aprovação real com banco |
| Swipe de até 20 imóveis, pulável | Recomendação por aprendizado de máquina |
| Resultado com 3 a 5 imóveis + bloco "Quase dentro do orçamento" | Comparador lado a lado |
| Página do imóvel com custo para morar e dinheiro na mão | Agendamento direto na agenda do corretor |
| Pedido de visita → lead na tabela leads, atendido pela Thais | Alertas de imóvel novo compatível |
| Permuta como pergunta e filtro simples | Cruzamento de permuta e permuta em cadeia |
| Parâmetros financeiros editáveis pelo gestor | Locação |
| Etiquetas dos imóveis geradas a partir de caracteristicas, com revisão | Empreendimentos na planta (tabela empreendimentos) |

## Rotas e telas

São 7 telas no celular e 1 página de entrada no desktop. No desktop, as telas 2 a 7 usam o mesmo layout do celular centralizado numa coluna de até 560 px, com fundo #00243a nas laterais.

| Rota | Tela | O que tem | Referência no canvas |
| --- | --- | --- | --- |
| /match | Entrada | Celular: topo azul-marinho, título "Descubra o Imóvel Ideal para a sua vida!", leque de 3 fotos, botão Começar agora, perfis, como funciona. Desktop: tudo da seção Design | Main e Desktop |
| /match/prova/\[n\] | Prova | Uma pergunta por tela, barra de 10 segmentos, botões grandes, Voltar e Continuar | Prova |
| /match/previa | Prévia financeira | "Você pode buscar imóveis de até R$ X", medidor de quanto da renda a parcela ocupa, composição do valor, aviso de simulação | Previa |
| /match/curtir | Swipe | Fundo escuro, cartão com foto inteira, sem preço, botões passar, amei (vale 2) e curtir, contador 7 de 20, Pular | Swipe |
| /match/resultado | Resultado | "Deu match com N imóveis", cartões com anel de nota, preço, custo por mês, motivos e ponto fraco; bloco "Quase dentro do orçamento"; enviar matches no WhatsApp | Resultado |
| /match/imovel/\[codigo\] | Imóvel | Fotos, nota, preço, ficha, barra do custo para morar, dinheiro na mão, tempo até o trabalho, por que deu match, Quero visitar | Imovel |
| /match/visita | Contato | Resumo do imóvel, nome, WhatsApp, aceite LGPD, Quero visitar e tela de confirmação | Contato |

O resultado também tem um link compartilhável (/match/r/\[id\_sessao\]) que mostra os mesmos imóveis sem os dados financeiros da pessoa.

## Design

O match usa as cores da LFG num visual escuro e moderno, com títulos grandes e texto grosso o bastante para ler bem no celular. As fontes do match são próprias dele e não mudam o resto do sistema.

**Cores (variáveis CSS com prefixo --match-)**

| Nome | Hex | Uso |
| --- | --- | --- |
| navy | #003654 | Cor da marca, topos, painéis, botão secundário escuro |
| navy-deep | #00243a | Fundo da página desktop |
| navy-panel | #002a42 | Painéis e fundo do swipe |
| navy-raised | #0b4566 | Botões redondos, hover dos cartões |
| line | #0f4f74 | Linhas e bordas no escuro |
| lime | #94bf0b | Botões de ação (texto navy em cima), anel da nota |
| lime-text | #b9e03a | Números em verde sobre fundo escuro |
| sky | #7cc4ea | Links e destaques sobre fundo escuro |
| link | #005d92 | Links sobre fundo claro |
| mist | #eef3f6 | Fundo das telas claras (prova, resultado) |
| muted-dark | #a9c3d3 | Texto de apoio sobre escuro |
| muted-light | #3e5a6c | Texto de apoio sobre claro |

Nunca usar texto branco sobre o verde #94bf0b: o contraste não passa. Verde sempre com texto navy.

**Tipografia**

- Títulos e números grandes: Bricolage Grotesque 700–800, letter-spacing −0,03em. Pesos carregados: 700..800.
- Texto: Figtree 400, 600 e 700. Corpo de 16 px no mínimo no celular; nada abaixo de 13 px.
- Sem rótulos em caixa alta e sem setas nos botões.

**Componentes**

- Botão principal: pílula, 58–66 px de altura, fundo lime, texto navy 700.
- Botão secundário: pílula com borda de 2 px (#3b7396 no escuro, #c3d3de no claro).
- Cartões: raio 24–30 px; painéis de tela inteira com raio 28 px só no topo, sobrepostos 24 px ao bloco de cima.
- Anel de nota: SVG com círculo r = 23, circunferência 145, stroke-dasharray = "(nota × 1,45) 145", girado −90°.
- Barra de custo: três segmentos proporcionais (parcela, condomínio, IPTU) com legenda.
- Espaços de foto: sempre `<img loading="lazy" decoding="async">` com width e height definidos, a partir de foto\_principal e fotos.
- Celular da rolagem: imagem PNG de moldura (330 × 662 px, tela em left 16, top 13, 298 × 636, raio 48). Exportar do canvas para public/match/celular-lfg.png.

**Animações da página desktop**

| Onde | O que faz | Como |
| --- | --- | --- |
| Topo, ao abrir | As 2 fotos laterais se abrem em leque, o cartão de match sobe e o anel conta de 0 a 92 | Keyframes CSS com atraso; contador com @property --n e counter() |
| Vitrine "À venda na LFG agora" | Faixa de imóveis rola sozinha de um lado para o outro e para no hover; cartão sobe 6 px no hover | translateX em loop alternado, 40 s; máscara para esmaecer as bordas |
| Exemplos por perfil | Ao clicar no perfil, respostas e recomendação trocam | Estado no componente; dados da seção "Prova e perfis prontos" |
| "Do primeiro clique à visita" | Celular fica preso na tela, inclina de −4° a 4° com a rolagem e troca entre 4 telas (prova, swipe, matches, WhatsApp); pontinhos mostram o passo | position: sticky; IntersectionObserver com rootMargin −45% para o passo ativo; animation-timeline com view-timeline da seção para a inclinação |
| Seções | Entram subindo 28 px ao aparecer; a barra de custo se enche | animation-timeline: view() dentro de @supports |

Regras de desempenho das animações: só transform e opacity; nada de escutar o evento scroll; tudo desligado com prefers-reduced-motion: reduce; navegadores sem scroll-driven animations mostram o conteúdo parado.

## Prova e perfis prontos

A prova tem 10 perguntas: as 5 primeiras definem o dinheiro e eliminam imóveis; as outras 5 só mudam a nota. As opções devem ficar num arquivo de configuração (match/prova.ts ou similar) para mudar sem mexer nas telas.

| # | Chave | Pergunta | Opções | Tipo |
| --- | --- | --- | --- | --- |
| 1 | objetivo | Para que é o imóvel? | Morar · Investir/alugar · Os dois | Perfil |
| 2 | pagamento | Como pretende pagar? | Financiamento · Financiamento com FGTS · À vista · Ainda não sei | Eliminatória |
| 3 | entrada\_faixa | Quanto você tem para a entrada? (+ caixa "Vou usar o FGTS") | Até R$ 50 mil · 50–100 mil · 100–200 mil · 200–400 mil · Mais de R$ 400 mil | Eliminatória |
| 4 | renda\_faixa | Qual a renda da família por mês? (ou: qual parcela fica confortável) | Faixas de R$ 3 mil a mais de R$ 25 mil | Eliminatória |
| 5 | permuta | Tem algo para dar na troca? | Não · Imóvel · Carro · Terreno, com valor aproximado; marcar "só compro com troca" | Eliminatória só se marcado |
| 6 | formato | Casa ou apartamento? Condomínio ou rua? | Cartões com foto, pode marcar mais de um | Nota (peso forte) |
| 7 | familia | Quantas pessoas vão morar? Tem pet? Alguém com dificuldade em escada? | Contadores e sim/não | Quartos mínimos; escada elimina sobrado |
| 8 | troca\_espaco | O que pesa mais: 3 quartos mais longe ou 2 perto do trabalho? | Duas opções | Muda os pesos |
| 9 | troca\_lazer | O que pesa mais: área de lazer ou um valor mais baixo? | Duas opções | Muda os pesos |
| 10 | rotina | Onde você passa o dia? Quando quer mudar? | Bairro ou endereço (para tempo de deslocamento) · Já · até 6 meses · até 1 ano | Nota + temperatura do lead |

Cada pergunta financeira tem uma linha de ajuda explicando por que ela é feita. Renda e entrada são sempre faixas, nunca valor exato. Para o cálculo, usar o ponto médio da faixa (a última faixa usa o limite de baixo).

**Perfis prontos**

Cada perfil pré-preenche respostas e leva a pessoa para a primeira pergunta que ficou em branco.

| Perfil | Pré-preenche |
| --- | --- |
| Primeiro imóvel | objetivo = Morar; pagamento = Financiamento com FGTS |
| A família cresceu | objetivo = Morar; familia com 4 pessoas; troca\_espaco = 3 quartos |
| Trocar de imóvel | objetivo = Morar; permuta = Imóvel |
| Investir | objetivo = Investir/alugar; pagamento = À vista |

**Seção "Veja um exemplo" da página de entrada**

Mostra, para cada perfil, 6 respostas de exemplo e o imóvel recomendado. Na versão final, a recomendação é calculada pelo próprio motor com essas respostas sobre o estoque real, e guardada em cache por 1 hora. Os textos do canvas (Apartamento com sacada R$ 260 mil, Casa térrea em condomínio R$ 480 mil etc.) são só ilustração.

## Swipe e etiquetas dos imóveis

O swipe mostra de 15 a 20 imóveis dentro do orçamento, sem preço, para aprender o gosto que a pessoa não declara. Ele depende de etiquetas por imóvel, que ficam numa tabela nova do match, e não na tabela imoveis.

**Por que uma tabela separada:** a tabela imoveis é preenchida pela sincronização com o Univen (tabela sincronizacoes). Colunas novas ali podem ser sobrescritas ou conflitar com a importação. O match guarda o que é dele em match\_imovel\_perfil, ligado por imoveis.codigo.

**Etiquetas e de onde vêm**

| Etiqueta | Regra inicial (automática) |
| --- | --- |
| piscina | chave Piscina em caracteristicas |
| area\_gourmet | Churrasqueira ou Espaço gourmet em caracteristicas |
| quintal | casa com area\_terreno − area\_construida ≥ 50 m² |
| condominio | chave Condominio em caracteristicas ou valor\_condominio > 0 em casa |
| terrea | tipo CASA e não sobrado |
| sobrado | tipo TWO STORY HOUSE ou "sobrado" no título |
| mobiliado | mobiliado = true, mobilia preenchida ou Semimobiliado |
| suite\_master | chave Suitemaster |
| ar\_condicionado | chave Arcondicionado |
| aceita\_pet | aceita\_pet = true |
| lazer\_completo | 3 ou mais chaves de lazer do empreendimento (Quadrapoliesportiva, Sauna, EmpreSalaojogos, EmpreSalaofestaadultoinfantil…) |

As chaves exatas devem ser conferidas com uma consulta às chaves de caracteristicas antes de fechar o mapa. Depois da geração automática, o captador revisa as etiquetas do imóvel numa aba simples dentro da ficha do imóvel no sistema.

**Escolha dos cartões**

1. Candidatos: imóveis que passam nos eliminatórios, com preço até 110% da capacidade e com foto.
2. Escolha gulosa: a cada cartão, pegar o candidato que traz mais etiquetas ainda não mostradas, alternando tipo e bairro.
3. Parar em 20 cartões ou quando acabarem os candidatos (mínimo 8; com menos, pular o swipe).

**Aprendizado**

Cada gesto soma ao saldo de cada etiqueta do imóvel: curtir +1, amei +2, passar −1. No fim, o saldo de cada etiqueta é dividido pelo número de cartões em que ela apareceu, ficando entre −1 e 2. Etiquetas com saldo acima de 0,5 viram preferências ocultas e entram na nota e no texto do motivo.

## Motor de compatibilidade

A nota vai de 0 a 100 e sai de três passos no servidor: filtros eliminatórios, soma ponderada de 5 blocos e texto do motivo. No MVP são regras simples e testáveis; a IA só entra para escrever o motivo a partir dos números.

**Passo 1 — eliminatórios**

- Preço acima de 110% da capacidade de compra → fora. Entre 100% e 110% → vai para "Quase dentro do orçamento".
- 1ª parcela estimada acima do comprometimento máximo da renda (padrão 30%) → fora. Não se aplica a compra à vista.
- Menos dormitórios que o mínimo (pessoas − 1, mínimo 1; casal conta como 1 quarto) → fora.
- Etiqueta sobrado quando alguém tem dificuldade com escada → fora.
- "Só compro com troca" → só imóveis com aceita\_permuta = true em match\_imovel\_perfil.
- Tipos fora do residencial (BARRACAO, CHACARA, COMERCIAL, TERRENO) não entram no MVP.

**Passo 2 — pontuação**

| Bloco | Peso padrão | Encaixe de 0 a 1 |
| --- | --- | --- |
| Cabe no bolso | 30 | 1 até 85% da capacidade; cai em linha reta até 0 em 100% |
| Localização | 20 | 1 até 15 min do lugar informado; 0 acima de 40 min; bônus de 0,2 se o bairro for preferido (limite 1) |
| Tipo e formato | 20 | Fração dos itens de formato (casa/apto, térrea/sobrado, condomínio/rua) que batem com a pergunta 6 |
| Tamanho | 15 | 0,6 no mínimo de quartos; +0,2 por quarto extra; +0,2 se tiver suíte; +0,2 se vagas ≥ 2 (limite 1) |
| Gosto (swipe) | 15 | Média do saldo das etiquetas preferidas presentes no imóvel, normalizada para 0–1; sem swipe, este peso é dividido entre os outros |

As perguntas de trade-off mexem nos pesos e a soma continua 100: "2 quartos perto do trabalho" leva Localização a 25 e Tamanho a 10; "valor mais baixo" leva Cabe no bolso a 35 e Gosto a 10.

```latex
nota = \sum_{b=1}^{5} peso_b \cdot encaixe_b
```

**Tempo até o trabalho no MVP:** sem API de rotas. O lugar informado vira coordenadas pela média de latitude e longitude dos imóveis do mesmo bairro (a tabela imoveis já tem coordenadas; bairros\_equivalentes ajuda a unificar nomes). Minutos = distância em linha reta (km) × fator configurável em configuracoes. Mostrar sempre como "cerca de".

**Passo 3 — explicação**

Cada resultado guarda a nota de cada bloco e mostra os 2 blocos que mais somaram e o que mais tirou. A frase pode ser escrita pela IA a partir desses números, com a regra de nunca inventar dado que não veio do cálculo. Exemplo: "Parcela R$ 230 abaixo do seu limite. Térrea e em condomínio, como você pediu. Não tem área gourmet."

**Rótulo da nota:** 90 ou mais = Encaixe excelente; 80–89 = Encaixe muito bom; 70–79 = Encaixe bom; abaixo de 70 não aparece como match.

O motor deve ser uma função pura (respostas + imóvel + parâmetros → nota e motivos), com testes unitários cobrindo cada eliminatório e cada bloco.

## Simulação financeira

O match calcula três valores: a capacidade de compra da pessoa, o custo para morar por mês em cada imóvel e o dinheiro que ela precisa ter na mão. Todas as taxas vêm de configuracoes, nunca fixas no código.

**Taxa mensal**

```latex
i = (1 + taxa\_anual)^{1/12} - 1
```

**Capacidade de compra (financiamento, SAC)**

```latex
F_{renda} = \frac{comprometimento \times renda}{1/n + i} \qquad V_{entrada} = \frac{entrada}{1 - financiado\_max} \qquad capacidade = \min(entrada + permuta + F_{renda},\; V_{entrada})
```

Com sistema Price, trocar o denominador de F\_renda pelo fator Price. Na compra à vista, capacidade = entrada + permuta. Arredondar a capacidade para baixo em múltiplos de R$ 10 mil na tela.

**Custo de um imóvel**

```latex
F = \max(valor\_venda - entrada - permuta,\; 0) \qquad parcela_1 = \frac{F}{n} + F \times i
```

- Custo para morar por mês = parcela\_1 + valor\_condominio + IPTU mensal.
- Dinheiro na mão = entrada + (alíquota do ITBI × valor\_venda) + estimativa de escritura e registro.
- Usar valor\_promocional no lugar de valor\_venda quando ele existir e for menor.
- Conferir nos dados se valor\_iptu é anual ou mensal antes de dividir por 12.

Conferência: renda de R$ 15.300, entrada de R$ 100 mil, 360 meses e 11% ao ano dão parcela máxima perto de R$ 4.600 e capacidade perto de R$ 500 mil. Usar esse caso como teste unitário (a taxa é só de exemplo).

**Parâmetros (chave match em configuracoes)**

| Campo | Padrão | Quem define |
| --- | --- | --- |
| taxa\_juros\_anual | \[definir\] | Gestor |
| sistema | SAC | Gestor |
| prazo\_meses | 360 | Gestor |
| financiado\_max | \[definir\] | Gestor |
| comprometimento\_renda | 0,30 | Gestor |
| itbi\_aliquota | \[confirmar com a prefeitura de Campo Grande\] | Gestor |
| cartorio\_estimativa | \[definir\] | Gestor |
| minutos\_por\_km | \[definir\] | Gestor |
| pesos | 30 / 20 / 20 / 15 / 15 | Gestor |
| ativo, texto\_menu | false, "Encontre seu imóvel ideal" | Gestor |

Toda tela com valores mostra: "Simulação estimada. Os valores finais dependem da análise de crédito do banco."

## Banco de dados

O match lê imoveis e configuracoes, grava em leads e cria 5 tabelas próprias com prefixo match\_. Nenhuma coluna nova em imoveis ou leads.

**Tabelas existentes que o match usa** (conferidas no projeto lfg-atendimento em 08/12/2026)

| Tabela | Uso | Campos usados |
| --- | --- | --- |
| imoveis | Estoque (leitura) | codigo, tipo, titulo, bairro, cidade, valor\_venda, valor\_promocional, valor\_condominio, valor\_iptu, dormitorios, suites, vagas, area\_construida, area\_terreno, latitude, longitude, foto\_principal, fotos, caracteristicas, aceita\_pet, mobiliado, mobilia, captador, ativo, venda, situacao |
| leads | Pedido de visita vira lead | whatsapp, nome, origem = 'match', interesse = 'compra', imovel\_codigo, ficha (jsonb com o perfil do match), resumo, campanha (origem da porta de entrada) |
| configuracoes | Parâmetros | chave = 'match', valor jsonb |
| bairros\_equivalentes | Unificar nomes de bairro | de\_nome, para\_nome |
| corretores | Captador e rodízio | conforme a regra atual de distribuição |

**Tabelas novas**

```sql
create table match_imovel_perfil (
  codigo text primary key references imoveis(codigo) on delete cascade,
  etiquetas text[] not null default '{}',
  aceita_permuta boolean not null default false,
  tipos_permuta text[] not null default '{}',
  ativo_no_match boolean not null default true,
  revisado_por uuid,
  atualizado_em timestamptz not null default now()
);

create table match_sessoes (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null,            -- hash do token guardado no navegador
  perfil text,                         -- primeiro, familia, troca, investir
  respostas jsonb not null default '{}',
  capacidade numeric,
  parcela_max numeric,
  pesos jsonb,
  preferencias jsonb,                  -- saldo das etiquetas do swipe
  origem text,                         -- menu, banner, imovel-CODIGO, anuncio, qrcode
  lead_id uuid references leads(id),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  expira_em timestamptz not null default now() + interval '30 days'
);

create table match_swipes (
  id bigint generated always as identity primary key,
  sessao_id uuid not null references match_sessoes(id) on delete cascade,
  imovel_codigo text not null references imoveis(codigo),
  acao text not null check (acao in ('passar','curtir','amei')),
  ordem smallint not null,
  criado_em timestamptz not null default now()
);

create table match_resultados (
  id bigint generated always as identity primary key,
  sessao_id uuid not null references match_sessoes(id) on delete cascade,
  imovel_codigo text not null references imoveis(codigo),
  nota smallint not null,
  notas_bloco jsonb not null,
  motivos jsonb not null,
  custo_mensal numeric,
  dinheiro_na_mao numeric,
  posicao smallint not null,
  grupo text not null check (grupo in ('match','quase')),
  clicou boolean not null default false,
  criado_em timestamptz not null default now()
);

create table match_eventos (
  id bigint generated always as identity primary key,
  sessao_id uuid references match_sessoes(id) on delete cascade,
  nome text not null,
  dados jsonb,
  criado_em timestamptz not null default now()
);
```

**Acesso (RLS)**

- As 5 tabelas match\_ ficam com RLS ligada e sem política para o público. Todo acesso do visitante passa pelas funções do servidor, que usam a chave de serviço e conferem o token da sessão.
- Usuários do sistema: Gestor e Administrativo leem tudo; corretor lê a sessão ligada a um lead dele; captador edita match\_imovel\_perfil dos imóveis que captou. Seguir o padrão de políticas que as tabelas atuais já usam.
- Job diário apaga sessões sem lead depois de expira\_em.

## Funções do servidor

São 7 funções públicas, todas no servidor (Edge Functions do Supabase ou rotas de API do próprio sistema, seguindo o padrão que já existe no repositório). Exceto a primeira e a vitrine, todas exigem o token da sessão no cabeçalho.

| Função | Recebe | Devolve |
| --- | --- | --- |
| match-sessao-criar | perfil (opcional), origem | id da sessão e token (guardado no navegador) |
| match-vitrine | nada | Imóveis para a faixa animada e os exemplos por perfil, em cache de 1 hora; contagem de imóveis à venda |
| match-respostas-salvar | respostas parciais | Respostas salvas; quando as 5 financeiras estão completas, devolve capacidade, parcela máxima e a composição para a prévia |
| match-swipe-cartoes | nada | De 8 a 20 cartões: codigo, foto, tipo, dormitórios, bairro e etiquetas (sem preço) |
| match-swipe-registrar | codigo, ação, ordem | ok (grava em match\_swipes e atualiza preferencias) |
| match-resultado | nada | De 3 a 5 matches e até 2 "quase", com nota, notas por bloco, motivos, preço, custo mensal e dinheiro na mão; grava em match\_resultados |
| match-visita | codigo, nome, whatsapp, aceite\_lgpd | Cria ou atualiza o lead e devolve confirmação (sem dados do corretor) |

**Regras comuns**

- Validar entradas com esquema (tipos e faixas); recusar valores fora das faixas da prova.
- Limite de chamadas por IP e por sessão (por exemplo, 60 por minuto), com proteção extra em match-visita contra envio repetido.
- Nunca devolver captador, telefone de corretor, endereço completo ou número do imóvel para o público; só bairro e cidade.
- O motor de compatibilidade e a simulação ficam num módulo compartilhado com testes, chamado por match-resultado e pela seção de exemplos.

## Integração com leads, Thais e rodízio

O pedido de visita cria um lead comum, com origem 'match', e o sistema segue as regras de distribuição que já existem. O match não cria fluxo novo de atendimento.

1. **match-visita** procura um lead aberto com o mesmo whatsapp (normalizado no formato que o sistema já usa). Se existir, atualiza; se não, cria com origem = 'match', interesse = 'compra', imovel\_codigo do imóvel escolhido e campanha = porta de entrada.
2. Em ficha (jsonb) entra o perfil do match: respostas em faixas, capacidade, parcela máxima, preferências do swipe, os imóveis do resultado com nota e motivos, e o id da sessão. Em resumo entra uma frase pronta para o corretor, por exemplo: "Match: família de 4, até R$ 500 mil, parcela até R$ 4.600, quer térrea em condomínio. Escolheu a casa 92 no Carandá Bosque."
3. A distribuição usa a regra atual: captador principal do imóvel primeiro; se não atender, rodízio com 2 corretores; se ninguém atender, bolsão. Das 22h às 8h só a Thais atende, sem rodízio, e o captador é avisado.
4. A Thais abre a conversa no WhatsApp citando o imóvel escolhido e confirmando a faixa de valor. Ela recebe o resumo pronto, não recalcula valores, não diz o nome do corretor e não envia o relatório interno.
5. Na tela do lead, o sistema mostra um bloco "Perfil do match" lendo ficha: respostas, capacidade, preferências e os imóveis do resultado com nota. Corretor vê só nos leads dele.
6. O botão "Mandar meus matches no WhatsApp" do resultado só abre o WhatsApp do próprio visitante com o link compartilhável; não cria lead.

Antes de implementar, localizar no repositório a função que hoje recebe leads (do site, dos portais e de pedidos\_site) e reaproveitar a mesma entrada, para o lead do match passar pelas mesmas regras e notificações.

## Segurança, LGPD e desempenho

O match é a primeira área pública do sistema que recebe dados financeiros, então segurança e LGPD entram desde a primeira etapa.

**Segurança**

- Visitante nunca acessa tabelas direto; só as funções do servidor, com token de sessão aleatório guardado como hash.
- Chave de serviço do Supabase só no servidor, nunca no navegador.
- Validação de todas as entradas, limite de chamadas e proteção contra envio repetido no pedido de visita.
- Cabeçalhos de segurança nas rotas /match (Content-Security-Policy restrita às fontes e imagens usadas).
- Rodar os avisos de segurança do Supabase (advisors) ao fim de cada etapa com migração.

**LGPD**

- Renda e entrada só em faixas, nunca valor exato.
- Aceite explícito antes de enviar nome e WhatsApp, com link para a política de privacidade e registro de data e hora do aceite em ficha.
- Sessões sem lead apagadas depois de 30 dias.
- O link compartilhável do resultado não mostra dados financeiros.
- CRECI da imobiliária visível no rodapé de todas as telas.

**Desempenho**

- Meta: página de entrada com LCP abaixo de 2,5 s no 4G e CLS abaixo de 0,1.
- Fotos em WebP ou AVIF, tamanhos certos para cada tela, loading="lazy" fora do topo e width/height sempre definidos.
- Fontes: só os pesos listados no Design, com preconnect e display=swap.
- Vitrine e exemplos vêm em cache (1 hora); o resultado é calculado uma vez por sessão e reaproveitado.
- Animações só com transform e opacity, sem escutar scroll, desligadas com prefers-reduced-motion.
- Código das telas do match carregado só nas rotas /match, sem pesar o sistema interno.

## Métricas e eventos

A métrica que decide o piloto é a taxa de lead do match que vira visita, comparada com a dos leads de portal no mesmo período (tabela visitas). Os eventos abaixo vão para match\_eventos e alimentam um painel simples para o gestor.

| Evento | Quando |
| --- | --- |
| entrada\_vista | Abriu /match (com origem) |
| exemplo\_trocado | Clicou num perfil na seção de exemplos |
| prova\_iniciada | Primeira resposta |
| pergunta\_respondida | Cada resposta (com número da pergunta) |
| previa\_vista | Viu a capacidade de compra |
| swipe\_pulado / swipe\_concluido | Pulou ou terminou o swipe |
| resultado\_visto | Viu o resultado (quantos matches e quantos "quase") |
| resultado\_vazio | Nenhum imóvel no orçamento (com faixa de preço e região) |
| imovel\_aberto | Abriu um imóvel (posição e nota) |
| visita\_pedida | Criou o lead |
| matches\_compartilhados | Tocou em mandar no WhatsApp |

Painel do gestor (aba dentro do sistema): funil entrada → prova completa → resultado → visita pedida → visita marcada; conversão por porta de entrada; e a lista de buscas sem resultado por faixa de preço e bairro, que mostra o que falta captar.

## Plano de execução

São 9 etapas, cada uma com uma migração ou um commit próprio e uma parada para o Joacyr validar. O match fica desligado (ativo = false) até a etapa 9, então dá para trabalhar em paralelo com o resto do sistema sem afetar os usuários.

1. **Base de dados e parâmetros.** Migração com as 5 tabelas match\_, RLS e a chave match em configuracoes (ativo = false). Pronto quando: migração aplicada, advisors sem alerta novo, nenhuma tabela existente alterada.
2. **Etiquetas dos imóveis.** Script que gera match\_imovel\_perfil a partir de caracteristicas, tipo e áreas; aba "Match" na ficha do imóvel para o captador revisar etiquetas e marcar se aceita permuta. Pronto quando: todos os imóveis de venda ativos têm linha em match\_imovel\_perfil e existe um relatório dos que estão sem foto, sem condomínio ou sem IPTU.
3. **Motor e simulação.** Módulo puro com capacidade, parcela, custo mensal, dinheiro na mão, eliminatórios, pesos e motivos. Pronto quando: testes unitários passam, incluindo o caso de conferência de R$ 500 mil e um teste por eliminatório.
4. **Funções do servidor.** As 7 funções com validação, token e limite de chamadas. Pronto quando: cada uma responde certo e recusa token inválido e valores fora das faixas.
5. **Telas do fluxo no celular.** Prova, prévia, swipe, resultado, imóvel e contato, seguindo o canvas, com o progresso salvo no navegador. Pronto quando: dá para ir da primeira pergunta até o pedido de visita num celular de 390 px sem erro e sem texto cortado.
6. **Página de entrada.** Celular e desktop, com vitrine animada, exemplos por perfil e rolagem com o celular fixo. Pronto quando: animações funcionam no Chrome, a página fica parada com "reduzir movimento" e o Lighthouse mobile dá 90 ou mais em desempenho.
7. **Lead, Thais e perfil na tela do lead.** Pedido de visita entra pela mesma porta dos outros leads; bloco "Perfil do match" na tela do lead. Pronto quando: um lead de teste segue captador → rodízio → bolsão e a Thais recebe o resumo certo.
8. **Configuração e painel do gestor.** Parâmetros financeiros e liga/desliga na configuração de sites; painel com funil, portas de entrada e buscas sem resultado. Pronto quando: só o perfil Gestor vê e edita.
9. **Piloto.** Revisão de segurança, preencher os parâmetros reais, ligar ativo = true e colocar o item no menu do site. Pronto quando: o Joacyr aprova o teste ponta a ponta com um imóvel real.

## Decisões em aberto

- [ ] Endereço final: lfg.jojodigitals.com/match ou um subdomínio próprio.
- [ ] Nome na tela: "Match LFG" ou outro nome de marca.
- [ ] Pergunta 4: renda familiar ou "qual parcela fica confortável".
- [ ] Valores dos parâmetros: taxa de juros, % máximo financiado, alíquota do ITBI, estimativa de cartório e minutos por km.
- [ ] Quem recebe o lead do match quando o imóvel escolhido tem captador: manter a regra atual (captador primeiro) ou mandar direto ao rodízio.
- [ ] Se valor\_iptu no estoque é anual ou mensal.
- [ ] Se imoveis.codigo é chave única (as tabelas match\_ usam ele como referência).
- [ ] Quando incluir empreendimentos na planta (tabela empreendimentos, como o Plaenge).
- [ ] Texto da política de privacidade do match.

## Prompt inicial para o Claude Code

Exporte este documento em Markdown, salve como docs/match/ESPECIFICACAO.md no repositório do sistema, coloque as telas exportadas do canvas em docs/match-design e cole o texto abaixo no Claude Code.

```markdown
Vamos construir um módulo novo no sistema LFG Atendimento: o Match LFG.
A especificação completa está em docs/match/ESPECIFICACAO.md e as telas de referência em docs/match-design.

Antes de escrever código:
1. Leia a especificação inteira.
2. Explore o repositório e me diga como o sistema faz hoje: rotas, estilos, chamadas ao Supabase,
   funções do servidor, criação de leads (site, portais, pedidos_site) e envio para a Thais.
3. Confira no Supabase (projeto lfg-atendimento) as tabelas imoveis, leads e configuracoes,
   se imoveis.codigo é único e se valor_iptu é anual ou mensal.
4. Me mostre um plano da Etapa 1 com os arquivos que vai criar ou mudar.

Regras:
- Siga os padrões que já existem no código.
- Não altere tabelas ou telas existentes fora do que a especificação pede.
- Uma etapa por vez, com migração e commit próprios. Pare ao fim de cada etapa para eu validar.
- O match fica desligado (configuracoes.match.ativo = false) até a Etapa 9.
- Cálculos de dinheiro e nota só no servidor, com testes.
- Se algo da especificação conflitar com o código, pergunte antes de decidir.
```

## Decisões tomadas (08/12/2026)

Conferido no banco antes da Etapa 1 e combinado com o Joacyr:

- **imoveis.codigo** é a chave primária, então é único. O Univen já trocou todos os códigos uma vez (29/10/2026, `codigo_anterior`); se trocar de novo, as linhas de `match_imovel_perfil` precisam ser refeitas.
- **IPTU:** tratado como **anual** (dividir por 12). Em 177 dos 223 imóveis de venda o Univen manda `valor_iptu = -1`, e em 2 manda zero: os dois casos são "não informado". Dos 44 com valor, 16 parecem mensais e entram no relatório da Etapa 2 para revisão.
- **Condomínio:** 206 dos 223 estão com zero. Zero é "não informado" em apartamento e em casa com a característica Condominio.
- **Estoque do MVP:** 179 residenciais (CASA, APARTAMENTO, TWO STORY HOUSE), 174 em Campo Grande. `mobilia` está vazio e `aceita_pet` nunca é verdadeiro no Univen: as etiquetas mobiliado e aceita_pet vêm de `caracteristicas` ou da revisão do captador.
- **Acesso:** o administrativo **não** vê os dados do match, porque não vê leads no sistema. O gestor vê tudo; o corretor vê o match dos leads que ele pode ver.
- **leads.whatsapp** é único: o pedido de visita atualiza o lead daquele número (ou cria), como o formulário do site faz.

## Decisões tomadas na Etapa 3 e na Etapa 4 (08/12/2026)

- **Só Campo Grande:** o match mostra apenas imóveis com cidade Campo Grande. Hoje ficam de fora 5 (Coxim, Balneário Piçarras, Penha, Barra Velha e São Paulo).
- **Imóvel sem coordenada** (vazia ou 0,0) usa o centro do bairro dele, calculado com os outros imóveis de Campo Grande. O resultado avisa que a localização é aproximada.
- **Simulação:** a troca conta como entrada no limite do banco; no grupo "quase" a parcela também pode passar até 10%; "Ainda não sei" conta como financiamento; bloco sem informação (sem bairro, sem swipe) tem o peso dividido entre os outros.
- **Uma função `match` com ações** no lugar das 7 funções: `sessao_criar`, `vitrine`, `respostas_salvar`, `swipe_cartoes`, `swipe_registrar`, `resultado`, `visita` e `evento` (os eventos do funil que só o navegador conhece).
- **Limite de chamadas:** 60 por minuto por IP e por sessão; pedido de visita até 3 por hora por sessão. O contador fica em `interno.match_chamadas` (fora da API), apagado pela limpeza diária. O IP é guardado só como hash.
- **Pedido de visita:** na Etapa 4 a ação confere tudo e responde que ainda não está ligada. O lead é criado na Etapa 7, pela mesma porta dos outros leads.
- **Teste com o match desligado:** quem manda a chave do simulador usa a função mesmo com `ativo = false`. Enquanto o gestor não preenche os parâmetros, o teste usa valores de exemplo (11% ao ano, 80% financiado, ITBI 3%, cartório R$ 5 mil, 2,5 min por km) e a resposta vem marcada com `parametros_de_teste`. O público recebe "em configuração".

## Decisões tomadas na Etapa 5 (08/12/2026)

- **Telas no painel, com entrada própria:** `painel/match/index.html` e `painel/src/match/` viram uma página separada no build (`dist/match/index.html`). O match carrega só o código dele e o React, nada do painel nem do login.
- **Endereços de verdade** (`/match/prova/3`, `/match/imovel/<código>`), sem `#`. No ar, o Caddy precisa entregar `match/index.html` para tudo abaixo de `/match`, com a Content-Security-Policy da especificação. Isso entra na publicação (etapa 6 ou 9).
- **Prova:** textos e opções vêm de `supabase/functions/_shared/match/prova.ts`, o mesmo arquivo que o servidor usa. Pergunta 4 é pulada na compra à vista. Perfil pronto leva sempre à próxima pergunta em branco.
- **Teste local com o match desligado:** o `npm run dev` repassa `/match-api` para a função com a chave do simulador lida do `.env.local`. A chave não vai para o navegador nem para o build.
- **Na função `match`:**
  - a vitrine traz o CRECI e o endereço do site (de `configuracoes.site`) e a lista de bairros para a pergunta 10;
  - a prévia traz o prazo, o sistema, quanto da renda a parcela ocupa e o ITBI com cartório;
  - o "quase" traz quanto passa do limite;
  - `prova_iniciada` e `pergunta_respondida` são gravados pelo servidor junto com a resposta.
- **Limite por IP:** subiu de 60 para 300 por minuto, porque no 4G muitos clientes saem pelo mesmo IP da operadora. O limite por sessão continua 60.
- **Motivo contra:** "Não tem…" deixa de citar térrea, sobrado e condomínio, que já contam na pergunta 6.
- **Mandar no WhatsApp:** manda o nome, o bairro, o preço e a nota de cada match, com o link do imóvel no site e o link do match. Não manda renda nem entrada. O link `/match/r/[id]` da especificação ainda não existe.
- **Política de privacidade:** `/match/privacidade` tem um rascunho com o que o sistema faz de fato. O texto final é do gestor.

## Decisões tomadas na Etapa 6 (08/12/2026)

- **Duas entradas, um endereço:** até 959 px, `/match` mostra a entrada do celular (canvas Main). A partir de 960 px, mostra a página desktop (canvas Desktop), na largura toda. A vitrine animada, os exemplos e o celular fixo ficam só no desktop, como no canvas.
- **Exemplos com o estoque de hoje:** as respostas de cada perfil vêm de `EXEMPLOS` em `prova.ts`. O imóvel recomendado, a nota, o motivo e o custo por mês vêm da vitrine do servidor. A vitrine passou a mandar as etiquetas de cada imóvel e, nos exemplos, a parcela, o condomínio, o IPTU e o custo por mês.
- **O que mudou do canvas:**
  - "Fazer a prova completa" virou "Fazer a prova com este perfil": a prova já começa com as respostas daquele perfil.
  - "Ver a análise deste exemplo" virou "Ver este imóvel no site": sem sessão não existe análise.
  - Os botões "Ou comece pelo valor" saíram: a prova não pergunta o valor do imóvel.
  - No passo 4, "o corretor" virou "a equipe da LFG": quem responde primeiro no WhatsApp é a Thais.
- **"O custo real"** mostra um imóvel dos exemplos com condomínio e IPTU informados. Se nenhum tiver, mostra o que houver e escreve "Não informado".
- **Moldura do celular:** `painel/public/match/celular-lfg.png`, exportada do canvas. Na publicação, o Caddy precisa entregar os arquivos que existem em `/match/` antes de cair no `match/index.html`.
- **Desempenho:** medido no navegador sem limitar a rede: LCP de 0,27 s no celular e 0,29 s no desktop (o título é o maior elemento), CLS de 0,001 e 0.
- **Lighthouse (08/12), no build de produção servido pelo `vite preview` com `VITE_MATCH_LOCAL=1`:**
  - Celular: desempenho 99, acessibilidade 100, boas práticas 100, SEO 92 (LCP 1,6 s, CLS 0).
  - Desktop: desempenho 100, acessibilidade 100, boas práticas 100, SEO 92 (LCP 0,6 s, CLS 0,032).
  - O SEO 92 é só o `robots.txt`, que o servidor local responde com a página. Em produção ele vem do Caddy.
  - Para chegar a 100 em acessibilidade: o texto que aparece com a rolagem começa mais visível, os passos inativos do celular passaram de 35% para 60% de opacidade e a bolinha de cor da lista de custos foi para dentro do `dt`.

## Decisões tomadas na Etapa 7 (08/12/2026)

- **A mesma porta do formulário do site:** a função do banco `match_pedir_visita` (só a chave de serviço chama) segue o `pedir_informacoes_site`. Ela acha o lead pelo número, com e sem o 9, ou cria um com origem `match`, interesse compra, o imóvel escolhido, `ficha.match` e o resumo. Depois chama `oferecer_lead`: primeiro o captador, depois o rodízio com 2 corretores, depois o bolsão. Fora do horário, o lead espera o próximo turno, como os outros. Tudo isso foi testado no banco, com os prazos vencidos à mão, e desfeito no fim.
- **Lead que já existe:** a ficha ganha o bloco `match`. O resumo só entra se estiver vazio, e a mensagem do sistema avisa que o WhatsApp foi digitado no Match, sem confirmação. Um lead excluído não volta para o rodízio. Se o cliente já está com um corretor, esse corretor recebe uma notificação no painel.
- **O que o visitante recebe:** só `{ ok: true }`, sem corretor e sem lead.
- **Limites:** 3 pedidos por hora por sessão (na função), 3 por dia por lead e 60 por hora no total (no banco).
- **"Simular com especialista"** usa a mesma porta, com o assunto `simular`. A mensagem e o resumo dizem que o cliente quer simular o financiamento.
- **Ficha e resumo:** as respostas vão em faixas, como a pessoa viu na prova. Junto vão a capacidade e a parcela máxima calculadas no servidor, o que a pessoa curtiu no swipe, o imóvel escolhido com nota, custo por mês e motivos, e os 5 primeiros do resultado. A Thais lê tudo isso como dado da ficha.
- **Tela do lead:** o bloco "Perfil do Match" (`painel/src/paginas/PerfilDoMatch.jsx`) fica na aba Ficha. Quem vê é quem já pode ver o lead.
- **Teste:** com a chave do simulador, o lead nasce como `sim-match-<número>` e não entra na distribuição. Nenhum teste chega a um corretor.
- **Ficou de fora:** a Thais abrir a conversa sozinha. Para escrever primeiro a quem nunca falou com o número oficial, a Meta exige um modelo de mensagem aprovado, e o texto do modelo depende do gestor. Até lá, quem chama o cliente é o corretor que recebe o lead. Quando o cliente responder, a Thais já encontra o perfil na ficha.

## Decisões tomadas na Etapa 8 (09/12/2026)

- A configuração fica na tela Site, aba **Match** (só o gestor, como o resto da tela Site). Nela: liga e desliga, texto do menu, os parâmetros da simulação e os pesos da nota.
- O banco confere cada gravação da chave match (gatilho `configuracoes_conferir_match`). Ele recusa valores fora das faixas: juros de 1% a 30% ao ano, financiamento de 10% a 95%, parcela de 10% a 50% da renda, prazo de 60 a 420 meses, ITBI de 0% a 10%, cartório de R$ 0 a R$ 100 mil, de 0,5 a 10 minutos por km, pesos inteiros que somem 100. Também não deixa ligar o Match enquanto faltar algum parâmetro.
- O painel do gestor usa a função `match_painel(desde, até)`, que só o gestor pode chamar. Ela mostra:
  - o funil: entrou, terminou a prova, viu o resultado, pediu visita, visita marcada;
  - as portas de entrada, pelo `?origem=` do link;
  - as buscas sem resultado, por faixa de preço e bairro;
  - quantos leads do Match viram visita, comparado com os outros leads de compra do mesmo período.
- O funil não conta os testes: sessões com origem `teste-…` e leads `sim-…`.
- "Visita marcada" conta uma visita na Agenda, ligada ao lead, que não foi cancelada e foi criada depois da sessão.

## Decisões tomadas na Etapa 9 (09/12/2026)

- **Endereço:** `www.lfgimoveis.com.br/match`. O Caddy entrega `/var/www/lfg-match` (bloco `@match` em `site_lfg`), fora da pasta do gerador do site. Qualquer endereço do app (`/match/prova/3`…) abre o `index.html`.
- **Publicação:** `bash scripts/publicar-match.sh`. Ele monta só o Match (`MATCH_SO=1`, `base /match/`) a partir do commit atual, numa cópia limpa do projeto. Alterações fora do commit não vão junto. A troca é atômica e deixa a versão anterior guardada.
- **Segurança da página:** CSP só com o necessário:
  - scripts do próprio site;
  - fontes do Google;
  - fotos do Tokko e do Supabase;
  - chamadas só para o Supabase;
  - a página não abre dentro de outra (`frame-ancestors 'none'`).

  Também há `Permissions-Policy` sem câmera, microfone e localização. O pacote não pode mencionar o simulador; se mencionar, o script cancela a publicação.
- **Segurança da função (v6):** o limite por IP depende do `x-forwarded-for`, que quem ataca pode inventar. Por isso entram dois tetos por hora, para todo o Match:
  - 1.500 sessões novas; acima disso, quem chega vê "O Match está muito procurado agora";
  - 5.000 eventos sem sessão; acima disso, o evento não é gravado.

  O limite de pedidos de visita continua: 3 por hora por sessão e 60 por hora no total.
- **Menu do site:** `site_dados` passou a trazer `match = {ativo, texto_menu}`, e os parâmetros não saem dali. Com o Match ligado, o gerador põe o item entre "Empreendimentos" e "Sobre". Como `site_versao` é o md5 de `site_dados`, ligar ou desligar refaz o site no minuto seguinte. No menu do computador, os itens não quebram linha; de 901 a 1100 px o espaço entre eles diminui.
- **Privacidade:** a página `/match/privacidade` diz o que o Match guarda, para quê, por quanto tempo e com quem compartilha.
