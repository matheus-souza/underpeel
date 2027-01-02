# Revise a tela pronta

[← underpeel](../../README_pt.md) &bull; [English](review.md)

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

## Espaços de uma página web

No navegador, o underpeel lê o lugar de cada elemento, em vez de uma imagem. É a melhor conferência dos espaços de uma página web. Imprima o script, execute na página e salve o que ele devolve:

```bash
underpeel review --page-script '#pricing' > page-script.js
```

```js
// Playwright
const script = await fs.readFile('page-script.js', 'utf8');
await fs.writeFile('page.json', await page.evaluate(script));
```

```console
$ underpeel review design.fig 2236:16106 page.json
Avatar Block [2236:16098]
  x Avatar → Info: 12 in the design, 8 on the screen (-4)
12 of 13 spacings checked; 1 unknown
```

- `--page-script` recebe o seletor CSS do elemento que é o nó. Sem ele, o script lê a página inteira.
- O script funciona em qualquer ferramenta que executa JavaScript na página: Playwright, Puppeteer ou o console do navegador. Ele devolve a caixa de cada texto, imagem e elemento pintado. Ele não muda nada e não envia nada.
- Abra a página na largura do nó. Se não, um aviso diz isso. Role a página até o início: o script para se ela não estiver lá.
- Os textos da página podem ser outros, como dados reais. O underpeel acha as camadas pelo texto, pela ordem e pelo lugar.
- `unknown` conta os espaços que a página não informa, como o fim de um texto em uma caixa mais larga, ou uma lista com outro número de itens. Nos nossos testes, foi cerca de metade. Eles não são conferidos: use `underpeel measure`.
- `not found on the page` diz o nome das camadas que a página não mostra. Veja primeiro se o código tem essas camadas.
- Uma página com outros textos e com camadas a menos pode dar uma linha errada. Olhe a página antes de mudar o código.
- `not compared` diz que menos de 60% das camadas foram achadas. A página tem outro conteúdo, ou é outro nó.
- Cada espaço tolera 1 px. Cores, fontes e imagens não são conferidas: compare também uma captura PNG.
- O arquivo tem os textos da página, sem senhas. Não faça commit dele. O limite é de 5.000 elementos.
- Ele não vê o que o CSS desenha com `::before` e `::after`, nem o interior de um `iframe`.
- Um ícone é medido pelo que ele desenha, também com `<use>` de um símbolo da página. Se o símbolo está em outro arquivo, usa outro símbolo ou tem um quadrado vazio em volta do desenho, ele não conta: sem outra forma, conta o `svg` inteiro.

## Espaços de uma tela Android

O `uiautomator`, que todo aparelho e emulador tem, informa o lugar de cada view. Salve a árvore dele e informe a densidade da tela, porque a árvore está em pixels:

```bash
adb exec-out uiautomator dump /dev/tty > screen.xml
adb shell wm density
```

```console
$ underpeel review design.fig 321:11146 screen.xml --density 320 --root footer --limit 4
Button List [321:11077]
  x X Logo → Logo Instagram: 16 in the design, 12 on the screen (-4)
  x Logo Instagram → Logo YouTube: 16 in the design, 12 on the screen (-4)
  x Logo YouTube → LinkedIn: 16 in the design, 12 on the screen (-4)
Text Link List [321:11082]
  y Title → Text Link List Item: 12 in the design, 8 on the screen (-4), or a padding in the view
2 more spacings differ: use --limit 16
1 flexible spacing also differs, not listed while a fixed one differs
30 of 32 spacings checked; 2 unknown
```

- `--density` recebe o último número de `adb shell wm density`, como 420.
- `--root` recebe o resource-id da view que é o nó. Sem ele, o nó é todo o conteúdo do app, e o espaço do fim fica desconhecido. No Compose, `Modifier.semantics { testTagsAsResourceId = true }.testTag("footer")` cria um.
- `or a padding in the view`: o espaço é menor na tela, mas a view pode ter o resto como padding próprio, que a árvore não mostra. Olhe o código antes de mudar.
- Views: confere a maior parte dos espaços. O padding dentro de um botão ou de um campo é desconhecido. Um `MaterialButton` tem uma faixa vazia acima e abaixo da cor, e a árvore a conta como botão: o espaço que você vê é maior, a menos que `insetTop` e `insetBottom` sejam 0.
- Compose: confere poucos espaços. A árvore dá ao elemento que reage ao toque o tamanho da área de toque, 48 dp, e o lugar dele fica desconhecido. Use a árvore do kit de testes: veja abaixo.
- O espaço do início de uma view que começa no topo da tela é desconhecido: o app pode somar a ele a altura da barra de status.
- Role a tela até o início. O que o fim da tela ou de uma lista corta é desconhecido.
- Use a largura do nó: `adb shell wm size` muda a largura em um emulador.
- As regras da página web para outros textos, `unknown`, `not found` e `not compared` são as mesmas.
- O arquivo tem os textos da tela. Não faça commit dele. O limite é de 5.000 views.

### Compose

O kit de testes do Compose imprime uma árvore com o lugar real de cada elemento. Grave a árvore em um arquivo, em um teste, e use o nome `.txt`:

```kotlin
@get:Rule val rule = createComposeRule()

@Test fun tree() {
  rule.setContent { Footer() }
  val text = rule.onRoot(useUnmergedTree = true).printToString(Int.MAX_VALUE)
  File(InstrumentationRegistry.getInstrumentation().targetContext.getExternalFilesDir(null), "tree.txt").writeText(text)
}
```

```console
$ underpeel review design.fig 321:11146 tree.txt --density 320 --root footer
Links [321:11145]
  y Text Link List → Text Link List: 24 in the design, 32 on the screen (+8) ×2
26 of 32 spacings checked; 6 unknown
not found on the screen: Figma [321:11075]
```

- `--density` é a densidade do aparelho do teste, e `--root` recebe uma `testTag`. Ponha a tag antes do padding: depois dele, o padding fica fora do nó.
- Um `Dialog` ou `ModalBottomSheet` aberto é uma segunda raiz, e `onRoot` falha. Use a última: `rule.onAllNodes(isRoot(), useUnmergedTree = true).onLast()`.
- Quando o nó é uma lista lazy, ou vai até o fim da tela, o espaço do fim dele é desconhecido. Uma coluna que ocupa o lugar acima de uma barra, ou um diálogo da altura da tela, pode dar uma linha errada ali.
- Uma imagem sem `contentDescription`, e um `Box` ou uma `Row` com fundo, não estão na árvore. Os espaços ao lado deles são desconhecidos.
- Uma lista horizontal que não está no início não diz nada sobre a esquerda e a direita dos itens.
- Um botão do Material reserva 48 dp de altura para o toque. Quando ele é menor, o espaço em volta fica maior que o do código: `LocalMinimumInteractiveComponentSize` muda isso.

## Espaços de uma tela iOS

O XCUITest dá uma árvore com o lugar real de cada elemento, em SwiftUI e em UIKit. Grave a árvore em um arquivo, em um teste de UI, e use o nome `.txt`. Um teste no simulador pode gravar em uma pasta do Mac:

```swift
func testTree() throws {
  let app = XCUIApplication()
  app.launch()
  try app.debugDescription.write(toFile: "/tmp/tree.txt", atomically: true, encoding: .utf8)
}
```

```console
$ underpeel review design.fig 321:11146 tree.txt --root footer
Platform=Mobile [321:11146]
  top → Title: 32 in the design, 24 on the screen (-8)
  left → Title: 32 in the design, 24 on the screen (-8), or a padding in the view
1 flexible spacing also differs, not listed while a fixed one differs
30 of 32 spacings checked; 2 unknown
```

- A árvore está em pontos, e não precisa de densidade.
- `--root` recebe o identificador de acessibilidade da view que é o nó. No SwiftUI, `.accessibilityElement(children: .contain).accessibilityIdentifier("footer")` cria um. Sem ele, o nó é a janela inteira, e os espaços do topo e do fim são desconhecidos.
- O SwiftUI deixa o padding de uma view sem fundo fora da caixa dela. A esquerda e a direita vêm então da view em volta que tem a largura do nó, e os espaços do topo e do fim são desconhecidos. Sem essa view, os espaços em todas as bordas são.
- Um botão do SwiftUI é um só elemento. O espaço entre a borda e o texto dele é desconhecido. A borda de um campo também não está na árvore.
- Uma imagem que o app esconde da acessibilidade não está na árvore.
- O iOS 26 desenha uma folha de meia altura um pouco menor, a cerca de 96%, com os espaços também menores. Um aviso mostra as duas larguras. Abra a folha até a altura total antes de salvar a árvore.
- O espaço do fim de uma lista é desconhecido, e uma lista dentro do nó que não está no início é recusada. Com a barra escondida, um deslocamento de poucos pontos não aparece.
- `or a padding in the view`, o início da tela, a largura e as regras para outros textos são como no Android.
- O arquivo tem os textos da tela. Não faça commit dele. O limite é de 5.000 elementos.

## Conferência de espaços (experimental)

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
