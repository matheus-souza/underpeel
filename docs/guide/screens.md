# Screens and what changes between them

[← underpeel](../../README.md) &bull; [Português](screens_pt.md)

## Screens of a section

A designer puts the screens and the variations of a task in one section. Give its link to `screens`, before you read any screen:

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

A request can have one link or many. Give them all in one command, so that the file is read once:

```bash
underpeel screens design.fig "Success with photo=<screen link>" "Success without photo=<screen link>"
underpeel screens design.fig "Success=<section link>"
underpeel screens design.fig "Success=<screen link>" "Header variations=<section link>"
```

- A node is a section, a page, a frame, a group, a component or a component set, as an id or a Figma link, also without `https://`. `"Name=<node>"` gives it your name, which replaces the name in the file.
- A frame or a group that only puts screens side by side is read as a section, with `<id> "name" read as a section (guess)`. It has no Auto Layout, space between its screens, and only texts and arrows besides them. A frame up to 1920 px wide with a fill of its own is never split. It stays one screen, with `holds 2 possible screens: <ids>`.
- One line for each screen: id, name, size, `ready for dev` and the number of annotations. `props` shows the annotations whole. A screen without a name shows its first visible text. When other screens have that text, it shows its first text that they do not have. `Frame 123` and `iPhone 14 - 1` count as no name.
- `variants of one set` is what the file says of the variants in a component set. `same structure` and `same name base` are guesses, and the line says the evidence: `4 of 5 parts equal, not equal: "Dialog"`, with `extra:` and `missing:` too. It has two names and the number of the others. A part is a component with all that it holds, a text or an image.
- `same structure` needs 65% of the parts. It also joins one screen with all the parts of the other, when these are half of the larger one and two are not of a header or a footer. The same component with other content counts only the share of equal texts and images. Another component or variant, also inside it, makes it not equal, and adds no likeness. Colors, sizes and spaces are not compared. `same name base` needs names equal up to their last `/` and 50%, because a name with `/` can be a folder. A header or a footer that most screens have weighs one tenth.
- A copy without a name goes with its original.
- The guess misses a state that changes most of the screen, such as an empty list or a loading screen. Two screens with one part in common besides the header and the footer do not group when another part differs. It can join screens of one template that differ in little.
- `other width` marks a screen whose width differs from the base. It is not a state.
- The base is the first node that you gave, also when you give its section too, or else the one at the top left.
- Warnings: `no Auto Layout`, `is a group`, `pasted image: nothing to measure`, `same as <id>`, `holds N possible screens` and `hidden layer`, for a hidden node that you give.
- `parts:` has each frame, component, instance or group narrower than 320 px with a text or a component inside, and the narrow variants of a set. It has the same columns and groups as the screens. A section with the variations of a header gives parts. A node that you give by itself is a screen, also when it is narrow. A frame or a group that is read as a section is the exception.
- `other` has notes, arrows, stickers and loose layers, with their text. Hidden layers are only counted.
- The end lists each component once, with its count and its variants. `--json` has the same data.

## What changes between screens

Write one screen, then only what each variation changes. `compare` takes a base and one or more other screens or parts, each as an id or a Figma link, with an optional `"Name=<node>"`. The base is one screen: with a section as the base, the error has the command to run. A section, a page or a component set as another node gives each of its layers.

```console
$ underpeel compare design.fig 321:9427 321:9718
base 321:9427 768x480: 1 compared; base → screen, + enters, - leaves
other width: 321:9718 is 375, the base 768; a size that only follows the width is left out
321:9718 375x812: 3 differences
  ~ the screen [321:9718]: h 480 → 812
  ~ "Dialog" [321:9720]: h 480 → 812
  ~ "Dialog" > "Dialog Body" > "Button Group" [I321:9720;192:31517;315:31895]: Align: End → Stack; layout row → column; justify end → center; align center → none
```

The line of a variation reads from the base to the variation. `~` changes, `+` enters and `-` leaves. A value that is equal is not there.

`no difference` is only for two screens that are equal in all that the engine gives and a person sees. Ids, layer names and the place of the screen do not count. A layer that differs in what no line says is listed after the lines, as `differs in what compare does not read:`, with up to 3 ids and the number of the others.

- A layer that enters comes with what `props` says about it, and with the spaces next to it. A layer that moves down because another enters is not a change. A layer that changes its order says `moved:`, and two layers that cover each other in another order say `layer order:`. The same node given twice comes once.
- A layer that stays says what differs: text, component, property or variant, color, type of shape, typography, size, radius, border, shadow, layout, image and annotation. A difference inside a component has the path to it.
- Another variant, or another component, summarizes what is inside: only the texts that change come with it. `inside not compared: props` says that a color, an image or a radius inside differs too.
- Equal lines come once, with the id of every layer.
- A space is the value between the boxes, as `apply` in `measure`, with no profile. Equal changes of one container come once, with `and 3 more`. A gap that a size or an alignment sets on both sides is not compared. Two layers that become neighbors because another left between them are news only when the container did not have that space.
- A padding that no space line says comes as `padding left: 16 → 40`, and such a gap as `item spacing: -40 → -32`.
- A size that nothing inside or around the layer explains comes as `w 100 → 120`. A layer that hugs follows its content, and one that fills follows its container. In a screen of another width, the height of a text that wraps is left out.
- Without Auto Layout, for a layer placed by position and for a layer wrapped in another box, `top` and `left` say a move that no space says.
- A frame or a group that shows nothing, has no name of its own and holds one layer is not compared as a layer: the one inside takes its place. A change of the size of the box is on the line of that layer: `box h 50 → 90`.
- With another width, the top says so once. A width that only follows it is left out.
- Layers match by equal content first, then by their order, with type, position, area and shape. The match is a deduction of underpeel. Names are not necessary.

A node that is lower than 480 px or narrower than 320 px, with half of the area of the base or less, is a part of it. So is a node with the component of a layer of the base. `compare` says which layer of the base the part replaces and the spaces around that layer. Part of the output:

```console
$ underpeel compare design.fig 175:6523 2287:22651
base 175:6523 "Platform=Desktop" 1200x2120: 3 compared; base → screen, + enters, - leaves
7717:3642 "Platform=Desktop, State=Default" 1200x99: a part, same component
  replaces "Header" [175:6347], spaces around it: above 0, right 0, left 0, below 0
  no difference
```

`same component` is what the file says. Without a component, `same name`, `same structure` or both are guesses, marked `(guess)`. With more than one candidate, `compare` lists them all and chooses none. With no candidate, it says so. The position of a part is not used.

`compare` does not compare hidden layers, the shape of a drawing that is not a component, prototype links, or layer names. What the engine does not read is on a `not compared` line.
