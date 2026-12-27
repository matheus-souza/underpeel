# Visual spacing comes from geometry, and padding only explains it

O underpeel calcula o espaço visual com as caixas finais dos nós pintados. Os valores declarados de padding e gap explicam a soma, mas não a produzem.

Só o valor declarado não basta. Um filho com largura fixa ou alinhamento cria espaço que nenhum campo declara. A saída mostra essa parte como `free`, no recuo interno e na borda do contêiner.

Cada gap entre irmãos diz de onde vem (`gapSource`):

- `declared`: a distância entre as caixas bate com o `itemSpacing`, com tolerância de 0,5 px. Entre linhas de um `WRAP`, com o `counterAxisSpacing` ou, sem ele, com o `itemSpacing`.
- `auto`: há Auto Layout, mas o tamanho ou o alinhamento define a distância. `SPACE_BETWEEN` é sempre `auto`.
- `derived`: não há Auto Layout. O design não declara o gap.

`isDeclared` é verdadeira quando padding e gap declarados formam todo o espaço visual, sem valor negativo. Só esse espaço é uma decisão de espaçamento.

## Consequências

- Um nó pintado encerra a medida na própria caixa. O padding interno de um cartão com fundo não entra na conta do vizinho.
- A caixa de um texto inclui a altura de linha. A medida não usa o contorno das letras.
- Uma linha de `WRAP` vale como uma caixa. O deslocamento de um filho dentro dela é `free`.
- Sem Auto Layout, um par são dois irmãos que se sobrepõem em um eixo, sem um terceiro entre eles. Um irmão que cobre os dois é fundo e não conta.
- O padding aparece como o design o declara. Conteúdo que passa da caixa gera `free` negativo, e o espaço deixa de ser `declared`.
- O motor entrega as caixas finais sem a rotação. Dois irmãos que se sobrepõem no eixo do contêiner, mas não no outro, ficam fora da medida.
- A medida ignora as distâncias dentro de um desenho, feito só de formas e grupos. Também ignora seção, página, conjunto de componentes e operação booleana.
- Um contêiner sem Auto Layout com mais de 8 linhas `derived` diferentes mostra um resumo dos valores. `--all` e `--json` mostram todos os pares.
- O motor não entrega o `counterAxisSpacing`. Uma distância entre linhas diferente do `itemSpacing` aparece como `auto`.
- A medida ignora o `GRID`.
