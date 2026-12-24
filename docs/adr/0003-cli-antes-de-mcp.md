# A interface principal é o CLI

Claude Code, GitHub Copilot CLI e Kiro CLI executam comandos e leem Agent Skills. Um CLI atende os três e também scripts e CI. Um servidor MCP coloca a definição das ferramentas no contexto do agente.

O underpeel entrega primeiro o CLI, com uma skill curta. Um MCP só entra se um cliente necessário não executar comandos. Nesse caso, ele chama os mesmos módulos.

## Consequências

- A saída padrão é texto compacto. `--json` atende scripts.
- Contêineres com linhas iguais aparecem uma vez, com a contagem.
