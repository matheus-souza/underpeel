# O `review` mede os espaços na captura, camada por camada

## Situação

A conferência dos espaços é experimental e vem desligada. `review --spacing` liga a conferência, e o MCP tem o booleano `spacing`. Sem a opção, a saída e o tempo são os da comparação de pixels.

Uma linha merece ser olhada. A ausência de linha não prova nada: a conferência vê menos da metade das mudanças em quadros novos.

## Contexto

O `compare-image` do motor não vê um deslocamento de 1 px, nem um gap de 24 para 25 px com o resto da tela deslocado. Ele também não diz quantos px faltam. Com `--spacing`, o `review` faz essa conta, antes das regiões.

## Método

1. A imagem do design vem do `render` do motor, na densidade da captura e com `--bounds layout`. As posições vêm do `measure`.
2. Cada espaço tem dois lados. Um lado é limitado por uma ou mais camadas pintadas. O `review` recorta o desenho de cada uma na imagem do design, com 2 px de margem.
3. Uma camada com filhos, um frame ou um retângulo entra só com a faixa de 12 px do lado que importa. Assim um cartão que cresce por dentro não muda o espaço fora dele.
4. A busca usa correlação normalizada sobre a luminância, primeiro em uma imagem reduzida. A janela tem 64 px do nó ao redor de cada previsão.
5. As previsões são os deslocamentos das camadas vizinhas já achadas e o deslocamento zero. Assim um erro acumulado não perde as camadas de baixo.
6. A diferença de um espaço é o deslocamento do lado de destino menos o do lado de origem. Na borda da raiz, a origem é a borda da captura, com deslocamento zero.

Os módulos `src/locate.ts` (imagens e caixas entram, deslocamentos saem) e `src/spacing.ts` (deslocamentos entram, diferenças saem) são puros. `src/png.ts` passa a ler paleta, transparência e cinza de 1 a 8 bits, que o motor grava.

## Decisões

Um alarme falso custa mais que uma omissão, porque o agente muda código por causa da linha. Na dúvida, o espaço fica sem conferir.

### Aceitar um encaixe

- Um encaixe precisa de nota 0,9, ou 0,8 em um texto. Outro renderizador desenha a letra até 1 px fora do lugar.
- Um desenho que também encaixa deslocado no próprio design, naquele eixo, não serve de âncora. Em empate, vale o lugar previsto.
- Um lugar a mais de 16 px do nó do lugar no design precisa de confirmação, a menos que repita o deslocamento de uma vizinha. Perto dele não basta. Só confirma o lado oposto da mesma caixa ou uma camada vizinha com outro desenho. Desenhos iguais erram juntos.
- A faixa de um lado precisa de uma borda visível. Um lado na borda da imagem não tem.
- Uma camada coberta por outra opaca, na parte dentro do nó, não é procurada.
- Na horizontal, um texto só tem o lado em que está alinhado. A largura de um texto muda com o renderizador.
- Dois lugares com nota parecida tornam o encaixe ambíguo. Só vale o lugar previsto, quando os outros estão muito mais longe.
- Duas camadas separadas no design não ocupam o mesmo lugar na captura. Sai a de menor nota ou, com notas parecidas, a que se moveu mais.
- Todas as camadas à mesma distância de um lado precisam ser achadas e concordar.

### Montar a saída

- Uma linha aparece quando a diferença, arredondada a 0,5 px, passa de 1 px.
- Uma causa, uma linha. Um espaço flexível só aparece quando nenhum espaço fixo do mesmo eixo difere. A saída conta os escondidos.
- Um texto com nota abaixo de 0,9, ou localizado pelo centro da tinta, leva `estimate` e tolera 2 px.
- O centro da tinta vale só quando a altura da tinta difere no máximo 4 px do nó, e fora de pilhas de textos iguais.
- Quando quase tudo desceu, inclusive a primeira camada, e a captura é mais alta que o nó, um aviso condicional vem primeiro. As linhas continuam.
- `all within 1 px` só aparece quando todos os espaços foram conferidos. Senão, a saída conta os `unknown`.
- O `--ignore` tira os espaços que a camada, ou algo dentro dela, limita.

### Densidade

Acima de 8 milhões de pixels no design, a captura é reduzida por um número inteiro, até 1x ou pouco mais.

## Medidas

### Como a bancada funciona

Os quadros vêm dos arquivos públicos Simple Design System e Auto Layout Playground. A tela construída é um HTML com flexbox, gerado da árvore do nó, no Chrome headless. O texto reflui. A verdade é a diferença de posição no DOM, entre a tela mudada e a tela igual.

- **Imagem idêntica**: a imagem do design faz o papel da captura, em 1x, 2x, 2,625x e 3x.
- **Reflow**: a tela do Chrome, sem mudança, contra o design, em Inter (1x, 2x e 3x) e Roboto (2x).
- **Mudanças**: um padding ou gap muda 2, 4 ou 8 px. O design é o do motor, ou a tela do Chrome sem a mudança.

Uma linha é falsa quando nada mudou ali, ou quando o valor erra mais de 1,5 px.

### 35 quadros usados no desenvolvimento

| Caso | Conferidos | Linhas falsas |
|---|---|---|
| Imagem idêntica, 4 densidades | 61% | 0 |
| Inter, 1x, 2x e 3x | 39%, 44% e 41% | 0, 3 e 2 |
| Roboto, 2x | 30% | 5 (3 com `estimate`) |

Mudanças: 133 detectadas de 240 (55%), e 2 linhas falsas. As duas são de um quadro em que o Chrome e o design diferem em 46 px.

### 18 quadros sorteados, sem ajuste

| Caso | Conferidos | Linhas falsas |
|---|---|---|
| Imagem idêntica, 4 densidades | 40% | 0 |
| Inter, 1x, 2x e 3x | 32%, 34% e 33% | 0, 0 e 1 |
| Roboto, 2x | 21% | 0 |

Mudanças: 55 detectadas de 102 (54%), e nenhuma linha falsa.

### O preço das omissões

A primeira versão aceitava mais encaixes. Nos 35 quadros, ela conferia 85% na imagem idêntica e detectava 68% das mudanças. Ela dava 46 linhas falsas nas mudanças e 26 linhas falsas sem `estimate` em Roboto.

### 15 quadros sorteados pelo revisor

Medida de uma versão anterior à regra atual de confirmação.

| Caso | Resultado |
|---|---|
| Imagem idêntica | 0 linhas falsas |
| Inter, 1x, 2x e 3x | 2, 2 e 3 linhas falsas |
| Roboto, 2x | 2 linhas falsas |
| Mudanças | 35 vistas de 84 (42%), sem linha falsa nova |

### Tempo e memória

CLI inteira, com o motor, em um computador com 7 GB de RAM. O tempo varia com a carga do computador.

| Captura | Espaços | Tempo | Pico de memória |
|---|---|---|---|
| Sem `--spacing`, 3600×6735 | 0 | 1,8 s | 450 MB |
| 3600×6735 em 3x, imagem idêntica | 170 | 9 a 14 s | 450 MB |
| 3600×6735 em 3x, tela do Chrome | 170 | 12 a 17 s | 800 MB |
| 1735×5674 em 1x | 296 | 19 a 33 s | 590 MB |

Sem o limite de densidade, o primeiro caso levava 17 s e 1,2 GB. A busca em JavaScript é a maior parte do tempo. O limite não muda uma captura em 1x.

Perda do limite:

- Nos 10 quadros acima de 8 milhões de pixels em 3x, a imagem idêntica confere 630 espaços em vez de 632. Com mudanças, detecta 12 de 34 em vez de 15.
- O revisor mediu um quadro de 542 espaços, em Inter 3x: os conferidos caem de 220 para 160.

## Limites

- Captura de aparelho real, imagem de fundo e tema escuro não foram medidos.
- Colunas de texto que se movem na horizontal ficam sem conferir. O rodapé do Simple Design System, com as colunas 40 px à direita, é o caso nos testes.
- O `review` confere menos da metade dos espaços em uma tela com reflow. `no differences found` não é prova.
- Outro renderizador pode deslocar a tinta 1,5 px, o que passa da tolerância.
- Um container tão fino quanto a faixa não mostra qual lado cresceu.
- A faixa de um container também vê o conteúdo que entra nela. Então a diferença pode aparecer no lado oposto.
- O `review` confere só os espaços que o `measure` lista.
- Uma mudança maior que 64 px em um só espaço deixa as camadas seguintes sem conferir.
- Uma imagem que cresce com o frame pode encaixar no lugar antigo. Então a linha mostra só parte da mudança.

## Alternativas

- **Baixar o limiar do `compare-image`**: ele continua sem dizer quantos px, e dá alarme falso.
- **Centro da tinta para toda camada**: um vizinho na janela muda o centro.
- **Uma biblioteca de imagem**: a correlação em JavaScript cabe no tempo, sem dependência nova.
