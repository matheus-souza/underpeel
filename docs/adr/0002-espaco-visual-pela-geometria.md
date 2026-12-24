# O espaço visual vem da geometria e o padding só explica

O underpeel calcula o espaço visual com as caixas finais dos nós pintados. Os valores declarados de padding explicam a soma, mas não a produzem.

Só o padding não basta. Um filho com largura fixa ou alinhamento cria espaço que nenhum campo declara. A saída mostra essa parte como `free`.

## Consequências

- Um nó pintado encerra a medida na própria caixa. O padding interno de um cartão com fundo não entra na conta do vizinho.
- A caixa de um texto inclui a altura de linha. A medida não usa o contorno das letras.
- Contêiner sem Auto Layout e distância entre linhas de um `WRAP` ainda não entram na medida.
