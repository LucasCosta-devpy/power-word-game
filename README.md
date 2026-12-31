# Superpower: Open World

Sandbox 3D de superpoderes em mundo aberto, direto no navegador.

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
| Espaço | pular; duas vezes para voar |
| F | ligar ou desligar o voo |
| C | descer no voo |
| Clique | soco (o terceiro seguido é mais forte) |
| E | levantar ou soltar carros, postes, árvores e escombros |
| Segurar e soltar o clique | carregar e arremessar |
| Q | impacto no chão |
| P / Esc | medidor de desempenho / pausa |

## Arquitetura

```
src/shared   constantes, protocolo e geração determinística da cidade (seed)
src/sim      regras do jogo e física (Rapier). Sem DOM nem Three.js
src/worker   roda a simulação em passo fixo de 60 Hz
src/render   Three.js. Só lê snapshots, não tem regra de jogo
src/ui, input, audio, save
```

- A simulação roda em um Web Worker. A tela recebe um `Float32Array` por passo, com o buffer reaproveitado, e interpola entre os dois últimos.
- A cidade não trafega entre as threads: as duas geram o mesmo mundo a partir da seed.
- Cada parede, vidro e laje é um módulo com colisor e resistência próprios. O que perde apoio até o chão, ou fica acima de um andar com menos de 40% das paredes, desaba.
- Escombros saem de um pool fixo de 320 corpos. Os distantes são congelados.
- Carros no trânsito são cinemáticos e passam a ser dinâmicos quando atingidos ou levantados.
- O salvamento vai para o IndexedDB, tem número de versão e é gravado a cada 10 s e ao pausar.

## Estado atual

Primeira versão jogável: cidade com bairros, superforça, voo, arremesso de veículos, destruição estrutural, trânsito, pedestres que reagem, HUD, salvamento e três níveis gráficos.

**Ainda não feito:** streaming de regiões, LOD e occlusion culling; ciclo de dia e noite e clima; semáforos; polícia e serviços de emergência; os outros oito poderes e a árvore de habilidades; combate com inimigos; missões; música; publicação na web.

**Limitações conhecidas:**

- Depois de 320 pedaços, o escombro mais antigo desaparece.
- A câmera desvia de prédios, mas não de escombros.
- Pedestres não são corpos físicos: podem atravessar carros parados e entulho.
- Interiores são só o vão da porta e os andares, sem mobília nem escadas.
- O desempenho foi medido em uma única máquina (GPU AMD integrada, 1600×900).
