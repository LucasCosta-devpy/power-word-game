# Superpower: Open World

Sandbox 3D de superpoderes em mundo aberto, direto no navegador. Voe entre países, suba até o espaço, veja a Terra e mergulhe de volta em outro continente.

## ▶ [Jogar no navegador](https://lucascosta-devpy.github.io/power-word-game/)

Não precisa instalar nada. Use um computador com teclado e mouse (não há controle por toque); o jogo é testado no Google Chrome.

![A Terra vista do espaço](docs/screenshots/25-sobre-a-europa.jpg)
![Base na Lua](docs/screenshots/46-base-lunar.jpg)
![Rio e ponte](docs/screenshots/43-rio-e-ponte.jpg)
![Exército nas ruas](docs/screenshots/45-exercito.jpg)
![Mapa do mundo](docs/screenshots/44-mapa-do-mundo.jpg)
![Arranha-céus em Nova Aurora](docs/screenshots/37-arranha-ceus.jpg)
![Voando em direção a outra cidade](docs/screenshots/38-horizonte.jpg)
![Parede arrebentada com um soco](docs/screenshots/08-destruicao.jpg)
![Guerra de gangues](docs/screenshots/39-guerra-de-gangues.jpg)
![Nuvem do poder supremo](docs/screenshots/40-poder-supremo.jpg)
![Quarteirão arrasado](docs/screenshots/41-quarteirao-arrasado.jpg)
![Golem avançando pela cidade](docs/screenshots/33-golem.jpg)
![Quadro de missões](docs/screenshots/32-quadro-de-missoes.jpg)

## Rodar no seu computador

Precisa do [Node.js](https://nodejs.org/) 22.12 ou mais novo. Baixe com `git` ou pelo botão **Code → Download ZIP** desta página.

```bash
git clone https://github.com/LucasCosta-devpy/power-word-game.git
cd power-word-game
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
| J | ligar ou desligar o som |
| Tab | mapa do mundo com os acontecimentos |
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
| B | poder supremo: arrasa um bairro inteiro (gasta 80 de energia, recarrega em 25 s) |
| T, depois 1 a 9 ou 0 | tabela de avatares e transformação |
| M, depois 1 a 0 ou N | quadro de missões (N é a guerra de gangues); X abandona a atual |
| Roda do mouse ou + / − | zoom, da primeira pessoa até bem longe |
| I | ficha da pessoa ou do animal na mira |
| H | lista de comandos |
| P / Esc | medidor de desempenho / pausa |

Durante o jogo o mouse fica preso à janela. **Esc** ou Alt+Tab o liberam.

## O mundo

- O mundo é gerado em quarteirões ao redor do herói, sem fim.
- Cada país tem mar ao sul, um rio com pontes, uma serra a oeste e lavouras. Nos sítios, os lavradores plantam, regam e colhem conforme o ciclo da lavoura.
- Nas obras os pedreiros erguem os prédios aos poucos, e reconstroem o que foi quebrado depois de 40 s de calma.
- Há pontos de ônibus: as pessoas esperam, o ônibus para e elas embarcam.
- Moradores aparecem nas janelas e nas portas. Quando um prédio é atingido eles saem, e quem fica preso nos andares pode ser resgatado.
- O minimapa e o mapa do mundo (Tab) mostram incêndios, assaltos, brigas de gangue, monstros e outras ocorrências em várias cidades. Chegando perto, elas acontecem de verdade.
- **Lua:** na órbita, suba até o limite e continue segurando Espaço. Lá há uma base sob um domo, astronautas construindo, baixa gravidade e a Terra no céu. Voar alto leva de volta.
- As cidades têm contorno irregular, centro com arranha-céus escalonados, zona comercial, bairros residenciais, parques, estádio, shopping, feira, vila, área industrial, obras e um monumento. Cada país tem um marco próprio. As vizinhas aparecem no horizonte em versão simplificada.
- Cinco países se repetem em mosaico, cada um com uma cidade e campo ao redor: Brasil, Japão, França, Egito e Estados Unidos. As cidades são fictícias e geradas, não mapas reais.
- A partir de 520 m de altitude o jogo passa para um globo com contornos simplificados dos continentes. Ao descer, o herói cai na cidade do país mais próximo.

## Moradores

- Os dias passam: há mulheres grávidas e mães com bebê de colo, num ciclo de 15 dias de jogo. O bebê ainda não cresce até virar uma criança na rua.
- Cada cidade tem mais de mil moradores fixos, gerados pela seed: famílias, casais, crianças, adolescentes, idosos, casa, trabalho ou escola, rotina e biografia. Quem aparece na rua já "estava vivendo" aquele horário.
- O relógio do jogo anda 1 minuto por segundo real, com dia e noite.
- Quem está por perto reage ao herói conforme a fama: encara, acena, fotografa, aplaude, grita ou foge. Os mais corajosos atiram pedras em vilões e gangues. A tecla I mostra nome, idade, família, o que a pessoa está fazendo, o que lembra do herói e o caminho percorrido na árvore de decisão.
- A "inteligência" é uma árvore de comportamento escrita em código, não um modelo de IA.

## Avatares

Dez formas originais, liberadas desde o começo pelo Núcleo Prisma: Aurora, Brasa, Colosso, Faísca, Nevasca, Basalto, Vórtice, Umbra, Mola e Metamorfo. Cada uma muda corpo, velocidade, força, resistência e os poderes V, G e B.

- **Mola** estica os braços para socar de longe (V) e se lança como um estilingue (G).
- **Metamorfo** vira gorila, lobo, águia, touro, elefante, tiranossauro, cavalo ou gato (G), ou copia o animal na mira.

![Tabela de avatares](docs/screenshots/31-tabela-de-avatares.jpg)

## Ameaças, fama e missões

- A primeira ocorrência automática vem depois de 75 s; as seguintes, a cada 90 a 170 s, só perto de uma cidade. Há aviso antes: plantão de notícias, sirene e, no caso do monstro, tremores.
- Vilões são moradores que ganharam poderes: Piromante, Golias, Vendaval, Aríete (investe e derruba prédios) e Espectro. Há também duas gangues que guerreiam entre si na rua, dois monstros de 22 m (Golem e Leviatã) e a invasão de uma nave-mãe com alienígenas.
- Sete missões de herói e quatro de vilão mudam a fama.
- A fama vai de Lenda a Terror mundial. Virar vilão exige muito estrago ou gente ferida: abaixo de -20 você é Encrenqueiro, abaixo de -45 Vilão, abaixo de -75 Terror mundial. O que quebra durante uma luta contra uma ameaça não conta contra você.
- A polícia só vem com fama de -30 para baixo e estrago recente, em cinco níveis: uma viatura, duas, Tropa de Choque, Exército (tanques e helicóptero) e supersoldados. Os policiais dão voz de prisão antes de atirar e desistem se perdem você de vista.
- Há assaltos na rua: derrube o ladrão para ajudar a vítima.

## Violência

Quem joga como vilão pode ferir, matar, sequestrar e soltar do alto **apenas adultos**, com sangue e desmembramento. A visão de calor do Aurora corta cabeça, braços ou pernas conforme a altura atingida. **Crianças, adolescentes, grávidas e quem leva um bebê não podem ser agarrados nem feridos**: eles só fogem. A chave **Violência e sangue**, no menu de pausa, desliga tudo isso.

## Som

O menu de pausa tem chaves para o som inteiro (tecla J), o volume, **vozes e gritaria** e **trânsito e bichos**. As duas últimas vêm desligadas.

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

Jogável: mundo contínuo com cinco países, vista orbital, superforça, supervoo, supervelocidade, dez avatares, rios, mar, serra, lavouras, obras, ônibus, resgates, ocorrências no mapa, base na Lua, destruição estrutural, trânsito com oito tipos de veículo, moradores com família e rotina, animais, dia e noite, vilões, gangues, monstros, invasão, polícia de viatura, onze missões, sons opcionais, salvamento e três níveis gráficos.

**Ainda não feito:** occlusion culling; clima; semáforos; ambulância e bombeiros; árvore de habilidades; música.

**Limitações conhecidas:**

- Salvamentos da primeira versão não são aceitos. Os anteriores à geografia nova (rios, mar e serra) mantêm fama, avatar e horário, mas perdem a posição, a destruição e as lembranças dos moradores.
- As bordas quebradas somem ao recarregar o jogo; o buraco continua.
- A capa atravessa paredes e objetos.
- Missões e ameaças em andamento não são salvas.
- Inimigos andam em linha reta e desviam pouco de prédios; não há busca de caminho.
- Os sons são sintetizados: as vozes são murmúrios e gritos sem palavras.
- A Lua é uma região do próprio mundo, pequena em comparação com os países: fora da base só há poeira e crateras.
- O domo é só visual: atravessa-se voando.
- Os pontos de ônibus são discretos e os ônibus não seguem linhas com destino.
- O Metamorfo anima os bichos de forma simples.
- Depois de 600 pedaços, o escombro mais antigo desaparece.
- A câmera desvia de prédios, mas não de escombros.
- Pedestres não são corpos físicos: podem atravessar carros parados e entulho.
- Interiores são só o vão da porta e os andares, sem mobília nem escadas.
- As falas em voz alta dependem de uma voz em português instalada no computador.
- O desempenho foi medido em uma única máquina (GPU AMD integrada): 60 FPS nas três qualidades no teste automático, com quedas para perto de 50 em algumas vistas do centro.

## Publicação

Cada push na `main` publica o jogo no GitHub Pages pelo workflow [pages.yml](.github/workflows/pages.yml). Em uma cópia (fork), ative antes em **Settings → Pages → Source: GitHub Actions**.

## Contribuir

Ideias, problemas e melhorias são bem-vindos: abra uma [issue](https://github.com/LucasCosta-devpy/power-word-game/issues) ou mande um pull request. Antes de enviar, rode `npm test` e `npm run build`.

## Licença

[MIT](LICENSE) — Copyright (c) 2026 Lucas Costa (LucasCosta-dev). Use, copie, modifique e se divirta. Só mantenha o aviso de copyright e o texto da licença nas cópias.

As bibliotecas usadas no jogo mantêm as licenças delas: [licencas-de-terceiros.txt](public/licencas-de-terceiros.txt).
