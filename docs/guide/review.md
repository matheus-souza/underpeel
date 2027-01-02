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

## Spacings of a web page

In a browser, underpeel can read the place of each element, in place of an image. It is the best check of the spaces of a web page. Print the script, run it in the page and save what it returns:

```bash
underpeel review --page-script '#pricing' > page-script.js
```

```js
// Playwright
const script = await fs.readFile('page-script.js', 'utf8');
await fs.writeFile('page.json', await page.evaluate(script));
```

```console
$ underpeel review design.fig 2236:16106 page.json
Avatar Block [2236:16098]
  x Avatar → Info: 12 in the design, 8 on the screen (-4)
12 of 13 spacings checked; 1 unknown
```

- `--page-script` takes the CSS selector of the element that is the node. Without it, the script reads the whole page.
- The script works in any tool that runs JavaScript in the page: Playwright, Puppeteer or the console of the browser. It returns the box of each text, image and painted element. It changes nothing and sends nothing.
- Open the page at the width of the node. If not, a warning says so. Scroll it to the start: the script stops if it is not there.
- The texts of the page can be others, such as real data. underpeel finds the layers by the text, the order and the place.
- `unknown` counts the spaces that the page does not tell, such as the end of a text in a wider box, or a list with another number of items. In our tests, it was about half of them. They are not checked: use `underpeel measure`.
- `not found on the page` names the layers that the page does not show. Look first if the code has them.
- A page with other texts and with layers missing can give a wrong line. Look at the page before you change the code.
- `not compared` says that less than 60% of the layers were found. The page has other content, or it is another node.
- Each space tolerates 1 px. Colors, fonts and images are not checked: compare a PNG capture too.
- The file has the texts of the page, without passwords. Do not commit it. The limit is 5,000 elements.
- It does not see what CSS draws with `::before` and `::after`, nor the inside of an `iframe`.
- An icon is measured by what it draws, also with `<use>` of a symbol in the page. If the symbol is in another file, uses another symbol, or has an empty square around the drawing, it does not count: without another shape, the whole `svg` does.

## Spacings of an Android screen

`uiautomator`, which each device and emulator has, gives the place of each view. Save its tree, and give the density of the screen, because the tree is in pixels:

```bash
adb exec-out uiautomator dump /dev/tty > screen.xml
adb shell wm density
```

```console
$ underpeel review design.fig 321:11146 screen.xml --density 320 --root footer --limit 4
Button List [321:11077]
  x X Logo → Logo Instagram: 16 in the design, 12 on the screen (-4)
  x Logo Instagram → Logo YouTube: 16 in the design, 12 on the screen (-4)
  x Logo YouTube → LinkedIn: 16 in the design, 12 on the screen (-4)
Text Link List [321:11082]
  y Title → Text Link List Item: 12 in the design, 8 on the screen (-4), or a padding in the view
2 more spacings differ: use --limit 16
1 flexible spacing also differs, not listed while a fixed one differs
30 of 32 spacings checked; 2 unknown
```

- `--density` takes the last number of `adb shell wm density`, such as 420.
- `--root` takes the resource-id of the view that is the node. Without it, the node is the whole content of the app, and the space at its end is unknown. In Compose, `Modifier.semantics { testTagsAsResourceId = true }.testTag("footer")` gives one.
- `or a padding in the view`: the space is smaller on the screen, but the view can have the rest as its own padding, which the tree does not show. Look at the code before you change it.
- Views: it checks most spaces. The padding inside a button or a field is unknown. A `MaterialButton` keeps an empty strip above and below its color, and the tree counts it as the button: the space that you see is larger, unless `insetTop` and `insetBottom` are 0.
- Compose: it checks few spaces. The tree gives an element that reacts to touch the size of its touch target, 48 dp, so its place is unknown. Use the tree of the test kit: see below.
- The space at the start of a view that begins at the top of the screen is unknown: the app can add the height of the status bar to it.
- Scroll the screen to its start. What the end of the screen or of a list cuts is unknown.
- Use the width of the node: `adb shell wm size` changes it on an emulator.
- The rules of a web page for other texts, `unknown`, `not found` and `not compared` are the same.
- The file has the texts of the screen. Do not commit it. The limit is 5,000 views.

### Compose

The test kit of Compose prints a tree with the real place of each element. Write it to a file in a test, and give the file with the name `.txt`:

```kotlin
@get:Rule val rule = createComposeRule()

@Test fun tree() {
  rule.setContent { Footer() }
  val text = rule.onRoot(useUnmergedTree = true).printToString(Int.MAX_VALUE)
  File(InstrumentationRegistry.getInstrumentation().targetContext.getExternalFilesDir(null), "tree.txt").writeText(text)
}
```

```console
$ underpeel review design.fig 321:11146 tree.txt --density 320 --root footer
Links [321:11145]
  y Text Link List → Text Link List: 24 in the design, 32 on the screen (+8) ×2
26 of 32 spacings checked; 6 unknown
not found on the screen: Figma [321:11075]
```

- `--density` is the density of the device of the test, and `--root` takes a `testTag`. Put the tag before the padding: after it, the padding is not in the node.
- An open `Dialog` or `ModalBottomSheet` is a second root, and `onRoot` fails. Take the last one: `rule.onAllNodes(isRoot(), useUnmergedTree = true).onLast()`.
- When the node is a lazy list, or goes to the end of the screen, the space at its end is unknown. A column that fills the place above a bar, or a dialog as high as the screen, can give a wrong line there.
- An image without `contentDescription`, and a `Box` or a `Row` with a background, are not in the tree. The spaces next to them are unknown.
- A list that goes sideways and is not at its start says nothing about the left and the right of its items.
- A Material button keeps 48 dp of height for the touch. When it is smaller, the space around it is larger than the one in the code: `LocalMinimumInteractiveComponentSize` changes that.

## Spacings of an iOS screen

XCUITest gives a tree with the real place of each element, in SwiftUI and in UIKit. Write it to a file in a UI test, and give the file with the name `.txt`. A test in the simulator can write to a folder of the Mac:

```swift
func testTree() throws {
  let app = XCUIApplication()
  app.launch()
  try app.debugDescription.write(toFile: "/tmp/tree.txt", atomically: true, encoding: .utf8)
}
```

```console
$ underpeel review design.fig 321:11146 tree.txt --root footer
Platform=Mobile [321:11146]
  top → Title: 32 in the design, 24 on the screen (-8)
  left → Title: 32 in the design, 24 on the screen (-8), or a padding in the view
1 flexible spacing also differs, not listed while a fixed one differs
30 of 32 spacings checked; 2 unknown
```

- The tree is in points, so it needs no density.
- `--root` takes the accessibility identifier of the view that is the node. In SwiftUI, `.accessibilityElement(children: .contain).accessibilityIdentifier("footer")` gives one. Without it, the node is the whole window, and the spaces at its top and at its end are unknown.
- SwiftUI leaves the padding of a view without a background out of its box. Then the left and the right come from the view around it that is as wide as the node, and the spaces at the top and at the end are unknown. Without such a view, the spaces at all its edges are.
- A SwiftUI button is one element. The space between its edge and its text is unknown. The border of a field is not in the tree either.
- An image that the app hides from accessibility is not in the tree.
- iOS 26 draws a sheet of half height a little smaller, at about 96%, and its spaces too. A warning gives the two widths. Open the sheet to its full height before you save the tree.
- The space at the end of a list is unknown, and a list inside the node that is not at its start is refused. When its bar is hidden, a move of a few points does not show.
- `or a padding in the view`, the start of the screen, the width, and the rules for other texts are as in Android.
- The file has the texts of the screen. Do not commit it. The limit is 5,000 elements.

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
