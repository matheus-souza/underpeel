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
  <a href="#o-que-ele-lê">O que ele lê</a> &bull;
  <a href="#comandos">Comandos</a> &bull;
  <a href="#agentes">Agentes</a> &bull;
  <a href="#guia">Guia</a>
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

O primeiro comando instala o underpeel. O segundo entrega a skill aos agentes que você tem: Claude Code, GitHub Copilot, Kiro, Codex e Antigravity. Com o npm: `npm install -g underpeel`. Veja [todas as formas de instalar](docs/guide/install_pt.md).

**Leia a primeira tela**

1. No Figma, selecione **File > Save local copy**.
2. Copie o link de um frame ou ache o id dele: `underpeel find design.fig "Login"`.
3. Execute:

```bash
underpeel measure design.fig "<frame link>"
```

Depois, peça ao seu agente para construir a tela desse link. O underpeel em si não envia o arquivo a lugar nenhum.

## O que ele lê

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

| Comando | O que entrega |
|---|---|
| `find` | Nós pelo nome ou texto |
| `tree` | Páginas, filhos de um nó e os componentes do arquivo |
| `screens` | As telas de uma section e as variações |
| `compare` | Só o que muda de uma tela para as outras |
| `measure` | O espaço que a pessoa vê, e do que ele é feito |
| `props` | Componente, propriedades, cor, tipografia, textos e protótipo de um nó |
| `tokens` | As variáveis, com o valor em cada modo |
| `render` | A imagem de um nó, ou os arquivos originais das imagens |
| `audit` | Os espaços fora da sua escala |
| `review` | Uma captura da tela construída, ou os elementos de uma página web ou de uma tela Android ou iOS, contra o design |
| `init`, `doctor`, `update` | A preparação dos agentes e as versões novas |
| `mcp` | Os comandos que leem um design, por MCP |

Um nó é um id, como `12:34`, ou um link do Figma. `underpeel <command> --help` mostra as opções. Veja [todos os comandos e opções](docs/guide/commands_pt.md).

## Agentes

O underpeel funciona com qualquer agente que execute comandos ou use MCP. `underpeel doctor` diz o que falta para o seu.

| Agente | Preparação | Testado |
|---|---|---|
| Claude Code | [Claude Code](docs/guide/agents_pt.md#claude-code) | No Linux |
| GitHub Copilot CLI | [GitHub Copilot CLI](docs/guide/agents_pt.md#github-copilot-cli) | No Linux |
| Kiro CLI e IDE | [Kiro](docs/guide/agents_pt.md#kiro) | CLI, no Linux |
| VS Code com Copilot | [VS Code](docs/guide/agents_pt.md#vs-code) | Só pela documentação |
| Outro agente | [MCP](docs/guide/agents_pt.md#mcp), ou [três linhas de instrução](docs/guide/install_pt.md#instalação) | Com um cliente de teste, no Linux |

## Guia

| Página | O que tem |
|---|---|
| [Instalar e atualizar](docs/guide/install_pt.md) | npm, proxy, uma versão específica, desinstalar |
| [Agentes e MCP](docs/guide/agents_pt.md) | Skill, permissões e MCP de cada agente |
| [Comandos e links](docs/guide/commands_pt.md) | Todas as opções, `audit`, e um link do Figma no lugar do arquivo |
| [Telas](docs/guide/screens_pt.md) | `screens` e `compare` |
| [O que escrever para um nó](docs/guide/nodes_pt.md) | `props`, componentes, imagens originais e `tokens` |
| [Espaço](docs/guide/spacing_pt.md) | Como ler o `measure`, e o que escrever no código, com um exemplo para Android |
| [Arquivos grandes](docs/guide/large-files_pt.md) | Memória, e como o underpeel lê só uma parte |
| [Revise a tela pronta](docs/guide/review_pt.md) | Capturas, tolerância e o que o `review` pode não ver |
| [Limites e problemas](docs/guide/troubleshooting_pt.md) | Erros, limites e variáveis de ambiente |

## Bom saber

- O underpeel está em alpha. Ele lê uma cópia salva: salve outra quando o design mudar.
- O formato `.fig` não é público. Uma atualização do Figma pode exigir uma versão nova do underpeel.
- Um arquivo grande pede memória. Veja [Arquivos grandes](docs/guide/large-files_pt.md).
- Confirme se os termos do Figma e o dono do design permitem ler o arquivo fora do Figma.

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
