# O valor para o código não inclui o espaço livre

O código reproduz o tamanho e o alinhamento que o design tem. Eles geram o espaço livre (`free`) de novo. Se o valor escrito inclui o `free`, a tela soma esse espaço duas vezes.

`apply` é o valor que se escreve no código:

1. A base é o espaço visual menos todas as partes `free`, dos filhos e da borda. É a soma de padding, gap e posição. A regra vale também para `free` negativo, que vem de conteúdo que sai da caixa.
2. Um desconto de perfil ocupa primeiro o `free` positivo do próprio lado. Da base sai só `max(0, desconto − max(0, free))`.
3. Com `--platform`, `apply` aparece em toda linha. Sem `--platform`, aparece quando difere do espaço visual, ou quando há parte de componente.

Os descontos e o `free` não mudam o espaço visual nem as partes. O `audit` e a validação continuam com o espaço visual.

Na borda, o `free` do contêiner sai da base, mas não absorve o desconto. O recuo que o componente tem no código fica dentro da caixa do filho. O espaço livre do contêiner fica fora dessa caixa.

## Padding que não cabe na caixa

O padding declarado não passa da distância entre a caixa e a caixa seguinte. Um botão de 40 com 16 de padding e texto a 11 da borda tem 11 de padding. Sem essa regra, o `free` negativo volta para `apply`, e o valor escrito estraga a tela.

- A regra vale em cada nível, no filho e na borda do contêiner.
- Uma diferença de até 0,5 px é ruído das caixas: o valor declarado fica.
- Quando o conteúdo sai da caixa, o padding é 0 e a sobra negativa continua `free`.
- O `audit` não julga essa linha, porque o tamanho da caixa define o espaço.
- Quando a caixa do componente do desconto está apertada, o desconto tira no máximo o padding dela. Um quadro apertado em volta não limita o desconto.

## Parte de componente

Sem perfil, o underpeel não sabe como o código faz a caixa do componente. O valor entre caixas está certo sempre que o código reproduz a caixa, pelo padding ou pelo tamanho. Por isso ele é o valor recomendado.

`28 = 12 padding in component Button + 16 gap → apply 16 between boxes, 28 without them`

- A parte de componente é o padding dentro da caixa do componente mais externo daquele lado.
- O valor entre caixas é o espaço visual menos o `free` e menos a parte de componente. Uma `position` segue a mesma conta.
- `without them` serve só para um código sem a caixa: nem o padding, nem o tamanho.
- A linha não tem `without them` quando o tamanho define o recuo: padding que não cabe, ou diferença de tamanho dentro do componente.
- O `free` não é marcado, porque nunca entra no valor escrito.
- Entre camadas à mesma distância, com o mesmo padding e recuo, vale a de menor parte de componente.
- No `--json` sem perfil, `apply` é o valor recomendado, e `applyWithoutBoxes` é o outro. `apply` aparece sempre que há parte de componente.
- Com `--platform`, a linha não tem a marca: o perfil responde.

A primeira versão recomendava o valor com as caixas (`→ apply 28, 16 between boxes`). No calendário, um botão de 40 px sem padding mais o `apply` 23 mostra 45 px; o certo é 1.

## Linhas que mudam

Contagem nos dois arquivos de `samples/`. O espaço visual não muda em nenhuma linha.

| Arquivo | Espaços | Mudam | Padding não cabe | Parte de componente | Os dois |
|---|---|---|---|---|---|
| Simple Design System | 10972 | 332 | 73 | 292 | 33 |
| Auto Layout Playground | 4472 | 114 | 108 | 36 | 30 |

- Uma linha com padding que não cabe mostra o padding real, sem o `free` negativo.
- Uma linha com parte de componente ganha a marca `in component` e o valor entre caixas.
- Das 328 linhas com parte de componente, 145 têm só o valor entre caixas.

## Filho de posição absoluta na borda

Um filho absoluto pode estar mais perto da borda que o conteúdo do fluxo, como o botão de fechar de um diálogo. Uma só linha por lado esconde o padding do conteúdo. Por isso, em um contêiner com Auto Layout:

- Cada lado tem uma linha para o filho do fluxo mais próximo.
- O filho absoluto tem uma linha própria quando está mais de 0,5 px mais perto, ou quando não há filho do fluxo.
- A distância da borda até a caixa dele é a parte `position`. O design a declara: ela entra em `apply` e não é `free` nem `padding`.
- O JSON leva `position` só nessa linha. A cadeia do perfil de cada linha olha só os filhos do mesmo grupo.
- O `audit` não julga essa linha, porque posição não é padding nem gap.

O recuo que um contêiner sem pintura passa ao pai não muda: vale o filho mais próximo, absoluto ou não.

Entre filhos à mesma distância, vale o de maior padding e, depois, o de maior recuo interno. A ordem das camadas não muda o resultado.

## Alternativas

- **`→ apply 28, 16 between boxes`**: o primeiro número erra em toda caixa de tamanho fixo.
- **`→ apply 16 with its box, 28 without`**: com dois componentes na linha, "its" é ambíguo.
- **A skill manda o agente subtrair o `free`**: cada leitor refaz a conta, e o perfil pode tirar o mesmo espaço duas vezes.
- **Tirar o desconto inteiro depois do `free`**: uma caixa de ícone maior que o desenho perde o espaço duas vezes. Em `12 = 8 gap + 4 free in Icon`, com `right: 4`, o resultado é 4 em vez de 8.

## Consequências

- O `auto gap` e o `derived gap` continuam em `apply`: são gap, não `free`.
- Um desconto que o `free` absorve não gera conflito. Há conflito só quando o desconto leva o resultado abaixo de zero.
- A cadeia pode ter o `free` fora do componente que tem perfil. A regra não separa esse caso e trata todo o `free` do lado como absorção.
