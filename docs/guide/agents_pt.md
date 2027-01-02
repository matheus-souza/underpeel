# Agentes e MCP

[← underpeel](../../README_pt.md) &bull; [English](agents.md)

## Agentes

O underpeel funciona com qualquer agente que executa comandos ou usa MCP. Ele não depende de agente nem de editor, e roda em Linux, macOS e WSL. O `init` e o `doctor` só encurtam a preparação dos agentes abaixo.

Cada agente precisa de três coisas: a skill, a permissão para executar `underpeel` e, só se não executa comandos, o MCP. `underpeel doctor` diz o que falta. Ele só lê, e a saída não tem caminho, nome de projeto nem configuração, então você pode colá-la em qualquer lugar. `--names` acrescenta os nomes dos seus agentes customizados do Kiro.

| Agente | Pasta da skill, no projeto e na sua home | Liberar | Testado |
|---|---|---|---|
| Claude Code | `.claude/skills`, `~/.claude/skills` | `permissions` no settings.json | Testado: 2.1.358 no Linux (2026-12-27), só com MCP e só com a skill |
| Kiro CLI e IDE | `.kiro/skills`, `~/.kiro/skills` | `permissions.yaml` (CLI 3, IDE), `toolsSettings` (CLI 2) | Testado: CLI 3.14.0 no Linux e no macOS (2027-01-01), com os motores V2 e V3, só com MCP, só com a skill e com um agente customizado. IDE 1.7.124 no macOS (2027-01-01), só com MCP e só com a skill, e com o `permissions.yaml` |
| GitHub Copilot CLI | `.github/skills`, `~/.copilot/skills` | `--allow-tool` | Testado: 1.0.129 no Linux (2026-12-27) e no macOS (2027-01-01), só com MCP e só com a skill |
| Codex CLI | `.agents/skills`, `~/.agents/skills` | `~/.codex/rules` | 0.180.0 no macOS (2027-01-01): ele lista a skill, a regra vale, e o underpeel roda na caixa de areia dele. Nenhuma tarefa com modelo |
| Antigravity CLI | `.agents/skills`, `~/.agents/skills` | `permissions` no settings.json | Testado: 1.6.7 no macOS (2027-01-01), só com MCP e só com a skill |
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

O Kiro guarda as regras de um projeto fora dele, em `~/.kiro/workspace-roots/<hash>/permissions.yaml`, com a mesma forma.

Um agente customizado pode ter as próprias regras. Só com a regra `shell`, o V3 também pediu para ler os arquivos do projeto, como o `underpeel.json`, e uma execução com `--no-interactive` pode parar ali. Este bloco funcionou no CLI 3.14.0:

```json
{
  "permissions": {
    "rules": [
      { "capability": "shell", "match": ["underpeel *"], "effect": "allow" },
      { "capability": "fs_read", "match": ["./**"], "effect": "allow" }
    ]
  }
}
```

O V3 também pergunta antes de carregar uma skill. Com `--no-interactive`, acrescente `--trust-tools=disclose_context`. Sem `--agent-engine v3`, essa execução pode usar o motor V2, que lê as configurações do [CLI 2](#cli-2). Para as ferramentas do MCP no V2, escreva `--trust-tools='@underpeel/*'`: no 3.14.0, só `@underpeel` foi negado na maioria das pastas novas.

O Kiro confere cada parte de um comando com `;`, `&&`, `||` ou `|`. No CLI 3.14.0 com o V3, `underpeel *` não liberou um segundo comando, um pipe nem uma substituição `$(…)`. Ele liberou um redirecionamento: `underpeel … > arquivo` grava o arquivo, mesmo por cima de um antigo, e o Kiro não pergunta.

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

Com `shell(underpeel:*)`, o Copilot CLI 1.0.129 negou um redirecionamento, um segundo comando e uma substituição.

MCP:

```bash
copilot mcp add underpeel -- underpeel mcp
# With the full path:
copilot mcp add underpeel -- "$HOME/.local/bin/underpeel" mcp
```

### Codex

Instale a skill. O Codex e o Antigravity leem a mesma pasta:

```bash
underpeel init -g --agent codex
```

Libere só o underpeel, no `~/.codex/rules/default.rules`:

```python
prefix_rule(
    pattern = ["underpeel"],
    decision = "allow",
)
```

O underpeel também funciona dentro da caixa de areia do Codex. Em `read-only`, ele não grava arquivo: um arquivo grande pode precisar de `workspace-write`. Com o npm, rode antes um comando fora dela: ele baixa o motor.

MCP, no `~/.codex/config.toml`. A última linha deixa o Codex chamar as ferramentas sem perguntar:

```toml
[mcp_servers.underpeel]
command = "underpeel"
args = ["mcp"]
default_tools_approval_mode = "approve"
```

### Antigravity CLI

Instale a skill:

```bash
underpeel init -g --agent antigravity
```

Libere só o underpeel, no `~/.gemini/antigravity-cli/settings.json`. Acrescente as entradas à lista `allow` que você tem:

```json
{
  "permissions": {
    "allow": ["command(underpeel)", "mcp(underpeel/*)"]
  }
}
```

O terminal do `agy` tem uma caixa de areia que não lê fora do projeto. Por isso, o primeiro comando pode falhar com `operation not permitted`, e o agente o repete fora dela. Com `--print`, as ferramentas do MCP são negadas sem a regra `mcp`.

MCP, no `~/.gemini/config/mcp_config.json`, ou no `.agents/mcp_config.json` de um projeto:

```bash
agy mcp add underpeel -- underpeel mcp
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
