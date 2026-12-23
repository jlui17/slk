package main

import (
	"log"
	"sync"
	"time"

	"github.com/gammons/slk/internal/cache"
)

// channelVisitWriter writes channel visits to the cache on one
// goroutine, in the order they were made, and Close waits for the
// newest of them. The newest visit is the conversation a launch restores when
// no pane state names one, so the visit made last must be the newest
// stored: upstream wrote each visit on a goroutine of its own, stamped
// in whole seconds when the write ran, so two visits inside one second
// tied, two writes could land swapped, and a quit could come before
// the last write.
type channelVisitWriter struct {
	db *cache.DB

	mu      sync.Mutex
	pending []channelVisit
	closing bool

	wake chan struct{}
	done chan struct{}
}

type channelVisit struct {
	teamID, channelID string
	at                int64
}

func newChannelVisitWriter(db *cache.DB) *channelVisitWriter {
	w := &channelVisitWriter{db: db, wake: make(chan struct{}, 1), done: make(chan struct{})}
	go func() {
		defer close(w.done)
		for range w.wake {
			w.flush()
		}
		w.flush()
	}()
	return w
}

// Record makes channelID the last conversation visited in wctx, now,
// and queues the visit's write. Its stamp is after every visit wctx
// holds, so the newest in the running slk is the one made last too.
// Cheap enough to call from the UI update loop.
func (w *channelVisitWriter) Record(wctx *WorkspaceContext, channelID string) {
	at := time.Now().Unix()
	for _, visited := range wctx.LastVisitedByChannel.Current() {
		at = max(at, visited+1)
	}
	wctx.LastVisitedByChannel.Set(channelID, at)
	w.mu.Lock()
	w.pending = append(w.pending, channelVisit{teamID: wctx.TeamID, channelID: channelID, at: at})
	w.mu.Unlock()
	select {
	case w.wake <- struct{}{}:
	default:
	}
}

// Close writes the newest visit still queued, drops the ones before it
// and stops the writer: a write waits the busy timeout under another
// process's write, and a quit must not wait it once per queued visit
// (the pane writer keeps only its newest snapshot too). Call after the
// UI loop has exited; Record must not be called afterwards.
func (w *channelVisitWriter) Close() {
	w.mu.Lock()
	w.closing = true
	w.mu.Unlock()
	close(w.wake)
	<-w.done
}

func (w *channelVisitWriter) flush() {
	for {
		w.mu.Lock()
		if len(w.pending) == 0 {
			w.mu.Unlock()
			return
		}
		if w.closing {
			w.pending = w.pending[len(w.pending)-1:]
		}
		v := w.pending[0]
		w.pending = w.pending[1:]
		w.mu.Unlock()
		if err := w.db.RecordChannelVisitAt(v.teamID, v.channelID, v.at); err != nil {
			log.Printf("warning: recording channel visit %s/%s: %v", v.teamID, v.channelID, err)
		}
	}
}
