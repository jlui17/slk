package main

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
	slackclient "github.com/gammons/slk/internal/slack"
)

// Slack lists a draft as live, refuses its update as gone, and refuses
// a new one because one exists. The engine writes over a listed draft
// once in a save, and then keeps its hands off: update and create do
// not call each other until the caller's time runs out.
func TestDraftEngine_ADraftSlackListsAndWillNotUpdateEndsTheSaveAfterOneList(t *testing.T) {
	api := &fakeDraftAPI{}
	api.list = func() ([]slackclient.Draft, error) {
		return []slackclient.Draft{attached("DrX", "C1", "", "5.0")}, nil
	}
	api.create = func(slackclient.DraftWrite) (slackclient.Draft, error) {
		return slackclient.Draft{}, rejected("attached_draft_exists")
	}
	api.update = func(string, slackclient.DraftWrite) (slackclient.Draft, error) {
		return slackclient.Draft{}, rejected("draft_already_deleted")
	}
	e := newDraftEngine(api, "T1")
	ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
	defer cancel()
	if _, err := e.Load(ctx); err != nil {
		t.Fatal(err)
	}
	before := len(api.Calls())
	_, err := e.Save(ctx, c1, "one", time.UnixMilli(1000), nil)
	calls := api.Calls()[before:]
	if !errors.Is(err, core.ErrDraftHandsOff) {
		t.Errorf("the save ended with %v after %d calls to Slack, want hands off", err, len(calls))
	}
	want := []string{"update DrX one 1000", "create C1 one", "list", "update DrX one 1000", "create C1 one"}
	if !slices.Equal(calls, want) {
		t.Errorf("the save made %d calls to Slack, want %d: %v; the first of them: %v", len(calls), len(want), want, calls[:min(len(calls), 8)])
	}
}
