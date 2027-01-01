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
