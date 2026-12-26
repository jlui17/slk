## A config save holds the lock, or does not happen

Every slk pane is its own process and all of them save into one
`config.toml`. Each saver rewrites the whole file from the copy it
read, so a save is a read, a rewrite and a rename under two locks
(`lockConfig`, `cmd/slk/config_lock.go`): `configWriteMu` for this
process's goroutines, and a file lock (flock) on the sidecar
`config.toml.lock` for every other instance.

The rule: no saver reads or writes the config without the file lock. A
saver that does not get it within its wait refuses
(`errConfigLockBusy`), and so does one whose lock call fails
(`errConfigLockFailed`, the error naming the cause: a filesystem with
no flock, a read-only folder). The lock is all `lockConfig` returns; a
saver has no way to go on without it.

Why refuse. Until this rule a saver that waited 250 ms went ahead
unlocked, on the reasoning that a holder that slow is wedged and a lost
update needs two saves in the same instant. A busy machine with many
panes makes a holder that slow without being wedged, and then one of
the two changes is gone while both savers returned no error: seen once
in the gate, and made every time in a test for each saver, in both
orders (`TestConfigSavers_AnotherInstanceStallsInsideItsSave`, where
the unlocked saver's own change was the one lost, and
`TestConfigSavers_ReadNothingWithoutTheLock`, where it wrote its stale
copy over the holder's key; that one makes the config a named pipe so
the test decides when the saver's read ends). A refusal costs the
reader one repeat of something he is told about. A lost key costs him a
setting, a hide rule or a workspace's theme, that nothing told him
about.

What each saver does with a refusal:

- The suppress savers return it, and their callers already show a
  saver's error ("Could not hide Dana: save to config.toml: another slk
  is saving its settings"; a removal says "Could not remove the rule:"
  and the same, in the terminal's list and in the page's outcome, where
  both said only to see the log). The rule is not applied either, since
  the store applies a rule only after it is saved.
- The theme and sidebar-width savers return it to a caller in `main.go`
  that only logged a saver's error. The setting stays applied in this
  slk for the session, and the reader is told in the status bar
  (`tellNotSaved`, `config_not_saved.go`): "slk could not save the
  theme: another slk is saving its settings. Pick it again to save it."
  Nothing saves it again on its own: the workspace theme's pending save
  is a pause after the last press, not a second try.
- The version_ts refresh runs in a goroutine of its own, once per
  workspace at launch, which is when every relaunched pane saves at
  once. It blocks nothing the reader sees, so it waits 5 s for the lock
  (`configLockWaitOffUI`, through `lockConfigWithin`) and, refused,
  drops the value: the next launch fetches it again. It waits in rounds
  of 250 ms and lets go of `configWriteMu` between them, yielding to a
  saver that queued on it, so a saver on the UI's goroutine gets its
  own wait and its answer while the refresh is still waiting
  (`TestLockConfigWithin_LetsAnotherSaverInBetweenRounds`).
- Adding a workspace returns it to onboarding, which prints it.

A saver on the UI's goroutine (the theme, the width, both suppress
savers) waits 250 ms (`configLockWait`): longer freezes the terminal.

A lock left by an instance that died does not exist. The lock belongs
to the open file, and the OS releases it when the process ends however
it ends; the `config.toml.lock` file that stays is a name and holds
nothing. Only a live holder that is stopped or hung keeps the lock, and
then every save refuses and says so. The sidecar is never deleted and
no message suggests it: a holder keeps its lock on the file it opened,
so a new file under that name would let a second instance hold "the"
lock beside it.

Rejected:

- Refusing, and saving the theme and the width again from a background
  retry (the latest value per setting, for up to 30 s, with a notice
  only if that ran out). It saves the reader the repeat, but instances
  collide outside launch too rarely to pay for a queue, its ordering
  rule and its own notice; at launch the colliding saver is version_ts,
  which no reader chose.
- Moving every saver's whole save off the UI's goroutine behind a queue
  that waits seconds. The suppress store's contract is saved, then
  applied, with the error returned at once, inside an upstream file, so
  it would need a second path for its result there.
