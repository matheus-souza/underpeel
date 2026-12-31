# The value for code leaves out the free space

The code reproduces the size and the alignment that the design has. They make the free space (`free`) again. If the written value includes the `free`, the screen adds that space twice.

`apply` is the value to write in code:

1. The base is the visual spacing minus all `free` parts, of the children and of the edge. It is the sum of padding, gap and position. The rule also holds for negative `free`, which comes from content that leaves the box.
2. A profile discount first takes the positive `free` of its own side. Only `max(0, discount − max(0, free))` leaves the base.
3. With `--platform`, `apply` appears on every line. Without `--platform`, it appears when it differs from the visual spacing, or when there is component padding.

The discounts and the `free` do not change the visual spacing or the parts. `audit` and the validation keep using the visual spacing.

At the edge, the `free` of the container leaves the base, but does not absorb the discount. The inset that the component has in code is inside the box of the child. The free space of the container is outside that box.

## Padding that does not fit in the box

The declared padding does not pass the distance from the box to the next box. A button of 40 with a padding of 16 and a text at 11 from the edge has a padding of 11. Without this rule, the negative `free` goes back into `apply`, and the written value breaks the screen.

- The rule holds at each level, in the child and at the edge of the container.
- A difference of up to 0.5 px is noise of the boxes: the declared value stays.
- When the content leaves the box, the padding is 0 and the negative rest is still `free`.
- `audit` does not judge this line, because the size of the box sets the space.
- When the box of the component of the discount is squeezed, the discount takes at most its padding. A squeezed frame around it does not limit the discount.

## Component padding

Without a profile, underpeel does not know how the code makes the box of the component. The value between boxes is right whenever the code reproduces the box, by its padding or its size. So it is the recommended value.

`28 = 12 padding in component Button + 16 gap → apply 16 between boxes, 28 without them`

- Component padding is the padding inside the box of the outermost component on that side.
- The value between boxes is the visual spacing minus the `free` and minus the component padding. A `position` follows the same calculation.
- `without them` serves only code without the box: neither the padding nor the size.
- The line has no `without them` when the size sets the inset: padding that does not fit, or a size difference inside the component.
- The `free` has no mark, because it never enters the written value.
- Between layers at the same distance, with the same padding and inset, the one with less component padding wins.
- In `--json` without a profile, `apply` is the recommended value, and `applyWithoutBoxes` is the other one. `apply` appears whenever there is component padding.
- With `--platform`, the line has no mark: the profile answers.

The first version recommended the value with the boxes (`→ apply 28, 16 between boxes`). In the calendar, a button of 40 px without padding plus the `apply` 23 shows 45 px; the right value is 1.

## Lines that change

Count in the two files of `samples/`. The visual spacing does not change on any line.

| File | Spacings | Change | Padding does not fit | Component padding | Both |
|---|---|---|---|---|---|
| Simple Design System | 10972 | 332 | 73 | 292 | 33 |
| Auto Layout Playground | 4472 | 114 | 108 | 36 | 30 |

- A line with padding that does not fit shows the real padding, without the negative `free`.
- A line with component padding gets the mark `in component` and the value between boxes.
- Of the 328 lines with component padding, 145 have only the value between boxes.

## Child placed by position at the edge

An absolute child can be closer to the edge than the content in the flow, such as the close button of a dialog. A single line per side hides the padding of the content. So, in a container with Auto Layout:

- Each side has a line for the closest child in the flow.
- The absolute child has its own line when it is more than 0.5 px closer, or when there is no child in the flow.
- The distance from the edge to its box is the `position` part. The design declares it: it enters `apply` and is neither `free` nor `padding`.
- The JSON has `position` only on that line. The profile chain of each line looks only at the children of the same group.
- Without `--all`, the line of the flow on that side is there too. Alone, the line of the absolute child looks like the padding.
- A container without paint has no edge lines. It has these two only on a side where the absolute child hides a declared padding, its own or one inside the flow, such as the floating label of a text field. `review` leaves them out: an image does not show the edge of that container.
- `audit` does not judge this line, because a position is neither padding nor gap.

The inset that a container without paint passes to its parent does not change: the closest child counts, absolute or not.

Between children at the same distance, the one with more padding wins and, after that, the one with the larger inset. The order of the layers does not change the result: between two that are equal in all, the line names the first one in reading order.

## Alternatives

- **`→ apply 28, 16 between boxes`**: the first number is wrong for every box with a fixed size.
- **`→ apply 16 with its box, 28 without`**: with two components on the line, "its" is ambiguous.
- **The skill tells the agent to subtract the `free`**: each reader repeats the calculation, and the profile can take the same space twice.
- **Take the whole discount after the `free`**: an icon box larger than its drawing loses the space twice. In `12 = 8 gap + 4 free in Icon`, with `right: 4`, the result is 4 instead of 8.

## Consequences

- `auto gap` and `derived gap` stay in `apply`: they are gap, not `free`.
- A discount that the `free` absorbs does not create a conflict. There is a conflict only when the discount takes the result below zero.
- The chain can have the `free` outside the component that has a profile. The rule does not separate this case and treats all the `free` of the side as absorption.
