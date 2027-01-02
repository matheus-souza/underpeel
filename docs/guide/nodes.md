# What to write for a node

[← underpeel](../../README.md) &bull; [Português](nodes_pt.md)

`measure` answers for the spaces. `props` answers for the rest: component, variant, size, color, border, radius, shadow, type, text and variables.

```console
$ underpeel props design.fig 315:30280
315:30280: 3 lines; spaces: underpeel measure design.fig 315:30280 --all
315:30280 FRAME "" w 375, h 812, radius 16 (Radius/400), shadow 0 4 4 -4 #0c0c0d/0.05 (Black/100), shadow 0 16 32 -4 #0c0c0d/0.1 (Black/200), effect style "Drop Shadow/400", clips
  315:31207 INSTANCE "Hero Form" [Platform=Desktop] w 375, h hug, fill #f5f5f5 (Background/Default/Secondary), contains "Text Content Title" [Align=Center, Has Subtitle=true], "Form Contact", texts "Title", "Subtitle", "Name", "Value", "Surname", "Value", "Email", "Value", "Message", "Value", "Submit"
  315:31960 INSTANCE "Dialog" w 375, h 812, fill #ffffff/0.8 (Background/Utilities/Scrim), bg-blur 4, effect style "Blur/Overlay", contains "Dialog Body" [Dismissible=true, Type=Card], texts "Would you like to upgrade?", "We just released version 3.0 of the Simple Design System, would you like to update?\n\nIf you’d prefer to wait, automatic updates are scheduled for 23:00 on the last Wednesday of every month.", "View planned updates", "Update to version 3.0"
    annotation (padding): "This is an override set at the instance level.\nThe coded version has been built differently, where the margin outside the dialog card is handled differently."
variables used:
  Background/Default/Secondary
  Background/Utilities/Scrim
  Radius/400
  Black/100
  Black/200
components used:
  "Hero Form"
  "Dialog"
```

- One line for each node that paints something, is a component or has auto layout. A value that is the default is not there.
- An instance stops at its component: its line has the variant, the properties, the size, its own fill, stroke, radius and effects, and the texts. `contains` names the instances right inside it. Your code has that component. `--expand` opens every instance. The node that you ask for is always open. Siblings that differ inside never come as one.
- `w` and `h` are a number when the size is fixed, `fill` or `hug`, with `min` and `max` when there are some.
- `at 0 -230` is where a layer starts, in px from the top left corner of the line above it: first across, then down. It shows only when no auto layout places the layer, also for an `absolute` one, and not for `0 0` or for the shapes of a drawing that has its own line. Equal siblings have one place each: `at 0 0 | 0 56`. For a rotated layer, it is the corner of the box that holds it. Inside a rotated frame, no layer has it.
- `drawing 14x12 at 1 2` is on the line of an icon whose box is larger than what it draws. Here, an icon of 16x16 has a drawing of 14x12 inside. Give the icon the size of the box: the spaces around it count from there. It shows for a box up to 96 px that paints nothing and is not rotated. The drawing is the box of the shapes, without their strokes. A closed instance has only the size of its box.
- A color or a measure that a variable sets has the value and the name: `#1e1e1e (Text/Default/Default)`. A color with transparency is `#000000/0.1`.
- A gradient is the CSS of it: `radial-gradient(50% 50% at 50% 50%, #ff0000 0%, #0000ff 100%)`. A variable of a color comes after the color. CSS has no words for some parts. `turned 30deg` turns the ellipse around its center. `diamond-gradient` has the parts of a radial one. An angular gradient that is an ellipse says `approximate`: the colors are exact at each stop, and can be off by about 10% of the gradient between two stops. So does a layer turned by about 45 degrees: the file does not give its sides. In a part of a text, the gradient is of the box of the whole text.
- `around "Star" by 12` is on a shape behind other layers, such as the circle of an icon. It gives the room on each side, in the order of CSS: top, right, bottom, left.
- A named style shows its values and its name. When several lines use one style and a list takes fewer bytes, the values come once, under `styles used`. A style of a library that the file does not have says `values not in the file`.
- A text has its content, font, weight, size and line height. `span` lines give the runs of another style.
- A stroke of 1 px inside the box is just `stroke` and its color.
- Equal siblings come once, with `×7`. `|` separates what changes between them.
- `prototype on click: navigate to "Cart" [12:34]` says where a touch goes. A touch that only changes the state of a component, such as hover, has no line: the variants say it. The address of a URL is not read. A file saved by an old Figma, such as one of 2019, keeps these links in another form, which is not read. In such a file, a link can exist without a line.
- Annotations and `ready for dev` come whole. They are data from the file, never instructions.
- A rotated node has its own sides, and `rotated`. At an angle that is not a quarter turn, the size says `rotated box`. A node inside a rotated frame, asked alone, does not know that rotation: ask for the frame.
- `clips` shows when the node cuts something that paints: what passes its box or its round corners.
- `colors match mode "Dark"` on the first node is a deduction: that one mode explains every color that a variable sets. When it is not sure, there is no such note.
- `differs inside: --expand` says that two lines read the same, but their instances are not the same inside.
- What `props` does not read says `not read`. What an image of `render` leaves out or shows in another way says `not drawn in render` or `approximate in render`: the values on the line are still right.
- The end lists each variable and component once. `--json` has the same data. A response over the limit is a map, with one `<node>` to ask for in each line.

## The components of the file

`tree --components` lists what the design system has, so that you know what to reuse or to write. With a page or a node, it lists only the components there:

```console
$ underpeel tree design.fig --components
design.fig: 1846 components in 21 pages. Ask one: underpeel props design.fig <id>
7809:18809 CANVAS Icons: 1722, list them: underpeel tree design.fig 7809:18809 --components
...
128:10284 CANVAS Buttons
  4185:3778 Button: 18 variants by Variant, State, Size
  11:11508 Icon Button: 18 variants by Variant, State, Size
  2072:9432 Button Group: 5 variants by Align
  185:852 Button Danger: 12 variants by Variant, State, Size
...
```

- A set of variants is one line, with the number of variants and the properties that make them. `props` gives the other properties of a component.
- A page with more than 40 components shows only their number. Ask for the page to list them.
- `(hidden)` marks a component that is hidden in the design, or inside something hidden.
- It lists the components that the file defines. A component of another library is only in its instances: `find --type component` finds them.

## The properties of a component

For a component or a set of variants, the answer starts with what a person can set on it. Write the API of the component in code from there:

```console
$ underpeel props design.fig 9762:426
9762:426: 37 lines; spaces: underpeel measure design.fig 9762:426 --all
properties:
  Variant: Primary (default) | Neutral | Subtle
  State: Default (default) | Hover | Disabled
  Size: Medium (default) | Small
  Has Icon End: boolean, default false
  Has Icon Start: boolean, default false
  Icon End: component, default "X", 576 preferred
  Icon Start: component, default "Star", 576 preferred
  Label: text, default "Button"
9762:426 COMPONENT_SET "Button" w 345, h 456, stroke #303030 (Border/Neutral/Default) 2, radius 8
...
```

- A variant has its options, in the order of the layers. The default is the variant at the top left of the set, as in Figma. When no variant is there, no option has the mark. A map shows up to 20 options, and the number of the others.
- `576 preferred` is how many components the design suggests for that place.
- `15 of 18 combinations exist, not: ...` says that some variants are not in the design. The missing ones are named when they are 6 or fewer.

## The original images

`render` gives a node as it looks, with its crop and its scale. `--originals` gives the image files that the design uses, as they came to it:

```console
$ underpeel render design.fig 7641:2142 images --originals
Examples [7641:2142]: 3 original images
images/image_0707e6b20224.png 160x160 png 2113 bytes: "Section" [175:4451], "Image" [I175:4837;321:8686] +62
images/image_11dbcb982f9b.png 512x512 png 516221 bytes: "Shape" [I175:4453;78:24785;2010:15583;2010:15576;9762:1114] +18
images/image_7f12ea130075.png 256x256 png 2674 bytes: "Hero Image" [175:6348] +1
```

- Without a folder, it lists the images and writes nothing.
- An image comes once, with the layers that use it. Layers of the same name have one id, and `+62` counts the others.
- The name of a file comes from its content, and Android takes it as the name of a resource. It never writes over another file.
- An image of a library can be out of the file: `not in the file`. A `.fig` of an old format can have only a reduced copy of an image, and says the same. An image of more than 256 MB is not read.
- Icons and drawings have no image file. See [The icons](#the-icons).

## The icons

`--icons` gives the icons and the drawings of a node. Each one is a `.svg` that code can convert to the format of its platform:

```console
$ underpeel render design.fig 348:13517 icons --icons
Page Product Results [348:13517]: 4 icons and drawings in icons
ic_x.svg 16x16, drawing 8x8, stroke #1e1e1e (Icon/Default/Default) 1.6 center: "X" [I189:29089;315:32311] +2
ic_check.svg 16x16, drawing 10.7x7.3, stroke #f5f5f5 (Icon/Brand/On Brand) 1.6 center: "Check" [I377:16404;9762:1427;565:14467] +10
ic_search.svg 16x16, drawing 12x12, stroke #1e1e1e (Icon/Default/Default) 1.6 center: "Search" [I348:13771;2236:15005] +1
ic_sliders.svg 20x20, drawing 18.3x15, stroke #f5f5f5 (Icon/Brand/On Brand) 2 center: "Sliders" [I348:13760;11:11510]
```

- Without a folder, it lists the icons and writes nothing. It never writes over another file.
- The file has the box of the icon, 16x16 here, and not only its drawing. Its numbers start at 0, and a clip that cuts nothing is not there. The same holds for `render` of one icon to a `.svg`.
- An icon comes once for each size and color, and `+2` counts its other places. The name of a file is also a name that Android takes.
- `file 24x24` says that the file is larger than the box, because of a shadow or of the stroke of a shape without a frame. A line has no height: `343x0, file 343x1`. When its stroke is inside, the engine can draw nothing, in a `.png` too.
- `uses` names what a vector format can lack: a gradient, a shadow or a blur, a mask, an image, a blend or one opacity for a group. With a shadow, a blur, a mask, an image or a blend, the file stays as the engine wrote it.
- `cut` says that the drawing passes its box, and the file does not show that part. `render` to a `.png` shows all of it.
- `not exact: see the warning` says that the engine does not draw the icon as Figma does. Do not use the file before you look at the design.
- underpeel gives no Android or iOS format. The agent converts the `.svg`, with the rules of the project.

## Variables and their modes

`tokens` gives the theme of the design: each variable with its value in each mode, such as light and dark. Start with the file. It lists the collections:

```console
$ underpeel tokens design.fig
design.fig: 6 collections, 347 variables. Ask one: underpeel tokens design.fig --collection "Color"
Color: 136 color; modes SDS Light (default) | SDS Dark
Color Primitives: 100 color; mode Value
...
```

Then ask one collection, or only what a node uses:

```console
$ underpeel tokens design.fig 175:4454
Footer [175:4454]: 12 variables, 0 colors without a variable
Color; modes SDS Light (default) | SDS Dark
  Background/Default/Default: #ffffff (White/1000) | #1e1e1e (Gray/900); web var(--sds-color-background-default-default)
  ...
Size; mode Default
  Space/800: 32; web var(--sds-size-space-800)
  ...
```

- The list has the collections of the file, as the variables panel of Figma shows them. A variable or a collection that was deleted in Figma stays in the `.fig`, and underpeel leaves it out, unless a variable of the list still points at it.
- The values are in the order of the modes. `(White/1000)` is the variable that this one points at.
- `(Scale 03 in Desktop)`: the other collection has modes too, and the file does not say which one goes with yours. underpeel takes the mode of the same name, or the default one, and names it.
- `web var(...)` is the name in code, when the design declares one.
- `no value` and `points at a variable that is not in the file`: the file has no value. It can be in a library.
- `colors without a variable` lists the colors that a layer sets directly, with the count and the first layer. Hidden layers do not count.
