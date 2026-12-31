# For a web page, `review` reads the place of the elements and not an image

`review` takes a PNG or a page tree. The page tree is a JSON file with the box of each text, image and painted element. A script that `review --page-script` prints gives it, in the browser of the person. underpeel opens no browser and no network.

The search in an image (ADR 0006) checks less than half of the spacings and sees about half of the changes. The browser knows the place of each element, whatever the font and the color are.

## Method

1. The design gives what a person sees: texts, images and painted boxes. A layer with only shapes is one image.
2. The two lists are aligned in order, by dynamic programming. An equal text decides first. Then the place, the height of the line, the size and the box around it decide. Pieces of one text side by side count as one text.
   A pair is sure only when each other way to align the lists, with another element for that layer, is worse by a margin. With an item more or less in a list, two ways tie, and the pair is not used.
3. A painted box is the smallest difference of area among the ones with the same things inside, and nothing else.
4. Each spacing of `measure` gets the value of the same two sides in the page. A difference above 1 px is a line.

`src/page-script.ts` has the script, `src/page.ts` checks its file, `src/pair-page.ts` finds the layers and `src/check-page.ts` compares. The last two are pure.

## Decisions

A false line costs more than an unknown one, because the agent changes the code.

- Below 60% of the layers, nothing is compared: the page has other content, and each value would be a guess.
- A spacing is unknown when another text, image or box is between its two sides, or when they do not face each other.
- A text with another width says where it is only on the side that it is aligned to.
- A flexible space next to a text of another size is unknown: it takes what the text leaves.
- In a row where a text has another height, the bottom space of each card is unknown: the row can stretch the card.
- The script records only the part of an element that is visible, and refuses a page that is not at its start: a bar that stays in its place would be over the content.
- The node is always the page, or the element of the selector, and never a box found inside.
- The two values come from other sources: the design gives the box of a text, and the page the box of its lines.

## Measures

The pages are the React components of [Simple Design System](https://github.com/figma/sds) (commit `05525f7`), in headless Chrome, against the public `.fig`. In each page, one padding or gap changes at a time, by 2 to 8 px. Then the texts change too, one in three and all. The truth is the place of the same elements in the DOM.

| Pages | Checked | Checked, other texts | Changes seen | Wrong values |
|---|---|---|---|---|
| 5 used to build the method | 50% | 45% | 69 of 99 | 0 of 4,083 |
| 9 that then changed some rules | 51% | 54% | 82 of 124 | 0 of 4,100 |
| 5 that changed only one limit | 51% | 53% | 24 of 46 | 0 of 985 |

A change is seen when at least one line shows it. One more page of the first group has other content in the code, and underpeel refuses to compare it.

A harder test takes one text or image out of each page, or puts one more in, one at a time:

| Texts | Values | Wrong |
|---|---|---|
| As in the design | 5,617 | 4 |
| All changed | 5,356 | 19 |

In this test the page does not flow again, so some of the 23 are real holes that the test left. For 107 of the values, nothing says which one is right.

The code of the system differs from its own design in a few places, such as 8 px between an avatar and a name, where the design has 12.

## Limits

- One design system, one browser and pages on a desktop. A theme, a right to left page and a phone width were not measured.
- About half of the spacings stays unknown: the ends of texts, and lists with another number of items. An earlier version checked two thirds, but gave wrong values when an item was missing.
- A page with other texts and with items missing at the same time can still give a wrong value, as the second table shows. Other layouts that we did not measure can too.
- `::before`, `::after` and the inside of an `iframe` are not in the tree.
- Android and iOS have trees too, such as the ones of Roborazzi and `uiautomator`. They are not read yet.

## Alternatives

- **Open the browser from underpeel**: a large dependency, and the person already has a page open with its data and its login.
- **Match by class or component name**: the names of the code and of the design do not agree.
- **Ask the agent to compare the numbers**: the tree of one page costs thousands of tokens.
