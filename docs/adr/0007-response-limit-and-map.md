# Every response fits in 16,000 bytes

Cada agente limita o que uma ferramenta devolve. Acima do limite, ele corta o texto ou o desvia para um arquivo, e o agente decide com uma parte dele. A medida de uma página grande passa de 90.000 bytes.

| Agente | Limite por retorno | Fonte |
|---|---|---|
| GitHub Copilot CLI | 20.480 bytes | [documentação oficial](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference), `COPILOT_LARGE_OUTPUT_THRESHOLD_BYTES` |
| Claude Code, Bash | 30.000 caracteres | [documentação oficial](https://code.claude.com/docs/en/env-vars), `BASH_MAX_OUTPUT_LENGTH` |
| Claude Code, MCP | 25.000 tokens ou 50.000 caracteres | [documentação oficial](https://code.claude.com/docs/en/mcp) |
| Kiro CLI | 30.000 caracteres | relato de usuário: não há fonte oficial |

O teto é único: 16.000 bytes UTF-8, abaixo do menor limite, com folga para o que o agente acrescenta.

1. `src/limit.ts` é puro e aplica o teto. `respond`, em `src/reply.ts`, é o único caminho até a resposta de um comando, no CLI e no MCP. Um comando novo não precisa fazer nada para cumprir o teto.
2. O que passa do teto vem em partes inteiras: linhas, ou itens da maior lista do JSON. A resposta diz que está incompleta e como pedir o resto, com `--from`. Só uma linha ou um erro com mais de 4.000 bytes é cortado: ele mostra o início e o tamanho total.
3. O `measure` grande troca o detalhe por um mapa: uma linha para o próprio nó e uma para cada filho que tem espaços, com o tamanho da resposta. O agente pede uma linha por vez. Um filho ainda grande devolve o mapa dele.
4. `--own` mede só os espaços do próprio nó. `--part` mede um nó como parte de outro.

No MCP, o teto vale para o texto que o agente recebe já decodificado, não para o envelope JSON, que é maior por causa dos escapes.

## Por que `--part`

O `measure` mede as bordas do nó pedido, mesmo sem pintura. No todo, um contêiner sem pintura não tem linha de borda: o recuo dele conta no pai. Sem `--part`, o filho pedido sozinho traz linhas que o todo não tem, e a soma das partes passa do todo.

## `--out`

`--out` grava a resposta inteira em um arquivo novo. Ele nunca escreve sobre um caminho que existe, também por link. Assim o `.fig` não corre risco, e não há opção para forçar.

## Alternativas

- **Cortar no teto**: o agente não sabe o que falta.
- **Só páginas de linhas no `measure`**: o agente lê tudo em sequência, mesmo quando quer um fluxo.
- **Teto por agente, em uma opção**: o comando não sabe quem o chama, e a opção esquecida volta a estourar.
- **Medir o filho sempre sem as bordas**: quem pede um contêiner sem pintura perde o padding dele.

## Consequências

- Cada parte e cada `--from` leem o `.fig` de novo.
- Os avisos sobre o perfil, como `same name, different components`, ficam no mapa. Uma parte avisa só sobre o que ela contém.
- O mapa agrupa por filho direto. Um nó com muitos níveis pede uma chamada por nível.
