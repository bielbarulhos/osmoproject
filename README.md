# OSMO PROJECT

**Painel gratuito de curvas de easing para o Adobe Premiere Pro.**
Escolha uma curva, ajuste no gráfico e aplique nos seus keyframes com um clique.

*Free easing-curve panel for Adobe Premiere Pro. English below.*

---

## ⬇️ Instalar em 1 minuto

1. **Baixe** o arquivo `.ccx` da versão mais recente em **[Releases](../../releases/latest)**.
2. **Dê dois cliques** no arquivo baixado. O Creative Cloud abre e instala o plugin sozinho. Confirme em **Instalar** se ele perguntar.
3. **Abra o Premiere Pro** e vá em **Window → UXP Plugins → OSMO PROJECT**.

Pronto. Não precisa de conta, de login nem de nenhum programa extra.

> Se o Premiere já estava aberto durante a instalação, feche e abra de novo.

**Requisitos:** Premiere Pro 25.6 ou mais novo, com o app Creative Cloud instalado. Testado no Premiere Pro 27.0 (Windows).

**Desinstalar:** Creative Cloud → **Plugins** (Stock e marketplace) → **Gerenciar plugins** → OSMO PROJECT → **Desinstalar**.

---

## ✨ Como usar

1. Na timeline, selecione um clipe que tenha **dois keyframes** numa propriedade (Position, Scale, Opacity…).
2. Escolha uma curva na fileira de baixo ou arraste as alças no gráfico.
3. Clique no botão azul com a setinha (**▶**, Apply).

O OSMO cria keyframes intermediários que seguem a curva. Ele não altera os keyframes do início e do fim, nem nada antes ou depois deles. Cada aplicação é desfeita com **um único Ctrl+Z**.

- **Presets prontos:** Bounce, Speed Ramp e curvas clássicas de ease.
- **Salve as suas curvas** com o botão **+**, à direita da barra de botões. Para apagar, clique no **lápis**, à direita dos presets, marque as curvas que quer remover e clique na **lixeira vermelha** (no lugar do +). Clique no ✓ para sair sem apagar.
- **Restore defaults:** o botão de seta circular no topo, ao lado da bolinha verde, traz de volta os presets prontos que você apagou, sem mexer nas suas curvas.
- **Ferramentas:** inverter, espelhar, desfazer/refazer, copiar e colar curvas.
- **O painel se adapta ao tamanho:** o app inteiro aumenta e diminui por igual (curva, botões, presets e o botão de aplicar), cabendo sem precisar rolar. Em painéis muito pequenos, a área do meio rola de forma suave.
- **Várias propriedades ou camadas sob o playhead:** o OSMO pergunta antes, mostrando cada camada com suas propriedades para você marcar ou desmarcar.

---

## 🔒 Privacidade

Sem conta, sem internet e sem telemetria. Tudo fica no seu computador.

Código aberto em JavaScript, HTML e CSS puros, sem dependências. Licença **MIT**.

---

## English

**Install:** download the `.ccx` from **[Releases](../../releases/latest)**, double-click it (Creative Cloud installs it), then open **Window → UXP Plugins → OSMO PROJECT** in Premiere Pro (25.6+).

**Use:** select a clip with two keyframes on a property, pick or shape a curve, click the blue **▶** (Apply) button. Start/end keyframes are never changed; one Ctrl+Z undoes it.

No account, no network, no telemetry. MIT license.

---

## Para desenvolvedores

<details>
<summary>Rodar a partir do código, testes e como gerar o .ccx</summary>

### Rodar a partir do código

1. Abra o **Adobe UXP Developer Tool** e ative o **Developer Mode** (pede permissão de administrador uma vez).
2. Abra o Premiere Pro.
3. No UXP Developer Tool: **Add Plugin** → escolha o `manifest.json` desta pasta.
4. Na linha do plugin: **••• → Load**.
5. No Premiere: **Window → UXP Plugins → OSMO PROJECT**.

Mudanças no `manifest.json` exigem **Unload** e **Load** de novo.

### Testes

```
powershell -ExecutionPolicy Bypass -File tools/dev-server.ps1
```

Depois abra `http://localhost:8765/tests/run-tests.html`.

### Gerar o .ccx

```
powershell -ExecutionPolicy Bypass -File tools/build-release.ps1
```

Isso gera a versão limpa em `dist/`. Depois, empacote no UXP Developer Tool. Passo a passo em [docs/COMO-DISTRIBUIR.md](docs/COMO-DISTRIBUIR.md).

### Como funciona

A API UXP do Premiere não expõe as alças Bézier dos keyframes. Por isso o OSMO amostra a curva nos frames reais da sequência (a cada 2 frames) e cria keyframes intermediários lineares, tudo numa única transação. Detalhes em [docs/FASE-0-RELATORIO.md](docs/FASE-0-RELATORIO.md).

### Estrutura

```
manifest.json, index.html   painel UXP
src/config.js               debug (true no desenvolvimento, false na versão limpa)
src/core/                   matemática: bezier, funções de easing, curvas, amostragem
src/premiere/               acesso à API do Premiere
src/ui/                     gráfico, curvas salvas, configurações
src/utils/                  armazenamento local
styles/main.css             estilos e temas
tests/                      testes automáticos (navegador)
tools/                      servidor de testes e script de build
docs/                       tutorial de distribuição e relatório técnico
```

</details>
