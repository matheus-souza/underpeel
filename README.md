<img src="docs/brand/symbol-light.svg" width="96" alt="">

# underpeel

O `underpeel` mede o espaço visual real em arquivos `.fig` locais. Ele entrega o resultado em poucas linhas para um agente de IA.

Um título tem 16 px de padding e a lista tem 12 px de gap. O espaço que a pessoa vê é 28 px. Ferramentas que leem cada camada em separado mostram só 16 e 12.

```console
$ underpeel measure design.fig 175:4454
Text Link List [I175:4454;2162:8659] ×3
  y Title → Text Link List Item: 28 = 16 padding in Title + 12 gap
```

## Estado

Protótipo. O comando `measure` funciona. O pacote ainda não está publicado.

## Uso no repositório

1. Instale o Node.js 22.18 ou mais novo.
2. Execute `npm ci`.
3. No Figma, use **File > Save local copy** para salvar o `.fig`.
4. Execute `npm run dev -- measure <arquivo.fig> <nó>`.

O nó é um id, como `12:34`, ou um link do Figma com `node-id`. Na primeira execução, o motor baixa o próprio binário e confere o SHA-256. Depois disso, a leitura não usa rede.

## Verificação

| Comando | O que faz |
|---|---|
| `npm run check` | Tipos e testes de unidade |
| `npm run samples` | Baixa os `.fig` públicos de teste |
| `npm run test:e2e` | Testa o CLI com os arquivos públicos |

## Documentos

- [Glossário](GLOSSARY.md)
- [Decisões de arquitetura](docs/adr/)
- [Identidade visual](docs/brand/index.html)
- [Agradecimentos](ACKNOWLEDGMENTS.md)

Projeto independente, sem vínculo com a Figma nem endosso dela.
