# `review` can measure the spacings on the capture, layer by layer

## Status

The spacing check is experimental and off by default. `review --spacing` turns it on, and the MCP tool has the boolean `spacing`. Without the option, the output and the time are those of the pixel comparison.

For a web page, [ADR 0012](0012-review-reads-the-tree-of-a-page.md) replaces this check. A screen with no browser still needs it.

A line deserves a look. The absence of a line proves nothing: the check sees less than half of the changes in new frames.

## Context

The `compare-image` of the engine does not see an offset of 1 px, or a gap that goes from 24 to 25 px and moves the rest of the screen. It also does not say how many px are missing. With `--spacing`, `review` does that calculation, before the regions.

## Method

1. The image of the design comes from the `render` of the engine, at the density of the capture and with `--bounds layout`. The positions come from `measure`.
2. Each spacing has two sides. One or more painted layers limit a side. `review` cuts the drawing of each one from the image of the design, with a margin of 2 px.
3. A layer with children, a frame or a rectangle enters only with the 12 px band of the side that matters. So a card that grows inside does not change the space outside it.
4. The search uses normalized correlation on the luminance, first on a reduced image. The window has 64 px of the node around each prediction.
5. The predictions are the offsets of the neighbor layers already found, and the zero offset. So an error that adds up does not lose the layers below.
6. The difference of a spacing is the offset of the target side minus the offset of the source side. At the edge of the root, the source is the edge of the capture, with a zero offset.

The modules `src/locate.ts` (images and boxes in, offsets out) and `src/spacing.ts` (offsets in, differences out) are pure. `src/png.ts` now reads palette, transparency and gray of 1 to 8 bits, which the engine writes.

## Decisions

A false alarm costs more than an omission, because the agent changes code because of the line. In doubt, the spacing stays unchecked.

### To accept a fit

- A fit needs a score of 0.9, or 0.8 in a text. Another renderer draws a letter up to 1 px out of place.
- A drawing that also fits when it is moved in its own design, on that axis, is not an anchor. In a tie, the predicted place wins.
- A place more than 16 px of the node away from its place in the design needs a confirmation, unless it repeats the offset of a neighbor. To be close to that offset is not enough. Only the opposite side of the same box, or a neighbor layer with another drawing, confirms. Equal drawings fail together.
- The band of a side needs a visible edge. A side at the edge of the image does not have one.
- A layer covered by another opaque one, in the part inside the node, is not searched.
- Horizontally, a text has only the side on which it is aligned. The width of a text changes with the renderer.
- Two places with a similar score make the fit ambiguous. Only the predicted place counts, when the others are much farther away.
- Two layers that are apart in the design do not take the same place in the capture. The one with the lower score leaves or, with similar scores, the one that moved more.
- All layers at the same distance from a side must be found and must agree.

### To build the output

- A line appears when the difference, rounded to 0.5 px, is over 1 px.
- One cause, one line. A flexible spacing appears only when no fixed spacing of the same axis differs. The output counts the hidden ones.
- A text with a score below 0.9, or located by the center of its ink, has `estimate` and tolerates 2 px.
- The center of the ink counts only when the height of the ink differs by at most 4 px of the node, and outside stacks of equal texts.
- When almost everything moved down, including the first layer, and the capture is taller than the node, a conditional warning comes first. The lines stay.
- `all within 1 px` appears only when all spacings were checked. If not, the output counts the `unknown` ones.
- `--ignore` removes the spacings that the layer, or something inside it, limits.

### Density

Above 8 million pixels in the design, the capture is reduced by a whole number, to 1x or a little more.

## Measures

### How the bench works

The frames come from the public files Simple Design System and Auto Layout Playground. The built screen is an HTML page with flexbox, made from the tree of the node, in headless Chrome. The text reflows. The truth is the difference of position in the DOM, between the changed screen and the equal screen.

- **Identical image**: the image of the design takes the place of the capture, at 1x, 2x, 2.625x and 3x.
- **Reflow**: the Chrome screen, without a change, against the design, in Inter (1x, 2x and 3x) and Roboto (2x).
- **Changes**: a padding or gap changes by 2, 4 or 8 px. The design is the one of the engine, or the Chrome screen without the change.

A line is false when nothing changed there, or when the value is wrong by more than 1.5 px.

### 35 frames used in the development

| Case | Checked | False lines |
|---|---|---|
| Identical image, 4 densities | 61% | 0 |
| Inter, 1x, 2x and 3x | 39%, 44% and 41% | 0, 3 and 2 |
| Roboto, 2x | 30% | 5 (3 with `estimate`) |

Changes: 133 detected of 240 (55%), and 2 false lines. Both are from a frame in which Chrome and the design differ by 46 px.

### 18 drawn frames, without tuning

| Case | Checked | False lines |
|---|---|---|
| Identical image, 4 densities | 40% | 0 |
| Inter, 1x, 2x and 3x | 32%, 34% and 33% | 0, 0 and 1 |
| Roboto, 2x | 21% | 0 |

Changes: 55 detected of 102 (54%), and no false line.

### The price of the omissions

The first version accepted more fits. In the 35 frames, it checked 85% on the identical image and detected 68% of the changes. It gave 46 false lines in the changes and 26 false lines without `estimate` in Roboto.

### 15 frames drawn by the reviewer

| Case | Checked of 987 | False lines |
|---|---|---|
| Identical image, 1x, 2x, 2.625x and 3x | 518, 522, 523 and 537 | 0 |
| Inter, 1x, 2x and 3x | 229, 317 and 261 | 0, 0 and 1 |
| Roboto, 2x | 212 | 0 |

Changes, with the design of the engine: 54 detected of 131 (41%), and no false line. With the Chrome screen as the design, 2 lines take a padding for a gap.

### Time and memory

Whole CLI, with the engine, on a computer with 7 GB of RAM. The time changes with the load of the computer.

| Capture | Spacings | Time | Peak memory |
|---|---|---|---|
| Without `--spacing`, 3600×6735 | 0 | 1.8 s | 450 MB |
| 3600×6735 at 3x, identical image | 170 | 9 to 14 s | 450 MB |
| 3600×6735 at 3x, Chrome screen | 170 | 12 to 17 s | 800 MB |
| 1735×5674 at 1x | 296 | 19 to 33 s | 590 MB |

Without the density limit, the 3x capture took 17 s and 1.2 GB. The search in JavaScript is most of the time. The limit does not change a capture at 1x.

Loss of the limit:

- In the 10 frames above 8 million pixels at 3x, the identical image checks 630 spacings instead of 632. With changes, it detects 12 of 34 instead of 15.
- In 7 frames with 542 spacings, in Inter at 3x, the checked ones fall from 220 to 160.

## Limits

- **Equal cells side by side can still give a wrong line.** Both sides of a cell can fit the equal cell next to it and confirm each other. In `562:13945` at 2x, with a gap 8 px larger, one line says `+101`. A large difference near equal items deserves doubt.
- A capture of a real device, a background image and a dark theme were not measured.
- Text columns that move horizontally stay unchecked. The footer of Simple Design System, with the columns 40 px to the right, is the case in the tests.
- `review` checks less than half of the spacings on a screen with reflow. `no differences found` is not proof.
- Another renderer can move the ink by 1.5 px, which is over the tolerance.
- A container as thin as the band does not show which side grew.
- The band of a container also sees the content that enters it. So the difference can appear on the opposite side.
- `review` checks only the spacings that `measure` lists.
- A change larger than 64 px in a single spacing leaves the next layers unchecked.
- An image that grows with its frame can fit in the old place. So the line shows only a part of the change.

## Alternatives

- **Lower the threshold of `compare-image`**: it still does not say how many px, and it gives false alarms.
- **Center of the ink for every layer**: a neighbor in the window changes the center.
- **An image library**: the correlation in JavaScript fits in the time, without a new dependency.
