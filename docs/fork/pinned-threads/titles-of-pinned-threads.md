### Titles of pinned threads

A pinned thread's row, the thread view's header, the tab's title and
the notices show a short title in place of the root's first line, as
T3 Code titles its threads and as slk titles a herdr tab. Owns
`internal/pinned/titles.go` (`TitleOf`, `CleanTitle`,
`TypedTitle`), `internal/cache/pinnedthreadtitles_fork.go`,
`internal/ui/pinnedthreads_titles_fork.go`,
`internal/gui/pinnedtitles.go`, `cmd/slk/pinnedtitles_wiring.go`,
`internal/gui/assets/pinnedtitle.js` and `pinnedtitle.css`, and
`tools/pagetest/pintitles.mjs` with `fixture/pintitles`, written by
`TestPinnedTitleFixtures`.

- **One generator.** The title is the herdr tab label's: the same
  `tablabel.Client.Relabel`, the same transcript (`retitleTranscript`,
  with the review-open line), the same hints, and the task id kept as
  the tab shows it ("[RENT-31] weekend refund deposit wording"). A label
  this process already made for the thread (the herdr flow) is reused
  with no second call. It needs the label model, not herdr:
  `herdr.tab_name_model` set, and a key or the host's ant login. In a
  herdr pane `wireAgentTabLabeler` installs it beside the tab label;
  with no herdr client (slk gui, a headless slk) `wirePinnedAssists`
  installs it with the agent status judge (one hook in
  `cmd/slk/main.go`). Without the model slk asks nothing and the menu
  has no Auto rename.
- **Stored once, shared.** Four additive columns on
  `agent_thread_marks` with defaults (`auto_title`, `typed_title`,
  `title_asked_at`, `title_failures`), so an older binary's statements
  still work. The
  upsert of a move (`SavePinnedThread`) never writes them; Undo of an
  unpin puts them back; unpin deletes them with the row. Titles are
  written through `writePinnedThreads`, so every slk process that
  shares the cache reloads them.
- **What shows.** `TitleOf`: the reader's typed title, else the
  model's, else the root's line. The root's line stays the row's and
  the header's tooltip. Both titles are untrusted text and keep the same
  characters: bidi embeddings, overrides and isolates (U+202A–202E,
  U+2066–2069) and line separators (U+2028, U+2029) are dropped, as the
  reader cannot see them in the field; a title with no visible character
  (spaces, zero-width characters, lone combining marks) is none, so the
  row shows the next. `CleanTitle` also keeps the model's first line,
  drops control characters and cuts it to 80 characters; `TypedTitle`
  refuses a control character or more than 80 characters. Every place
  escapes the title and shows it in its own direction
  (`unicode-bidi: plaintext`), Jump's pinned rows too.
- **Where it goes.** Everywhere the page names the thread, and herdr's
  agent sidebar entry for a pinned thread that needs the reader (its
  title, through `Facts.Title`). Never the herdr tab label: that stays
  the tab label flow's, which a typed title does not change.
- **When slk asks.** When a thread is pinned, and for a pinned thread
  with no title when its facts load, so existing pins get titles with
  no action. One request at a time per process; one with no answer
  after a minute is taken for lost. The claim rule: before asking, a
  process sets `title_asked_at` to now in one `UPDATE` that only matches
  a row with no title and a claim older than the wait; the one whose
  update changed the row asks, the others wait. The wait is an hour,
  doubled for each request after the first that ended with no title (a
  failure, an empty answer, nothing to send), up to a day: a model that
  keeps failing is asked 11 times in a week per thread, by all slk
  processes together, not 168. A failure leaves the row as it was. A
  title that lands under a typed one is kept, unseen, for when the
  reader empties his, which also clears the failures.
- **Asked by name.** The row's "…" menu: Rename… (`r`) opens a field
  over the title, Enter saves, Esc cancels, an empty title goes back to
  the model's (slk asks if there is none); Auto rename (`a`) asks again
  at once, whatever the wait, replaces a typed title, and the newest
  request wins, as `:retitle`. A thread slk has not cached is read from
  Slack first; an Auto rename that ends with no title, or with nothing
  to send, says "Auto rename failed. The title stays." in the sidebar's
  notice. Until the title or that notice lands the row is busy
  (`PinnedRow.Retitling`): its state's slot says "Naming…" beside an arc
  that turns, so a slow request and a press that did not register look
  different, and the title under it does not move. For the still time after the field closes a key is not the
  row's: a second Enter does not open the thread.
- **In place.** A thread's row is applied in place (`pinned.js`,
  `holdsRows`): a title that lands changes its `.ttl` alone, the row
  keeps its element, height and place, and its label to the press judge
  is its tooltip, the root's line. A press on its way to the row still
  acts on that thread; a change of the row's meaning (its rank, its
  root) is still refused.

Rejected: slk regenerating a title by itself later (a title that
changes under the reader is worse than a slightly old one); a second
generator for the page (the tab and the row would name one thread two
ways); a title kept only in the page (other slk processes and the
terminal would not see it); one `title_typed` flag over one title
column (an empty Rename could not go back to the model's title without
another call).
