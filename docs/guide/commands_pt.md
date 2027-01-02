# Comandos e links

[← underpeel](../../README_pt.md) &bull; [English](commands.md)

## Comandos

| Comando | O que faz |
|---|---|
| `underpeel find <file.fig> <text>` | Acha nós pelo nome ou texto. Mostra 10 resultados; `--limit N` mostra mais. Cada resultado traz o texto que casou e a tela dele, `in <id>`. Resultados da mesma tela vêm debaixo dela |
| `underpeel find ... --type component` | Acha só componentes, conjuntos de variantes e instâncias. Componentes e conjuntos vêm primeiro |
| `underpeel find ... --node <node>` | Procura só dentro do nó. Um link com `node-id` antes do texto faz o mesmo |
| `underpeel tree <file.fig>` | Lista as páginas do arquivo |
| `underpeel tree <file.fig> <node>` | Lista os filhos de um nó, com tipo, tamanho e quantos nós há dentro. `--depth N` mostra mais níveis. Numa section com telas, a primeira linha traz o comando `screens`, que mostra os textos delas. Cada tela listada traz o texto que o `screens` dá a ela |
| `underpeel render <file.fig> <node> <out.png>` | Grava a imagem de um nó, em png, jpg, webp ou svg. `--scale 2` dobra o tamanho |
| `underpeel render ... [folder] --originals` | Lista os arquivos de imagem que um nó usa, e os grava na pasta. Veja [As imagens originais](nodes_pt.md#as-imagens-originais) |
| `underpeel render ... [folder] --icons` | Lista os ícones e os desenhos de um nó, e grava cada um na pasta como `.svg`. Veja [Os ícones](nodes_pt.md#os-ícones) |
| `underpeel tree <file.fig> [node] --components` | Lista os componentes do arquivo, de uma página ou de um nó. Veja [Os componentes do arquivo](nodes_pt.md#os-componentes-do-arquivo) |
| `underpeel screens <file.fig> <node>...` | Lista as telas de sections ou de uma lista de nós, as variações e o que não é tela. Veja [Telas de uma section](screens_pt.md#telas-de-uma-section) |
| `underpeel compare <file.fig> <base> <other>...` | Lista só o que cada outra tela ou parte muda em relação à base. Veja [O que muda entre telas](screens_pt.md#o-que-muda-entre-telas) |
| `underpeel measure <file.fig> <node>` | Mostra os espaços que nenhuma camada declara sozinha |
| `underpeel measure ... --all` | Mostra todos os espaços |
| `underpeel measure ... --json` | Mostra as medidas em JSON |
| `underpeel measure ... --platform <name>` | Mostra o que aplicar no código, com o perfil daquela plataforma |
| `underpeel measure ... --own`, `--part` | Mede uma linha do mapa de uma resposta grande. Veja [Arquivos grandes](large-files_pt.md) |
| `underpeel props <file.fig> <node>` | Mostra o que escrever para um nó, além dos espaços. Veja [O que escrever para um nó](nodes_pt.md) |
| `underpeel props ... --expand` | Abre todas as instâncias |
| `underpeel tokens <file.fig> [node]` | Lista as variáveis com o valor em cada modo. Veja [Variáveis e seus modos](nodes_pt.md#variáveis-e-seus-modos) |
| `underpeel tokens ... --collection <name>` | Mostra só uma coleção |
| `underpeel audit <file.fig> <node>` | Lista os espaços declarados que estão fora da sua escala. Sem escala, lista os valores que o design usa |
| `underpeel audit ... --all` | Sem escala, mostra todos os valores |
| `underpeel review <file.fig> <node> <capture.png>` | Compara uma captura da tela pronta com o nó |
| `underpeel review <file.fig> <node> <page.json>` | Compara os espaços de uma página web com o nó. `underpeel review --page-script [selector]` imprime o script que dá o `page.json`. Veja [Espaços de uma página web](review_pt.md#espaços-de-uma-página-web) |
| `underpeel review <file.fig> <node> <screen.xml\|tree.txt> --density N` | Compara os espaços de uma tela Android com o nó. Veja [Espaços de uma tela Android](review_pt.md#espaços-de-uma-tela-android) |
| `underpeel review <file.fig> <node> <tree.txt>` | Compara os espaços de uma tela iOS com o nó. Veja [Espaços de uma tela iOS](review_pt.md#espaços-de-uma-tela-ios) |
| `underpeel <command> ... --from N` | Mostra a parte seguinte de uma resposta incompleta |
| `underpeel <command> ... --out <file>` | Grava a resposta inteira em um arquivo novo e mostra o caminho, o tamanho e o resumo |
| `underpeel <command> --help` | Mostra a ajuda de um comando |
| `underpeel mcp` | Serve `find`, `tree`, `screens`, `compare`, `measure`, `props`, `tokens`, `audit`, `render` e `review` por MCP, em stdio. Veja [MCP](agents_pt.md#mcp) |
| `underpeel init [-g]` | Instala a skill nos seus agentes, no projeto ou, com `-g`, na sua home. Lista os agentes customizados do Kiro sem ela |
| `underpeel init --kiro-agent <nome>` | Acrescenta a skill a um agente customizado do Kiro. Veja [Agentes](agents_pt.md#agentes) |
| `underpeel doctor` | Diz o que falta para os seus agentes. Só lê |
| `underpeel update` | Instala a versão mais recente e atualiza a skill. `--check` só diz se há uma |
| `underpeel cache` | Mostra quanto espaço as [respostas guardadas](large-files_pt.md#respostas-guardadas) usam. `--clear` remove todas |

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
