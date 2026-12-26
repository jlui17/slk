## Agent thread status: layer rules, then a model judge

slk reports each agent thread to herdr as working, idle (shown as done) or
blocked (needs attention). Blocked means the user must decide or do
something. The layer in `internal/ui` (`agentworking.go`,
`agentworking_llm.go`) decides from the thread's newest message, in this
order:

1. **The agent's live turn** (`ai_assistant_status`) reads working.
2. **👀 from the agent** on the newest message reads working, with no
   judge, whatever else the agent reacted with (Justin, 2026-09-30).
3. **A message the user typed, with no reaction from the agent**, reads
   working with no judge: the agent owes a reply.
4. **Everything else goes to the judge**, and its verdict decides: the
   agent's replies, posts from the user's Claude Code, and a user's
   message the agent reacted to. Until the verdict lands, a new message
   reads working, so the idle verdict is the one done herdr shows, and an
   edit or a reload holds what the thread read before. A todo post (a
   pending mark that starts an item, or the `_todos as of_` stamp) that
   arrives reads working while its verdict is in flight, and after the
   call failed; on open or reload it holds what the thread read before
   while the verdict is in flight, like any other message. Any verdict
   that lands decides it (Justin, 2026-11-10). A failed call (a
   timeout, an API error the SDK's own retries did not clear, or a reply
   the parser cannot read) is asked once more for the same message, which
   holds what the request held while the second call is in flight; only
   a second failure counts as the call failing.
5. **No judge, or a call that failed twice**, reads idle, which herdr
   shows as done. With no judge installed, a post from the user's Claude
   Code reads as a message the user typed (rule 3): working until the
   agent reacts to it.

Who counts as the agent's side: the thread's bot, any user the cache
marks as a bot (in a thread rooted by the agent's `bot_message`, any bot
user's reactions count, since slk keeps no map from a `bot_id` to its
bot user), and the user's Claude Code. A post from the user's Claude Code
is a message from a human account whose raw text ends with the footer
Slack's Claude connector adds, `*Sent using* <@U…>` (optionally `, with
interactive elements`). It is an agent session relaying into the thread,
so it is judged on arrival like the agent's reply, reacted to or not, and
the judge reads it under its own label. The footer, not the "From
Justin's local Claude Code" prefix, is the mark: 31 of the 505 posts
under Justin's account that ended with it from 11/01 to 11/10 lacked the
prefix. It holds for any
human account, so another person's Claude Code, and a post sent using
ChatGPT, count too.

The judge (`tablabel.Client.Judge`) makes up to three calls:

- **First call: the newest message alone**, plus one line about the
  user's Claude Code: that it wrote the newest message, or that it has
  posted in this thread, with its most recent post (600 bytes), or that
  it has not, so a step handed to it waits for the user to start it
  (Justin, 2026-10-09). Once it has posted, a step handed to it is one a
  running session holds, unless that post says it stopped following the
  thread. A result it posts reads working until the thread's agent
  answers it (8012876c), unless it says it cannot go on until the user
  does something (a sign-in, their machine, a decision): that reads
  blocked, by a sentence in the line. When such a post is its most
  recent one and an agent's report on other work comes after it, a
  sentence after the post says the thread still waits on the user
  unless the newest message says the user did it (see "A side item the
  agent offered is done"). A user's message gets its own y/n question
  instead (does it give the agent work?), which never answers blocked.
- **Open-ask call**, only after a done: the 5 earlier messages, each
  marked `agent:`, `user:` or `user's Claude Code:`, and whether an ask
  an agent put to the user is still open (blocked). Its reply quotes the
  ask, and the quote must be in an earlier message from an agent or the
  user's Claude Code.
- **Earlier-step call**, after no open ask: whether an earlier message
  leaves a piece of work with an agent that the newest message does not
  cover (working, else idle).

Two evals, both worth running after any change here:

- **The judge eval** calls the real model on
  `internal/tablabel/testdata/agent_status_eval.json` and prints a table
  with the call that decided each row: `tools/agent-status-eval.sh`
  (this checkout) or `tools/agent-status-eval.sh <ref>` (the judge at
  `<ref>`, with this checkout's runner and dataset), with
  `SLK_AGENT_STATUS_EVAL_RUNS`, `_EFFORT` and `_MODEL`. It costs API
  calls; use 5 runs or more at low and at medium.
- **The replay eval** feeds the thread sequences of
  `internal/ui/testdata/agent_status_replay.json` through the layer with
  a judge that answers the dataset's verdict, so every miss is the
  layer's: `tools/go.sh test ./internal/ui/ -run TestAgentStatusReplay
  -v`. No API, and it runs with the unit tests.

**A side item the agent offered is done** (2026-12-21). A finished
report that says the agent needs nothing from the user, and repeats a
side item the agent raised itself and leaves alone until the user speaks
("The duplicate page still waits for your word"), read blocked: the
first call's rule that "saying again that it still waits for a word" is
u caught it, and the agents' own instructions make every finished post
list what the thread still waits on. The first prompt now says such a
side item is an optional offer, d, "only a word or a run that the work
the user asked for waits on (a merge, a publish or a send of that work,
or a step handed to the user's Claude Code) is u"; the open-ask prompt
lists the same side item among the non-asks. A PR ready for the merge
word still reads blocked when the report says the agent needs nothing
else. Fixing it alone (P1 below) cost one row at low, an agent's report
on other work after the user's Claude Code posted that it waits on the
user's sign-in, which read working 10 of 10 (7 of 10 before); the
sentence after that session's post in the line fixed it. The eval rows
`made up (thread-status study, 2026-12-21)` are four reports of the
side-item shape and three controls whose word gates the requested work
(merge, publish, send). Measured with Sonnet 5.5 on the 110 rows that
were in the eval, and the seven new rows, through the judge's own
client:

| Prompt, effort | 110 rows right | blocked read idle | idle read blocked | blocked read working | working read blocked | 7 new rows right |
|---|---|---|---|---|---|---|
| Before, medium (5 runs) | 542 of 550 (98.5%) | 2 | 0 | 6 | 0 | 26 of 35 |
| P1 (prompts only), medium (5 runs) | 544 of 550 (98.9%) | 2 | 0 | 3 | 1 | 35 of 35 |
| Now, medium (5 runs) | 545 of 550 (99.1%) | 3 | 0 | 0 | 1 | 35 of 35 |
| Before, low (10 runs) | 1088 of 1100 (98.9%) | 4 | 1 | 7 | 0 | 25 of 35 |
| P1 (prompts only), low (10 runs) | 1083 of 1100 (98.5%) | 6 | 1 | 10 | 0 | 35 of 35 |
| Now, low (10 runs) | 1094 of 1100 (99.5%) | 4 | 1 | 0 | 1 | 35 of 35 |

What it costs, row by row. "Answer to a question back that does not
restate the ask" (the open-ask call decides it) read idle 2 of 5 at
medium and 4 of 10 at low, as before: it flips under every wording.
"An earlier ask the user's Claude Code puts to the user" is right 4 of
5 at medium (0 before) and 10 of 10 at low (3 before), but its one
miss at medium is idle, where every miss before was working: that is
the medium row's third blocked-read-idle. "Word already typed, merges
as soon as CI is green" read blocked 1 of 5 at medium (0 before), and
the steps file handed to the user's Claude Code after its result read
blocked 1 of 10 at low (0 before). The low runs of the 97 rows the
line's sentence cannot reach (no post from the user's Claude Code, or
it wrote the newest message) are five fresh runs and P1's five, whose
requests are the same bytes; the other 13 rows ran 10 times. One medium
reply the parser could not read (asked again in slk) counts as a miss
of "the merge ask answered with a no".

Rejected:

- **One prompt that reads the newest and the earlier messages together.**
  Every wording that turned a finished message after an unfinished one
  to working also moved rows the newest message decides alone, in both
  directions. Narrow y/n questions after a done hold.
- **Reading a new message idle until its verdict lands** (37d8e837):
  herdr showed each such edge as done 1 to 2 seconds before the verdict.
- **Todo posts that read working without the judge** (b8ff8cdc), then
  **todo posts only a blocked verdict could move**: finished reports with
  a ✓ checklist read working until the next post. Done marks alone no
  longer make a todo post (4bb540cf).
- **Telling a running Claude Code session by the newest message's
  wording** (fe3eb381, "the last step is your local Claude Code's
  check"): the message alone cannot say whether that session is in the
  thread, so a made-up "your local Claude Code's run of the steps file
  below" read working with no session there. The line about the user's
  Claude Code replaced it.
- **Only whether the user's Claude Code has posted, without its post**:
  a steps file handed to it after its "I've stopped following this
  thread" read working 5 of 5 at both efforts. The bare line "has not
  posted in this thread" read a steps file handed to it as working 5 of
  5 at medium, so the line says what follows from it.
- **Saying in the system prompt that a stuck post of the user's Claude
  Code is blocked**: nine wordings (beside the result rule, inside it,
  in the blocked definition, beside the steps-file rule) each cost
  another row: an agent's steps file handed to that session read working
  (up to 10 of 10 at medium), the steps file after its result read
  blocked, or a result it posted read idle. The sentence went into the
  line that only its own posts get.
- **Describing the `user's Claude Code:` label in the open-ask prompt**:
  the call then missed an agent's open merge ask 2 to 3 of 5, and the
  label alone already makes it count that session's ask.
- **Merging the prompt's clauses that say a word needed later is
  working** (6b35c0b1): it cost rows at low. **Counting an earlier "merge
  word is yours" as an open ask**: every wording that did also counted
  #2744's question that states its own default (open 9 of 10 at low).
- **A pattern for "I need nothing from you" over the judge's blocked**
  (a regex on the newest message that turned blocked to idle): it moved
  no verdict on the 110 rows, and the controls whose merge, publish or
  send word gates the requested work, which say "I need nothing else
  from you", read idle 9 of 9 at medium. Of the 11 rows that say a
  version of the sentence, 8 want working, 2 idle and 1 blocked.
- **One call that reads the whole thread and returns quoted facts**
  (the ask and step of the newest message and of an earlier one, and
  whether each is optional), with today's order applied in code: 90.3%
  (B) and 91.2% (B2, tuned on these rows) on the 110 rows at medium,
  3 runs, against 98.5%, and working read idle 12 and 13 times in 330
  where the judge has none. It got all 21 threads made up for the study
  right, an ask 8 messages back included, at one call and 0.8 s
  median. Its misses are rules the first prompt already holds (the
  user's Claude Code, when a merge question counts), so it would need
  the same rounds; it is the design to rebuild to if patches keep
  trading rows.
- **A list of open items, updated by one call per message**: 85.5% on
  the 110 rows (1 run), and a wrong update stays: two rows kept an ask
  open that a later message had closed. It needs stored state per
  thread.
- **A larger model** (Opus 5.5, the prompt before this change): on the
  made-up threads it read idle-wanted reports blocked 4 of 24 and a
  working thread blocked too: it follows "still waits for a word" more
  literally.
- **Other side-item wordings**: dropping "only ... is u" (the side item
  "is such an offer too ... A word that the work the user asked for
  waits on ... is no side item") read the duplicate-page report blocked
  5 of 5 at low; a closing clause that named only a merge, publish or
  send read the steps file handed to the user's Claude Code, alone,
  working 8 of 8 at medium; narrowing the "still waits for a word" rule
  to the requested work and placing the side item after it read the
  report blocked 2 of 2; keeping the open-ask prompt as it was read the
  report whose earlier message asks "may I delete it? I leave it alone
  until you say" blocked 5 of 5 at low.
