# Superpower: Open World

Sandbox 3D de superpoderes em mundo aberto, direto no navegador. Voe entre países, suba até o espaço, veja a Terra e mergulhe de volta em outro continente.

![A Terra vista do espaço](docs/screenshots/25-sobre-a-europa.jpg)
![Praça em Nova Aurora](docs/screenshots/02-praca.jpg)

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
| Clique | soco (o terceiro seguido é mais forte) |
| E | levantar ou soltar carros, postes, árvores e escombros |
| Segurar e soltar o clique | carregar e arremessar |
| Q | impacto no chão (quanto mais alto, mais forte) |
| V ou botão direito | visão de calor |
| G | super sopro |
| P / Esc | medidor de desempenho / pausa |

## O mundo

- O chão é plano, gerado em quarteirões ao redor do herói, sem fim.
- Cinco países se repetem em mosaico, cada um com uma cidade e campo ao redor: Brasil, Japão, França, Egito e Estados Unidos. As cidades são fictícias e geradas, não mapas reais.
- A partir de 520 m de altitude o jogo passa para um globo com contornos simplificados dos continentes. Ao descer, o herói cai na cidade do país mais próximo.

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
- Escombros saem de um pool fixo de 320 corpos. Os distantes são congelados.
- Carros no trânsito são cinemáticos e passam a ser dinâmicos quando atingidos ou levantados.
- Geometria, texturas e som são gerados por código. O jogo não baixa arquivos de mídia.
- O salvamento vai para o IndexedDB, tem número de versão e é gravado a cada 10 s e ao pausar.

## Estado atual

Jogável: mundo contínuo com cinco países, vista orbital, superforça, supervoo, supervelocidade, visão de calor, super sopro, destruição estrutural, trânsito com oito tipos de veículo, pessoas com atividades e conversas, animais, som ambiente, salvamento e três níveis gráficos.

**Ainda não feito:** occlusion culling; ciclo de dia e noite e clima; semáforos; polícia e serviços de emergência; árvore de habilidades; combate com inimigos; missões; música; publicação na web.

**Limitações conhecidas:**

- Salvamentos da primeira versão não são aceitos.
- Depois de 320 pedaços, o escombro mais antigo desaparece.
- A câmera desvia de prédios, mas não de escombros.
- Pedestres não são corpos físicos: podem atravessar carros parados e entulho.
- Interiores são só o vão da porta e os andares, sem mobília nem escadas.
- As falas em voz alta dependem de uma voz em português instalada no computador.
- O desempenho foi medido em uma única máquina (GPU AMD integrada, 1600×900): perto de 60 FPS, com quedas momentâneas para a casa dos 45–55.
