# O valor para o código não inclui o espaço livre

O código reproduz o tamanho e o alinhamento que o design tem. Eles geram o espaço livre (`free`) de novo. Se o valor escrito inclui o `free`, a tela soma esse espaço duas vezes.

`apply` é o valor que se escreve no código:

1. A base é o espaço visual menos todas as partes `free`, dos filhos e da borda. É a soma de padding e gap. A regra vale também para `free` negativo.
2. Um desconto de perfil ocupa primeiro o `free` positivo do próprio lado. Da base sai só `max(0, desconto − max(0, free))`.
3. Com `--platform`, `apply` aparece em toda linha. Sem `--platform`, aparece só quando difere do espaço visual.

O espaço visual e as partes não mudam. O `audit` e a validação continuam com o espaço visual.

Na borda, o `free` do contêiner sai da base, mas não absorve o desconto. O recuo que o componente tem no código fica dentro da caixa do filho. O espaço livre do contêiner fica fora dessa caixa.

## Alternativas

- **A skill manda o agente subtrair o `free`**: cada leitor refaz a conta, e o perfil pode tirar o mesmo espaço duas vezes.
- **Tirar o desconto inteiro depois do `free`**: uma caixa de ícone maior que o desenho perde o espaço duas vezes. Em `12 = 8 gap + 4 free in Icon`, com `right: 4`, o resultado é 4 em vez de 8.

## Consequências

- O `auto gap` e o `derived gap` continuam em `apply`: são gap, não `free`.
- Um desconto que o `free` absorve não gera conflito. Há conflito só quando o desconto leva o resultado abaixo de zero.
- A cadeia pode ter o `free` fora do componente que tem perfil. A regra não separa esse caso e trata todo o `free` do lado como absorção.
