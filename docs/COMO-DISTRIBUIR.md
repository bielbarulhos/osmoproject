# Como gerar e distribuir o OSMO PROJECT (versão 1.0)

Este guia transforma o projeto num arquivo **`.ccx`**, o instalador oficial de plugins UXP da Adobe. Depois mostra como outras pessoas instalam esse arquivo.

> Tempo estimado: 10 minutos. Você só precisa do que já usa: Premiere Pro, Creative Cloud e UXP Developer Tool.

---

## Parte 1 — Gerar a pasta limpa do plugin

A pasta do projeto tem coisas que só servem para desenvolvimento: testes, servidor de testes e documentação. Elas não devem ir para o instalador. Por isso existe um script que copia **só o necessário**.

1. Abra o **PowerShell**: menu Iniciar → digite "PowerShell" → Enter.
2. Cole este comando e aperte Enter:

```powershell
powershell -ExecutionPolicy Bypass -File "C:\DEV\OSMO PROJECT\tools\build-release.ps1"
```

3. A mensagem deve ser parecida com esta:

```
OK  OSMO PROJECT 1.0.0 ready to package:
    C:\DEV\OSMO PROJECT\dist\OSMO-PROJECT-1.0.0
    16 files, 89.1 KB
```

A pasta `dist\OSMO-PROJECT-1.0.0` é o plugin pronto para empacotar.

> O comando só lê o projeto e escreve dentro de `dist`. Ele não instala nada e não muda configurações do Windows. O `-ExecutionPolicy Bypass` vale apenas para essa execução.

---

## Parte 2 — Criar o arquivo `.ccx` no UXP Developer Tool

1. Abra o **UXP Developer Tool**.
2. Na linha do OSMO que você usa para testar, clique em **•••** → **Unload** e depois **•••** → **Remove**. O UXP Developer Tool não aceita dois plugins com o mesmo ID na lista (erro *"A plugin with the same ID already exists in the workspace"*). **Remove só tira da lista: nenhum arquivo é apagado.** Para voltar a desenvolver depois, remova a linha da versão limpa e use **Add Plugin** com o `manifest.json` da pasta principal.
3. Clique em **Add Plugin** (canto superior direito).
4. Vá até `C:\DEV\OSMO PROJECT\dist\OSMO-PROJECT-1.0.0` e selecione o **`manifest.json`** dessa pasta. Não use o da pasta principal.
5. Na nova linha que aparecer, clique em **•••** → **Package**.
6. Escolha onde salvar, por exemplo a Área de Trabalho.
7. O UDT cria um arquivo **`.ccx`** com o id e a versão do plugin no nome (algo como `osmoproject_premierepro.ccx`). Você pode renomear esse arquivo à vontade antes de distribuir, por exemplo para `OSMO-PROJECT-1.0.0.ccx`: o nome do arquivo não muda nada na instalação.

Esse `.ccx` é o arquivo que você vai distribuir.

> **Se o UDT reclamar de ícones:** o manifest ainda não tem ícones (`icons`). Para instalar fora da loja eles não costumam ser obrigatórios, mas a **Adobe Exchange** (loja oficial) exige. Se aparecer um aviso, me avise que eu crio os ícones.

---

## Parte 3 — Testar o instalador antes de divulgar

Teste num ambiente "limpo" antes de mandar para outras pessoas:

1. No UXP Developer Tool, deixe **todas** as linhas do OSMO descarregadas (**Unload**).
2. Feche o Premiere.
3. Dê **dois cliques** no arquivo `.ccx`.
4. O app **Creative Cloud** abre e pergunta se você quer instalar. Como o plugin não vem da loja da Adobe, ele mostra um aviso de "desenvolvedor não verificado". Confirme.
5. Abra o Premiere → **Window → UXP Plugins → OSMO PROJECT**.
6. Faça um Apply num clipe novo e confira se funciona como na versão de desenvolvimento.

Se possível, repita num segundo computador, ou peça a um amigo.

**Se os dois cliques não abrirem o Creative Cloud**, a Adobe também oferece um instalador por linha de comando (o caminho pode variar entre versões do Creative Cloud):

```powershell
& "C:\Program Files\Common Files\Adobe\Adobe Desktop Common\RemoteComponents\UPI\UnifiedPluginInstallerAgent\UnifiedPluginInstallerAgent.exe" --install "C:\caminho\para\OSMO-PROJECT-1.0.0.ccx"
```

**Para desinstalar:** app Creative Cloud → **Stock e Marketplace** → **Plug-ins** → **Gerenciar plug-ins** → OSMO PROJECT → **Desinstalar**.

---

## Parte 4 — Disponibilizar para download

Há duas opções:

### Opção A — GitHub Releases (gratuito, recomendado para projeto MIT)
1. Crie uma conta no GitHub, se ainda não tiver.
2. Crie um repositório (por exemplo `osmo-project`) e envie o código.
3. Vá em **Releases** → **Draft a new release** → tag `v1.0.0`.
4. Arraste o arquivo `.ccx` para a área de anexos e publique.
5. Quem quiser instalar baixa o `.ccx` dessa página e dá dois cliques.

> Eu não publico nada no GitHub sem a sua autorização. Quando quiser, posso preparar o repositório, o `.gitignore` (excluindo `dist/`) e o texto da release, para você revisar antes.

### Opção B — Adobe Exchange (loja oficial)
- Mais visibilidade e instalação com um clique pelo Creative Cloud.
- Exige conta de desenvolvedor Adobe, ícones, capturas de tela, descrição e uma revisão da Adobe, que pode levar alguns dias.
- Pode ficar para depois da 1.0.

---

## Parte 5 — Lançar uma nova versão (1.0.1, 1.1…)

1. Peça a alteração ou faça a mudança.
2. Aumente o número em `manifest.json` → `"version"`, por exemplo `1.0.1`. O Creative Cloud só substitui a versão instalada quando o número sobe.
3. Rode o script da Parte 1 de novo. Ele cria `dist\OSMO-PROJECT-1.0.1`.
4. Empacote como na Parte 2. No UDT, remova a linha da versão antiga e adicione a nova.
5. Publique o novo `.ccx` numa nova release.

---

## Observações importantes da 1.0

- **Fonte:** a interface usa a **Plus Jakarta Sans** se ela estiver instalada no computador. Ela está no seu, mas na maioria dos computadores não vai estar, e lá o painel usa a **Segoe UI Variable**, que vem no Windows 11. Fica bonito, mas não idêntico. Para garantir a mesma fonte em todo lugar, dá para embutir o arquivo da fonte no plugin (licença OFL, gratuita). Posso fazer isso numa próxima versão.
- **Desfazer (Ctrl+Z):** cada Apply é uma única operação no Premiere, então **um** Ctrl+Z desfaz a curva inteira.
- **Versão mínima:** o plugin pede **Premiere Pro 25.6 ou mais novo**. Na versão de produção, só foi testado no Premiere 27.0 (o seu).
- **Clipes dos seus testes antigos** (de versões de teste) podem ter um keyframe "fantasma" escondido no início. Se algum voltar a 0 ao apagar keyframes, dê zoom out no Effect Controls e apague o losango que estiver no começo do clipe. Quem instalar a 1.0 não tem esse problema.
