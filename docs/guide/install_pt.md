# Instalar e atualizar

[← underpeel](../../README_pt.md) &bull; [English](install.md)

## Instalação

No macOS, Linux ou WSL. Você não precisa de Node.js, npm nem Git:

```bash
curl -fsSL https://raw.githubusercontent.com/matheus-souza/underpeel/main/install.sh | sh
~/.local/bin/underpeel init -g
```

O primeiro comando instala o underpeel. O segundo prepara os seus agentes.

O instalador baixa de uma release o pacote do seu sistema e confere o SHA-256. O pacote traz o underpeel, o motor e um Node.js próprio, cerca de 170 MB no disco. Ele vai para `~/.local/share/underpeel/<version>`, e o comando é `~/.local/bin/underpeel`. O instalador não usa `sudo` e não altera os arquivos do seu shell. Quando `~/.local/bin` não está no seu `PATH`, ele mostra a linha a acrescentar.

Os pacotes são para x64 e arm64. O Linux precisa de glibc 2.28 ou mais nova, então o Alpine não funciona. O CI testa a instalação no Linux e no macOS, mas ainda não no WSL.

Atrás de um proxy, defina `HTTPS_PROXY`, como em qualquer comando `curl`.

**Meça a primeira tela**

1. No Figma, selecione **File > Save local copy**.
2. Copie o link de um frame ou ache o id dele: `underpeel find design.fig "Login"`.
3. Execute:

```bash
underpeel measure design.fig "<frame link>"
```

O pacote traz o motor, então o underpeel funciona sem internet. Com o npm, a primeira execução baixa o motor e confere o SHA-256. Um arquivo grande pede mais memória. Quando a memória não basta, só o motor para: veja [Arquivos grandes](large-files_pt.md).

**Avise o seu agente**

O `underpeel init -g` instala a skill no Claude Code, no GitHub Copilot, no Kiro, no Codex e no Antigravity. O comando instala em cada agente que tem uma pasta na sua home. `--agent claude`, `copilot`, `kiro`, `codex` ou `antigravity` escolhe o agente, e você pode repetir a opção. Sem `-g`, a skill vai para o projeto atual. `--dry-run` só mostra as mudanças. Um arquivo de skill que você alterou fica como está.

Em outro agente, coloque isto nas instruções do seu projeto:

```markdown
Before you implement spacing from a .fig file, run `underpeel measure <file.fig> <node> --all`.
Write the `apply` value of a line in code. Without one, write the first number.
Reproduce the box of each component, by its padding or its size.
```

### Outras formas de instalar

**Com o npm**, se você tem o Node.js 22.18 ou mais novo:

```bash
npm install -g underpeel
# Or, without an installation, as the command of an MCP server:
npx -y underpeel mcp
```

**Do código**, com Git, npm e Node.js 22.18 ou mais novo:

```bash
git clone https://github.com/matheus-souza/underpeel.git
cd underpeel
npm ci
npm pack
npm install -g ./underpeel-*.tgz
```

## Atualizar e desinstalar

```bash
underpeel update --check   # says if there is a new version
underpeel update           # installs it
underpeel --version        # the version that is installed
```

O `update` usa o caminho da sua instalação: o instalador ou o npm. Ele também atualiza a skill na sua pasta pessoal, para cada agente que já a tem. Um arquivo de skill que você mudou fica como está. O underpeel nunca se atualiza sozinho.

Depois de atualizar:

1. Reinicie o seu agente, se ele usa o underpeel por MCP. Um servidor aberto continua na versão anterior.
2. Em cada projeto que tem a própria skill, execute `underpeel init`.
3. Execute `underpeel doctor` para conferir a instalação.

Para voltar, ou para instalar uma versão:

```bash
UNDERPEEL_VERSION=0.6.0 underpeel update
```

O instalador mantém a versão anterior à nova e remove as mais antigas. Se o `update` falhar, execute o [comando de instalação](#instalação) de novo. Para uma cópia do código, execute `git pull` e depois os [passos dessa instalação](#outras-formas-de-instalar) a partir de `npm ci`.

Para desinstalar:

```bash
rm -rf ~/.local/bin/underpeel ~/.local/share/underpeel
```

Execute `underpeel cache --clear` antes, para remover as [respostas guardadas](large-files_pt.md#respostas-guardadas). A desinstalação não remove a skill: apague a pasta `underpeel` dela. Se você instalou o underpeel com o npm, execute `npm uninstall -g underpeel` antes de usar o instalador.
