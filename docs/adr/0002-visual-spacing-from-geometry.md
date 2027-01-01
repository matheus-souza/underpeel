# Visual spacing comes from geometry, and padding only explains it

underpeel calculates the visual spacing from the final boxes of the painted nodes. The declared values of padding and gap explain the sum, but do not produce it.

The declared value alone is not enough. A child with a fixed width or an alignment creates space that no field declares. The output shows this part as `free`, in the inset and at the edge of the container.

Each gap between siblings says where it comes from (`gapSource`):

- `declared`: the distance between the boxes matches the `itemSpacing`, with a tolerance of 0.5 px. Between lines of a `WRAP`, it matches the `counterAxisSpacing` or, without one, the `itemSpacing`.
- `auto`: there is Auto Layout, but the size or the alignment sets the distance. `SPACE_BETWEEN` is always `auto`.
- `derived`: there is no Auto Layout. The design does not declare the gap.

`isDeclared` is true when declared padding and gap make the whole visual spacing, without a negative value. Only that space is a spacing decision.

## Consequences

- A painted node ends the measure at its own box. The inner padding of a card with a background does not count for its neighbor.
- The box of a text includes the line height. The measure does not use the outline of the letters.
- Inside an icon, a shape that paints nothing does not limit a space: it gives the icon its box. The distance from that box to the drawing is `free`. Anywhere else, such a shape counts as any other, as a spacer or an empty cell. When the file does not give the values of a style, the shape counts as painted. So does a mask with a fill.
- A line of a `WRAP` counts as one box. The offset of a child inside it is `free`.
- Without Auto Layout, a pair is two siblings that overlap on one axis, without a third one between them. A sibling that covers both is a background and does not count.
- Padding appears as the design declares it. Content that passes the box creates negative `free`, and the space is no longer `declared`.
- The engine gives the final boxes without the rotation. Two siblings that overlap on the axis of the container, but not on the other one, stay out of the measure.
- The measure ignores the distances inside a drawing, made only of shapes and groups. It also ignores sections, pages, component sets and boolean operations.
- A container without Auto Layout and with more than 8 different `derived` lines shows a summary of the values. `--all` and `--json` show every pair.
- The engine does not give the `counterAxisSpacing`. A distance between lines that differs from the `itemSpacing` appears as `auto`.
- The measure ignores `GRID`.
