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
