# Limites e problemas

[← underpeel](../../README_pt.md) &bull; [English](troubleshooting.md)

## Limites

- O underpeel lê uma cópia salva. Salve outra quando o design mudar.
- O motor tem 120 s para cada resposta, e depois o underpeel o encerra. `UNDERPEEL_ENGINE_TIMEOUT` define outro número de segundos. Uma chamada que espera outro motor tem o mesmo tempo, à parte.
- `UNDERPEEL_MEMORY` define o teto de memória do motor, em MB. Veja [Arquivos grandes](large-files_pt.md).
- `UNDERPEEL_CUT=off` entrega o arquivo inteiro ao motor em toda leitura. Veja [O recorte](large-files_pt.md#o-recorte).
- `UNDERPEEL_CACHE=off` pergunta ao motor toda vez. Veja [Respostas guardadas](large-files_pt.md#respostas-guardadas).
- O motor para uma busca em 15 s. O `find` então avisa na primeira linha, ou falha quando não tem resultado. Rode de novo com a CPU livre.
- O formato `.fig` não é público. Uma atualização do Figma pode exigir uma versão nova do motor.
- A medida de um texto usa a caixa da linha, e não o contorno das letras.
- O `review` pode não ver um deslocamento de 1 px, como um gap de 25 onde o design diz 24.
- O `review` pode não ver uma borda, divisória ou fundo claro. Ele ignora diferença de cor de até 48 níveis em 255, e de até 16 com `--strict`.
- O `review` não distingue uma janela mais larga de uma densidade maior. Capture na largura do nó.
- Confirme se os termos do Figma e o dono do design permitem ler o arquivo `.fig` fora do Figma.

## Quando algo falha

Um erro diz primeiro a causa, e depois o que fazer. As mensagens saem em inglês.

| Situação | O que fazer |
|---|---|
| O arquivo é grande demais para ler inteiro: itens demais | Dê o link ou o id do nó de uma tela. O `find` busca sozinho em grupos de páginas e diz qual página não cabe. Mais memória não ajuda |
| O recorte não coube na memória | Defina `UNDERPEEL_MEMORY` acima do número da mensagem, ou feche outros programas |
| O motor ficou sem memória | Peça um nó menor, ou um `--scale` menor no `render`. Ou feche outros programas |
| O motor não respondeu no prazo | Defina `UNDERPEEL_ENGINE_TIMEOUT` com mais segundos |
| O arquivo está vazio, danificado ou não é de design | Salve a cópia local de novo (`File > Save local copy` no Figma) |
| O motor quebrou, ou deu uma resposta que o underpeel não lê | Rode com `UNDERPEEL_DEBUG=1` e informe as linhas |
| O disco está cheio, ou falta permissão | Libere o disco, mude a permissão ou use outro caminho |

- `UNDERPEEL_DEBUG=1` escreve cada passo no stderr: o tempo, o teto de memória, o tamanho das camadas, por que não há recorte e como cada programa terminou. Não escreve nome nem texto do design. No MCP, fica no log do servidor.
- No MCP, defina estas variáveis na configuração do servidor (`env`) e reinicie-o.
- Código de saída 0: o comando respondeu. 1: falhou, ou o `doctor` achou algo que impede o uso. 2: argumentos errados.
- No MCP, uma chamada que falha tem `isError` e o mesmo texto.
