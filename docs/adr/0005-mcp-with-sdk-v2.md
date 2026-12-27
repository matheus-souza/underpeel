# The MCP server uses the official SDK v2

Um agente que não executa comandos precisa do MCP (ADR 0003). O comando `underpeel mcp` serve `find`, `measure`, `audit` e `render` em stdio. Cada ferramenta monta a linha de comando e devolve o texto do comando. O MCP não tem regra de medida.

O underpeel usa o `@modelcontextprotocol/server`, em versão exata. É o SDK oficial, o projeto o declara estável, ele tem transporte stdio e roda no Node.js 22.18. O protocolo muda com frequência, e o SDK acompanha as versões dele e atende clientes antigos.

## Alternativas

- **`@modelcontextprotocol/sdk` (v1)**: é a linha anterior, que só recebe correções. Instala também um servidor HTTP e outras dependências que o stdio não usa.
- **JSON-RPC próprio**: não tem dependência, mas deixa a negociação de versões do protocolo conosco.

## Consequências

- A instalação ganha quatro pacotes: `server`, `core`, `zod` e `@opentelemetry/api`.
- O SDK só carrega no comando `mcp`. Os outros comandos não ficam mais lentos.
- A lista de ferramentas ocupa o contexto do agente o tempo todo. Um teste limita o tamanho dela em bytes.
- Os testes usam o `@modelcontextprotocol/client`, só como dependência de desenvolvimento.
