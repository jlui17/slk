## Files on the page

Files on the page (`internal/gui/files.go`, `filesrender.go`,
`threadpage_files_fork.go`, `internal/filedl/open_fork.go`, `files.js`,
`viewer.js`):

- **A file goes into slk's own message box.** Attach (a file picker), a
  paste that carries files and a file dropped on a column each send the
  file to slk, which adds it to the box for that thread or conversation
  as a pasted file goes in (`AddAttachment`). The terminal's box shows
  it, the box part names slk's files back to the page, and a send from
  either box uploads them. Each way is offered only where the browser
  has it: Attach where a file input works, drop where drag events
  carry files; a paste attaches only when it carries files. A pasted
  image is named as slk names one (`slk-paste-<time>.png`). The page
  checks size first (10 MB, slk's `maxAttachmentSize`; empty files are
  refused, as `smartPaste` refuses them) and slk checks again.
- **The bytes travel on their own request**: `POST <token>/upload`, the
  file as an `application/octet-stream` body and the action's id,
  target and file name in the query. The four write checks hold as for
  an action: POST only; the body type, which no other page can send
  without a CORS preflight that the server never answers (a form,
  `multipart/form-data` and `text/plain` are refused); the page's own
  Origin, or `Sec-Fetch-Site: same-origin`; and the Host. The request
  builds only an `attach` action, and `actionArgs` has no row for one,
  so no JSON action can carry bytes. slk reads two uploads at once at
  most (one more is told slk is busy, and its chip keeps the file and
  offers Retry) and gives each body two minutes
  to arrive, on the upload alone: a server-wide read timeout would end
  the event stream. The name is cut to its last path
  element, control characters become `_`, and it is escaped wherever it
  shows. slk then checks the target, whether the box is free (not
  uploading, not editing in that panel, not in an external editor),
  whether the conversation takes messages, and the 10-file cap.
- **The page takes a file out** (`detach`) only when it is still in the
  place the page showed it, and not while the terminal has one of the
  box's pasted images selected: the terminal's selection is a place in
  its row of thumbnails, so a file taken out before it would move the
  selection to another image or off the row, and the terminal's next ⌫
  would remove another image, or its Enter, meant to view the image,
  would send the message. The page says to press Esc there first.
- **Send names the files it sends.** The box part lists slk's files;
  Send reads "Send with 2 files" or "Send 2 files" before Enter, and a
  send carries the names and sizes the page showed. slk sends only when
  they are the files its box holds, in order (`pageFilesDiffer`), so a
  file the terminal added or removed meanwhile is never uploaded by
  surprise. Then it runs the Enter key's checks in the key's order
  (busy, editing, blocked, slash command, files) and uploads through
  `submitWithAttachments`, the key's own path, with the text as the
  caption (`TestPageSendFiles_MatchesTheEnterKey`). The send stays
  Pending until `UploadResultMsg`: the box keeps text and chips, muted,
  with "Sending to Slack: 1 of 2 files done" from `UploadProgressMsg`;
  on success slk empties its box, and on failure the files and text
  stay, with Slack's reason (web addresses removed: an upload address
  lets anyone send to it). While slk uploads, every page action that
  would change the box or move slk is refused, as the terminal's keys
  are.
- **Files go to the thread only.** slk's upload has no broadcast flag:
  with files in the box the "Also send to" tick greys and says "(not
  with files)", the key line drops Alt+↵, and Alt+Enter sends them to
  the thread, as the terminal's Alt+Enter does.
- **Downloads go through slk.** A message's file links to
  `file/<id>` under the token; the id is one the rendered part holds,
  so the path serves nothing else. slk fetches the file with
  `filedl.Downloader.Open`, the `d` key's credentials in the same order,
  with Slack's HTML sign-in page counted as a failure, and the bytes go
  out as `application/octet-stream` with `Content-Disposition:
  attachment`, never as a page of the origin. A request another site
  starts is refused where the browser sends `Sec-Fetch-Site`. `d` on the
  selected message downloads its file, or with several puts the keyboard
  on them (Tab, Enter, Esc), as slk's picker lets you pick one. An
  inline image counts as a file: its caption is its download link, so
  `d` and the More menu's Download reach it, as slk's `d` does.
- **The viewer.** `v`, or a click on an image, shows it at full size
  over the page: the image slk's preview would pick
  (`PickPreviewSource` for a 2880x1800 screen, under the preview's own
  cache key), falling back to the inline image when that does not
  load. `h`/`l` (or the arrows) step and wrap, `d` downloads, Esc or `q`
  closes; every other key waits, as the terminal's preview takes every
  key. The key line names the arrows with `h` and `l` ("← → h l
  Previous, next"), as every other layer names its arrows. Opened from a selected message (the cursor on the body), its
  close lets go of the cursor on its Close button inside his act:
  before, the browser moved it off the hidden button only at its next
  frame, after his act was judged.
- **Images slk holds back** under `image_loading` show as a line with
  the image's name, its host and Load, never as an address the page
  fetches. `I` on the message, or Load, asks under the message in the
  words of slk's `I` prompt (with the warning for a host Slack does not
  run); Load or `y` loads these images and `a` trusts their hosts for
  the session. The answer is a `load-images` action naming the images
  the question showed (each by `gui.ImageKey` of its URL, so no Slack
  URL reaches the page) and their hosts, as slk's prompt binds them when
  it opens (`loadImagesChoice`). slk refuses it when what it holds back
  on the message no longer matches (another host, a named image no
  longer held), and otherwise runs the prompt's reducer
  (`reduceLoadImages`) on the named images, each with every held size,
  or their hosts, so the panes and the page draw them; the terminal's
  prompt never opens. The question ends as soon as the held images
  under it change. With images off the line
  says so and offers no Load.
- **The `/` list.** `/` typed into an empty box lists slash commands, the
  workspace's and slk's own, ranked by slk's `commandpicker` from the
  same source as the box's picker; Tab or Enter puts in `/name `, and a
  space closes the list (`TestPageComplete_CommandsMatchSlksOwnList`).
- **Cost.** Nothing renders until a page reads. The box parts' feed key
  gains the upload's count; the box's version already moves with its
  attachments. A cursor move with the page open costs
  what it did before: `BenchmarkThreadPageCursorMove` 706-710 ns
  (before 707-711), `BenchmarkChannelPageCursorMove` 768-828 ns (before
  777-782), 64 B and 3 allocations each.

Rejected for files:

- **Base64 inside the JSON action**: a third larger, held whole in the
  1 MiB action body (which would have to grow for every action), and
  no upload progress. A separate octet-stream request keeps its own cap
  and the browser's progress events.
- **`multipart/form-data`**: any page can send it without a preflight.
- **Files kept by the page and handed over on send**: slk's box would
  not show them, and the terminal's Enter could send the box without
  them; one box with one set of files keeps the two in step.
- **Broadcasting files** by posting a link after the upload: slk's
  terminal does not, and an upload cannot be taken back.
