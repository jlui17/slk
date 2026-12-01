package main

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"testing"

	slackclient "github.com/gammons/slk/internal/slack"
	"github.com/gammons/slk/internal/ui"
)

func TestOnView_TagsTheWorkspace(t *testing.T) {
	sender := &captureSender{}
	h := &rtmEventHandler{program: sender, workspaceID: "T1"}
	h.OnView(slackclient.ViewEvent{ClientToken: "web-1", View: []byte(`{"id":"V1"}`)})
	want := ui.AppViewMsg{TeamID: "T1", ClientToken: "web-1", View: []byte(`{"id":"V1"}`)}
	if len(sender.sent) != 1 || !reflect.DeepEqual(sender.sent[0], want) {
		t.Errorf("sent %#v, want %#v", sender.sent, want)
	}
}

// TestOnView_UpdatedViewReachesTheUI is what upstream's
// TestOnViewUpdated_InlineViewIsShown checks, on the fork's OnView path:
// a view_updated carrying its view goes to the UI, marked as an update.
func TestOnView_UpdatedViewReachesTheUI(t *testing.T) {
	sender := &captureSender{}
	h := &rtmEventHandler{program: sender, workspaceID: "T1"}
	h.OnView(slackclient.ViewEvent{Updated: true, View: []byte(`{"id":"V1"}`)})
	want := ui.AppViewMsg{TeamID: "T1", Updated: true, View: []byte(`{"id":"V1"}`)}
	if len(sender.sent) != 1 || !reflect.DeepEqual(sender.sent[0], want) {
		t.Errorf("sent %#v, want %#v", sender.sent, want)
	}
}

// TestOnView_NullViewIsFetched is upstream's
// TestOnViewUpdated_NoInlineViewAsksForARefresh on the fork's OnView
// path: a view_updated with "view":null fetches the view with views.get
// and hands the UI the message an inline view would have given it.
func TestOnView_NullViewIsFetched(t *testing.T) {
	sender := &captureSender{}
	var asked []string
	h := &rtmEventHandler{program: sender, workspaceID: "T1",
		fetchView: func(_ context.Context, viewID string) (json.RawMessage, error) {
			asked = append(asked, viewID)
			return json.RawMessage(`{"id":"V2"}`), nil
		}}
	h.OnView(slackclient.ViewEvent{Updated: true, ViewID: "V2"})
	if !reflect.DeepEqual(asked, []string{"V2"}) {
		t.Errorf("fetched %v, want [V2]", asked)
	}
	want := ui.AppViewMsg{TeamID: "T1", Updated: true, View: []byte(`{"id":"V2"}`)}
	if len(sender.sent) != 1 || !reflect.DeepEqual(sender.sent[0], want) {
		t.Errorf("sent %#v, want %#v", sender.sent, want)
	}
}

// A failed fetch leaves the open form as it is: nothing reaches the UI.
func TestOnView_FailedFetchSendsNothing(t *testing.T) {
	sender := &captureSender{}
	h := &rtmEventHandler{program: sender, workspaceID: "T1",
		fetchView: func(context.Context, string) (json.RawMessage, error) {
			return nil, errors.New("views.get: view_not_found")
		}}
	h.OnView(slackclient.ViewEvent{Updated: true, ViewID: "V2"})
	if len(sender.sent) != 0 {
		t.Errorf("sent %#v, want nothing", sender.sent)
	}
}
