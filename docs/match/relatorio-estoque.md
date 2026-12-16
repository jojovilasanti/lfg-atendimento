# Match LFG — o que falta no estoque de venda

Retrato de 08/12/2026, gerado pela função `pendencias_do_match()` (etapa 2). A
função continua no banco; o painel do gestor da etapa 8 vai mostrar esta lista
sempre atualizada.

Entram os imóveis residenciais de venda disponíveis (casa, apartamento e
sobrado): **179**, sendo **20 sem nenhuma pendência**.

| O que falta | Imóveis | Por que importa no match |
|---|---|---|
| IPTU não informado | 149 | O custo para morar por mês sai sem o IPTU e mostra "IPTU não informado" |
| Condomínio não informado | 25 | Apartamento ou casa em condomínio com condomínio zero: o custo mensal fica menor do que o real |
| IPTU parece mensal | 8 | IPTU abaixo de 0,1% do preço: se for o valor do mês, o custo para morar fica 12 vezes menor |
| Cita "sobrado" só na descrição | 4 | O match marcou como térrea; se for sobrado, pode aparecer para quem não sobe escada |
| Sem quartos | 2 | Cai fora de quem pede quantidade mínima de quartos |
| Sem foto | 0 | — |

Regras combinadas em 08/12/2026: o Univen manda IPTU -1 quando não foi
preenchido, e -1 ou 0 contam como não informado. Condomínio zero só conta como
pendência em apartamento e em casa com a etiqueta "Casa em condomínio".

## Para revisar primeiro

Tudo menos o IPTU não informado, por captador. A correção é no Univen (os
valores vêm de lá); o tipo térrea ou sobrado também pode ser corrigido no bloco
Match da ficha do imóvel.

| Referência | Tipo | Bairro | Captador | O que conferir |
|---|---|---|---|---|
| AP00225 | Apartamento | Tiradentes | Carmen Regina | condomínio não informado |
| AP00257 | Apartamento | Monte Castelo | Carmen Regina | IPTU parece mensal |
| AP00293 | Apartamento | Balneário Piçarras | Carmen Regina | condomínio não informado |
| AP00294 | Apartamento | Penha | Carmen Regina | condomínio não informado |
| AP00295 | Apartamento | Pioneiros | Carmen Regina | condomínio não informado |
| CA00363 | Casa | Monte Castelo | Carmen Regina | IPTU parece mensal |
| CA00437 | Casa | Amambaí | Carmen Regina | sem quartos |
| CA00468 | Casa | Parque dos Novos Estados | Carmen Regina | condomínio não informado |
| CA00523 | Casa | Jardim da Mooca | Carmen Regina | sem quartos |
| CA00647 | Casa | Vila Almeida | Carmen Regina | IPTU parece mensal |
| CA00709 | Casa | Monte Castelo | Carmen Regina | cita sobrado só na descrição |
| CA00739 | Casa | Jardim São Lourenço | Dayane Macedo | condomínio não informado |
| AP00284 | Apartamento | Monte Castelo | Erick dos Reis | condomínio não informado |
| AP00286 | Apartamento | Tiradentes | Erick dos Reis | condomínio não informado |
| AP00292 | Apartamento | Mata do Jacinto | Erick dos Reis | condomínio não informado |
| CA00689 | Casa | Parque Residencial Rita Vieira | Erick dos Reis | condomínio não informado, cita sobrado só na descrição |
| CA00716 | Casa | Coronel Antonino | Erick dos Reis | IPTU parece mensal |
| LTS13559773 | Sobrado | Vila Santa Luzia | Erick dos Reis | IPTU parece mensal |
| AP00275 | Apartamento | Centro | JoJo | condomínio não informado |
| AP00291 | Apartamento | Sumarezinho | JoJo | IPTU parece mensal, condomínio não informado |
| CA00732 | Casa | Loteamento Jardim das Cassias | JoJo | cita sobrado só na descrição |
| LPH14307645 | Sobrado | Cidade Jardim | JoJo | IPTU parece mensal |
| CA00617 | Casa | Vila Rica | Jorge Chama | cita sobrado só na descrição |
| AP00054 | Apartamento | Santa Fé | Julio Cezar | condomínio não informado |
| AP00192 | Apartamento | Vila Planalto | Julio Cezar | condomínio não informado |
| AP00206 | Apartamento | Coophafé | Julio Cezar | condomínio não informado |
| AP00214 | Apartamento | Jardim dos Estados | Julio Cezar | condomínio não informado |
| AP00218 | Apartamento | Carandá Bosque | Julio Cezar | condomínio não informado |
| AP00249 | Apartamento | Jardim Imá | Julio Cezar | condomínio não informado |
| AP00250 | Apartamento | Vila Planalto | Julio Cezar | condomínio não informado |
| AP00265 | Apartamento | Loteamento Jardim das Cassias | Julio Cezar | condomínio não informado |
| LAP13486323 | Apartamento | Pioneiros | Magno Júnior | condomínio não informado |
| AP00215 | Apartamento | Centro | Mauro Augusto | condomínio não informado |
| AP00240 | Apartamento | Monte Castelo | Mauro Augusto | condomínio não informado |
| AP00268 | Apartamento | Jardim Monte Líbano | Mauro Augusto | condomínio não informado |
| CA00691 | Casa | Tiradentes | Mauro Augusto | condomínio não informado |
| CA00704 | Casa | Vila Manoel Taveira | Vanessa Vilela | IPTU parece mensal |

## IPTU não informado, por captador

| Captador | Imóveis | Referências |
|---|---|---|
| Mauro Augusto | 47 | AP00215, AP00240, AP00268, CA00325, CA00327, CA00352, CA00370, CA00371, CA00399, CA00426, CA00440, CA00459, CA00492, CA00551, CA00554, CA00562, CA00567, CA00568, CA00571, CA00572, CA00573, CA00586, CA00610, CA00612, CA00613, CA00624, CA00641, CA00642, CA00643, CA00645, CA00650, CA00651, CA00658, CA00660, CA00661, CA00664, CA00665, CA00666, CA00668, CA00671, CA00683, CA00686, CA00687, CA00691, CA00715, CA00725, CA00741 |
| Carmen Regina | 32 | AP00171, AP00225, AP00293, AP00294, AP00295, CA00313, CA00339, CA00404, CA00421, CA00425, CA00431, CA00441, CA00443, CA00468, CA00487, CA00495, CA00496, CA00511, CA00516, CA00521, CA00523, CA00634, CA00637, CA00638, CA00653, CA00677, CA00678, CA00709, CA00719, CA00722, CA00738, LHO14346558 |
| Julio Cezar | 31 | AP00054, AP00192, AP00206, AP00214, AP00218, AP00249, AP00250, AP00265, AP00289, CA00347, CA00436, CA00454, CA00456, CA00457, CA00461, CA00482, CA00494, CA00500, CA00509, CA00518, CA00524, CA00525, CA00543, CA00552, CA00585, CA00593, CA00614, CA00630, CA00655, CA00663, CA00685 |
| Erick dos Reis | 17 | AP00284, AP00292, CA00689, CA00693, CA00695, CA00698, CA00699, CA00703, CA00705, CA00713, CA00717, CA00720, CA00734, CA00740, LHO13558725, LHO13559200, LHO13559509 |
| JoJo | 11 | AP00275, CA00346, CA00667, CA00669, CA00700, CA00718, CA00724, CA00732, CA00733, LAP14449950, LHO13352501 |
| Magno Júnior | 4 | CA00737, LAP13486323, LAP14525733, LHO14531363 |
| Dayane Macedo | 2 | CA00736, CA00739 |
| Jorge Chama | 2 | CA00112, CA00617 |
| Vanessa Vilela | 2 | CA00707, CA00714 |
| (sem captador) | 1 | LHO14340097 |

## Etiquetas geradas

As 223 linhas de venda ativas ganharam etiquetas em 08/12/2026: térrea 137,
quintal 100, área gourmet 66, piscina 33, ar-condicionado 26, suíte master 22,
lazer completo 14, mobiliado 10, sobrado 9, casa em condomínio 8, aceita pet 0
(o Univen não manda). 16 apartamentos ficaram sem nenhuma etiqueta porque não
têm características no Univen.
