## A commit takes out only what it changed

  - **A commit takes out only what it changed** (`slk.keyed`, page.js).
    Every list a commit of slk's draws again goes through one keyed
    update: the channel's and the thread's messages (`slk.swap`), the
    Threads, Activity and Drafts views with their header (`views.js`),
    the Inbox, the channel list's sections and rows (`list.js`), the
    presence menu's rows and the message shortcuts. Each element of the
    new drawing is matched by the name it has in slk's data (a message's
    id, a view row's `data-key`, a list row's `data-id`, a presence row's
    kind and label, a shortcut's app and action; one with no name by its
    tag and its place among its kind). An element whose drawing did not
    change stays the same element in the page, moved by `insertBefore`
    only where the order changed; one that changed is replaced; a part
    named as holding rows (a view's group, a list section, a presence
    group) stays and is brought up to date in place, its attributes set
    and its children matched in turn, and what the page put in it (the
    Jump to button at the list's top) stays where it is. A drawing is
    compared with the copy
    the page drew (`drawn`), so the page's own marks on an element (the
    selection, a question, a row's wait mark) are no change; what the
    page puts on an element it now takes off itself, where the list
    drawn whole took it off before (the workspace button in the list's
    name goes when slk is signed in to one workspace). A view row's
    buttons (`mark`) are built once and kept while the keys that apply to
    the row stay the same. Chrome sends no click for a press whose
    element left the page, and the page refuses such a press, so an
    element slk did not change must never leave: before, the views, the
    Inbox, the channel list, the presence menu and the shortcuts were
    drawn whole on each commit of their part, and a press on a row or a
    row's button while anything came (someone typing, a count on another
    list row, a message in the other column) was refused, with nothing
    of what he pressed changed. The channel's and the thread's messages
    were kept already (`slk.swap`, 7d641633); they now go
    through the same update. An open question lives inside its message
    (`ask.js`): it stays while its message does, and goes back under the
    new element when slk drew the message anew (where it ends if what it
    asks about changed). It was taken off and put back on every commit:
    that took out what his button was on, and while it was off the
    content was shorter, so the browser pulled a stream near its bottom
    up, which the page gave back with a write of its own beside the keep
    (`keepPlace`), a second writer of the stream's scroll in one frame.
    The keep is again the one writer of a stream's place in a commit.
    The other marks slk's redraw clears and applies on the messages
    bring themselves up to date in place too, where they took off and
    put back: a note stays while it is current (`noteMark`,
    page.js), a long card's fold row stays while the card's fold and
    the column's width are the same (plans.js), and the Deleting,
    Editing and Saving words beside a name are set by `slk.retag`,
    which adds or removes only the word that changed (delete.js,
    edit.js). More's menu and the reaction picker were never taken off;
    they are placed again in apply. What a mark's `clear()` still
    removes is named in `static.mjs` with its reason (none of it is in
    a stream: the agents' pills inline in a replies line, a Block Kit
    button's Sending word, a deleted thread's gone state, the column
    headers' controls).
    `commit-keeps.mjs` marks every element of each message or row in the
    nine lists, gives one commit (its own list's: a message or a row
    landing, another edited or removed, a count, a presence;
    and another part's: the typing line, a list count, a message in the
    other column) and fails for any element of a message or row the
    commit did not change that leaves the page, even if put back; and
    presses a message's text, link, reaction and Block Kit button, a view
    row and its button, a list row and the Jump to button, a presence row
    and a shortcut while
    each commit lands: one whose element stayed under the pointer does
    what it does with no commit, and one the commit changed is refused.
    `question-stays.mjs` opens the confirm question at the stream's end
    and in its middle, and with nothing open, and gives a message above
    edited longer, the asked message deleted, and both in one commit:
    what he reads stays within 1 px, a stream at its newest stays there,
    the question's element never leaves the page while its message
    stays, and no write of the stream's scroll comes from `ask.js`; with
    a long card's fold row, a note and the question open on
    messages near the end, a message landing or an edit above takes
    none of them out.
    `static.mjs` holds every `replaceChildren`, `replaceWith`,
    `innerHTML` and removing loop on a list of messages or rows to
    `slk.keyed` or to a named list with its reason, and names every
    element the page puts in a list `slk.keyed` merges in place (the
    Jump to button), so a new one is not forgotten. Known fault: the
    pins and bookmarks list is still drawn whole when slk reads it again,
    for each row carries its index (`data-i`, pins.go) in its drawing, so
    a pin added above changes every row below; keying it needs the Go
    side to leave the index out. Rejected: a morph that patches every
    element in place (an element whose meaning changed would stay the
    same element, and a press on a reaction whose label changed would act
    on the new label; the page refuses a press whose element is not the
    one pressed); holding slk's commits while his button is down (a long
    press would hold slk's data, and a commit in a press is judged by
    his keys' rules already); matching by name and comparing text only
    (an attribute such as `aria-current` would not count as a change).
