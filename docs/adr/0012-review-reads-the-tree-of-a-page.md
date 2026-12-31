# For a web page, `review` reads the place of the elements and not an image

`review` takes a PNG or a page tree. The page tree is a JSON file with the box of each text, image and painted element. A script that `review --page-script` prints gives it, in the browser of the person. underpeel opens no browser and no network.

The search in an image (ADR 0006) checks less than half of the spacings and sees about half of the changes. The browser knows the place of each element, whatever the font and the color are.

## Method

1. The design gives what a person sees: texts, images and painted boxes. A layer with only shapes is one image.
2. The two lists are aligned in order, by dynamic programming. An equal text decides first. Then the place, the height of the line, the size and the box around it decide. Pieces of one text side by side count as one text.
3. A painted box is the smallest difference of area among the ones with the same things inside, and nothing else.
4. Each spacing of `measure` gets the value of the same two sides in the page. A difference above 1 px is a line.

`src/page-script.ts` has the script, `src/page.ts` checks its file, `src/pair-page.ts` finds the layers and `src/check-page.ts` compares. The last two are pure.

## Decisions

A false line costs more than an unknown one, because the agent changes the code.

- Below 60% of the layers, nothing is compared: the page has other content, and each value would be a guess.
- A spacing is unknown when another text or image is between its two sides, or when they do not face each other.
- A text with another width says where it is only on the side that it is aligned to.
- The two values come from other sources: the design gives the box of a text, and the page the box of its lines.

## Measures

The pages are the React components of [Simple Design System](https://github.com/figma/sds) (commit `05525f7`), in headless Chrome, against the public `.fig`. In each page, one padding or gap changes at a time, by 2 to 8 px. Then the texts change too, one in three and all. The truth is the place of the same elements in the DOM.

| Pages | Checked | Checked, other texts | Changes seen | Wrong values |
|---|---|---|---|---|
| 5 used to build the method | 69% | 65% | 83 of 99 | 0 of 5,704 |
| 9 that then changed three rules | 76% | 74% | 90 of 96 | 0 of 3,863 |
| 5 that changed only one limit, to a safer value | 61% | 63% | 34 of 46 | 0 of 1,181 |

A change is seen when at least one line shows it. In two more pages, the code has other content than the design. underpeel refuses to compare them as they are. In one of them it compares some of the changed pages, and those values have no truth to check.

The code of the system differs from its own design in a few places, such as 8 px between an avatar and a name, where the design has 12.

## Limits

- One design system, one browser and pages on a desktop. A theme, a right to left page and a phone width were not measured.
- About a third of the spacings stays unknown. Most are the ends of texts.
- `::before`, `::after` and the inside of an `iframe` are not in the tree.
- Android and iOS have trees too, such as the ones of Roborazzi and `uiautomator`. They are not read yet.

## Alternatives

- **Open the browser from underpeel**: a large dependency, and the person already has a page open with its data and its login.
- **Match by class or component name**: the names of the code and of the design do not agree.
- **Ask the agent to compare the numbers**: the tree of one page costs thousands of tokens.
