package main

import (
	"context"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/tablabel"
	"github.com/gammons/slk/internal/ui"
)

// Pinned threads' titles (docs/fork.md, "Pinned threads", "Titles"): the
// store's side, and the model's, which is the herdr tab label's
// generator with its hints, with or without herdr.

var _ ui.PinnedTitleStore = pinnedThreadService{}

func (s pinnedThreadService) ClaimTitle(k pinned.Key, now time.Time, wait, most time.Duration) (bool, error) {
	return s.db.ClaimPinnedThreadTitle(k, now, wait, most)
}

func (s pinnedThreadService) TitleFailed(k pinned.Key) error {
	return s.db.NotePinnedThreadTitleFailed(k)
}

func (s pinnedThreadService) SaveAutoTitle(k pinned.Key, title string, asked bool) (bool, error) {
	return s.db.SavePinnedThreadAutoTitle(k, title, asked)
}

func (s pinnedThreadService) SaveTypedTitle(k pinned.Key, typed string) error {
	return s.db.SavePinnedThreadTypedTitle(k, typed)
}

// pinnedTitler asks labeler for a pinned thread's title as the tab label
// asks it (relabelHints), and always answers into the loop: a failure
// comes back with its error, so slk can end the request in flight.
func pinnedTitler(labeler *tablabel.Client, hints []string, send func(tea.Msg)) ui.PinnedTitleFunc {
	return func(k pinned.Key, transcript, fallbackTaskID string, gen uint64, reviewOpen bool) {
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), labelTimeout)
			defer cancel()
			id, label, err := labeler.Relabel(ctx, transcript, relabelHints(hints, reviewOpen))
			if err != nil {
				debuglog.Notify("tablabel: pinned title %s/%s: %v", k.Channel, k.Thread, err)
			}
			send(ui.PinnedTitleMsg{Key: k, Gen: gen, TaskID: id, FallbackTaskID: fallbackTaskID, ReviewOpen: reviewOpen, Label: label, Err: err})
		}()
	}
}
