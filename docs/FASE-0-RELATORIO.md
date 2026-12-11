# OSMO PROJECT — Fase 0: Diagnóstico e viabilidade técnica

Data: 2026-12-10 · Autor: Claude Code (parceiro de desenvolvimento)

Este relatório separa claramente **o que foi verificado** (comandos executados nesta máquina, páginas oficiais lidas) do que **ainda precisa ser testado dentro do Premiere**.

---

## 1. Diagnóstico do ambiente (verificado por comandos de leitura)

| Item | Resultado |
|---|---|
| Pasta do projeto | `C:\DEV\OSMO PROJECT` existe e é gravável (estava vazia). Observação: o prompt cita `C:\Dev\OSMO-PROJECT` (com hífen), que **não existe**. Usei a pasta real, com espaço. |
| Windows | Windows 11 Pro 64-bit, versão 10.0.26300 |
| Premiere Pro | **Adobe Premiere Pro 2027 — 27.0.0** (`C:\Program Files\Adobe\Adobe Premiere Pro 2027`) |
| UXP Developer Tool | **2.4.0** instalado e em execução |
| Creative Cloud | 6.11.0 |
| Visual Studio Code | **Não encontrado** (não é obrigatório) |
| Git | **Não encontrado** — necessário só na Fase 9 (GitHub) |
| Node.js | Não encontrado — **não é necessário** (o plugin não usa Node; os testes rodam num navegador) |
| Developer Mode do UXP | **Não ativado** (`C:\ProgramData\Adobe\UXP\Developer\settings.json` não existe) |

### Pendências manuais (você precisa fazer)

1. **Ativar o Developer Mode no UXP Developer Tool** — na primeira abertura o UDT mostra um aviso "Enable Developer Mode"; clique nele e aceite o pedido de administrador do Windows. Sem isso, *Load* não funciona. (Não fiz isso por você: é uma alteração administrativa.)
2. **Git for Windows** — só quando formos publicar no GitHub (Fase 9).
3. VS Code — opcional.

---

## 2. O que a API UXP do Premiere permite (documentação oficial lida)

Fontes: `developer.adobe.com/premiere-pro/uxp/ppro_reference/classes/*`, `.../plugins/concepts/manifest/`, `.../plugins/concepts/entrypoints/`, `.../uxp/changelog/`, `.../uxp-api/known-issues`.

Quase todos os membros são marcados **"Since 25.6"**. O Premiere 27.0 usa **UXP 9.4**.

### Leitura (disponível)
- `Project.getActiveProject()` → `project.getActiveSequence()` → `sequence.getSelection()` → `selection.getTrackItems()`.
- `VideoClipTrackItem.getComponentChain()` → `getComponentCount()` / `getComponentAtIndex(i)` → `Component.getParamCount()` / `getParam(i)` / `getMatchName()` / `getDisplayName()`.
- `ComponentParam`: `isTimeVarying()`, `getKeyframeListAsTickTimes()`, `getKeyframePtr(time)`, `getValueAtTime(time)` (número ou `[x, y]` para Position), `findNext/Previous/NearestKeyframe`.
- Frame rate: `SequenceSettings.getVideoFrameRate()` (**só 26.2+**) ou `sequence.getTimebase()` (25.6, string em ticks por frame) — o OSMO usa a segunda como fallback.
- Evento de seleção: `EventManager.addEventListener(sequence, Constants.SequenceEvent.SELECTION_CHANGED, ...)` — evita polling.

### Escrita (disponível, sempre via transação)
- `project.lockedAccess(() => project.executeTransaction(compound => { compound.addAction(...) }, "Undo label"))` — gera **um único item no histórico de Undo do Premiere**.
- `param.createKeyframe(value)` + `keyframe.position = tickTime` → `param.createAddKeyframeAction(kf)`.
- `param.createRemoveKeyframeAction(time, updateUI)`, `createRemoveKeyframeRangeAction(in, out, updateUI)`.
- `param.createSetInterpolationAtKeyframeAction(time, Constants.InterpolationMode.LINEAR | BEZIER | HOLD | ..., updateUI)`.

### Limitações confirmadas
| Limitação | Consequência para o OSMO |
|---|---|
| **Não existe acesso às alças Bézier, influência ou velocidade** dos keyframes (`Keyframe` só tem `value`, `position` e modo de interpolação). | Não dá para escrever uma curva personalizada "nativa". **Estratégia: amostragem em keyframes intermediários** (ver §3). |
| Não há API para saber **quais keyframes ou propriedades** o usuário selecionou no Effect Controls. Só a seleção de **clipes**. | O OSMO detecta as propriedades animadas do clipe e oferece um **seletor interno** (pop-up de alvos). O segmento é escolhido pela **posição da agulha (playhead)**. |
| `hide()`/`destroy()` do painel "não funcionam como esperado" no Premiere (docs). | O código não depende deles para limpar estado. |
| Canvas no Windows: `clearRect()` e gradientes não funcionam; `devicePixelRatio` sempre 1. CSS transitions/animations não suportadas. Drag & drop não suportado. | O gráfico redesenha com `fillRect`, sem gradientes; sem animações CSS. |
| SVG do UXP é para ícones simples. | Ícones SVG estáticos simples; o gráfico usa Canvas. |

---

## 3. Estratégia de curvas (decisão técnica)

Como a API não expõe alças Bézier:

1. Ler os dois keyframes que delimitam o segmento (tempo + valor).
2. Calcular a curva no motor matemático do OSMO (Bézier cúbica ou função exata: Elastic, Bounce…).
3. Amostrar em **cada frame real da sequência** e reduzir com **Douglas–Peucker**: só ficam os frames necessários para que a interpolação linear entre eles erre menos que a tolerância (padrão 0,2% do movimento), com limite máximo de pontos.
4. Numa **única transação**: criar os keyframes intermediários e definir interpolação **LINEAR** em todos do segmento. Valores inicial e final preservados.
5. Undo do Premiere desfaz tudo de uma vez.

Overshoot (Back, Elastic) é suportado: o valor pode passar do final; o tempo nunca.

---

## 4. Compatibilidade

- Manifest declara `minVersion: 25.6.0` (o mínimo da API usada). **Testes reais só serão feitos no Premiere 27.0** (o único instalado). O README não vai declarar compatibilidade com versões não testadas.
- Nenhuma dependência externa, nenhum Node, nenhuma rede.

## 5. Riscos técnicos

1. **Espaço de tempo dos keyframes** — confirmar no Premiere se os tempos de `getKeyframeListAsTickTimes()` são relativos à mídia do clipe (incluindo In Point). Afeta a escolha do segmento pela agulha. *Será verificado na Fase 2.*
2. Interpolação **espacial** da Position pode curvar o trajeto entre keyframes; como todos os pontos ficam na mesma reta, o risco é baixo, mas precisa ser observado.
3. Comportamento do `executeTransaction` com muitas ações (desempenho) — limitar pontos.
4. Valores retornados por `InterpolationMode` não estão documentados numericamente: usar sempre `Constants.InterpolationMode.LINEAR`, nunca números fixos.
5. Nomes de parâmetros (`displayName`) podem vir traduzidos; a identificação usa o `matchName` do componente (`AE.ADBE Motion`, `AE.ADBE Opacity`) + índice.

## 6. Arquitetura escolhida

- JavaScript puro, sem build, sem framework. Scripts carregados em ordem pelo `index.html` e expostos no namespace `window.OSMO`. Assim os **mesmos arquivos** rodam no UXP e no navegador de testes.
- `src/core/` — matemática pura (testável fora do Premiere).
- `src/premiere/` — único lugar que fala com `require('premierepro')`.
- `src/ui/` — gráfico (Canvas), galeria, painéis.
- `tests/run-tests.html` — testes automatizados abertos em qualquer navegador.
