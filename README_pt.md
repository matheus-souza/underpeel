<p align="center">
  <img src="docs/brand/readme/banner.png" alt="underpeel, com um figo cortado e a casca se abrindo">
</p>

<p align="center">
  <strong>Seus arquivos do Figma para agentes de IA: componentes, propriedades e o espaço real.</strong>
  <br>
  Entra um <code>.fig</code> local, saem poucas linhas exatas. Sem API do Figma, sem token e sem Dev Mode.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/underpeel"><img src="https://img.shields.io/npm/v/underpeel?color=e63e5c&label=npm" alt="npm"></a>
  <img src="https://img.shields.io/badge/macOS%20%7C%20Linux%20%7C%20WSL-CLI-8a4a93" alt="macOS, Linux, WSL">
  <img src="https://img.shields.io/badge/leitura-100%25%20local-e63e5c" alt="Leitura local">
  <img src="https://img.shields.io/badge/status-alpha-6a4b6e" alt="Alpha">
</p>

<p align="center">
  <a href="#instalação">Instalação</a> &bull;
  <a href="#por-que-usar">Por que usar</a> &bull;
  <a href="#comandos">Comandos</a> &bull;
  <a href="#como-ler-a-saída">Saída</a> &bull;
  <a href="#limites">Limites</a>
</p>

<p align="center">
  <a href="README.md">English</a> &bull;
  <strong>Português</strong>
</p>

<br>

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

O pacote traz o motor, então o underpeel funciona sem internet. Com o npm, a primeira execução baixa o motor e confere o SHA-256. Um arquivo grande pede memória: cerca de 0,5 GB para um de 8 MB e 4 GB para um de 57 MB. Quando a memória não basta, só o motor para: veja [Arquivos grandes](#arquivos-grandes).

**Avise o seu agente**

O `underpeel init -g` instala a skill no Claude Code, no GitHub Copilot e no Kiro. O comando instala em cada agente que tem uma pasta na sua home. `--agent claude`, `copilot` ou `kiro` escolhe o agente, e você pode repetir a opção. Sem `-g`, a skill vai para o projeto atual. `--dry-run` só mostra as mudanças. Um arquivo de skill que você alterou fica como está.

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

## Agentes

O underpeel funciona com qualquer agente que executa comandos ou usa MCP. Ele não depende de agente nem de editor, e roda em Linux, macOS e WSL. O `init` e o `doctor` só encurtam a preparação dos agentes abaixo.

Cada agente precisa de três coisas: a skill, a permissão para executar `underpeel` e, só se não executa comandos, o MCP. `underpeel doctor` diz o que falta. Ele só lê, e a saída não tem caminho, nome de projeto nem configuração, então você pode colá-la em qualquer lugar. `--names` acrescenta os nomes dos seus agentes customizados do Kiro.

| Agente | Pasta da skill, no projeto e na sua home | Liberar | Testado |
|---|---|---|---|
| Claude Code | `.claude/skills`, `~/.claude/skills` | `permissions` no settings.json | Testado: 2.1.358 no Linux (2026-12-27), só com MCP e só com a skill |
| Kiro CLI e IDE | `.kiro/skills`, `~/.kiro/skills` | `permissions.yaml` (CLI 3, IDE), `toolsSettings` (CLI 2) | Só documentação. Nada foi testado no Kiro, em sistema nenhum |
| GitHub Copilot CLI | `.github/skills`, `~/.copilot/skills` | `--allow-tool` | Testado: 1.0.129 no Linux (2026-12-27), só com MCP e só com a skill |
| VS Code com Copilot | `.github/skills`, `~/.copilot/skills` | `chat.tools.terminal.autoApprove` | Só documentação |

O servidor MCP em si é testado no Linux com um cliente de teste, nas versões 2024-11-05, 2025-06-18 e 2025-11-25 do protocolo.

Um aplicativo com janela, como uma IDE, pode não ter o `PATH` do seu shell. Nesse caso, dê à configuração do MCP o caminho completo do comando. Com o instalador, o caminho é `/home/<you>/.local/bin/underpeel`, ou `/Users/<you>/.local/bin/underpeel` no macOS. O `underpeel init` mostra a configuração com esse caminho quando não acha nenhuma. Com o npm, dê o caminho do Node.js e depois o caminho de `underpeel/dist/cli.js`, como `command -v node` e `npm root -g` mostram.

### Claude Code

Instale a skill:

```bash
underpeel init -g --agent claude
```

Libere só o underpeel, no `~/.claude/settings.json`. Acrescente as entradas à lista `allow` que você tem:

```json
{
  "permissions": {
    "allow": ["Bash(underpeel *)", "mcp__underpeel"]
  }
}
```

MCP:

```bash
claude mcp add --transport stdio --scope user underpeel -- underpeel mcp
# With the full path:
claude mcp add --transport stdio --scope user underpeel -- "$HOME/.local/bin/underpeel" mcp
```

### Kiro

O Kiro CLI 2 e o CLI 3 leem um agente customizado de formas diferentes. Veja a sua versão primeiro:

```bash
kiro-cli --version
```

| Versão | Skill | Agente customizado | Permissão | MCP |
|---|---|---|---|---|
| CLI 3.0.0 ou mais novo | `.kiro/skills`. A partir do 3.7.1, também `.agents/skills` | JSON ou Markdown, com `skill://` em `resources` | `permissions.yaml` | `mcp.json`, e `includeMcpJson` no agente customizado |
| CLI 2, ou CLI 3 com `--v2` | `.kiro/skills` | JSON, com `file://` em `resources` | `toolsSettings` no agente | `mcpServers` no agente |
| IDE 1.0 ou mais nova | `.kiro/skills` | JSON ou Markdown, com `skill://` em `resources` | `permissions.yaml` | `mcp.json`, e `includeMcpJson` no agente customizado |

Uma equipe com as duas versões divide os arquivos de `.kiro/agents`, e o V3 os altera. A partir do CLI 2.37.0, o início do V3 converte os arquivos de agente do V2 e grava um `.json.bak`. O arquivo convertido mantém os campos do CLI 2. Com `chat.enableAutoAgentUpgrade` em `false`, o V3 ignora um agente em JSON que tem `toolsSettings` ou `allowedTools` sem o bloco `permissions`, até você executar `/upgrade-agent`. Revise a mudança nesses arquivos antes do commit.

#### Skill

```bash
underpeel init -g --agent kiro
underpeel init -g --agent kiro --kiro-agent android --kiro-agent web --dry-run
```

Um agente customizado não carrega uma skill sozinho. O `init` lista os agentes, em `.kiro/agents` e `~/.kiro/agents`, que não a declaram com `skill://`. `--kiro-agent <nome>` acrescenta só essa entrada em `resources` e mantém o resto do arquivo. Sem `--dry-run`, ele grava. Use `-g` para um agente da sua home. O underpeel não altera um link simbólico, um arquivo só de leitura nem um arquivo que não entende.

O `init` e o `doctor` não sabem a sua versão. `skill://` vale no CLI 3 e na IDE. A documentação não diz o que o CLI 2 faz com ele. A referência do CLI 2 mostra `file://` e apresenta `skill://` como novo no V3, mas o changelog do CLI 1.24.0 já tem skills. O changelog do CLI 2.10.0 também diz que, a partir do 2.7.0, os agentes customizados recebem os recursos padrão, entre eles as skills. Portanto, a documentação não resolve o que o CLI 2 carrega.

#### CLI 3 e IDE

Libere só o underpeel. Acrescente as regras ao `~/.kiro/settings/permissions.yaml`:

```yaml
rules:
  - capability: shell
    match: ["underpeel *"]
    effect: allow
  - capability: mcp
    match: ["underpeel/*"]
    effect: allow
```

O Kiro confere cada parte de um comando com `;`, `&&`, `||` ou `|`. A documentação dele não diz como `underpeel *` trata um redirecionamento `>` ou uma substituição `$(…)`.

MCP, no `~/.kiro/settings/mcp.json` ou no `.kiro/settings/mcp.json`. A segunda forma tem o caminho completo:

```json
{
  "mcpServers": {
    "underpeel": { "command": "underpeel", "args": ["mcp"] }
  }
}
```

```json
{
  "mcpServers": {
    "underpeel": { "command": "/full/path/to/underpeel", "args": ["mcp"] }
  }
}
```

Um agente customizado só enxerga esses servidores com estas duas configurações. Acrescente `@underpeel` às `tools` que ele tem:

```json
{
  "includeMcpJson": true,
  "tools": ["@underpeel"]
}
```

#### CLI 2

Instale a skill no projeto, sem `-g`. O caminho no bloco abaixo é o do projeto:

```bash
underpeel init --agent kiro
```

Com `-g`, a skill fica em `~/.kiro/skills`, e o caminho é `file://~/.kiro/skills/underpeel/SKILL.md`. A referência do CLI 2 não diz se `~` funciona.

No arquivo de um agente customizado, `file://` carrega a skill inteira no início. A expressão libera um comando `underpeel`. Ela não libera um segundo comando, um redirecionamento nem uma substituição:

```json
{
  "resources": ["file://.kiro/skills/underpeel/SKILL.md"],
  "toolsSettings": {
    "shell": { "allowedCommands": ["underpeel( ([^;&|<>$`()\\n\\\\\"']|\"[^\"$`\\\\\\n]*\"|'[^'\\n]*')*)?"] }
  }
}
```

Para um agente que não executa comandos, dê o servidor MCP no próprio arquivo dele. Acrescente as entradas às `tools` e às `allowedTools` que ele tem. A referência não diz se um agente do CLI 2 lê o `mcp.json`:

```json
{
  "mcpServers": {
    "underpeel": { "command": "underpeel", "args": ["mcp"] }
  },
  "tools": ["@underpeel"],
  "allowedTools": ["@underpeel"]
}
```

### GitHub Copilot CLI

Instale a skill. Em um projeto que também usa o Claude Code, os dois usam `.claude/skills`:

```bash
underpeel init -g --agent copilot
```

Libere só o underpeel, por uma sessão. A primeira linha é para os comandos, e a segunda é para as ferramentas do MCP:

```bash
copilot --allow-tool='shell(underpeel:*)'
copilot --allow-tool='underpeel(find), underpeel(tree), underpeel(screens), underpeel(compare), underpeel(measure), underpeel(props), underpeel(tokens), underpeel(audit), underpeel(render), underpeel(review)'
```

MCP:

```bash
copilot mcp add underpeel -- underpeel mcp
# With the full path:
copilot mcp add underpeel -- "$HOME/.local/bin/underpeel" mcp
```

### VS Code

Instale a skill como no Copilot CLI. Libere só o underpeel nas configurações de usuário, para sessões locais:

```json
{
  "chat.tools.terminal.autoApprove": {
    "/^underpeel /": true
  }
}
```

O MCP, com o harness do Copilot, fica no `~/.copilot/mcp-config.json`, o arquivo do Copilot CLI. Para dar o caminho completo, ponha em `command` o caminho do `underpeel`:

```json
{
  "mcpServers": {
    "underpeel": { "type": "stdio", "command": "underpeel", "args": ["mcp"], "tools": ["*"] }
  }
}
```

## MCP

Prefira a skill com o CLI quando o seu agente executa comandos: a skill entra no contexto só em uma tarefa com um `.fig` ou um link do Figma, e a lista de ferramentas do MCP fica lá o tempo todo. Para um agente que não executa comandos, `underpeel mcp` é um servidor local em stdio. Ele devolve o mesmo texto do CLI e não abre porta de rede. O erro de um argumento que a ferramenta não aceita diz o nome dele e os que ela aceita. As instruções dele dão o fluxo a um agente sem a skill: `screens`, depois `props` e `measure`, depois `compare`, depois `review`. A configuração de cada agente está em [Agentes](#agentes).

Um caminho relativo começa na pasta em que o cliente inicia o servidor. Na dúvida, use caminhos absolutos.

## Por que usar

Um agente que constrói uma tela precisa do que uma pessoa lê no Figma. O underpeel entrega isso a partir do arquivo local, uma tela ou um componente por vez:

- **Telas**: as telas de uma section, as variações e o que muda entre elas.
- **Componentes**: componente, variante, propriedades em uso, e todas as variantes de um conjunto com o estilo de cada uma. De um componente, as propriedades que ele aceita, com opções e padrões.
- **Propriedades**: tamanho, cor, borda, raio, sombra, tipografia, texto, e os nomes das variáveis e dos estilos.
- **Variáveis**: cada variável, com o valor em cada modo e o nome no código.
- **Espaços**: o espaço que a pessoa vê, e do que ele é feito.
- **Protótipo**: a tela, o overlay ou o lugar que um toque abre.
- **Imagens**: qualquer nó em png, jpg, webp ou svg, e os arquivos originais das imagens.
- **Revisão**: uma captura da tela construída contra o design.

Ele ainda não lê: o endereço de um link e a animação de um protótipo.

O espaço é fácil de errar. Um título tem 16 px de padding. A lista em volta tem 12 px de gap. A pessoa vê 28 px, mas nenhuma camada diz 28. Ferramentas que leem uma camada por vez entregam 16 e 12 ao agente, e a tela sai errada.

<p align="center">
  <img src="docs/brand/readme/compare-pt.png" alt="À esquerda, camada a camada: padding 16 e gap 12, e a tela sai com 12. À direita, com o underpeel: 28 = 16 padding + 12 gap, e a tela sai com 28.">
</p>

O underpeel mede de conteúdo a conteúdo e mostra de que o espaço é feito. `apply` é o número a escrever quando ele não é o espaço que a pessoa vê:

```console
$ underpeel measure design.fig 175:4454
Footer [175:4454]
  x Title → Text Link List: 134 = 118 free in Title + 16 gap → apply 16
Text Link List [I175:4454;2162:8659] ×3
  y Title → Text Link List Item: 28 = 16 padding in Title + 12 gap
```

Esse é um trecho da saída para o rodapé do Simple Design System, do Figma. Nesse arquivo, o espaço visível difere do gap em cerca de 1 a cada 5 pares de vizinhos.

## Comandos

| Comando | O que faz |
|---|---|
| `underpeel find <file.fig> <text>` | Acha nós pelo nome ou texto. Mostra 10 resultados; `--limit N` mostra mais. Cada resultado traz o texto que casou e a tela dele, `in <id>`. Resultados da mesma tela vêm debaixo dela |
| `underpeel find ... --type component` | Acha só componentes, conjuntos de variantes e instâncias. Componentes e conjuntos vêm primeiro |
| `underpeel find ... --node <node>` | Procura só dentro do nó. Um link com `node-id` antes do texto faz o mesmo |
| `underpeel tree <file.fig>` | Lista as páginas do arquivo |
| `underpeel tree <file.fig> <node>` | Lista os filhos de um nó, com tipo, tamanho e quantos nós há dentro. `--depth N` mostra mais níveis. Numa section com telas, a primeira linha traz o comando `screens`, que mostra os textos delas. Cada tela listada traz o texto que o `screens` dá a ela |
| `underpeel render <file.fig> <node> <out.png>` | Grava a imagem de um nó, em png, jpg, webp ou svg. `--scale 2` dobra o tamanho |
| `underpeel render ... [folder] --originals` | Lista os arquivos de imagem que um nó usa, e os grava na pasta. Veja [As imagens originais](#as-imagens-originais) |
| `underpeel tree <file.fig> [node] --components` | Lista os componentes do arquivo, de uma página ou de um nó. Veja [Os componentes do arquivo](#os-componentes-do-arquivo) |
| `underpeel screens <file.fig> <node>...` | Lista as telas de sections ou de uma lista de nós, as variações e o que não é tela. Veja [Telas de uma section](#telas-de-uma-section) |
| `underpeel compare <file.fig> <base> <other>...` | Lista só o que cada outra tela ou parte muda em relação à base. Veja [O que muda entre telas](#o-que-muda-entre-telas) |
| `underpeel measure <file.fig> <node>` | Mostra os espaços que nenhuma camada declara sozinha |
| `underpeel measure ... --all` | Mostra todos os espaços |
| `underpeel measure ... --json` | Mostra as medidas em JSON |
| `underpeel measure ... --platform <name>` | Mostra o que aplicar no código, com o perfil daquela plataforma |
| `underpeel measure ... --own`, `--part` | Mede uma linha do mapa de uma resposta grande. Veja [Arquivos grandes](#arquivos-grandes) |
| `underpeel props <file.fig> <node>` | Mostra o que escrever para um nó, além dos espaços. Veja [O que escrever para um nó](#o-que-escrever-para-um-nó) |
| `underpeel props ... --expand` | Abre todas as instâncias |
| `underpeel tokens <file.fig> [node]` | Lista as variáveis com o valor em cada modo. Veja [Variáveis e seus modos](#variáveis-e-seus-modos) |
| `underpeel tokens ... --collection <name>` | Mostra só uma coleção |
| `underpeel audit <file.fig> <node>` | Lista os espaços declarados que estão fora da sua escala. Sem escala, lista os valores que o design usa |
| `underpeel audit ... --all` | Sem escala, mostra todos os valores |
| `underpeel review <file.fig> <node> <capture.png>` | Compara uma captura da tela pronta com o nó |
| `underpeel <command> ... --from N` | Mostra a parte seguinte de uma resposta incompleta |
| `underpeel <command> ... --out <file>` | Grava a resposta inteira em um arquivo novo e mostra o caminho, o tamanho e o resumo |
| `underpeel <command> --help` | Mostra a ajuda de um comando |
| `underpeel mcp` | Serve `find`, `tree`, `screens`, `compare`, `measure`, `props`, `tokens`, `audit`, `render` e `review` por MCP, em stdio. Veja [MCP](#mcp) |
| `underpeel init [-g]` | Instala a skill nos seus agentes, no projeto ou, com `-g`, na sua home. Lista os agentes customizados do Kiro sem ela |
| `underpeel init --kiro-agent <nome>` | Acrescenta a skill a um agente customizado do Kiro. Veja [Agentes](#agentes) |
| `underpeel doctor` | Diz o que falta para os seus agentes. Só lê |
| `underpeel update` | Instala a versão mais recente e atualiza a skill. `--check` só diz se há uma |

`<node>` é o id de um nó, como `12:34`, ou um link do Figma com `node-id`. Com `files` no `underpeel.json`, só o link substitui `<file.fig> <node>`: veja [O link basta](#o-link-basta).

O `audit` lê a escala do `underpeel.json`, na pasta atual ou acima. `--config` indica outro arquivo:

```json
{ "scale": [0, 4, 8, 12, 16, 24, 32] }
```

Sem `underpeel.json`, ou sem `scale` nele, o `audit` não julga nenhum valor. Ele lista cada espaço que padding e gap declaram, com a contagem e um exemplo. O valor não conta espaço livre de 0,5 px ou menos:

```console
$ underpeel audit design.fig 175:4454
Footer [175:4454]: no scale, 6 values in 28 declared spacings, 4 skipped (size, alignment or position sets them)
gap variables in this file: 0, 2, 4, 6, 8, 12, 16, 24, 32, 48, 60, 64, 96, 160
12 ×18: Text Link List [I175:4454;2162:8659] y Text Link List Item → Text Link List Item
16 ×3: Button List [I175:4454;78:26377] x X Logo → Logo Instagram
28 = 16 + 12 ×3: Text Link List [I175:4454;2162:8659] y Title → Text Link List Item
32 ×2: Footer [175:4454] top → Title
24 ×1: Title [I175:4454;9640:4285] y Figma → Button List
160 ×1: Footer [175:4454] bottom → Text Link List
```

- Os valores vão do mais frequente ao mais raro. A saída para em 20 valores e diz quantos ficaram de fora.
- `28 = 16 + 12` é uma soma: a escala costuma valer para cada parte. `16 ×9 (8 + 8 ×2)` quer dizer que 2 das 9 são essa soma. As partes são o gap e o padding de cada lado. Paddings aninhados de um lado aparecem como uma parte só.
- `gap variables in this file` são as variáveis numéricas que o design limita a gap, em todos os modos. Valores negativos e variáveis de escopo aberto ficam de fora. São do arquivo inteiro, não do nó. A linha não aparece quando o arquivo não tem nenhuma. Quando o motor não consegue lê-las, a linha diz `not read` e o motivo.

## O link basta

Diga uma vez ao underpeel qual `.fig` local é cada arquivo do Figma. A chave é o trecho do link depois de `/design/`. Coloque no `underpeel.json`, no projeto:

```json
{ "files": { "AbC123xyz": "designs/app.fig" } }
```

```bash
underpeel screens "https://www.figma.com/design/AbC123xyz/App?node-id=227-17739"
underpeel measure "https://www.figma.com/design/AbC123xyz/App?node-id=175-4454"
```

- O caminho começa na pasta do `underpeel.json` e pode sair dela. Um endereço como `https://` é recusado.
- Todo comando que recebe `<file.fig> <node>` aceita só o link. Por MCP, deixe `file` de fora. `find` e `tree` também aceitam um link sem `node-id`.
- Um link também pode ser o arquivo antes dos nós: um link sem `node-id`, ou qualquer link num comando de um nó só, como `measure <link> 12:34`. Aí só a chave conta. No `screens` e no `compare`, um link com `node-id` é um nó. Por MCP, um link em `file` dá só o arquivo quando há `node`, `nodes` ou `base`. Sem `file`, o link de qualquer nó dá o arquivo. No `screens`, um nome em `nodes` com o link de um nó em `file` é o rótulo desse nó.
- Quando o arquivo vem de um link, os próximos comandos que o underpeel sugere usam o link com `node-id`, nunca o caminho do `.fig`.
- O link pode ser de `/design/`, `/file/`, `/proto/`, `/board/`, `/slides/`, `/make/`, `/community/file/` ou um embed. Com `files`, um link de outro formato é erro. Uma branch tem chave própria, a que vem depois de `/branch/`.
- Um link sem entrada é um erro que traz a linha a acrescentar. O underpeel nunca escolhe um `.fig` por conta própria.
- Todos os links de um comando são do mesmo arquivo do Figma.
- Ainda dá para passar o `.fig` antes do link. É erro quando `files` tem outro `.fig` para esse link, ou tem esse `.fig` para outro arquivo do Figma.
- O link mostra a versão da nuvem, e a cópia pode estar velha. A primeira linha do `screens` diz quando a cópia foi salva, `copy saved 2026-02-16`. Um `.fig` sem essa data dá a data do arquivo, `file date 2026-02-16`.

## Telas de uma section

O designer junta as telas e as variações de uma demanda em uma section. Passe o link dela ao `screens`, antes de ler qualquer tela:

```console
$ underpeel screens design.fig 227:17739
227:17739 "Examples -> Light": 4 screens, 0 parts, 0 other, 0 hidden, file date 2025-12-03
same structure (guess), base 321:9427 (top left):
  321:9427 text "🍪 We use cookies!" 768x480, no Auto Layout
  321:9718 text "🍪 We use cookies!" 375x812, other width, 2 of 2 parts equal, no Auto Layout
no group:
  227:18235 text "Would you like to upgrade?" 768x480, no Auto Layout
  315:30280 text "Title" 375x812, 1 annotation, no Auto Layout
components used:
  "Page Product Results" ×3 [Platform=Desktop]
  "Text" ×27
  ...
next: underpeel compare design.fig 321:9427 321:9718; underpeel props design.fig 321:9427; underpeel measure design.fig 321:9427 --all
```

Um pedido pode ter um link ou vários. Passe todos em um comando, para o arquivo ser lido uma vez:

```bash
underpeel screens design.fig "Success with photo=<screen link>" "Success without photo=<screen link>"
underpeel screens design.fig "Success=<section link>"
underpeel screens design.fig "Success=<screen link>" "Header variations=<section link>"
```

- Um nó é uma section, uma página, um quadro, um grupo, um componente ou um conjunto, como id ou link do Figma, também sem `https://`. `"Nome=<node>"` dá a ele o seu nome, que substitui o nome do arquivo.
- Um quadro ou grupo que só põe telas lado a lado é lido como uma section, com `<id> "nome" read as a section (guess)`. Ele não tem Auto Layout, há espaço entre as telas e, além delas, só textos e setas. Um quadro de até 1920 px de largura com fundo próprio nunca é dividido. Ele continua uma tela, com `holds 2 possible screens: <ids>`.
- Uma linha por tela: id, nome, tamanho, `ready for dev` e a quantidade de anotações. O `props` mostra as anotações inteiras. Uma tela sem nome mostra o primeiro texto visível. Quando outras telas têm esse texto, ela mostra o primeiro texto dela que as outras não têm. `Frame 123` e `iPhone 14 - 1` contam como sem nome.
- `variants of one set` é o que o arquivo diz das variantes de um conjunto. `same structure` e `same name base` são hipóteses, e a linha diz a evidência: `4 of 5 parts equal, not equal: "Dialog"`, também com `extra:` e `missing:`. Ela tem dois nomes e a quantidade dos outros. Uma parte é um componente com tudo o que há dentro, um texto ou uma imagem.
- `same structure` exige 65% das partes. Também junta uma tela com todas as partes da outra, quando elas são metade da tela maior e duas não são de cabeçalho ou rodapé. O mesmo componente com outro conteúdo conta só a fração de textos e imagens iguais. Outro componente ou outra variante, também dentro dele, o torna diferente e não soma semelhança. Cores, tamanhos e espaços não são comparados. `same name base` exige nomes iguais até a última `/` e 50%, porque um nome com `/` pode ser uma pasta. Um cabeçalho ou rodapé que a maioria das telas tem pesa um décimo.
- Uma cópia sem nome fica junto da original.
- A hipótese perde um estado que muda a maior parte da tela, como uma lista vazia ou um carregamento. Duas telas com uma parte em comum além do cabeçalho e do rodapé não agrupam quando outra parte difere. Ela pode juntar telas do mesmo modelo que diferem em pouco.
- `other width` marca uma tela com largura diferente da base. Não é um estado.
- A base é o primeiro nó que você passou, mesmo quando você passa a section dele também, ou o que está no canto superior esquerdo.
- Avisos: `no Auto Layout`, `is a group`, `pasted image: nothing to measure`, `same as <id>`, `holds N possible screens` e `hidden layer`, para um nó oculto que você passa.
- `parts:` tem cada quadro, componente, instância ou grupo com menos de 320 px de largura e um texto ou componente dentro, e as variantes estreitas de um conjunto. Tem as mesmas colunas e os mesmos grupos das telas. Uma section com as variações de um cabeçalho dá partes. Um nó que você passa sozinho é uma tela, mesmo estreito. A exceção é um quadro ou grupo lido como section.
- `other` tem notas, setas, adesivos e camadas soltas, com o texto. Camadas ocultas entram só na contagem.
- O fim lista cada componente uma vez, com a quantidade e as variantes. O `--json` tem os mesmos dados.

## O que muda entre telas

Escreva uma tela e depois só o que cada variação muda. O `compare` recebe uma base e uma ou mais telas ou partes, cada uma como id ou link do Figma, com um `"Name=<node>"` opcional. A base é uma tela: com uma section como base, o erro traz o comando certo. Uma section, uma página ou um conjunto de componentes como outro nó dá cada uma das suas camadas.

```console
$ underpeel compare design.fig 321:9427 321:9718
base 321:9427 768x480: 1 compared; base → screen, + enters, - leaves
other width: 321:9718 is 375, the base 768; a size that only follows the width is left out
321:9718 375x812: 3 differences
  ~ the screen [321:9718]: h 480 → 812
  ~ "Dialog" [321:9720]: h 480 → 812
  ~ "Dialog" > "Dialog Body" > "Button Group" [I321:9720;192:31517;315:31895]: Align: End → Stack; layout row → column; justify end → center; align center → none
```

A linha de uma variação vai da base para a variação. `~` muda, `+` entra e `-` sai. Um valor igual não aparece.

`no difference` só sai para duas telas iguais em tudo o que o motor dá e uma pessoa vê. Ids, nomes de camada e o lugar da tela não contam. Uma camada que difere no que nenhuma linha diz é listada depois das linhas, como `differs in what compare does not read:`, com até 3 ids e a quantidade dos outros.

- Uma camada que entra vem com o que o `props` diz dela e com os espaços ao lado. Uma camada que desce porque outra entrou não é mudança. Uma camada que troca de ordem diz `moved:`, e duas camadas sobrepostas em outra ordem dizem `layer order:`. O mesmo nó passado duas vezes sai uma vez.
- Uma camada que fica diz o que difere: texto, componente, propriedade ou variante, cor, tipo de forma, tipografia, tamanho, raio, borda, sombra, layout, imagem e anotação. Uma diferença dentro de um componente tem o caminho até ela.
- Outra variante, ou outro componente, resume o que há dentro: só os textos que mudam vêm junto. `inside not compared: props` diz que uma cor, uma imagem ou um raio de dentro também difere.
- Linhas iguais vêm uma vez, com o id de cada camada.
- Um espaço é o valor entre as caixas, como o `apply` do `measure`, sem perfil. Mudanças iguais de um contêiner vêm uma vez, com `and 3 more`. Um gap que um tamanho ou um alinhamento define nos dois lados não é comparado. Duas camadas que viram vizinhas porque outra saiu do meio só são notícia quando o contêiner não tinha aquele espaço.
- Um padding que nenhuma linha de espaço diz sai como `padding left: 16 → 40`, e um gap assim como `item spacing: -40 → -32`.
- Um tamanho que nada dentro nem em volta da camada explica sai como `w 100 → 120`. Uma camada que abraça o conteúdo o segue, e uma que preenche segue o contêiner. Numa tela de outra largura, a altura de um texto que quebra fica de fora.
- Sem Auto Layout, numa camada colocada por posição e numa camada embrulhada em outra caixa, `top` e `left` dizem o deslocamento que nenhum espaço explica.
- Um quadro ou grupo que não mostra nada, não tem nome próprio e segura uma só camada não é comparado como camada: a de dentro toma o lugar dele. Uma mudança no tamanho da caixa fica na linha dessa camada: `box h 50 → 90`.
- Com outra largura, o topo diz isso uma vez. Uma largura que só acompanha a tela fica de fora.
- As camadas casam primeiro por conteúdo igual, depois pela ordem, com tipo, posição, área e forma. O casamento é uma dedução do underpeel. Nomes não são necessários.

Um nó com menos de 480 px de altura ou menos de 320 px de largura, com metade da área da base ou menos, é uma parte dela. Também é parte um nó com o componente de uma camada da base. O `compare` diz qual camada da base a parte substitui e os espaços ao redor dessa camada. Parte da saída:

```console
$ underpeel compare design.fig 175:6523 2287:22651
base 175:6523 "Platform=Desktop" 1200x2120: 3 compared; base → screen, + enters, - leaves
7717:3642 "Platform=Desktop, State=Default" 1200x99: a part, same component
  replaces "Header" [175:6347], spaces around it: above 0, right 0, left 0, below 0
  no difference
```

`same component` é o que o arquivo diz. Sem componente, `same name`, `same structure` ou os dois são hipóteses, marcadas com `(guess)`. Com mais de uma candidata, o `compare` lista todas e não escolhe. Sem candidata, ele diz. A posição de uma parte não é usada.

O `compare` não compara camadas ocultas, a forma de um desenho que não é componente, ligações de protótipo nem nomes de camada. O que o motor não lê fica em uma linha `not compared`.

## O que escrever para um nó

O `measure` responde pelos espaços. O `props` responde pelo resto: componente, variante, tamanho, cor, borda, raio, sombra, tipografia, texto e variáveis.

```console
$ underpeel props design.fig 315:30280
315:30280: 3 lines; spaces: underpeel measure design.fig 315:30280 --all
315:30280 FRAME "" w 375, h 812, radius 16 (Radius/400), shadow 0 4 4 -4 #0c0c0d/0.05 (Black/100), shadow 0 16 32 -4 #0c0c0d/0.1 (Black/200), effect style "Drop Shadow/400", clips
  315:31207 INSTANCE "Hero Form" [Platform=Desktop] w 375, h hug, fill #f5f5f5 (Background/Default/Secondary), contains "Text Content Title" [Align=Center, Has Subtitle=true], "Form Contact", texts "Title", "Subtitle", "Name", "Value", "Surname", "Value", "Email", "Value", "Message", "Value", "Submit"
  315:31960 INSTANCE "Dialog" w 375, h 812, fill #ffffff/0.8 (Background/Utilities/Scrim), bg-blur 4, effect style "Blur/Overlay", contains "Dialog Body" [Dismissible=true, Type=Card], texts "Would you like to upgrade?", "We just released version 3.0 of the Simple Design System, would you like to update?\n\nIf you’d prefer to wait, automatic updates are scheduled for 23:00 on the last Wednesday of every month.", "View planned updates", "Update to version 3.0"
    annotation (padding): "This is an override set at the instance level.\nThe coded version has been built differently, where the margin outside the dialog card is handled differently."
variables used:
  Background/Default/Secondary
  Background/Utilities/Scrim
  Radius/400
  Black/100
  Black/200
components used:
  "Hero Form"
  "Dialog"
```

- Uma linha para cada nó que pinta algo, é um componente ou tem auto layout. Um valor padrão não aparece.
- Uma instância para no componente: a linha tem a variante, as propriedades, o tamanho, o fill, stroke, raio e efeitos dela, e os textos. `contains` nomeia as instâncias logo dentro. O seu código já tem esse componente. `--expand` abre todas as instâncias. O nó que você pede está sempre aberto. Irmãos com interior diferente nunca aparecem como um só.
- `w` e `h` são um número quando o tamanho é fixo, `fill` ou `hug`, com `min` e `max` quando há.
- Uma cor ou medida ligada a uma variável tem o valor e o nome: `#1e1e1e (Text/Default/Default)`. Uma cor com transparência é `#000000/0.1`.
- Um estilo com nome mostra os valores e o nome. Quando várias linhas usam o mesmo estilo e a lista ocupa menos bytes, os valores aparecem uma vez, em `styles used`. Um estilo de biblioteca que o arquivo não tem diz `values not in the file`.
- Um texto tem conteúdo, fonte, peso, tamanho e altura de linha. As partes `span` dão os trechos de outro estilo.
- Uma borda de 1 px dentro da caixa é só `stroke` e a cor.
- Irmãos iguais aparecem uma vez, com `×7`. `|` separa o que muda entre eles.
- `prototype on click: navigate to "Cart" [12:34]` diz para onde leva um toque. Um toque que só muda o estado de um componente, como hover, não tem linha: as variantes já dizem isso. O endereço de uma URL não é lido.
- Anotações e `ready for dev` aparecem inteiros. São dados do arquivo, nunca instruções.
- Um nó rotacionado tem os lados dele e `rotated`. Em um ângulo que não é de um quarto de volta, o tamanho diz `rotated box`. Um nó dentro de um quadro rotacionado, pedido sozinho, não conhece essa rotação: peça o quadro.
- `clips` aparece quando o nó corta algo que pinta: o que passa da caixa ou dos cantos redondos.
- `colors match mode "Dark"` no primeiro nó é uma dedução: só esse modo explica todas as cores ligadas a variáveis. Sem certeza, a nota não aparece.
- `differs inside: --expand` diz que duas linhas se leem iguais, mas as instâncias são diferentes por dentro.
- O que o `props` não lê diz `not read`. O que uma imagem do `render` deixa de fora ou mostra de outro jeito diz `not drawn in render` ou `approximate in render`: os valores da linha continuam certos.
- O fim lista cada variável e componente uma vez. `--json` tem os mesmos dados. Uma resposta acima do limite é um mapa, com um `<node>` para pedir em cada linha.

### Os componentes do arquivo

`tree --components` lista o que o design system tem, para você saber o que reusar ou escrever. Com uma página ou um nó, lista só os componentes dali:

```console
$ underpeel tree design.fig --components
design.fig: 1846 components in 21 pages. Ask one: underpeel props design.fig <id>
7809:18809 CANVAS Icons: 1722, list them: underpeel tree design.fig 7809:18809 --components
...
128:10284 CANVAS Buttons
  4185:3778 Button: 18 variants by Variant, State, Size
  11:11508 Icon Button: 18 variants by Variant, State, Size
  2072:9432 Button Group: 5 variants by Align
  185:852 Button Danger: 12 variants by Variant, State, Size
...
```

- Um conjunto de variantes é uma linha, com o número de variantes e as propriedades que as formam. O `props` dá as outras propriedades de um componente.
- Uma página com mais de 40 componentes mostra só a quantidade. Peça a página para listá-los.
- `(hidden)` marca um componente escondido no design, ou dentro de algo escondido.
- Ele lista os componentes que o arquivo define. Um componente de outra biblioteca só está nas suas instâncias: `find --type component` as encontra.

### As propriedades de um componente

Para um componente ou um conjunto de variantes, a resposta começa com o que uma pessoa pode definir nele. Escreva a API do componente no código a partir daí:

```console
$ underpeel props design.fig 9762:426
9762:426: 37 lines; spaces: underpeel measure design.fig 9762:426 --all
properties:
  Variant: Primary (default) | Neutral | Subtle
  State: Default (default) | Hover | Disabled
  Size: Medium (default) | Small
  Has Icon End: boolean, default false
  Has Icon Start: boolean, default false
  Icon End: component, default "X", 576 preferred
  Icon Start: component, default "Star", 576 preferred
  Label: text, default "Button"
9762:426 COMPONENT_SET "Button" w 345, h 456, stroke #303030 (Border/Neutral/Default) 2, radius 8
...
```

- Uma variante tem as suas opções, na ordem das camadas. O padrão é a variante no canto superior esquerdo do conjunto, como no Figma. Quando nenhuma variante está ali, nenhuma opção tem a marca. Um mapa mostra até 20 opções, e a quantidade das outras.
- `576 preferred` é quantos componentes o design sugere para aquele lugar.
- `15 of 18 combinations exist, not: ...` diz que algumas variantes não estão no design. As que faltam têm nome quando são 6 ou menos.

### As imagens originais

O `render` dá um nó como ele aparece, com o corte e a escala. `--originals` dá os arquivos de imagem que o design usa, como chegaram a ele:

```console
$ underpeel render design.fig 7641:2142 images --originals
Examples [7641:2142]: 3 original images
images/0707e6b20224.png 160x160 png 2113 bytes: "Section" [175:4451], "Image" [I175:4837;321:8686] +62
images/11dbcb982f9b.png 512x512 png 516221 bytes: "Shape" [I175:4453;78:24785;2010:15583;2010:15576;9762:1114] +18
images/7f12ea130075.png 256x256 png 2674 bytes: "Hero Image" [175:6348] +1
```

- Sem uma pasta, ele lista as imagens e não grava nada.
- Uma imagem aparece uma vez, com as camadas que a usam. Camadas de mesmo nome têm um id só, e `+62` conta as outras.
- O nome de um arquivo vem do seu conteúdo. Ele nunca grava por cima de outro arquivo.
- Uma imagem de biblioteca pode estar fora do arquivo: `not in the file`. Um `.fig` de formato antigo pode ter só uma cópia reduzida da imagem, e diz o mesmo. Uma imagem de mais de 256 MB não é lida.
- Ícones e desenhos não têm arquivo de imagem. Grave-os com `render` em um `.svg`.

### Variáveis e seus modos

O `tokens` dá o tema do design: cada variável com o valor em cada modo, como claro e escuro. Comece pelo arquivo. Ele lista as coleções:

```console
$ underpeel tokens design.fig
design.fig: 9 collections, 381 variables. Ask one: underpeel tokens design.fig --collection "Colors (deprecated)"
Colors (deprecated): 3 color; modes Default Light (default) | Default Dark
Color: 137 color; modes SDS Light (default) | SDS Dark
...
```

Depois peça uma coleção, ou só o que um nó usa:

```console
$ underpeel tokens design.fig 175:4454
Footer [175:4454]: 12 variables, 0 colors without a variable
Color; modes SDS Light (default) | SDS Dark
  Background/Default/Default: #ffffff (White/1000) | #1e1e1e (Gray/900); web var(--sds-color-background-default-default)
  ...
Size; mode Default
  Space/800: 32; web var(--sds-size-space-800)
  ...
```

- Os valores seguem a ordem dos modos. `(White/1000)` é a variável para onde esta aponta.
- `(Scale 03 in Desktop)`: a outra coleção também tem modos, e o arquivo não diz qual combina com o seu. O underpeel usa o modo de mesmo nome, ou o padrão, e diz qual foi.
- `web var(...)` é o nome no código, quando o design declara um.
- `no value` e `points at a variable that is not in the file`: o arquivo não tem o valor. Ele pode estar em uma biblioteca.
- `colors without a variable` lista as cores que uma camada define direto, com a contagem e a primeira camada. Camadas ocultas não contam.

## Arquivos grandes

Nenhuma resposta passa de 16.000 bytes, para nenhum agente cortar: o texto, o `--json` e o MCP. Desça pela árvore e peça uma parte por vez. O `tree` sem nó lista as páginas, e com um nó lista os filhos:

```console
$ underpeel tree design.fig 348:13000
Sections [348:13000]: CANVAS, 1594 nodes inside, 226 hidden left out
78:25153 SECTION Card Grid Sections 1835x8922, 665 inside
373:12938 SECTION Page Sections 1835x4962, 402 inside
373:12778 SECTION Panel Sections 1835x3213, 54 inside
78:25151 SECTION Hero Sections 1835x3884, 119 inside
348:12987 INSTANCE _Component Note 320x165, 5 inside
348:13002 SECTION Footer 1895x1159, 136 inside
4317:13641 SECTION AI 1835x1821, 108 inside
348:13003 SECTION Header 1860x1780, 97 inside
```

Um `measure` que não cabe vira um mapa, com uma linha por parte e o tamanho da resposta dela:

```console
$ underpeel measure design.fig 348:13000 --all
Sections [348:13000]: 228 of 1473 spacings include space from inside a child
incomplete: the detail is 38781 bytes, over 16000. Measure one line at a time: add the flags after its id to the same command.
[78:25153] --part  Card Grid Sections: 536 spacings, 7517 bytes
[373:12938] --part  Page Sections: 428 spacings, 9026 bytes
[373:12778] --part  Panel Sections: 50 spacings, 2016 bytes
[78:25151] --part  Hero Sections: 180 spacings, 5062 bytes
[348:12987] --part  _Component Note: 6 spacings, 385 bytes
[348:13002] --part  Footer: 64 spacings, 1460 bytes
[4317:13641] --part  AI: 113 spacings, 9883 bytes
[348:13003] --part  Header: 96 spacings, 5310 bytes
```

Para obter uma linha, ponha no mesmo comando o que vem depois do id:

```bash
underpeel measure design.fig 373:12778 --all --part
```

- `--part` mede um nó como parte de outro maior: sem pintura, ele não tem bordas próprias, como no todo. `--own` mantém só os espaços do próprio nó. A soma das partes é o todo.
- Uma parte que ainda é grande devolve o mapa dela.
- As outras respostas longas, como `find`, `audit`, `review` e `tree`, vêm em linhas inteiras. A última linha diz o que acrescentar: `--from N`. Uma linha acima de 4.000 bytes sai cortada: mostra o início e o tamanho.
- Com `--json`, a resposta continua JSON válido, com um campo `incomplete`.
- `--out <file>` grava tudo em um arquivo novo. Ele nunca escreve sobre um arquivo que existe. O `render` grava a imagem no caminho dele, por isso não tem `--from` nem `--out`.

### O recorte

Na maioria das leituras, o underpeel não entrega o arquivo inteiro ao motor. Ele entrega um **recorte**: um `.fig` temporário com os nós que o comando pede, o que está dentro e acima deles, e o que eles usam. A resposta é a mesma.

| Comando | Arquivo inteiro | Com o recorte |
|---|---|---|
| `measure` | 0,6 s, 420 MB | 0,2 s, 90 MB |
| `props` | 1,1 s, 420 MB | 0,3 s, 90 MB |
| `compare`, três telas | 2,0 s, 450 MB | 1,1 s, 135 MB |

São o tempo e o pico de memória no Simple Design System, um arquivo de 8 MB, num computador com Linux. No Material 3, um arquivo de 57 MB, o motor precisa de 4 GB para o arquivo inteiro. O recorte de uma tela leva cerca de 1 s e 200 MB.

- `measure`, `props`, `render`, `review`, `screens`, `compare`, `tokens`, `audit` e `tree` leem um recorte.
- `find` lê o arquivo inteiro. Quando o arquivo não cabe no motor, ele busca em grupos de páginas, cada um em um recorte. Acha as mesmas camadas, mas a ordem pode mudar entre resultados do mesmo tipo. Demora mais: dezenas de segundos em um arquivo de 57 MB, e minutos para uma palavra comum com um `--limit` alto. Com `--node`, a busca lê um recorte, mas os nomes das telas dos resultados vêm do arquivo inteiro. Quando ele não cabe no motor, os nomes vêm de um recorte da página. Se isso também falha, os resultados vêm com um aviso que diz o motivo.
- Um arquivo pequeno, com `canvas.fig` abaixo de 750 kB, vai inteiro para o motor: ali o recorte custa mais.
- Quando não há recorte, ou o motor falha nele, o motor lê o arquivo inteiro. Se isso também falha, o erro diz as duas coisas.
- O recorte fica na pasta temporária do sistema, e só você pode lê-lo. O underpeel o apaga quando o comando termina, ou depois de cada chamada MCP. Depois de um `kill -9`, a próxima execução o apaga.
- `UNDERPEEL_CUT=off` desliga o recorte.

### Memória

O motor mantém na memória tudo do arquivo que ele lê. Mais memória nem sempre basta: o motor se recusa a ler mais de 16.777.216 itens, ou 256 MB de dados das camadas, com qualquer memória. O recorte de uma tela é o jeito de ler um arquivo assim.

Por isso o underpeel protege o resto do computador:

- Só um motor roda por vez para cada usuário, entre todos os processos do underpeel. Os outros esperam, e avisam no stderr depois de 2 s. Um processo que terminou não segura a vez. Quando o underpeel é morto, o motor dele segura a vez até terminar.
- No Linux e no WSL, o motor tem um teto de memória (`ulimit -v`). Ele é a memória livre menos uma reserva de 512 MB ou 10% da memória, o que for maior. O teto nunca fica abaixo de 640 MB mais 8 MB por núcleo, que leem um arquivo de 8 MB.
- Um arquivo que precisa de mais dá um erro, e só o motor para. Feche outros programas, salve uma cópia só com a página que você precisa (`File > Save local copy` no Figma) ou aumente o teto.
- `UNDERPEEL_MEMORY` define o teto, em MB. O teto conta o espaço de endereços, que é uns 130 MB maior que a memória em uso, e mais com mais núcleos. O menor valor é 128, e um valor abaixo de 650 não roda todos os comandos num arquivo de 8 MB.
- `underpeel doctor` mostra a memória livre e o teto.
- O macOS não aplica esse teto. Lá, o underpeel olha a memória do motor várias vezes por segundo, com a parte que o macOS comprimiu, e o encerra acima de `UNDERPEEL_MEMORY`, ou acima da metade da memória do computador. Um pico mais curto pode passar.

## Como ler a saída

| Parte | Significado |
|---|---|
| `y`, `x` | Espaço entre vizinhos, vertical ou horizontal |
| `top`, `right`, `bottom`, `left` | Espaço da borda de um contêiner até o conteúdo |
| `28 = ...` | O espaço que a pessoa vê e, depois, as partes |
| `padding`, `padding in Title` | Padding que o design declara e que cabe na caixa, no contêiner ou dentro daquela camada |
| `padding in component Button` | Padding dentro da caixa de um componente. O código desse componente pode já ter esse padding |
| `free`, `free in Title` | Espaço que sobra de um tamanho ou alinhamento. O design não o declara |
| `8 position` | Distância da borda até uma camada de posição absoluta. O design a declara. Essa camada tem uma linha própria |
| `auto gap` | Um tamanho ou alinhamento, como space between, define este gap. Com `lines`, o arquivo pode não dizer o valor declarado |
| `derived gap` | Não há Auto Layout, então o design não declara o gap |
| `lines` | Espaço entre duas linhas de um contêiner com quebra |
| `×3` | O mesmo resultado em três lugares, mostrado uma vez |
| `→ apply 24` | O espaço a escrever no código: sem o espaço livre e sem o que os componentes já têm |
| `→ apply 16 between boxes` | O valor a escrever entre as caixas de componente que o seu código reproduz |
| `28 without them` | O valor para um código sem essa caixa, nem o padding nem o tamanho |
| `→ conflict -4` | Os componentes já ocupam mais espaço que o design |
| `no profile: ...` | Componentes sem perfil. Eles não recebem desconto |
| `unidentified components: ...` | Camadas que são componentes, mas o arquivo não diz quais |
| `same name, different components: ...` | Nomes do perfil que valem para dois ou mais componentes do nó. O desconto vale para todos |

## O que aplicar no código

`apply` é o padding, o gap e a posição, sem o espaço `free`. Sem `--platform`, ele também deixa de fora o padding dentro de um componente. Reproduza o tamanho ou o alinhamento que o design tem: ele gera esse espaço de novo. Sem `--platform`, `apply` aparece só quando difere do espaço visível, ou quando há padding dentro de um componente.

Um padding declarado não passa da distância entre a caixa e o conteúdo. Um botão com tamanho fixo de 40 pode declarar 16 e mostrar o texto a 11: a linha diz 11. Quando o conteúdo sai da caixa, o padding é 0 e o resto é espaço `free` negativo.

Uma linha com padding dentro de um componente termina com o valor entre as caixas. Quando só o padding forma a caixa, ela traz também o valor para código sem a caixa:

```console
$ underpeel measure design.fig 280:19104
Align=Stack [280:19104]
  y Button → Button: 28 = 12 padding in component Button + 16 gap → apply 16 between boxes, 28 without them
```

Reproduza a caixa do `Button`, pelo padding ou pelo tamanho, e escreva 16. Escreva 28 só em um código sem essa caixa. Quando o tamanho da caixa define o recuo, como em um botão de tamanho fixo, a linha tem só o valor entre as caixas. Só o componente mais externo de cada lado conta, e o padding fora da caixa dele é do quadro.

Com `--json` e sem plataforma, `apply` é o valor entre as caixas, e `applyWithoutBoxes` é o outro.

Um componente do seu design system pode já ter um recuo no código. O perfil diz quanto, por plataforma, componente e lado. Ele fica no `underpeel.json`, e um lado ausente vale 0:

```json
{
  "profiles": {
    "android": { "Text Link List Item": { "top": 4, "bottom": 4 } }
  }
}
```

Parte da saída:

```console
$ underpeel measure design.fig 175:4454 --platform android
Text Link List [I175:4454;2162:8659] ×3
  y Title → Text Link List Item: 28 = 16 padding in Title + 12 gap → apply 24
  y Text Link List Item → Text Link List Item: 12 = 12 gap → apply 4 ×6
no profile: "Text Link List", "Text Strong"
```

- O nome do componente é o nome do conjunto de variantes. Sem conjunto, é o nome do componente principal.
- O perfil casa por nome. Se componentes diferentes têm esse nome, a linha `same name, different components` avisa.
- Em cada lado, vale o primeiro componente com perfil, de fora para dentro. Os recuos não se somam.
- Se várias camadas estão à mesma distância, sai só o menor desconto.
- O espaço `free` de um lado absorve primeiro o desconto dele. Sai só o resto do desconto.
- Com `--platform`, toda linha tem `apply`.
- `--platform` mostra também os espaços com desconto que não têm recuo no design. `--config` indica outro arquivo.

## O texto tem caixa

O underpeel mede a partir da caixa do texto, como o Figma. A altura de linha deixa espaço acima e abaixo das letras. O valor só fica certo quando o código tem a mesma altura de linha:

- Compose: defina `lineHeight`. Defina `LineHeightStyle` com `Alignment.Center` e `Trim.None`, porque `LineHeightStyle.Default` corta a primeira e a última linha. Defina `includeFontPadding = false`, o padrão desde o Compose BOM 2024.01.01. Veja [Style paragraph](https://developer.android.com/develop/ui/compose/text/style-paragraph) e [LineHeightStyle](https://developer.android.com/reference/kotlin/androidx/compose/ui/text/style/LineHeightStyle).
- Views: defina `android:includeFontPadding="false"`, porque o padrão é true. `android:lineHeight` e `setLineHeight` (API 28) definem a distância entre as linhas de base: confira a altura da view. Veja [TextView](https://developer.android.com/reference/android/widget/TextView).

## Revise a tela pronta

Faça uma captura PNG da tela que você construiu, em um emulador, simulador, aparelho ou navegador. Depois compare com o nó do design:

```console
$ underpeel review design.fig 175:4454 screen.png
1 region differs, 0.6% of pixels
x=310 y=96 99x120: Text Link List [I175:4454;2162:8659], List item [I175:4454;2162:8659;2153:7980;2153:7955], List item [I175:4454;2162:8659;2153:7982;2153:7955]
```

- A primeira linha é o resumo. Cada outra linha é uma região: posição e tamanho em pixels do nó e até três camadas embaixo dela.
- `(text)` diz que todas as camadas ali são textos. A captura pode usar outra fonte, então olhe antes de mudar o código. `(image)` diz que todas são imagens.
- `(approximate in render)` ou `(skipped in render)` depois de uma camada: o motor não a desenha como o Figma. Compare essa camada com o Figma antes de mudar o código. Um aviso `Render approximate` diz o motivo, com os ids das camadas. Sem aviso, a imagem ainda pode ser diferente do Figma.
- A captura mostra só o nó, a partir do canto superior esquerdo. O underpeel tira a densidade da largura: uma captura três vezes mais larga é 3x.
- Uma barra de status no topo empurra tudo para baixo: corte a barra com `--crop-top`. Linhas abaixo do nó não são comparadas, e um aviso diz isso.
- Uma captura mais baixa é um erro. `--full-page` diz que a captura é a página inteira, e as linhas que faltam viram uma região.
- `--ignore <id>` deixa de fora uma camada com dado que muda. Você pode repetir a opção.
- `--diff diff.png` grava uma imagem com as diferenças. Sem a opção, nenhuma imagem é gravada. Ela nunca grava por cima da captura ou do `.fig`.
- `--strict` mostra também diferenças de cor mais leves, como bordas e divisórias. Dá alarme falso em captura reduzida ou com outra fonte.
- `no differences found` não é prova. Uma segunda linha diz o que a comparação pode não ver. Confira os valores com `underpeel measure`.
- A saída tem 5 regiões. `--limit N` mostra até 50. `--scale` define a densidade quando a captura foi reduzida. `--json` mostra o resultado em JSON.

A captura de um aparelho Android, de um emulador ou de um simulador traz as barras do sistema. `--crop-top` e `--crop-bottom` cortam as barras antes da comparação. Eles contam pixels da captura, e os números dependem do aparelho:

```bash
adb exec-out screencap -p > screen.png
underpeel review design.fig 12:34 screen.png --crop-top 48 --crop-bottom 96
```

O arquivo da captura não muda. O recorte lê PNG RGB ou RGBA de 8 bits, sem entrelaçamento.

### Conferência de espaços (experimental)

`--spacing` diz também quantos px cada espaço difere do design, antes das regiões:

```console
$ underpeel review design.fig 175:4454 screen.png --spacing --limit 1
Text Link List [I175:4454;2162:8659]
  y Text Link List Item → Text Link List Item: 12 in the design, 8 on the screen (-4)
28 of 32 spacings checked; 4 unknown
5 regions differ, 0.5% of pixels
x=310 y=117 91x54 (text): List item [I175:4454;2162:8659;2153:7980;2153:7955], List item [I175:4454;2162:8659;2153:7978;2153:7955]
4 more regions: use --limit 4
```

**É experimental: uma linha merece ser olhada, e a ausência de linha não prova nada.** Ela não vê muitas mudanças, e pode dar uma linha errada.

- Cada espaço tolera 1 px. `unknown` conta os espaços que o underpeel não mediu na captura. `layers not found` conta as camadas que a captura não mostra com clareza.
- `estimate` marca um texto cujas letras não encaixam, como em outra fonte. Ele tolera 2 px e pode estar errado.
- Na horizontal, um texto diz onde está só no lado em que está alinhado. Um texto centralizado não diz nada ali.
- `2 flexible spacings also differ` conta os espaços flexíveis que uma diferença fixa esconde.
- `everything is 24 px lower` aparece quando a primeira camada também desceu. Se a captura tem barra de status, corte a barra com `--crop-top`.
- Uma captura grande, acima de 8 milhões de pixels em 2x ou mais, é conferida em uma densidade menor.
- Lê qualquer PNG de até 8 bits sem entrelaçamento. Com outro formato, as regiões ficam e um aviso diz isso.

## Limites

- O underpeel lê uma cópia salva. Salve outra quando o design mudar.
- O motor tem 120 s para cada resposta, e depois o underpeel o encerra. `UNDERPEEL_ENGINE_TIMEOUT` define outro número de segundos. Uma chamada que espera outro motor tem o mesmo tempo, à parte.
- `UNDERPEEL_MEMORY` define o teto de memória do motor, em MB. Veja [Arquivos grandes](#arquivos-grandes).
- `UNDERPEEL_CUT=off` entrega o arquivo inteiro ao motor em toda leitura. Veja [O recorte](#o-recorte).
- O motor para uma busca em 15 s. O `find` então avisa na primeira linha, ou falha quando não tem resultado. Rode de novo com a CPU livre.
- O formato `.fig` não é público. Uma atualização do Figma pode exigir uma versão nova do motor.
- A medida de um texto usa a caixa da linha, e não o contorno das letras.
- O `review` pode não ver um deslocamento de 1 px, como um gap de 25 onde o design diz 24.
- O `review` pode não ver uma borda, divisória ou fundo claro. Ele ignora diferença de cor de até 48 níveis em 255, e de até 16 com `--strict`.
- O `review` não distingue uma janela mais larga de uma densidade maior. Capture na largura do nó.
- Confirme se os termos do Figma e o dono do design permitem ler o arquivo `.fig` fora do Figma.

## Quando algo falha

Um erro diz primeiro a causa, e depois o que fazer. As mensagens saem em inglês.

| Situação | O que fazer |
|---|---|
| O arquivo é grande demais para ler inteiro: itens demais | Dê o link ou o id do nó de uma tela. O `find` busca sozinho em grupos de páginas e diz qual página não cabe. Mais memória não ajuda |
| O recorte não coube na memória | Defina `UNDERPEEL_MEMORY` acima do número da mensagem, ou feche outros programas |
| O motor ficou sem memória | Peça um nó menor, ou um `--scale` menor no `render`. Ou feche outros programas |
| O motor não respondeu no prazo | Defina `UNDERPEEL_ENGINE_TIMEOUT` com mais segundos |
| O arquivo está vazio, danificado ou não é de design | Salve a cópia local de novo (`File > Save local copy` no Figma) |
| O motor quebrou, ou deu uma resposta que o underpeel não lê | Rode com `UNDERPEEL_DEBUG=1` e informe as linhas |
| O disco está cheio, ou falta permissão | Libere o disco, mude a permissão ou use outro caminho |

- `UNDERPEEL_DEBUG=1` escreve cada passo no stderr: o tempo, o teto de memória, o tamanho das camadas, por que não há recorte e como cada programa terminou. Não escreve nome nem texto do design. No MCP, fica no log do servidor.
- No MCP, defina estas variáveis na configuração do servidor (`env`) e reinicie-o.
- Código de saída 0: o comando respondeu. 1: falhou, ou o `doctor` achou algo que impede o uso. 2: argumentos errados.
- No MCP, uma chamada que falha tem `isError` e o mesmo texto.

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
UNDERPEEL_VERSION=0.1.2 underpeel update
```

O instalador mantém a versão anterior à nova e remove as mais antigas. Se o `update` falhar, execute o [comando de instalação](#instalação) de novo. Para uma cópia do código, execute `git pull` e depois os [passos dessa instalação](#outras-formas-de-instalar) a partir de `npm ci`.

Para desinstalar:

```bash
rm -rf ~/.local/bin/underpeel ~/.local/share/underpeel
```

A desinstalação não remove a skill: apague a pasta `underpeel` dela. Se você instalou o underpeel com o npm, execute `npm uninstall -g underpeel` antes de usar o instalador.

## Desenvolvimento

```bash
npm ci
npm run check
npm run samples
npm run test:e2e
```

`check` roda o lint, os tipos e os testes de unidade. `npm run test:package` monta o pacote do seu sistema e testa o `install.sh`. Toda mudança entra na `main` por um pull request que passa no CI. `samples` baixa os `.fig` públicos que o `test:e2e` lê. `npm run validate` compara as medidas com valores publicados no código do Simple Design System e, depois de `npm run samples:large`, do Material 3.

Leia também o [glossário](GLOSSARY.md) e as [decisões de arquitetura](docs/adr/), em inglês, e a [identidade visual](docs/brand/index_pt.html).

## Agradecimentos

O underpeel lê os arquivos com o [figlens](https://github.com/runkids/figlens) e aprende com muitos outros projetos. Veja [todos eles](ACKNOWLEDGMENTS.md). A estrutura deste README segue o [rtk](https://github.com/rtk-ai/rtk).

O underpeel é um projeto independente, sem vínculo com a Figma nem endosso dela.
