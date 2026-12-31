# Spacing: read the output and write the code

[← underpeel](../../README.md) &bull; [Português](spacing_pt.md)

## How to read the output

| Part | Meaning |
|---|---|
| `y`, `x` | Space between neighbours, vertical or horizontal |
| `top`, `right`, `bottom`, `left` | Space from the edge of a container to its content |
| `28 = ...` | The space a person sees, then its parts |
| `padding`, `padding in Title` | Padding that the design declares and that fits in the box, in the container or inside that layer |
| `padding in component Button` | Padding inside the box of a component. The code of that component can have it already |
| `free`, `free in Title` | Space left by a size or an alignment. The design does not declare it |
| `8 position` | Distance from the edge to a layer that is placed by position. The design declares it. That layer has its own line |
| `auto gap` | A size or an alignment, such as space between, sets this gap. With `lines`, the file may not say the declared value |
| `derived gap` | There is no auto layout, so the design declares no gap |
| `lines` | Space between two lines of a container that wraps |
| `×3` | The same result in three places, listed once |
| `→ apply 24` | The space to write in code: without the free space and what the components already have |
| `→ apply 16 between boxes` | The value to write between the boxes of components that your code reproduces |
| `28 without them` | The value for code that has no such box, neither its padding nor its size |
| `→ conflict -4` | The components already take more space than the design |
| `no profile: ...` | Components without a profile. They get no discount |
| `unidentified components: ...` | Layers that are components, but the file does not say which |
| `same name, different components: ...` | Names of the profile that two or more components here have. Their discounts apply to all of them |

## What to apply in code

`apply` is the padding, the gap and the position, without the `free` space. Without `--platform`, it also leaves out the padding inside a component. Reproduce the size or the alignment that the design has: it makes that space again. Without `--platform`, `apply` shows only when it differs from the visible space, or when there is padding inside a component.

A declared padding never passes the distance from the box to the content. A button with a fixed size of 40 can declare 16 and show its text at 11: the line says 11. When the content leaves the box, the padding is 0 and the rest is negative `free` space.

A line with padding inside a component ends with the value between the boxes. When padding alone makes the box, it also has the value for code without the box:

```console
$ underpeel measure design.fig 280:19104
Align=Stack [280:19104]
  y Button → Button: 28 = 12 padding in component Button + 16 gap → apply 16 between boxes, 28 without them
```

Reproduce the box of `Button`, by its padding or its size, and write 16. Write 28 only in code that has no such box. When the size of the box sets the inset, as in a button with a fixed size, the line has only the value between the boxes. Only the outermost component on each side counts, and padding outside its box belongs to the frame.

With `--json` and no platform, `apply` is the value between the boxes, and `applyWithoutBoxes` is the other one.

A component of your design system can have an inset in code already. A profile says how much, by platform, component and side. It goes in `underpeel.json`, and a missing side is 0:

```json
{
  "profiles": {
    "android": { "Text Link List Item": { "top": 4, "bottom": 4 } }
  }
}
```

Part of the output:

```console
$ underpeel measure design.fig 175:4454 --platform android
Text Link List [I175:4454;2162:8659] ×3
  y Title → Text Link List Item: 28 = 16 padding in Title + 12 gap → apply 24
  y Text Link List Item → Text Link List Item: 12 = 12 gap → apply 4 ×6
no profile: "Text Link List", "Text Strong"
```

- The component name is the name of its variant set, or else of its main component.
- The profile matches by name. When different components have that name, `same name, different components` says so.
- On each side, the first component with a profile counts, from the outside in. Insets do not add up.
- When several layers are equally close, only the smallest discount goes.
- The `free` space of a side absorbs its discount first. Only the rest of the discount goes.
- With `--platform`, every line has `apply`.
- `--platform` also shows the discounted spaces that have no inset in the design. `--config` selects another file.

## Text has a box

underpeel measures from the box of the text, as Figma does. The line height leaves space above and below the letters. The value is right only when the code has the same line height:

- Compose: set `lineHeight`. Set `LineHeightStyle` with `Alignment.Center` and `Trim.None`, because `LineHeightStyle.Default` trims the first and last lines. Set `includeFontPadding = false`, the default since Compose BOM 2024.01.01. See [Style paragraph](https://developer.android.com/develop/ui/compose/text/style-paragraph) and [LineHeightStyle](https://developer.android.com/reference/kotlin/androidx/compose/ui/text/style/LineHeightStyle).
- Views: set `android:includeFontPadding="false"`, because the default is true. `android:lineHeight` and `setLineHeight` (API 28) set the distance between baselines, so check the height of the view. See [TextView](https://developer.android.com/reference/android/widget/TextView).
