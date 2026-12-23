package main

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/core"
	slackclient "github.com/gammons/slk/internal/slack"
	"github.com/gammons/slk/internal/ui"
)

// fakeSinceReader is Slack as the quit read reaches it.
type fakeSinceReader struct {
	calls   []string
	history []slack.Message
	replies []slack.Message
	err     error
}

func (f *fakeSinceReader) UserID() string { return "U1" }

func (f *fakeSinceReader) GetHistory(_ context.Context, channelID string, limit int, oldest string) ([]slack.Message, error) {
	f.calls = append(f.calls, fmt.Sprintf("history %s limit %d since %s", channelID, limit, oldest))
	return f.history, f.err
}

func (f *fakeSinceReader) GetRepliesBetween(_ context.Context, channelID, threadTS, oldest, latest string) ([]slack.Message, error) {
	f.calls = append(f.calls, fmt.Sprintf("replies %s %s since %s until %q", channelID, threadTS, oldest, latest))
	return f.replies, f.err
}

func sinceMsg(user, ts, thread, text string) slack.Message {
	return slack.Message{Msg: slack.Msg{User: user, Timestamp: ts, ThreadTimestamp: thread, Text: text}}
}

// The quit read asks for a conversation's messages since the send, or
// for its thread's, and hands on his own.
func TestHisMessagesSince(t *testing.T) {
	api := &fakeSinceReader{
		history: []slack.Message{sinceMsg("U2", "12.0", "", "hers"), sinceMsg("U1", "11.0", "", "on it")},
		replies: []slack.Message{sinceMsg("U1", "13.0", "5.0", "in the thread"), sinceMsg("U2", "14.0", "5.0", "hers")},
	}
	his, err := hisMessagesSince(api, core.DraftKey{TeamID: "T1", ChannelID: "C1"}, "10.0")
	if err != nil || len(his) != 1 || his[0].TS != "11.0" || his[0].Text != "on it" || his[0].UserID != "U1" {
		t.Errorf("his messages of C1 = %+v, %v; want the one of U1 at 11.0", his, err)
	}
	his, err = hisMessagesSince(api, core.DraftKey{TeamID: "T1", ChannelID: "C1", ThreadTS: "5.0"}, "10.0")
	if err != nil || len(his) != 1 || his[0].TS != "13.0" || his[0].ThreadTS != "5.0" {
		t.Errorf("his replies in C1/5.0 = %+v, %v; want the one of U1 at 13.0", his, err)
	}
	want := fmt.Sprintf(`[history C1 limit %d since 10.0 replies C1 5.0 since 10.0 until ""]`, quitReadLimit)
	if got := fmt.Sprint(api.calls); got != want {
		t.Errorf("calls = %s, want %s", got, want)
	}
	api.err = errors.New("slack is down")
	if _, err := hisMessagesSince(api, core.DraftKey{TeamID: "T1", ChannelID: "C1"}, "10.0"); err == nil {
		t.Error("a read Slack refused answered no error: quit would take it for no message")
	}
}

// sentTaker is an App whose failed send Slack turns out to have: the
// draft of T1/C1 is to be discarded.
type sentTaker struct {
	recordingSaver
	within time.Duration
	read   func(core.DraftKey, string) error
	// sent is the conversations shutdown said had their draft sent.
	sent []core.DraftKey
}

func (s *sentTaker) DraftsSentBeforeQuit(keys []core.DraftKey) { s.sent = keys }

func (s *sentTaker) DraftsLessSentText(within time.Duration, read ui.HisMessagesSince) []core.DraftChange {
	s.within = within
	key := core.DraftKey{TeamID: "T1", ChannelID: "C1"}
	if s.read != nil {
		_, err := read(core.DraftKey{TeamID: "T9", ChannelID: "C1"}, "1.0")
		_ = s.read(key, fmt.Sprint(err))
	}
	return []core.DraftChange{{Key: key}}
}

// shutdown saves the drafts, then saves again the ones the read at quit
// changed: here the draft of a send Slack has is discarded.
func TestShutdown_SavesAgainTheDraftsThatLostSentText(t *testing.T) {
	api := &fakeDraftAPI{}
	router := newWorkspaceRouter()
	router.Add(&WorkspaceContext{TeamID: "T1", Drafts: newDraftEngine(api, "T1")})
	var gone string
	app := &sentTaker{read: func(_ core.DraftKey, err string) error { gone = err; return nil }}
	app.drafts = []core.DraftChange{{Key: core.DraftKey{TeamID: "T1", ChannelID: "C1"}, Text: "on it", Edited: time.UnixMilli(7)}}
	shutdown(app, router)
	if want := "[create C1 on it delete Dr1]"; fmt.Sprint(api.Calls()) != want {
		t.Errorf("calls = %s, want %s: the draft saved at quit, then discarded once Slack said it has the message", fmt.Sprint(api.Calls()), want)
	}
	if app.within != quitReadBudget {
		t.Errorf("the reads got %s in all, want %s", app.within, quitReadBudget)
	}
	if gone != errWorkspaceGone.Error() {
		t.Errorf("a read for a workspace that is not connected answered %q, want %q", gone, errWorkspaceGone)
	}
}

// The save at quit finds the draft sent from another device: it makes
// a new draft at once, the text has no later chance, and shutdown tells
// the App which conversation it was, so that the text of the sent draft
// is looked for among his messages.
func TestShutdown_ADraftSentElsewhereIsSavedAgainAtQuitAndToldToTheApp(t *testing.T) {
	api := &fakeDraftAPI{list: func() ([]slackclient.Draft, error) {
		return []slackclient.Draft{attached("Dr7", "C1", "", "1.0")}, nil
	}}
	api.update = func(string, slackclient.DraftWrite) (slackclient.Draft, error) {
		return slackclient.Draft{}, rejected("draft_already_sent")
	}
	engine := newDraftEngine(api, "T1")
	if _, err := engine.Load(context.Background()); err != nil {
		t.Fatal(err)
	}
	router := newWorkspaceRouter()
	router.Add(&WorkspaceContext{TeamID: "T1", Drafts: engine})
	key := core.DraftKey{TeamID: "T1", ChannelID: "C1"}
	app := &sentTaker{}
	app.drafts = []core.DraftChange{{Key: key, Text: "sent typed", Edited: time.UnixMilli(7)}}
	shutdown(app, router)
	if want := "[list update Dr7 sent typed 7 create C1 sent typed delete Dr1]"; fmt.Sprint(api.Calls()) != want {
		t.Errorf("calls = %s, want %s: the refused save is made again at once, as a new draft", fmt.Sprint(api.Calls()), want)
	}
	if len(app.sent) != 1 || app.sent[0] != key {
		t.Errorf("shutdown told the App the drafts of %v were sent, want [%v]", app.sent, key)
	}
}
