### Thread groups

The reader puts pinned threads into named groups, as T3 Code's sidebar
does with its thread groups: in the t3 look a group is a header (chevron,
icon, name, count) over its rows, indented on a hairline. Enter or a
click on the header folds it; a folded group shows the open thread's row,
as a folded shelf does, and in place of the count the word of its
loudest member with that word's shape, on that row's ground when it
needs the reader (of members equally loud, the first that needs him,
else the one with the newest activity, wherever he put its rows). `T`
on a row opens its group menu (the workspace's
other groups, New group…, Remove from group; also "Add to group…" or
"Move to group…" in the row's "…"); `T` on a header, or its "…", opens
the group's menu (Rename…, Icon…, Ungroup…, which asks first in the
menu's place, `y` / `n`). Its items read as a thread's menu's do: an
icon each, and `r` and `i` beside Rename… and Icon…, which choose them
while the menu is open. Rename… edits the name where it stands: the
thread's title field (`pinnedtitle.js`) opens in the group's header
with the name selected, its text where the name's was, in the name's
size and weight, as tall as the header and running to its right edge,
so it covers the name, the count and the "…" and leaves the chevron
and the icon. It has no box round it and no hint under it: the key
line names it "Group name" and says "↵ Save" and "Esc Cancel". New
group… and Icon… open a one-line field under the row or header, whose
hints name their keys; a typed name that matches a group (case ignored)
joins it. Before, a group was renamed in a labelled popup over its
first row, hinted "Enter saves", then in the title's box laid over the
header from its left edge, with a hint floating under it that the key
line repeated. A row
of the list and a group's header drag with the mouse to a place the
reader picks ("A place given by hand" below). The slk look and the
terminal show no groups.

- **Where a group sits.** `pinned.Order` still ranks every thread;
  `pinned.Blocks` then draws each group's list members together, at its
  first member's place (its most urgent), or at the open thread's place
  when that is a member, so the row being read does not move when a
  sibling turns urgent. A grouped thread whose agent works stays in the
  list (`Order` keeps it out of the Working shelf), so a group does not
  split while it works. Snoozed and settled members stay on their
  shelves, flat, their group's icon and name on the row's top line.
- **The rules on a name and an icon** (`pinned.ThreadGroupName`,
  `ThreadGroupIcon`): a name is trimmed and cut to 80 characters, and
  one with a control character or a line or paragraph separator is
  refused, and so is a name that shows nothing (only format or default
  ignorable characters) or holds a bidi embedding, override or isolate
  control; an icon is one emoji (a keycap too) or one or two letters or
  digits, 16 characters at most, drawn in the text's ink, never a
  colour, and clipped at 28 px. slk refuses a page action that
  breaks them, and says why.
- **Store** (`internal/cache/pinnedthreadgroups_fork.go`). Additive:
  `agent_thread_marks.thread_group` (0 for none) and the table
  `pinned_thread_groups` (ids never reused). Every group write goes
  through `writePinnedThreads`, which writes first so it waits for another
  slk's write rather than fail, and moves the version once and every
  slk sharing the cache reads it at its next poll; a rename is one row.
  `SavePinnedThread` writes `thread_group` and `place_at` on an insert
  only, so a settle, a snooze or their Undo never changes a thread's
  group or place, and Undo of an unpin puts the thread back in both;
  `PlacePinnedThread` is the one write of the two. An older slk's
  statements name their columns: its upsert leaves the group, its
  insert writes 0, its unpin deletes the row and the membership. A
  group with no pinned thread is not listed, and the next write of a
  thread's place, of a new group or of an ungroup deletes it (the write
  that emptied it keeps it, for that move's Undo). That next write may
  be another slk's, and a build from before the row was kept deletes it
  with the move itself, so the Undo's own write,
  `PlacePinnedThreadBack`, carries the group as the move's record holds
  it and makes the row again when it is gone: the same id, name, icon
  and place.
- **slk** (`internal/ui/pinnedthreads_groups_fork.go`). The groups load
  and reload with the pins; a thread whose group slk does not know draws
  ungrouped. Moving a thread in or out of a group, Ungroup, a rename and
  an icon change slk's state at once, then write, then read the store
  again; a new group draws when that read lands. A thread moved in or
  out of a group, from the menu or by a drop, shows the notice the other
  moves show ("Moved to Kiosk launch", "Moved out of Kiosk launch") with
  Undo: both end in one function (`placePinnedThread`), and New group…
  shows the same notice at once, before the store names the group.
  Ungroup, a rename and an icon show none. The store's side is an
  optional interface (`PinnedThreadGroupService`), so a store without it
  refuses every group action.
- **The page** (`pinned.js`, `internal/gui/pinnedgroups.go`). Whether a
  group is folded is the page's own, kept in a cookie by workspace and
  group, as the look is; the shelf that is open (Working, Snoozed,
  Settled) is kept the same way, by workspace, so a reload shows the
  sidebar as he left it. The field's keys are its own (no letter is a
  sidebar key), and the Enter that ends an input method's word saves
  nothing. A header or row slk draws in a new place is refused for
  400 ms, and a group menu or the field that closes uncovers what it
  covered. The reader's own fold is judged as the reader's shelf toggle is: the
  header now reads otherwise and the rows below it moved, so each waits
  the still time (still rule A) (`tools/pagetest/groups.mjs`).
  Ungroup has no Undo, so its question opens on "Keep the group" and a
  key on "Ungroup" within the still time of the question is refused
  (`slk.keyStill`); a key on the row or header within 400 ms of the
  field giving the keyboard back (a second Enter) is refused too.
  A member row has a row's own Snooze and Settle buttons; a header has
  none, as no move acts on a whole group. A header's words take its
  whole width and give way to its "…" only while it shows, as a row's
  title does.
- **A place given by hand** (`internal/pinned/place.go`,
  `internal/ui/pinnedthreads_place_fork.go`, `pinneddrag.js`; the drag
  itself is `dragrows.js`, which the lists of Folded messages' rules
  share: see "Moving a rule" there). The reader
  drags a row of the list, or a group's header, to a slot between two
  rows; a row dropped on a group's header or between its rows joins the
  group, and one dropped outside leaves it. What is stored is one time,
  `place_at`, on the pin or on the group (Unix nanoseconds, 0 for none;
  `agent_thread_marks.place_at`, `pinned_thread_groups.place_at`), on
  the scale the list already sorts by: a row sorts at its place when it
  has one and at its newest activity when it has not
  (`pinned.ListAt`), and a placed group's rows sort together at the
  group's place, each at its own among them. A drop between two rows
  stores the time halfway between theirs, at the top of the list the
  time of the drop, at the end a second under the last row
  (`pinned.PlaceBetween`). So one drop writes one row, every row the
  reader never placed keeps flowing by activity, and with no place
  stored the order is what it was. A place lasts until the row is
  dropped again or its menu's "Put back in activity order" gives it up
  (on a group's menu too); a reply in a placed row no longer lifts it.
  The rows that need the reader stay above the list in slk's order
  whatever is stored, and a group with such a row still rises: a place
  does not bury "Waits for you". A drop there is kept for when the row
  needs him no longer, and the notice says so. One case does draw such
  a row under rows of the list, by a rule older than places: a group's
  block is drawn where the open thread's row is when that row is a
  member (`pinned.Blocks`, so the block of the thread being read keeps
  its place). So with the open thread's row dragged into a group that
  holds a row that needs him, the whole group is drawn at the open
  row's slot, among the list's rows, while that thread stays open.
  - *The page names rows, never a time.* `place-thread` carries the
    group and the keys of the rows over and under the slot;
    `place-thread-group` the same for a group. slk finds the slot in the
    list as it draws it now and refuses the drop when the two are no
    longer neighbours ("The list changed. Drag again."), so a drop aimed
    at a list that moved lands nowhere. It also refuses a slot among the
    rows that need the reader (a slot between rows: a drop on the header
    of a group that holds such a row joins the group, under its rows
    that need him, and the page gives that header no slot over or under
    it, so its whole height takes the row), a row on a shelf, a group whose every
    row is on one (its drop and its "Put back in activity order": no
    header draws to ask either from, and the notice would have no row
    to ring or to undo by), and a drop while the order is frozen after
    a socket gap.
  - *Two rows with no time between them* (under two nanoseconds apart:
    about forty drops into the same gap) still take the drop:
    `pinned.MakeRoom` gives the entries beside the slot new places that
    keep their order, and the store writes them with the drop in one
    transaction or writes nothing (`PlacePinnedThread`'s `room`). It
    moves entries the reader placed, the fewest that reach a gap with
    time to spare, under the slot or else over it, so a row he never
    placed keeps following its activity; only between two rows he never
    placed that sort at one time does it place the row under the slot.
    Undo gives each of them its place back where it still holds the one
    the drop gave it.
  - *The write rule.* The release posts from inside the press's own
    `pointerup`, an event of the reader's press act, so `slk.mayWrite`
    passes with no exception; `pointermove` only draws. slk drawing the
    list in another order while the button is down ends the drag with
    the same words and nothing sent; a draw that leaves the order as it
    was (the minute's tick) keeps it, and the release is then still the
    drop: once a press is a drag, the page's press gate judges neither
    its mouseup nor its click against the row it pressed
    (`slk.pressDrags`), so new words on the held row (its age, a reply)
    do not make the release say "The page moved. Click again." Esc, the
    window losing the focus or changing size, and the browser taking the
    pointer away (`pointercancel`) end it too. The click the browser makes of the
    release is swallowed, so a drop opens nothing; a press that moves
    under 6 px is the click it always was (T3 Code's distance). Only the
    mouse drags: a finger scrolls (`tools/pagetest/sidebar-drag.mjs`).
  - *What shows.* What is held stays in its place, dimmed in a dashed
    box (a group is one box round its header and its rows), and a chip
    with its title sits at the pointer's height, 8 px past the sidebar's
    right edge while the pointer is over the sidebar, so it covers
    nothing of the list, and 12 px to the right of the pointer past that
    edge (to its left near the window's right edge). The slot is a blue line
    with a ring at its left end, inset when it is inside a group; a
    group that would take the row has a 2 px blue box, the same open or
    folded. The line stays inside the list he sees: a slot whose edge
    lies past the list's visible part (the row under the pointer is cut
    by the list's edge, as while the list scrolls under a row held
    there) has its line at that edge, where before it showed no line.
    Where a release would do nothing the pointer is the no-drop
    sign and the chip is at half strength. Letting go among the rows
    that need the reader says why nothing moved, in the refusal's place
    and words; over a shelf or off the sidebar, and on Esc, nothing is
    said. While a row is held the key line names Esc Cancel alone (what
    it still said of an earlier move goes when the drag starts), after
    "Sidebar": the drag takes every key, so the sidebar has the keys
    and wears their mark until the release, wherever the keyboard was
    (`haskeys.js`; before, the line named the thread, whose keys did
    nothing and whose Esc this was not). The
    keys of the sidebar and of the columns do nothing, and no row or
    header shows its hover buttons, so every title keeps its resting
    width. After a drop into
    a folded group the ring is on the group's header, and after a
    group's own drop it is round the whole group, in the box the group
    had while it was held (the notice names the group,
    `PinnedNotice.RingGroup`). No row moves until
    slk draws the list again: rows sliding under the pointer, as T3
    Code's do, would be the page ordering rows, which is slk's alone.
  - *The open thread's row* keeps the slot the reader clicked it in, so
    its time may not be between its neighbours'. slk then takes the
    slot's time from the rows around it that the order did place, and
    after any drop holds the open row again where the order puts it now.
    A group he did not place sits where its first row sorts: a row
    dropped on its header gets a time between the block above and that
    first row, so the group does not move.
  - *Undo.* The notice of a drop ("Moved", or "Moved to ‹group›" and
    "Moved out of ‹group›", over the title and "· stays here": a placed
    row stops following its activity, and the notice is where he learns
    it; for a row that needs him "Placed for later" over the title and
    "· still needs you", for a group with such a row "· a thread needs
    you") has Undo, the same `undo-thread-move`. Its two lines are one
    line each: a long group name is cut after slk's words, and the title
    is cut for the words after it, which never are
    (`pinned.PlaceNotice`). Of Undo:
    the move's record holds the group and place from before, and
    whether the move took the last thread out of the group
    (`pinnedGroupLeft`); Undo is refused once the row changed again.
    - *A group the move emptied* may have lost its store row since: the
      store keeps the row only until the next write that drops empty
      groups (a thread's place, a new group, an ungroup, of any slk on
      the cache), and a build from before the row was kept deletes it
      with the move. Undo's write (`PlaceThreadBack`) carries the group
      as the record holds it and makes the row again: the same id,
      name, icon and place. Undo of an unpin that emptied a group makes
      it again the same way, after the save that pins the thread. It
      used to answer done and leave the thread out of the group: the
      store refused the place's write, and the unpin's Undo pinned the
      thread with the id of a group that was no longer there, which
      draws in no group.
    - *A group that kept a thread* after the move and holds none now
      went on purpose: it was ungrouped, or a later move emptied it.
      Undo is refused before anything is written ("That group is gone,
      so the move was not undone."), and makes no such group again.
      When the ungroup was another slk's and slk has not read the store
      yet, its write names the group by id alone, the store refuses it,
      and the page's Undo fails with the same sentence ("The page's
      answer waits for the write").
    - *A group slk does not know* is one that is gone, whose id a row
      still holds: Undo of an unpin writes the row as it was, and its
      group, having kept a thread, may have been ungrouped meanwhile.
      slk draws such a thread in no group, so a move of it leaves no
      group, and Undo puts it back in none, with the place it had. Undo
      used to write the gone id, which the store refuses. That holds
      only while slk's last read of the groups worked. When it failed
      (`groupsListFailed`) slk knows no group though each may be there, so
      the move's record keeps the id and Undo writes it back: the store
      puts the thread in its group again, or refuses when the group
      really went.
    - *Accepted.* A group made again can share its name with a group
      made meanwhile, as a rename can already make two of one name. It
      returns under the name it had at the move, though it was renamed
      elsewhere before it went. Its `created_at` is the time of the
      Undo; no build reads that column.

    `TestPlaceThread_UndoIntoAGroupThatIsGone`,
    `TestPlaceThread_UndoPutsTheThreadBackInAGroupAnotherSlkDeleted`,
    `TestPlaceThread_UndoDoesNotBringBackAGroupAnotherSlkUngrouped`,
    `TestPlaceThread_UndoOfADragOfAThreadWhoseRowHoldsAGoneGroup`,
    `TestPlaceThread_UndoOfADragWhileTheGroupsWereNotRead` and
    `TestUnpin_UndoPutsTheThreadBackInTheGroupTheUnpinEmptied` hold it
    for slks of this build, and `TestAcrossBinaries`'s Undo sentence
    beside each older build, for a place and for an unpin.
  - *Rejected.* A stored rank or a fractional index per row: every row
    would then hold a fixed place, and the list would stop following
    activity for rows the reader never touched, or slk would need a
    second ordering to merge the two. Refusing a drop between two rows
    with no time left between them ("Those two rows are too close for
    one between them"): it named a cause he cannot see and asked for
    something he did not want. A
    place that expires at the row's next activity: he would drop a row
    and watch the next reply undo it. Drops on or out of the shelves:
    Settle and Snooze are one click on every row, and a slip while
    reordering would settle a thread. Order among the rows that need
    him, and inside a shelf: there the order is the meaning.
- **Rejected.** T3's fixed place for groups above the ungrouped rows: it
  can bury an ungrouped "Waits for you". T3's 18 colours: colour by
  group invites red against green.
  A copy of the group's name on every member, as T3 keeps it: a rename
  would be a write per thread. Moves on a whole group (settle, snooze,
  unpin from the header): each would need one Undo for many rows.
