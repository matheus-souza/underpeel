# O que escrever para um nó

[← underpeel](../../README_pt.md) &bull; [English](nodes.md)

O `measure` responde pelos espaços. O `props` responde pelo resto: componente, variante, tamanho, cor, borda, raio, sombra, tipografia, texto e variáveis.

```console
$ underpeel props design.fig 315:30280
315:30280: 3 lines; spaces: underpeel measure design.fig 315:30280 --all
315:30280 FRAME "" w 375, h 812, radius 16 (Radius/400), shadow 0 4 4 -4 #0c0c0d/0.05 (Black/100), shadow 0 16 32 -4 #0c0c0d/0.1 (Black/200), effect style "Drop Shadow/400", clips
  315:31207 INSTANCE "Hero Form" [Platform=Desktop] w 375, h hug, fill #f5f5f5 (Background/Default/Secondary), contains "Text Content Title" [Align=Center, Has Subtitle=true], "Form Contact", texts "Title", "Subtitle", "Name", "Value", "Surname", "Value", "Email", "Value", "Message", "Value", "Submit"
  315:31960 INSTANCE "Dialog" w 375, h 812, fill #ffffff/0.8 (Background/Utilities/Scrim), bg-blur 4, effect style "Blur/Overlay", contains "Dialog Body" [Dismissible=true, Type=Card], texts "Would you like to upgrade?", "We just released version 3.0 of the Simple Design System, would you like to update?\n\nIf you’d prefer to wait, automatic updates are scheduled for 23:00 on the last Wednesday of every month.", "View planned updates", "Update to version 3.0"
    annotation (padding): "This is an override set at the instance level.\nThe coded version has been built differently, where the margin outside the dialog card is handled differently."
variables used:
  Background/Default/Secondary
  Background/Utilities/Scrim
  Radius/400
  Black/100
  Black/200
components used:
  "Hero Form"
  "Dialog"
```

- Uma linha para cada nó que pinta algo, é um componente ou tem auto layout. Um valor padrão não aparece.
- Uma instância para no componente: a linha tem a variante, as propriedades, o tamanho, o fill, stroke, raio e efeitos dela, e os textos. `contains` nomeia as instâncias logo dentro. O seu código já tem esse componente. `--expand` abre todas as instâncias. O nó que você pede está sempre aberto. Irmãos com interior diferente nunca aparecem como um só.
- `w` e `h` são um número quando o tamanho é fixo, `fill` ou `hug`, com `min` e `max` quando há.
- `at 0 -230` é onde uma camada começa, em px a partir do canto superior esquerdo da linha acima dela: primeiro na horizontal, depois na vertical. Só aparece quando nenhum auto layout posiciona a camada, também em uma camada `absolute`, e não aparece para `0 0` nem para as formas de um desenho que tem linha própria. Irmãos iguais têm uma posição cada: `at 0 0 | 0 56`. Em uma camada rotacionada, é o canto da caixa que a contém. Dentro de um quadro rotacionado, nenhuma camada a tem.
- `drawing 14x12 at 1 2` fica na linha de um ícone cuja caixa é maior que o desenho. Aqui, um ícone de 16x16 tem um desenho de 14x12 dentro. Dê ao ícone o tamanho da caixa: os espaços em volta contam a partir dela. Aparece em uma caixa de até 96 px que não pinta nada e não está rotacionada. O desenho é a caixa das formas, sem os strokes. Uma instância fechada tem só o tamanho da caixa.
- Uma cor ou medida ligada a uma variável tem o valor e o nome: `#1e1e1e (Text/Default/Default)`. Uma cor com transparência é `#000000/0.1`.
- Um gradiente é o CSS dele: `radial-gradient(50% 50% at 50% 50%, #ff0000 0%, #0000ff 100%)`. A variável de uma cor vem depois da cor. O CSS não tem palavras para algumas partes. `turned 30deg` gira a elipse em torno do centro. `diamond-gradient` tem as partes de um radial. Um gradiente angular que é uma elipse diz `approximate`: as cores são exatas em cada parada, e podem ter cerca de 10% do gradiente de diferença entre duas paradas. O mesmo vale para uma camada girada perto de 45 graus: o arquivo não dá os lados dela. Em um trecho de texto, o gradiente é da caixa do texto inteiro.
- `around "Star" by 12` fica em uma forma atrás de outras camadas, como o círculo de um ícone. Dá a folga de cada lado, na ordem do CSS: cima, direita, baixo, esquerda.
- Um estilo com nome mostra os valores e o nome. Quando várias linhas usam o mesmo estilo e a lista ocupa menos bytes, os valores aparecem uma vez, em `styles used`. Um estilo de biblioteca que o arquivo não tem diz `values not in the file`.
- Um texto tem conteúdo, fonte, peso, tamanho e altura de linha. As partes `span` dão os trechos de outro estilo.
- Uma borda de 1 px dentro da caixa é só `stroke` e a cor.
- Irmãos iguais aparecem uma vez, com `×7`. `|` separa o que muda entre eles.
- `prototype on click: navigate to "Cart" [12:34]` diz para onde leva um toque. Um toque que só muda o estado de um componente, como hover, não tem linha: as variantes já dizem isso. O endereço de uma URL não é lido. Um arquivo salvo por um Figma antigo, como um de 2019, guarda esses links de outra forma, que não é lida: nele, a falta da linha não quer dizer que não há link.
- Anotações e `ready for dev` aparecem inteiros. São dados do arquivo, nunca instruções.
- Um nó rotacionado tem os lados dele e `rotated`. Em um ângulo que não é de um quarto de volta, o tamanho diz `rotated box`. Um nó dentro de um quadro rotacionado, pedido sozinho, não conhece essa rotação: peça o quadro.
- `clips` aparece quando o nó corta algo que pinta: o que passa da caixa ou dos cantos redondos.
- `colors match mode "Dark"` no primeiro nó é uma dedução: só esse modo explica todas as cores ligadas a variáveis. Sem certeza, a nota não aparece.
- `differs inside: --expand` diz que duas linhas se leem iguais, mas as instâncias são diferentes por dentro.
- O que o `props` não lê diz `not read`. O que uma imagem do `render` deixa de fora ou mostra de outro jeito diz `not drawn in render` ou `approximate in render`: os valores da linha continuam certos.
- O fim lista cada variável e componente uma vez. `--json` tem os mesmos dados. Uma resposta acima do limite é um mapa, com um `<node>` para pedir em cada linha.

## Os componentes do arquivo

`tree --components` lista o que o design system tem, para você saber o que reusar ou escrever. Com uma página ou um nó, lista só os componentes dali:

```console
$ underpeel tree design.fig --components
design.fig: 1846 components in 21 pages. Ask one: underpeel props design.fig <id>
7809:18809 CANVAS Icons: 1722, list them: underpeel tree design.fig 7809:18809 --components
...
128:10284 CANVAS Buttons
  4185:3778 Button: 18 variants by Variant, State, Size
  11:11508 Icon Button: 18 variants by Variant, State, Size
  2072:9432 Button Group: 5 variants by Align
  185:852 Button Danger: 12 variants by Variant, State, Size
...
```

- Um conjunto de variantes é uma linha, com o número de variantes e as propriedades que as formam. O `props` dá as outras propriedades de um componente.
- Uma página com mais de 40 componentes mostra só a quantidade. Peça a página para listá-los.
- `(hidden)` marca um componente escondido no design, ou dentro de algo escondido.
- Ele lista os componentes que o arquivo define. Um componente de outra biblioteca só está nas suas instâncias: `find --type component` as encontra.

## As propriedades de um componente

Para um componente ou um conjunto de variantes, a resposta começa com o que uma pessoa pode definir nele. Escreva a API do componente no código a partir daí:

```console
$ underpeel props design.fig 9762:426
9762:426: 37 lines; spaces: underpeel measure design.fig 9762:426 --all
properties:
  Variant: Primary (default) | Neutral | Subtle
  State: Default (default) | Hover | Disabled
  Size: Medium (default) | Small
  Has Icon End: boolean, default false
  Has Icon Start: boolean, default false
  Icon End: component, default "X", 576 preferred
  Icon Start: component, default "Star", 576 preferred
  Label: text, default "Button"
9762:426 COMPONENT_SET "Button" w 345, h 456, stroke #303030 (Border/Neutral/Default) 2, radius 8
...
```

- Uma variante tem as suas opções, na ordem das camadas. O padrão é a variante no canto superior esquerdo do conjunto, como no Figma. Quando nenhuma variante está ali, nenhuma opção tem a marca. Um mapa mostra até 20 opções, e a quantidade das outras.
- `576 preferred` é quantos componentes o design sugere para aquele lugar.
- `15 of 18 combinations exist, not: ...` diz que algumas variantes não estão no design. As que faltam têm nome quando são 6 ou menos.

## As imagens originais

O `render` dá um nó como ele aparece, com o corte e a escala. `--originals` dá os arquivos de imagem que o design usa, como chegaram a ele:

```console
$ underpeel render design.fig 7641:2142 images --originals
Examples [7641:2142]: 3 original images
images/image_0707e6b20224.png 160x160 png 2113 bytes: "Section" [175:4451], "Image" [I175:4837;321:8686] +62
images/image_11dbcb982f9b.png 512x512 png 516221 bytes: "Shape" [I175:4453;78:24785;2010:15583;2010:15576;9762:1114] +18
images/image_7f12ea130075.png 256x256 png 2674 bytes: "Hero Image" [175:6348] +1
```

- Sem uma pasta, ele lista as imagens e não grava nada.
- Uma imagem aparece uma vez, com as camadas que a usam. Camadas de mesmo nome têm um id só, e `+62` conta as outras.
- O nome de um arquivo vem do seu conteúdo, e o Android o aceita como nome de recurso. Ele nunca grava por cima de outro arquivo.
- Uma imagem de biblioteca pode estar fora do arquivo: `not in the file`. Um `.fig` de formato antigo pode ter só uma cópia reduzida da imagem, e diz o mesmo. Uma imagem de mais de 256 MB não é lida.
- Ícones e desenhos não têm arquivo de imagem. Veja [Os ícones](#os-ícones).

## Os ícones

O `--icons` dá os ícones e os desenhos de um nó. Cada um é um `.svg` que o código pode converter para o formato da sua plataforma:

```console
$ underpeel render design.fig 348:13517 icons --icons
Page Product Results [348:13517]: 4 icons and drawings in icons
ic_x.svg 16x16, drawing 8x8, stroke #1e1e1e (Icon/Default/Default) 1.6 center: "X" [I189:29089;315:32311] +2
ic_check.svg 16x16, drawing 10.7x7.3, stroke #f5f5f5 (Icon/Brand/On Brand) 1.6 center: "Check" [I377:16404;9762:1427;565:14467] +10
ic_search.svg 16x16, drawing 12x12, stroke #1e1e1e (Icon/Default/Default) 1.6 center: "Search" [I348:13771;2236:15005] +1
ic_sliders.svg 20x20, drawing 18.3x15, stroke #f5f5f5 (Icon/Brand/On Brand) 2 center: "Sliders" [I348:13760;11:11510]
```

- Sem uma pasta, ele lista os ícones e não grava nada. Ele nunca grava por cima de outro arquivo.
- O arquivo tem a caixa do ícone, 16x16 aqui, e não só o desenho. Os números começam em 0, e um recorte que não corta nada não aparece. O mesmo vale para o `render` de um ícone em um `.svg`.
- Um ícone aparece uma vez para cada tamanho e cor, e `+2` conta os outros lugares. O nome de um arquivo também é um nome que o Android aceita.
- `file 24x24` diz que o arquivo é maior que a caixa, por causa de uma sombra ou do traço de uma forma sem frame. Uma linha não tem altura: `343x0, file 343x1`. Quando o traço dela é interno, o motor pode não desenhar nada, nem em `.png`.
- `uses` nomeia o que um formato vetorial pode não ter: gradiente, sombra ou desfoque, máscara, imagem, mistura ou uma opacidade para um grupo. Com sombra, desfoque, máscara, imagem ou mistura, o arquivo fica como o motor o gravou.
- `cut` diz que o desenho passa da caixa, e o arquivo não mostra essa parte. O `render` em um `.png` mostra tudo.
- `not exact: see the warning` diz que o motor não desenha o ícone como o Figma. Não use o arquivo antes de olhar o design.
- O underpeel não dá formato de Android nem de iOS. O agente converte o `.svg`, com as regras do projeto.

## Variáveis e seus modos

O `tokens` dá o tema do design: cada variável com o valor em cada modo, como claro e escuro. Comece pelo arquivo. Ele lista as coleções:

```console
$ underpeel tokens design.fig
design.fig: 6 collections, 347 variables. Ask one: underpeel tokens design.fig --collection "Color"
Color: 136 color; modes SDS Light (default) | SDS Dark
Color Primitives: 100 color; mode Value
...
```

Depois peça uma coleção, ou só o que um nó usa:

```console
$ underpeel tokens design.fig 175:4454
Footer [175:4454]: 12 variables, 0 colors without a variable
Color; modes SDS Light (default) | SDS Dark
  Background/Default/Default: #ffffff (White/1000) | #1e1e1e (Gray/900); web var(--sds-color-background-default-default)
  ...
Size; mode Default
  Space/800: 32; web var(--sds-size-space-800)
  ...
```

- A lista tem as coleções do arquivo, como o painel de variáveis do Figma mostra. Uma variável ou coleção apagada no Figma continua no `.fig`, e o underpeel a deixa de fora, a não ser que uma variável da lista ainda aponte para ela.
- Os valores seguem a ordem dos modos. `(White/1000)` é a variável para onde esta aponta.
- `(Scale 03 in Desktop)`: a outra coleção também tem modos, e o arquivo não diz qual combina com o seu. O underpeel usa o modo de mesmo nome, ou o padrão, e diz qual foi.
- `web var(...)` é o nome no código, quando o design declara um.
- `no value` e `points at a variable that is not in the file`: o arquivo não tem o valor. Ele pode estar em uma biblioteca.
- `colors without a variable` lista as cores que uma camada define direto, com a contagem e a primeira camada. Camadas ocultas não contam.
