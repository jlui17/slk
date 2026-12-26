## App Home: the fork's

Upstream and the fork each built an app DM's Home tab, and both define
`apphome.Model` in `internal/ui/apphome`, so one had to go. The merge
kept the fork's and deleted upstream's UI side (listed under "Upstream
files the fork deletes or leaves uncalled").

The fork's: `m` switches Home and Messages, `j` / `k` move between the
parts that can be pressed, `Enter` presses (after the button's confirm
box), static selects open their options, `o` / `O` press and open the
link the app's redraw adds, a form the app opens is filled and
submitted through the app-shortcut form (`views.submit`), a modal that
arrives after its run was given up on is closed with `views.close`, and
one nothing asked for gets a toast saying slk can't show it. Upstream's has what the
fork's lacks: `b` lists the Home's buttons and a click presses any of
them, a press shows progress dots and refetches the Home 1.5s later
(the fork waits for `view_updated` and says the app did not answer
after 10s), and an Enterprise Grid member workspace fetches its Home
through the org session, where the fork's uses the workspace's own
client.

Why the fork's: it fills and submits forms, as Slack does, and keeping
it changes nothing for the fork's users. Alternatives not taken:
upstream's App Home as the base with the fork's extras ported onto it;
or upstream's files kept verbatim and the fork's package moved to a
fork-only name, both reachable. Either would also bring upstream's
read-only display of a modal no one asked for, its button clicks and
its Grid routing, which the fork's lacks today.
