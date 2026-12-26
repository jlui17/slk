## Settings: a default, and the reader's override in the cache

What the reader can change in the page's Settings is a list in Go
(`internal/settings`, `Registry`): for each setting its key, its
section, label and help line, the values it may be, its default, whether
slk reads it only at its start, and whether `config.toml` holds it too.
A setting `config.toml` holds keeps its name there
(`appearance.timestamp_format`); one only the page has starts with
`page.` (`page.theme`). The view, the store and every reader take the
list from that one place. The settings now: `page.mode`, `page.theme`,
`page.look`, `appearance.timestamp_format`,
`sidebar.sort_dms_by_recency`.

**One lookup.** `Resolver.Effective(key)` answers what a setting is
now, in this order:

1. the reader's override: the setting's row in the cache's
   `setting_overrides` table (`key`, `value`), when its value is still
   one the setting may be;
2. `config.toml`'s value, for a setting the file holds;
3. the default.

It gives the value, where it comes from (`override`, `config`,
`default`), the saved value when the setting may not be that any more,
and, for a setting read at start, the value this slk started with.

- **It reads the table on each call and keeps no copy.** Every slk on
  the cache, the terminal one included, takes these settings from it
  (`cmd/slk/settings_fork.go`, `applySettings`, which runs as soon as
  the cache opens and puts each value in the loaded config, where
  `run()`'s readers already look, and again after first-run onboarding
  loads `config.toml` a second time, which would otherwise put the
  file's values back for that run;
  `TestRun_AppliesSettingsAfterEveryConfigLoad` reads `run()`'s source
  for the order, since `run()` opens a terminal and signs in). So one
  slk's write shows in another's next lookup, and of two writes the
  last wins.
- **Every control of a setting writes through it.** The Direct
  Messages' order has three: Settings, the page's control on the list's
  header (`pageDMOrder`) and a click on the terminal's sort control
  (`toggleDMOrder`, a one-line hook in `reducer_mouse.go`). Each calls
  `Resolver.Set`, so the choice is kept and Settings shows it whichever
  one made it.
- **Only overrides are stored.** No row means the default, so a default
  that changes in a later slk reaches everyone who never chose.
- **Changed means "differs from what Reset gives".** `Set` with the
  value a reset would give deletes the row, and a row that equals it
  reads as not changed.
- **A saved value that is gone is named, not obeyed and not hidden.** A
  theme whose file was removed, or a value a newer slk wrote: the value
  in effect is what a reset gives, the saved one comes back beside it
  for Settings to show, and the row stays, so it holds again if the
  file returns.
- **`config.toml`'s value is obeyed as it is,** also when Settings has
  no choice for it (a clock layout with seconds), as before this
  existed. Settings says such a value in a reader's words (`LabelOf`,
  `clockWords`: "24-hour clock with seconds"; `words` on the wire), and
  says which wins: "Set in config.toml. A choice here replaces it."
  Once a setting is overridden, an edit of `config.toml` shows only
  after Reset.
- **A cache that does not answer is said.** `Effective` then gives what
  a reset gives, and `GET settings` carries a sentence with it
  (`failed`), which Settings shows at its top; shown as plain values
  it read as "nothing changed".
- **Every write is checked against the list.** `Set` and `Reset` refuse
  a key that is no setting, and `Set` a value the setting may not be,
  with a sentence for the reader; nothing is written.
- **A setting the page's files read names its root attribute**
  (`PageAttr`: `data-theme-mode`, `data-theme-id`, `data-look`). slk writes the value
  under it on the page's root element as it serves the page
  (`settings.go`, `withSettings`), so the first paint has it with no
  cookie and no script. `GET settings` gives the attribute's name
  (`attr`), and the page writes it again with every change it learns
  of: the reader's at once, another slk's when the page reads again
  (`settings.js`, `show`). The page's styles and files read the
  attribute, at any time. No file of the page knows a setting by name
  but for what a change takes beyond its attribute (`settings.js`,
  `after`: the look has the marks drawn again, the theme and the Mode
  go to `themes.js`). A setting only the page has (its key starts with
  `page.`) must name one; one `config.toml` holds may. The name is
  written in the registry and not made from the key, since the theme's
  would be `data-theme`, which says light or dark.
- **What may never be a setting** is a list in
  `internal/settings/registry_test.go`: the permission mode, Claude in
  Chrome, the session's command and folder, the trusted image hosts,
  the port, and any key with `command`, `token`, `api_key`, `secret`,
  `password`, `port` or `permission` in it. The page reaches Settings,
  so a setting there is one a page can change. That list names what was
  thought of; against what was not, the same file pins the registry's
  exact keys (`TestRegistry_HoldsExactlyTheSettableKeys`), so a new
  setting is a line added there on purpose. No pattern tells
  `claude_code.model` (fine) from `claude_code.bypass` or
  `claude_code.allowed_tools` (never). The Claude Code section may hold
  a default model and a default effort only: permission mode, Bypass,
  allowed tools, Chrome and Where are never settings.

**The table** is the fork's usual kind (`migrateFork`): one
`CREATE TABLE IF NOT EXISTS`, no other table touched, so two slks may
open the file at once and an older slk never reads it
(`TestOlderSlk_LeavesSettingOverridesAsTheyWere`). The cache is one
file for every workspace, so a setting holds in all of them. An older
slk on the same cache does not see an override: it shows `config.toml`'s
value until it is replaced.

Rejected: a row for every setting, defaults included (a changed default
would reach no one); a `set_at` column (nothing reads it); a copy of
the table in the resolver with a version to poll (two places that can
differ, where one read of a table of a few rows costs nothing that
shows); writing the changes back to `config.toml` (in docker the file
is a seeded copy the launch partly overwrites, and the page would gain
a way to write a file that also holds commands and a key).

Checked by `internal/settings` (the order, the refusals, the row that
goes when the value is the fallback's, the saved value that is gone,
the started value, two slks writing one cache at once, a store that
does not answer, a page-only setting with no root attribute, the exact
keys), `internal/cache/settingoverrides_fork_test.go`,
`cmd/slk/settings_fork_test.go`,
`TestSettingsRouteSaysTheCacheDidNotAnswer`,
`TestTerminalDMSortClick_IsKeptAsTheSetting`,
`TestIndexCarriesEveryPageSetting`
(the root of the page slk serves) and `tools/pagetest/settings.mjs` (a
setting the check invents: on the root as the page opens, after another
slk's change, and after Enter on its row).
