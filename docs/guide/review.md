# Review the built screen

[← underpeel](../../README.md) &bull; [Português](review_pt.md)

Take a PNG capture of the screen that you built, in an emulator, a simulator, a device or a browser. Then compare it with the node of the design:

```console
$ underpeel review design.fig 175:4454 screen.png
1 region differs, 0.6% of pixels
x=310 y=96 99x120: Text Link List [I175:4454;2162:8659], List item [I175:4454;2162:8659;2153:7980;2153:7955], List item [I175:4454;2162:8659;2153:7982;2153:7955]
```

- The first line is the summary. Each other line is a region: position and size in node pixels, then up to three layers under it.
- `(text)` means that all layers there are texts. The capture can use another font, so look before you change the code. `(image)` means that all are images.
- `(approximate in render)` or `(skipped in render)` after a layer: the engine does not draw it as Figma does. Compare that layer with Figma before you change the code. A `Render approximate` warning says why, with the ids of the layers. No warning does not mean that the image is equal to Figma.
- The capture shows the node only, from its top-left corner. underpeel takes the density from the width: a capture three times as wide is 3x.
- A status bar at the top moves everything down: cut it with `--crop-top`. Rows below the node are not compared, and a warning says so.
- A shorter capture is an error. `--full-page` says that the capture is the whole page, and the missing rows become a region.
- `--ignore <id>` leaves out a layer with data that changes. You can repeat it.
- `--diff diff.png` writes an image with the differences. Without it, no image is written. It never writes over the capture or the `.fig` file.
- `--strict` also reports lighter color differences, such as borders and dividers. It gives false alarms on a reduced capture or with another font.
- `no differences found` is not proof. A second line says what the comparison can miss. Check the values with `underpeel measure`.
- The output has 5 regions. `--limit N` shows up to 50. `--scale` sets the density when the capture was scaled down. `--json` prints the result as JSON.

A capture of an Android device, of an emulator or of a simulator has the system bars. `--crop-top` and `--crop-bottom` cut them before the comparison. They count capture pixels, and the numbers depend on the device:

```bash
adb exec-out screencap -p > screen.png
underpeel review design.fig 12:34 screen.png --crop-top 48 --crop-bottom 96
```

The capture file does not change. Cropping reads 8-bit RGB or RGBA PNG without interlace.

## Spacing check (experimental)

`--spacing` also tells how many px each space differs from the design, before the regions:

```console
$ underpeel review design.fig 175:4454 screen.png --spacing --limit 1
Text Link List [I175:4454;2162:8659]
  y Text Link List Item → Text Link List Item: 12 in the design, 8 on the screen (-4)
28 of 32 spacings checked; 4 unknown
5 regions differ, 0.5% of pixels
x=310 y=117 91x54 (text): List item [I175:4454;2162:8659;2153:7980;2153:7955], List item [I175:4454;2162:8659;2153:7978;2153:7955]
4 more regions: use --limit 4
```

**It is experimental: a line is worth a look, and no line proves nothing.** It misses many changes, and it can give a wrong line.

- Each space tolerates 1 px. `unknown` counts the spaces that underpeel could not measure on the capture. `layers not found` counts the layers that the capture does not show clearly.
- `estimate` marks a text whose letters do not fit, as with another font. It tolerates 2 px and it can be wrong.
- On the horizontal axis, a text says where it is only on the side that it is aligned to. A centered text says nothing there.
- `2 flexible spacings also differ` counts the flexible spaces that a fixed difference hides.
- `everything is 24 px lower` shows when the first layer moved down too. If the capture has a status bar, cut it with `--crop-top`.
- A large capture, above 8 million pixels at 2x or more, is checked at a lower density.
- It reads any PNG of up to 8 bits without interlace. With another format, the regions stay and a warning says so.
