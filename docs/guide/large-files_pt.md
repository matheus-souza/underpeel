# Arquivos grandes

[← underpeel](../../README_pt.md) &bull; [English](large-files.md)

Nenhuma resposta passa de 16.000 bytes, para nenhum agente cortar: o texto, o `--json` e o MCP. Desça pela árvore e peça uma parte por vez. O `tree` sem nó lista as páginas, e com um nó lista os filhos:

```console
$ underpeel tree design.fig 348:13000
Sections [348:13000]: CANVAS, 1594 nodes inside, 226 hidden left out
78:25153 SECTION Card Grid Sections 1835x8922, 665 inside
373:12938 SECTION Page Sections 1835x4962, 402 inside
373:12778 SECTION Panel Sections 1835x3213, 54 inside
78:25151 SECTION Hero Sections 1835x3884, 119 inside
348:12987 INSTANCE _Component Note 320x165, 5 inside
348:13002 SECTION Footer 1895x1159, 136 inside
4317:13641 SECTION AI 1835x1821, 108 inside
348:13003 SECTION Header 1860x1780, 97 inside
```

Um `measure` que não cabe vira um mapa, com uma linha por parte e o tamanho da resposta dela:

```console
$ underpeel measure design.fig 348:13000 --all
Sections [348:13000]: 228 of 1473 spacings include space from inside a child
incomplete: the detail is 38781 bytes, over 16000. Measure one line at a time: add the flags after its id to the same command.
[78:25153] --part  Card Grid Sections: 536 spacings, 7517 bytes
[373:12938] --part  Page Sections: 428 spacings, 9026 bytes
[373:12778] --part  Panel Sections: 50 spacings, 2016 bytes
[78:25151] --part  Hero Sections: 180 spacings, 5062 bytes
[348:12987] --part  _Component Note: 6 spacings, 385 bytes
[348:13002] --part  Footer: 64 spacings, 1460 bytes
[4317:13641] --part  AI: 113 spacings, 9883 bytes
[348:13003] --part  Header: 96 spacings, 5310 bytes
```

Para obter uma linha, ponha no mesmo comando o que vem depois do id:

```bash
underpeel measure design.fig 373:12778 --all --part
```

- `--part` mede um nó como parte de outro maior: sem pintura, ele não tem bordas próprias, como no todo, exceto onde uma camada de posição absoluta esconde um padding. `--own` mantém só os espaços do próprio nó. A soma das partes é o todo.
- Uma parte que ainda é grande devolve o mapa dela.
- As outras respostas longas, como `find`, `audit`, `review` e `tree`, vêm em linhas inteiras. A última linha diz o que acrescentar: `--from N`. Uma linha acima de 4.000 bytes sai cortada: mostra o início e o tamanho.
- Com `--json`, a resposta continua JSON válido, com um campo `incomplete`.
- `--out <file>` grava tudo em um arquivo novo. Ele nunca escreve sobre um arquivo que existe. O `render` grava a imagem no caminho dele, por isso não tem `--from` nem `--out`.

## O recorte

Na maioria das leituras, o underpeel não entrega o arquivo inteiro ao motor. Ele entrega um **recorte**: um `.fig` temporário com os nós que o comando pede, o que está dentro e acima deles, e o que eles usam. A resposta é a mesma.

| Comando | Arquivo inteiro | Com o recorte |
|---|---|---|
| `measure` | 0,5 s, 135 MB | 0,8 s, 162 MB |
| `props` | 1,7 s, 284 MB | 1,0 s, 163 MB |
| `compare`, três telas | 1,9 s, 293 MB | 1,9 s, 208 MB |
| `props`, um arquivo de 57 MB | 6,5 s, 910 MB | 1,7 s, 258 MB |

São o tempo e o pico de memória num computador com Linux. Os três primeiros são no Simple Design System, um arquivo de 8 MB, e o último é no Material 3. O motor pode recusar um arquivo muito grande inteiro e ainda ler um recorte dele.

- `measure`, `props`, `render`, `review`, `screens`, `compare`, `tokens`, `audit` e `tree` leem um recorte.
- `find` lê o arquivo inteiro. Quando o arquivo não cabe no motor, ele busca em grupos de páginas, cada um em um recorte. Acha as mesmas camadas, mas a ordem pode mudar entre resultados do mesmo tipo. Demora mais: dezenas de segundos em um arquivo de 57 MB, e minutos para uma palavra comum com um `--limit` alto. Com `--node`, a busca lê um recorte, mas os nomes das telas dos resultados vêm do arquivo inteiro. Quando ele não cabe no motor, os nomes vêm de um recorte da página. Se isso também falha, os resultados vêm com um aviso que diz o motivo.
- Um arquivo pequeno, com `canvas.fig` abaixo de 750 kB, vai inteiro para o motor: ali o recorte custa mais. Acima disso, o `measure` também pode custar um pouco mais com o recorte, mas o `props` pode custar muito menos. O `tokens` de um arquivo inteiro sempre lê um recorte, que deixa de fora as variáveis apagadas.
- Quando não há recorte, ou o motor falha nele, o motor lê o arquivo inteiro. Se isso também falha, o erro diz as duas coisas.
- O recorte fica na pasta temporária do sistema, e só você pode lê-lo. O underpeel o apaga quando o comando termina, ou depois de cada chamada MCP. Depois de um `kill -9`, a próxima execução o apaga.
- Um programa pequeno em Rust faz o recorte. Onde ele não roda, um mais lento em Node o faz, com a mesma resposta. `UNDERPEEL_CUT=node` usa sempre esse.
- `UNDERPEEL_CUT=off` desliga o recorte. O `tokens` e o `audit` então também mostram as variáveis apagadas.

## Respostas guardadas

O underpeel guarda cada resposta do motor no seu disco. A mesma pergunta sobre o mesmo arquivo leva então cerca de 0,3 s, e não roda o motor. Isso vale para todos os comandos, exceto o `render` e o `review` de uma captura.

- Quando o `.fig` muda, o underpeel lê de novo.
- Uma resposta tem nomes e textos do design. A pasta é `~/.cache/underpeel/answers`, e só você pode lê-la.
- A pasta tem no máximo 200 MB. Uma resposta sem uso por 7 dias sai na próxima execução.
- Um `find` em um arquivo que o motor não lê inteiro ainda tenta o arquivo inteiro primeiro.
- `underpeel cache` mostra a pasta e o tamanho dela, e `underpeel cache --clear` remove todas as respostas.
- `UNDERPEEL_CACHE=off` desliga: o underpeel então não lê nem guarda respostas. `UNDERPEEL_CUT=off` também faz isso.

## Memória

O motor mantém na memória tudo do arquivo que ele lê. Mais memória nem sempre basta: o motor se recusa a ler mais de 16.777.216 itens, ou 256 MB de dados das camadas, com qualquer memória. O recorte de uma tela é o jeito de ler um arquivo assim.

Por isso o underpeel protege o resto do computador:

- Só um motor roda por vez para cada usuário, entre todos os processos do underpeel. Os outros esperam, e avisam no stderr depois de 2 s. Um processo que terminou não segura a vez. Quando o underpeel é morto, o motor dele segura a vez até terminar.
- No MCP, o motor fica aberto depois de um `find`, e a próxima palavra no mesmo arquivo leva muito menos tempo. Ele segura uns 170 MB com um arquivo de 8 MB, e 870 MB com um de 57 MB. Ele termina depois de 2 minutos sem pergunta, com uma pergunta sobre outro arquivo ou, no Linux e no WSL, quando há pouca memória livre. Enquanto ele não faz nada, os outros não esperam por ele.
- No Linux e no WSL, o motor tem um teto de memória (`ulimit -v`). Ele é a memória livre menos uma reserva de 512 MB ou 10% da memória, o que for maior. O teto nunca fica abaixo de 640 MB mais 8 MB por núcleo, que leem um arquivo de 8 MB.
- Um arquivo que precisa de mais dá um erro, e só o motor para. Feche outros programas, salve uma cópia só com a página que você precisa (`File > Save local copy` no Figma) ou aumente o teto.
- `UNDERPEEL_MEMORY` define o teto, em MB. O teto conta o espaço de endereços, que é uns 130 MB maior que a memória em uso, e mais com mais núcleos. O menor valor é 128, e um valor abaixo de 650 não roda todos os comandos num arquivo de 8 MB.
- `underpeel doctor` mostra a memória livre e o teto.
- O macOS não aplica esse teto. Lá, o underpeel olha a memória do motor várias vezes por segundo, com a parte que o macOS comprimiu, e o encerra acima de `UNDERPEEL_MEMORY`, ou acima da metade da memória do computador. Um pico mais curto pode passar.
