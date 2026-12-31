# Telas e o que muda entre elas

[← underpeel](../../README_pt.md) &bull; [English](screens.md)

## Telas de uma section

O designer junta as telas e as variações de uma demanda em uma section. Passe o link dela ao `screens`, antes de ler qualquer tela:

```console
$ underpeel screens design.fig 227:17739
227:17739 "Examples -> Light": 4 screens, 0 parts, 0 other, 0 hidden, file date 2025-12-03
same structure (guess), base 321:9427 (top left):
  321:9427 text "🍪 We use cookies!" 768x480, no Auto Layout
  321:9718 text "🍪 We use cookies!" 375x812, other width, 2 of 2 parts equal, no Auto Layout
no group:
  227:18235 text "Would you like to upgrade?" 768x480, no Auto Layout
  315:30280 text "Title" 375x812, 1 annotation, no Auto Layout
components used:
  "Page Product Results" ×3 [Platform=Desktop]
  "Text" ×27
  ...
next: underpeel compare design.fig 321:9427 321:9718; underpeel props design.fig 321:9427; underpeel measure design.fig 321:9427 --all
```

Um pedido pode ter um link ou vários. Passe todos em um comando, para o arquivo ser lido uma vez:

```bash
underpeel screens design.fig "Success with photo=<screen link>" "Success without photo=<screen link>"
underpeel screens design.fig "Success=<section link>"
underpeel screens design.fig "Success=<screen link>" "Header variations=<section link>"
```

- Um nó é uma section, uma página, um quadro, um grupo, um componente ou um conjunto, como id ou link do Figma, também sem `https://`. `"Nome=<node>"` dá a ele o seu nome, que substitui o nome do arquivo.
- Um quadro ou grupo que só põe telas lado a lado é lido como uma section, com `<id> "nome" read as a section (guess)`. Ele não tem Auto Layout, há espaço entre as telas e, além delas, só textos e setas. Um quadro de até 1920 px de largura com fundo próprio nunca é dividido. Ele continua uma tela, com `holds 2 possible screens: <ids>`.
- Uma linha por tela: id, nome, tamanho, `ready for dev` e a quantidade de anotações. O `props` mostra as anotações inteiras. Uma tela sem nome mostra o primeiro texto visível. Quando outras telas têm esse texto, ela mostra o primeiro texto dela que as outras não têm. `Frame 123` e `iPhone 14 - 1` contam como sem nome.
- `variants of one set` é o que o arquivo diz das variantes de um conjunto. `same structure` e `same name base` são hipóteses, e a linha diz a evidência: `4 of 5 parts equal, not equal: "Dialog"`, também com `extra:` e `missing:`. Ela tem dois nomes e a quantidade dos outros. Uma parte é um componente com tudo o que há dentro, um texto ou uma imagem.
- `same structure` exige 65% das partes. Também junta uma tela com todas as partes da outra, quando elas são metade da tela maior e duas não são de cabeçalho ou rodapé. O mesmo componente com outro conteúdo conta só a fração de textos e imagens iguais. Outro componente ou outra variante, também dentro dele, o torna diferente e não soma semelhança. Cores, tamanhos e espaços não são comparados. `same name base` exige nomes iguais até a última `/` e 50%, porque um nome com `/` pode ser uma pasta. Um cabeçalho ou rodapé que a maioria das telas tem pesa um décimo.
- Uma cópia sem nome fica junto da original.
- A hipótese perde um estado que muda a maior parte da tela, como uma lista vazia ou um carregamento. Duas telas com uma parte em comum além do cabeçalho e do rodapé não agrupam quando outra parte difere. Ela pode juntar telas do mesmo modelo que diferem em pouco.
- `other width` marca uma tela com largura diferente da base. Não é um estado.
- A base é o primeiro nó que você passou, mesmo quando você passa a section dele também, ou o que está no canto superior esquerdo.
- Avisos: `no Auto Layout`, `is a group`, `pasted image: nothing to measure`, `same as <id>`, `holds N possible screens` e `hidden layer`, para um nó oculto que você passa.
- `parts:` tem cada quadro, componente, instância ou grupo com menos de 320 px de largura e um texto ou componente dentro, e as variantes estreitas de um conjunto. Tem as mesmas colunas e os mesmos grupos das telas. Uma section com as variações de um cabeçalho dá partes. Um nó que você passa sozinho é uma tela, mesmo estreito. A exceção é um quadro ou grupo lido como section.
- `other` tem notas, setas, adesivos e camadas soltas, com o texto. Camadas ocultas entram só na contagem.
- O fim lista cada componente uma vez, com a quantidade e as variantes. O `--json` tem os mesmos dados.

## O que muda entre telas

Escreva uma tela e depois só o que cada variação muda. O `compare` recebe uma base e uma ou mais telas ou partes, cada uma como id ou link do Figma, com um `"Name=<node>"` opcional. A base é uma tela: com uma section como base, o erro traz o comando certo. Uma section, uma página ou um conjunto de componentes como outro nó dá cada uma das suas camadas.

```console
$ underpeel compare design.fig 321:9427 321:9718
base 321:9427 768x480: 1 compared; base → screen, + enters, - leaves
other width: 321:9718 is 375, the base 768; a size that only follows the width is left out
321:9718 375x812: 3 differences
  ~ the screen [321:9718]: h 480 → 812
  ~ "Dialog" [321:9720]: h 480 → 812
  ~ "Dialog" > "Dialog Body" > "Button Group" [I321:9720;192:31517;315:31895]: Align: End → Stack; layout row → column; justify end → center; align center → none
```

A linha de uma variação vai da base para a variação. `~` muda, `+` entra e `-` sai. Um valor igual não aparece.

`no difference` só sai para duas telas iguais em tudo o que o motor dá e uma pessoa vê. Ids, nomes de camada e o lugar da tela não contam. Uma camada que difere no que nenhuma linha diz é listada depois das linhas, como `differs in what compare does not read:`, com até 3 ids e a quantidade dos outros.

- Uma camada que entra vem com o que o `props` diz dela e com os espaços ao lado. Uma camada que desce porque outra entrou não é mudança. Uma camada que troca de ordem diz `moved:`, e duas camadas sobrepostas em outra ordem dizem `layer order:`. O mesmo nó passado duas vezes sai uma vez.
- Uma camada que fica diz o que difere: texto, componente, propriedade ou variante, cor, tipo de forma, tipografia, tamanho, raio, borda, sombra, layout, imagem e anotação. Uma diferença dentro de um componente tem o caminho até ela.
- Outra variante, ou outro componente, resume o que há dentro: só os textos que mudam vêm junto. `inside not compared: props` diz que uma cor, uma imagem ou um raio de dentro também difere.
- Linhas iguais vêm uma vez, com o id de cada camada.
- Um espaço é o valor entre as caixas, como o `apply` do `measure`, sem perfil. Mudanças iguais de um contêiner vêm uma vez, com `and 3 more`. Um gap que um tamanho ou um alinhamento define nos dois lados não é comparado. Duas camadas que viram vizinhas porque outra saiu do meio só são notícia quando o contêiner não tinha aquele espaço.
- Um padding que nenhuma linha de espaço diz sai como `padding left: 16 → 40`, e um gap assim como `item spacing: -40 → -32`.
- Um tamanho que nada dentro nem em volta da camada explica sai como `w 100 → 120`. Uma camada que abraça o conteúdo o segue, e uma que preenche segue o contêiner. Numa tela de outra largura, a altura de um texto que quebra fica de fora.
- Sem Auto Layout, numa camada colocada por posição e numa camada embrulhada em outra caixa, `top` e `left` dizem o deslocamento que nenhum espaço explica.
- Um quadro ou grupo que não mostra nada, não tem nome próprio e segura uma só camada não é comparado como camada: a de dentro toma o lugar dele. Uma mudança no tamanho da caixa fica na linha dessa camada: `box h 50 → 90`.
- Com outra largura, o topo diz isso uma vez. Uma largura que só acompanha a tela fica de fora.
- As camadas casam primeiro por conteúdo igual, depois pela ordem, com tipo, posição, área e forma. O casamento é uma dedução do underpeel. Nomes não são necessários.

Um nó com menos de 480 px de altura ou menos de 320 px de largura, com metade da área da base ou menos, é uma parte dela. Também é parte um nó com o componente de uma camada da base. O `compare` diz qual camada da base a parte substitui e os espaços ao redor dessa camada. Parte da saída:

```console
$ underpeel compare design.fig 175:6523 2287:22651
base 175:6523 "Platform=Desktop" 1200x2120: 3 compared; base → screen, + enters, - leaves
7717:3642 "Platform=Desktop, State=Default" 1200x99: a part, same component
  replaces "Header" [175:6347], spaces around it: above 0, right 0, left 0, below 0
  no difference
```

`same component` é o que o arquivo diz. Sem componente, `same name`, `same structure` ou os dois são hipóteses, marcadas com `(guess)`. Com mais de uma candidata, o `compare` lista todas e não escolhe. Sem candidata, ele diz. A posição de uma parte não é usada.

O `compare` não compara camadas ocultas, a forma de um desenho que não é componente, ligações de protótipo nem nomes de camada. O que o motor não lê fica em uma linha `not compared`.
