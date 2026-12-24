package main

import (
	"maps"
	"slices"
	"testing"

	"github.com/gammons/slk/internal/core"
)

// A channel Slack's channel search found is known by the name Slack
// gave: the store holds it and tells the UI once. A direct message's
// row and a row with no name teach nothing, and a search that finds the
// same name again tells the UI nothing new.
func TestRememberSearchedChannels(t *testing.T) {
	r := newChannelResolver("T1", nil, nil)
	r.nameStore().Set("C1", "general")
	told := map[string]string{}
	_, since := r.nameStore().SnapshotForUI()
	r.nameStore().NotifyFrom(since, func(id, name string) { told[id] = name })

	found := []core.ChannelFinderItem{
		{ID: "C1", Name: "general", Type: "channel"},
		{ID: "C7", Name: "roof-deck", Type: "channel"},
		{ID: "G8", Name: "roof-keys", Type: "private"},
		{ID: "D9", Name: "cleo", Type: "dm"},
		{ID: "C10", Name: "", Type: "channel"},
	}
	if got := rememberSearchedChannels(r, found); !slices.Equal(got, found) {
		t.Errorf("returned %v, want what it was given", got)
	}
	want := map[string]string{"C7": "roof-deck", "G8": "roof-keys"}
	if !maps.Equal(told, want) {
		t.Errorf("the UI was told %v, want %v", told, want)
	}
	if names := r.nameStore().Snapshot(); !maps.Equal(names, map[string]string{"C1": "general", "C7": "roof-deck", "G8": "roof-keys"}) {
		t.Errorf("the store holds %v", names)
	}

	clear(told)
	rememberSearchedChannels(r, found)
	if len(told) != 0 {
		t.Errorf("the same search again told the UI %v, want nothing", told)
	}

	// A workspace with no resolver (channel names switched off) is left alone.
	if got := rememberSearchedChannels(nil, found); !slices.Equal(got, found) {
		t.Errorf("with no resolver: returned %v", got)
	}
}
