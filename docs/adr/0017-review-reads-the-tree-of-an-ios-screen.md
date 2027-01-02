# For an iOS screen, `review` reads the tree of XCUITest

`review` takes the text that `XCUIApplication().debugDescription` gives and turns it into the page tree of ADR 0012. The layers are found and compared in the same way. The app needs a UI test, and no library. A file is known by its content, because Compose also gives a `.txt` (ADR 0016).

`src/ios.ts` reads the file. underpeel does not run Xcode.

## Decisions

As in ADR 0016, what the tree hides is unknown, and not a guess.

- **The places are in points and have no touch target**, so no density and no rule for the touch are needed.
- **SwiftUI leaves the padding of a view without a background out of its box.** When the given view ends where its content does and is not as wide as the node, its left and its right come from the first view around it as wide as the node. That view can have other things above and below, so the top and the end are unknown. Without such a view, all the edges are.
- **A SwiftUI button is one element.** It is a box and a text with the same place, and the space between the two is unknown. When it is almost a square, it can be an icon too.
- **A text, a field or a button can have a padding inside its box**, so a smaller space next to it gets the mark `or a padding in the view`.
- **A vertical list that is not at its start is refused.** In a horizontal one, the left and the right of the items are unknown. A list moved when its content starts before it, or when its bar says so: an app can hide the bar.
- **The end of a list is unknown**: it is the end of its place, and not of its content.

## Measures

The two public screens of ADR 0016, in SwiftUI and in UIKit, in the simulator of an iPhone SE with a width of 375 points. Each of 12 changes moves one space by 4 to 8 points.

| Screen | Checked | Changes seen |
|---|---|---|
| Footer, SwiftUI | 29 of 32 | 6 of 6 |
| Footer, UIKit | 30 of 32 | 6 of 6 |
| Form, SwiftUI | 2 of 21 | 2 of 6 |
| Form, UIKit | 18 of 21 | 4 of 6 |

Without a change, no line was wrong, and no line had the mark of the padding.

## Limits

- Two screens of one design system, one device and one version of iOS.
- The description is made for a person to read, and Apple can change its form. underpeel then says that the file is not a tree.

## Alternatives

- **`snapshot().dictionaryRepresentation`**: it has the same data in a fixed form, but the test needs more code to write it as JSON. It is the way out if the text changes.
- **Accessibility Inspector**: it has no command that gives its tree.
