## Sibling rules name the elements they follow

A rule of the page whose subject is any element in a sibling relation
(`.body > * + *`, `li > p + *`) makes Chrome restyle the whole parent
of every element put in or taken out anywhere on the page: a message
replaced in the middle of a 1,000-message conversation (slk.swap puts
in a message whose reaction, edit or reply count changed, page.js)
restyled about 40,800 elements, about 50 ms of the page thread, and a
reaction arriving cost 28 to 30 ms of layout, where the restyle ran.
So `X > * + *` is written `X > :where(:not(:first-child))`, which
matches the same elements with the same specificity, and the panel's
`li > p + *` names the paragraph by a class:
internal/markdownhtml gives a list item's own paragraph `md-item-p`,
and `p:where(.md-item-p, .md-raw)` is every paragraph it puts directly
in a list item (a Markdown paragraph, or raw HTML's), at the old
specificity. A message replaced or taken out now restyles 0 to 4
elements, and a reaction's layout is about 4.7 ms. A message put in
above the first (older messages coming in) still restyles about 4,100:
the first child changing schedules the sibling rules' descendant sets
on the parent (each p, li, ul, ol and kbd under it). Held by
`tools/pagetest/message-change-restyle.mjs`. Measured and kept: the
app home's `.hblock > * + :is(p, ul, ol)`, whose subject names its
types; rewritten, a message put in first restyled the same.
