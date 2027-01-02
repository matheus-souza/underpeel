# For an Android screen, `review` reads the tree of `uiautomator` or of Compose

`review` takes the XML of `uiautomator dump` and turns it into the page tree of ADR 0012. The layers are found and compared in the same way. Each device and emulator has `uiautomator`, so the app needs no change and no library.

`src/android.ts` reads the file. underpeel does not run `adb`.

For Compose, `review` also takes the text that `printToString` of its test kit gives, and `src/compose.ts` reads it. Its boxes do not have the touch target. A group with only a tag gives no box, because the tag can come before a margin. It needs a test in the app, and no library that a Compose project does not have for its tests.

## Decisions

The tree was made for accessibility and not for measures. What it hides is unknown, and not a guess.

- **The person gives the density.** The tree is in pixels and does not have it. The ratio of the widths looks like a density when the screen is wider than the design, and then each value is wrong.
- **In Compose, an element that reacts to touch has the size of its touch target.** On a side of 48 dp or less, its place is unknown.
- **A view can have a padding inside its box.** A space next to a text or a button that is smaller than in the design gets the mark `or a padding in the view`. A larger one is certain. An image of another size than in the design is unknown.
- **The text of a button or of a field is somewhere inside it**, so its place is unknown.
- **A group is a painted layer only when its spaces inside agree with the design**, in two of the left, the top and the bottom, and the third is at most 32 dp off. The tree does not say what a group paints, and can miss the one that does. So a padding that is wrong on each side is unknown. A list and a group as large as its content are never one.
- **Compose is found by its structure**, a plain `View` with views inside, because a dialog has no `ComposeView` around it.
- **What reaches an end of the screen or of a list is unknown there**: it can be cut. A row as wide as the list is not cut on its sides.
- **The start of a view at the top of the screen is unknown**: an app that draws under the status bar adds the height of the bar.

## Measures

Two screens of the public Simple Design System, a footer and a form, written in Compose and in Views, in an emulator with API 34. Each of 12 changes moves one space by 4 to 8 dp.

| Screen | Checked | Changes seen |
|---|---|---|
| Footer, Views | 30 of 32 | 5 of 6 |
| Form, Views | 7 of 21 | 3 of 6 |
| Footer, Compose | 0 of 32 | 0 of 6 |
| Form, Compose | 1 of 21 | 1 of 6 |
| Footer, Compose, test kit | 27 of 32 | 5 of 6 |
| Form, Compose, test kit | 3 of 21 | 2 of 6 |

Without a change, at the densities 320 and 420, no line was wrong. In the footer in Views, 3 lines have the mark of the padding, and the code does have it. In the form, the test kit shows 2.5 dp more below the button. They are real: Material keeps 48 dp for the touch.

## Limits

- Two screens of one design system. Each text and icon of the footer reacts to touch, which is the worst case for Compose.
- A screen with a scroll that is not at its start gives no sign of it.

## Alternatives

- **The JSON of Roborazzi**: the project needs the library and a test for the screen. The test kit of Compose gives the real places without it.
- **Layout Inspector**: it has no command that gives its tree.
