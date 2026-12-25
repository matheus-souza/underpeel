# O `review` mede os espaços na captura, camada por camada

O `compare-image` do motor não vê um deslocamento de 1 px, nem um gap de 24 para 25 px com o resto da tela deslocado. Ele também não diz quantos px faltam. O `review` passa a fazer essa conta, antes das regiões.

## Método

1. A imagem do design vem do `render` do motor, na densidade da captura e com `--bounds layout`. As posições vêm do `measure`.
2. Cada espaço tem dois lados. Um lado é limitado por uma ou mais camadas pintadas. O `review` recorta o desenho de cada uma na imagem do design, com 2 px de margem.
3. Uma camada com filhos, ou um retângulo, entra só com a faixa de 12 px do lado que importa. Assim um cartão que cresce por dentro não muda o espaço fora dele.
4. A busca usa correlação normalizada sobre a luminância, primeiro em uma imagem reduzida. A janela tem 64 px do nó ao redor de cada previsão.
5. As previsões são os deslocamentos das camadas vizinhas já achadas e o deslocamento zero. Assim um erro acumulado não perde as camadas de baixo.
6. A diferença de um espaço é o deslocamento do lado de destino menos o do lado de origem. Na borda da raiz, a origem é a borda da captura, com deslocamento zero.

Os módulos `src/locate.ts` (imagens e caixas entram, deslocamentos saem) e `src/spacing.ts` (deslocamentos entram, diferenças saem) são puros. `src/png.ts` passa a ler paleta, transparência e cinza de 1 a 8 bits, que o motor grava.

## Decisões

Um alarme falso custa mais que uma omissão, porque o agente muda código por causa da linha.

- Um encaixe precisa de nota 0,9, ou 0,8 em um texto. Outro renderizador desenha a letra até 1 px fora do lugar.
- Dois lugares com nota parecida tornam o encaixe ambíguo. Só vale o lugar previsto pelas vizinhas, quando os outros estão muito mais longe.
- Duas camadas separadas no design não ocupam o mesmo lugar na captura. A que se moveu mais sai.
- Uma linha aparece quando a diferença, arredondada a 0,5 px, passa de 1 px. Em 2,625x e 3x, um gap de 24 para 25 fica em 1 px, e de 24 para 26 aparece.
- Uma causa, uma linha. Um espaço flexível (`auto gap`, borda com `free`, borda de baixo e da direita da raiz) só aparece quando nenhum espaço fixo do mesmo eixo difere.
- Camadas à mesma distância de um lado precisam concordar. Sem isso, o espaço fica sem conferir.
- O `--ignore` tira os espaços que a camada, ou algo dentro dela, limita.
- O resumo diz quantos espaços foram conferidos. O aviso final muda conforme esse número.

### Estimativa de texto

Um texto que não encaixa, como em outra fonte, pode ser localizado pelo centro da tinta, só na vertical. A linha leva `estimate`.

- A tolerância da estimativa é 2 px. Com 1 px, as telas iguais em outra fonte davam 4 alarmes falsos, todos de 1,5 px.
- A estimativa alcança 4 px além da previsão. A tinta cortada pela janela, ou com altura 35% diferente, não vale.
- Um texto empilhado com outro da mesma altura, a até 64 px, não tem estimativa. Nele, a tinta da linha vizinha passa pela tinta da própria linha.

| Variante, em Roboto | Deslocamentos vistos, de 24 por densidade | Linhas erradas, nas 4 densidades |
|---|---|---|
| Sem estimativa | 6 a 9 | 0 |
| Estimativa fora de pilhas (adotada) | 10 a 13 | 0 |
| Estimativa em todo texto | 14 a 17 | 4 |

## Medidas

Quadros do arquivo público Simple Design System. A tela refeita é um HTML com as posições do design, no Chrome headless. Ela não reflui o texto: em outra fonte, toda linha é alarme falso.

### Telas iguais ao design

7 quadros, 179 espaços, em 1x, 2x, 2,625x e 3x. Espaços conferidos, em cada densidade:

| Captura | 1x | 2x | 2,625x | 3x | Alarmes falsos |
|---|---|---|---|---|---|
| Imagem do próprio design | 179 | 179 | 179 | 179 | 0 |
| Chrome, mesma fonte (Inter) | 155 | 160 | 153 | 152 | 0 |
| Chrome, Roboto | 43 | 54 | 44 | 45 | 0 |
| Chrome, Arimo | 50 | 60 | 52 | 52 | 0 |

### Telas com um bloco deslocado

4 quadros, deslocamentos de 4, 8 e 40 px, na vertical e na horizontal. Há 24 espaços que mudam em cada densidade. "Errada" é uma linha onde nada mudou, ou com valor errado em mais de 1,5 px.

| Captura | 1x | 2x | 2,625x | 3x | Linhas erradas |
|---|---|---|---|---|---|
| Chrome, Inter | 19 | 22 | 19 | 19 | 0 |
| Chrome, Roboto | 10 | 13 | 10 | 10 | 0 |

### Limiar de texto

Telas iguais, antes da estimativa. Alarmes falsos em outra fonte: 0 com 0,9, 0,85 e 0,8; 3 com 0,7. Espaços conferidos em Inter a 1x: 81 com 0,9, 126 com 0,85 e 147 com 0,8.

### Tempo e memória

CLI inteira, com o motor, em um computador com 7 GB de RAM.

| Captura | Espaços | Tempo | Pico de memória |
|---|---|---|---|
| 1080×2304 | 46 | 3,8 s | 420 MB |
| 1080×4318 | 58 | 3,8 s | 470 MB |
| 1080×8652 | 88 | 7,2 s | 550 MB |

O pico é o do motor, que o `review` já usava. As chamadas ao motor são em sequência.

## Limites

- Captura de aparelho real, imagem de fundo e tema escuro não foram medidos.
- O `review` confere só os espaços que o `measure` lista. Um item que sai do alinhamento no outro eixo, sem tocar uma borda, não vira linha.
- Uma mudança maior que 64 px em um só espaço deixa as camadas seguintes sem conferir.
- Um espaço flexível errado fica escondido enquanto houver espaço fixo errado no mesmo eixo. Corrija e rode de novo.
- Um texto com outro conteúdo, uma camada sem contraste de luminância e uma camada igual a várias próximas podem não ser achados.
- A estimativa é vertical e não vale em listas. Em outra fonte, a maior parte dos espaços de uma lista fica sem conferir.

## Alternativas

- **Baixar o limiar do `compare-image`**: ele continua sem dizer quantos px, e dá alarme falso.
- **Centro da tinta para toda camada**: um vizinho na janela muda o centro.
- **Uma biblioteca de imagem**: a correlação em JavaScript cabe no tempo, sem dependência nova.
