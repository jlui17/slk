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

// The draft slk listed was sent from another device, and he typed on in
// this slk's box: the save says the draft was sent and makes no new
// draft with the box's text, the sent text in it. The next save makes
// the new draft.
func TestDraftEngine_ASaveToADraftSentElsewhereSaysSoAndMakesNoDraft(t *testing.T) {
	api := &fakeDraftAPI{list: func() ([]slackclient.Draft, error) {
		return []slackclient.Draft{attached("Dr7", "C1", "", "1.0")}, nil
	}}
	api.update = func(string, slackclient.DraftWrite) (slackclient.Draft, error) {
		return slackclient.Draft{}, rejected("draft_already_sent")
	}
	e := newDraftEngine(api, "T1")
	ctx := context.Background()
	if _, err := e.Load(ctx); err != nil {
		t.Fatal(err)
	}
	before := len(api.Calls())
	if _, err := e.Save(ctx, c1, "sent typed", time.UnixMilli(1000), nil); !errors.Is(err, core.ErrDraftSent) {
		t.Errorf("the save of a draft sent elsewhere answered %v, want core.ErrDraftSent", err)
	}
	if got, want := api.Calls()[before:], []string{"update Dr7 sent typed 1000"}; !slices.Equal(got, want) {
		t.Errorf("the save called Slack with %v, want %v: no draft is made with the sent text", got, want)
	}
	if ent, knows := e.entry(c1); knows {
		t.Errorf("the engine still knows the draft %+v of C1, which was sent", ent)
	}
	res, err := e.Save(ctx, c1, "typed", time.UnixMilli(2000), nil)
	if err != nil || res.Draft.ID != "Dr1" {
		t.Errorf("the next save = %+v, %v; want the new draft Dr1", res, err)
	}
}

// A draft deleted elsewhere is made again, as upstream does: no message
// holds its text.
func TestDraftEngine_ASaveToADraftDeletedElsewhereMakesItAgain(t *testing.T) {
	for _, code := range []string{"draft_not_found", "draft_already_deleted"} {
		api := &fakeDraftAPI{list: func() ([]slackclient.Draft, error) {
			return []slackclient.Draft{attached("Dr7", "C1", "", "1.0")}, nil
		}}
		api.update = func(string, slackclient.DraftWrite) (slackclient.Draft, error) {
			return slackclient.Draft{}, rejected(code)
		}
		e := newDraftEngine(api, "T1")
		ctx := context.Background()
		if _, err := e.Load(ctx); err != nil {
			t.Fatal(err)
		}
		res, err := e.Save(ctx, c1, "again", time.UnixMilli(1), nil)
		if err != nil || res.Draft.ID != "Dr1" {
			t.Errorf("%s: save = %+v, %v; want the new draft Dr1", code, res, err)
		}
	}
}
