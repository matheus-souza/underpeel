# Espaço: ler a saída e escrever o código

[← underpeel](../../README_pt.md) &bull; [English](spacing.md)

## Como ler a saída

| Parte | Significado |
|---|---|
| `y`, `x` | Espaço entre vizinhos, vertical ou horizontal |
| `top`, `right`, `bottom`, `left` | Espaço da borda de um contêiner até o conteúdo |
| `28 = ...` | O espaço que a pessoa vê e, depois, as partes |
| `padding`, `padding in Title` | Padding que o design declara e que cabe na caixa, no contêiner ou dentro daquela camada |
| `padding in component Button` | Padding dentro da caixa de um componente. O código desse componente pode já ter esse padding |
| `free`, `free in Title` | Espaço que sobra de um tamanho ou alinhamento. O design não o declara |
| `8 position` | Distância da borda até uma camada de posição absoluta. O design a declara. Essa camada tem uma linha própria |
| `auto gap` | Um tamanho ou alinhamento, como space between, define este gap. Com `lines`, o arquivo pode não dizer o valor declarado |
| `derived gap` | Não há Auto Layout, então o design não declara o gap |
| `lines` | Espaço entre duas linhas de um contêiner com quebra |
| `×3` | O mesmo resultado em três lugares, mostrado uma vez |
| `→ apply 24` | O espaço a escrever no código: sem o espaço livre e sem o que os componentes já têm |
| `→ apply 16 between boxes` | O valor a escrever entre as caixas de componente que o seu código reproduz |
| `28 without them` | O valor para um código sem essa caixa, nem o padding nem o tamanho |
| `→ conflict -4` | Os componentes já ocupam mais espaço que o design |
| `no profile: ...` | Componentes sem perfil. Eles não recebem desconto |
| `unidentified components: ...` | Camadas que são componentes, mas o arquivo não diz quais |
| `same name, different components: ...` | Nomes do perfil que valem para dois ou mais componentes do nó. O desconto vale para todos |

## O que aplicar no código

`apply` é o padding, o gap e a posição, sem o espaço `free`. Sem `--platform`, ele também deixa de fora o padding dentro de um componente. Reproduza o tamanho ou o alinhamento que o design tem: ele gera esse espaço de novo. Sem `--platform`, `apply` aparece só quando difere do espaço visível, ou quando há padding dentro de um componente.

Um padding declarado não passa da distância entre a caixa e o conteúdo. Um botão com tamanho fixo de 40 pode declarar 16 e mostrar o texto a 11: a linha diz 11. Quando o conteúdo sai da caixa, o padding é 0 e o resto é espaço `free` negativo.

Uma linha com padding dentro de um componente termina com o valor entre as caixas. Quando só o padding forma a caixa, ela traz também o valor para código sem a caixa:

```console
$ underpeel measure design.fig 280:19104
Align=Stack [280:19104]
  y Button → Button: 28 = 12 padding in component Button + 16 gap → apply 16 between boxes, 28 without them
```

Reproduza a caixa do `Button`, pelo padding ou pelo tamanho, e escreva 16. Escreva 28 só em um código sem essa caixa. Quando o tamanho da caixa define o recuo, como em um botão de tamanho fixo, a linha tem só o valor entre as caixas. Só o componente mais externo de cada lado conta, e o padding fora da caixa dele é do quadro.

Com `--json` e sem plataforma, `apply` é o valor entre as caixas, e `applyWithoutBoxes` é o outro.

Um componente do seu design system pode já ter um recuo no código. O perfil diz quanto, por plataforma, componente e lado. Ele fica no `underpeel.json`, e um lado ausente vale 0:

```json
{
  "profiles": {
    "android": { "Text Link List Item": { "top": 4, "bottom": 4 } }
  }
}
```

Parte da saída:

```console
$ underpeel measure design.fig 175:4454 --platform android
Text Link List [I175:4454;2162:8659] ×3
  y Title → Text Link List Item: 28 = 16 padding in Title + 12 gap → apply 24
  y Text Link List Item → Text Link List Item: 12 = 12 gap → apply 4 ×6
no profile: "Text Link List", "Text Strong"
```

- O nome do componente é o nome do conjunto de variantes. Sem conjunto, é o nome do componente principal.
- O perfil casa por nome. Se componentes diferentes têm esse nome, a linha `same name, different components` avisa.
- Em cada lado, vale o primeiro componente com perfil, de fora para dentro. Os recuos não se somam.
- Se várias camadas estão à mesma distância, sai só o menor desconto.
- O espaço `free` de um lado absorve primeiro o desconto dele. Sai só o resto do desconto.
- Com `--platform`, toda linha tem `apply`.
- `--platform` mostra também os espaços com desconto que não têm recuo no design. `--config` indica outro arquivo.

## O texto tem caixa

O underpeel mede a partir da caixa do texto, como o Figma. A altura de linha deixa espaço acima e abaixo das letras. O valor só fica certo quando o código tem a mesma altura de linha:

- Compose: defina `lineHeight`. Defina `LineHeightStyle` com `Alignment.Center` e `Trim.None`, porque `LineHeightStyle.Default` corta a primeira e a última linha. Defina `includeFontPadding = false`, o padrão desde o Compose BOM 2024.01.01. Veja [Style paragraph](https://developer.android.com/develop/ui/compose/text/style-paragraph) e [LineHeightStyle](https://developer.android.com/reference/kotlin/androidx/compose/ui/text/style/LineHeightStyle).
- Views: defina `android:includeFontPadding="false"`, porque o padrão é true. `android:lineHeight` e `setLineHeight` (API 28) definem a distância entre as linhas de base: confira a altura da view. Veja [TextView](https://developer.android.com/reference/android/widget/TextView).
