# Superpower: Open World

Sandbox 3D de superpoderes em mundo aberto, direto no navegador. Voe entre países, suba até o espaço, veja a Terra e mergulhe de volta em outro continente.

![A Terra vista do espaço](docs/screenshots/25-sobre-a-europa.jpg)
![Arranha-céus em Nova Aurora](docs/screenshots/37-arranha-ceus.jpg)
![Voando em direção a outra cidade](docs/screenshots/38-horizonte.jpg)
![Parede arrebentada com um soco](docs/screenshots/08-destruicao.jpg)
![Golem avançando pela cidade](docs/screenshots/33-golem.jpg)
![Quadro de missões](docs/screenshots/32-quadro-de-missoes.jpg)

## Rodar

```bash
npm install
npm run dev        # abre em http://localhost:5173
```

| Comando | O que faz |
| --- | --- |
| `npm test` | testes da simulação (sem navegador) |
| `npm run build` | type check e build de produção em `dist/` |
| `npm run smoke` | abre o build no Chrome nas 3 qualidades e falha se houver erro no console (rode o `build` antes) |
| `npm run screenshots` | joga um roteiro no Chrome e grava `docs/screenshots/` |

`smoke` e `screenshots` usam o Google Chrome instalado na máquina.

## Controles

| Tecla | Ação |
| --- | --- |
| W A S D / mouse | andar ou voar / mirar |
| Shift | correr / turbo no voo |
| Espaço | pular; duas vezes para voar; segurar para subir até o espaço |
| F | ligar ou desligar o voo |
| C | descer no voo ou mergulhar do espaço |
| R | supervelocidade, no chão e no ar |
| Z | velocidade do voo e da corrida: ×1, ×2, ×3 ou ×5 (também no menu de pausa) |
| K | vestir ou tirar a capa (também no menu de pausa; a escolha fica guardada) |
| Clique | soco (o terceiro seguido é mais forte) |
| E | levantar ou soltar carros, postes, árvores e escombros |
| Segurar e soltar o clique | carregar e arremessar |
| Q | impacto no chão (quanto mais alto, mais forte) |
| V ou botão direito | poder principal do avatar (visão de calor no Aurora) |
| G | poder especial do avatar (super sopro no Aurora) |
| T, depois 1 a 8 | tabela de avatares e transformação |
| M, depois 1 a 0 | quadro de missões; X abandona a atual |
| Roda do mouse ou + / − | zoom, da primeira pessoa até bem longe |
| I | ficha da pessoa ou do animal na mira |
| H | lista de comandos |
| P / Esc | medidor de desempenho / pausa |

Durante o jogo o mouse fica preso à janela. **Esc** ou Alt+Tab o liberam.

## O mundo

- O chão é plano, gerado em quarteirões ao redor do herói, sem fim.
- As cidades têm contorno irregular, centro com arranha-céus escalonados, bairros comercial e residencial e parques. As vizinhas aparecem no horizonte em versão simplificada.
- Cinco países se repetem em mosaico, cada um com uma cidade e campo ao redor: Brasil, Japão, França, Egito e Estados Unidos. As cidades são fictícias e geradas, não mapas reais.
- A partir de 520 m de altitude o jogo passa para um globo com contornos simplificados dos continentes. Ao descer, o herói cai na cidade do país mais próximo.

## Moradores

- Cada cidade tem mais de mil moradores fixos, gerados pela seed: famílias, casais, crianças, adolescentes, idosos, casa, trabalho ou escola, rotina e biografia. Quem aparece na rua já "estava vivendo" aquele horário.
- O relógio do jogo anda 1 minuto por segundo real, com dia e noite.
- Quem está por perto reage ao herói conforme a fama: encara, acena, fotografa, aplaude ou foge. A tecla I mostra nome, idade, família, o que a pessoa está fazendo, o que lembra do herói e o caminho percorrido na árvore de decisão.
- A "inteligência" é uma árvore de comportamento escrita em código, não um modelo de IA.

## Avatares

Oito formas originais, liberadas desde o começo pelo Núcleo Prisma: Aurora, Brasa, Colosso, Faísca, Nevasca, Basalto, Vórtice e Umbra. Cada uma muda corpo, velocidade, força, resistência e os poderes V e G.

![Tabela de avatares](docs/screenshots/31-tabela-de-avatares.jpg)

## Ameaças, fama e missões

- A primeira ocorrência automática vem depois de 2 min 30 s; as seguintes, a cada 200 a 320 s, só perto de uma cidade. Há aviso antes: plantão de notícias, sirene e, no caso do monstro, tremores.
- Vilões são moradores que ganharam poderes (Piromante, Golias, Vendaval). Há também dois monstros de 22 m (Golem e Leviatã) e a invasão de uma nave-mãe com alienígenas.
- Seis missões de herói e quatro de vilão mudam a fama. Com fama de vilão e estrago recente, a polícia vem atrás.

![Nave-mãe](docs/screenshots/34-nave-mae.jpg)

## Arquitetura

```
src/shared   constantes, protocolo, países, veículos e geração determinística do mundo
src/sim      regras do jogo e física (Rapier). Sem DOM nem Three.js
src/worker   roda a simulação em passo fixo de 60 Hz
src/render   Three.js. Só lê snapshots, não tem regra de jogo
src/ui, input, audio, save
```

- A simulação roda em um Web Worker. A tela recebe um `Float32Array` por passo, com o buffer reaproveitado, e interpola entre os dois últimos.
- O mundo não trafega entre as threads: as duas geram o mesmo quarteirão a partir da seed e das coordenadas.
- Física a até 3 quarteirões do herói, pessoas e animais a até 2. A tela mostra mais longe, com prédios simplificados.
- Cada parede, vidro e laje é um módulo com colisor e resistência próprios. O que perde apoio até o chão, ou fica acima de um andar com menos de 40% das paredes, desaba.
- O que foi destruído continua destruído depois que o quarteirão é descarregado.
- Escombros saem de um pool fixo de 600 corpos. Os distantes são congelados. Lascas, cacos, vergalhões e as bordas quebradas são só visuais, calculados na tela.
- Carros no trânsito são cinemáticos e passam a ser dinâmicos quando atingidos ou levantados.
- Geometria, texturas e som são gerados por código. O jogo não baixa arquivos de mídia.
- O salvamento vai para o IndexedDB, tem número de versão e é gravado a cada 10 s e ao pausar.

## Estado atual

Jogável: mundo contínuo com cinco países, vista orbital, superforça, supervoo, supervelocidade, oito avatares, destruição estrutural, trânsito com oito tipos de veículo, moradores com família e rotina, animais, dia e noite, vilões, monstros, invasão, polícia, dez missões, som ambiente, salvamento e três níveis gráficos.

**Ainda não feito:** occlusion culling; clima; semáforos; ambulância e bombeiros; árvore de habilidades; música; publicação na web.

**Limitações conhecidas:**

- Salvamentos da primeira versão não são aceitos. Os anteriores às novas cidades mantêm fama, avatar e horário, mas perdem a posição e a destruição.
- As bordas quebradas somem ao recarregar o jogo; o buraco continua.
- A capa atravessa paredes e objetos.
- Missões e ameaças em andamento não são salvas.
- Inimigos andam em linha reta e desviam pouco de prédios; não há busca de caminho.
- A polícia ataca a pé, sem viaturas.
- Depois de 600 pedaços, o escombro mais antigo desaparece.
- A câmera desvia de prédios, mas não de escombros.
- Pedestres não são corpos físicos: podem atravessar carros parados e entulho.
- Interiores são só o vão da porta e os andares, sem mobília nem escadas.
- As falas em voz alta dependem de uma voz em português instalada no computador.
- O desempenho foi medido em uma única máquina (GPU AMD integrada): 60 FPS na qualidade média; cerca de 50 na alta.
