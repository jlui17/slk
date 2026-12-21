package ui

import tea "charm.land/bubbletea/v2"

// paintTick schedules upstream's waits that only pace painting: the load
// spinner's next frame and sixel's first clear. A variable so tests, which
// run every command in turn, get the same message without waiting it out.
var paintTick = tea.Tick
