package ui

import (
	"context"
	"fmt"
	"regexp"
	"testing"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// pinsWrites is a PinnedThreadService that holds no pin and records each
// write slk asks of it.
type pinsWrites struct{ writes []string }

func (s *pinsWrites) Pins(string) ([]pinned.Pin, error) { return nil, nil }
func (s *pinsWrites) SavePin(p pinned.Pin) error {
	s.writes = append(s.writes, fmt.Sprintf("save %+v", p.Key))
	return nil
}
func (s *pinsWrites) ChangePin(was, now pinned.Pin) error {
	s.writes = append(s.writes, fmt.Sprintf("change %+v", was.Key))
	return nil
}
func (s *pinsWrites) Unpin(k pinned.Key) error {
	s.writes = append(s.writes, fmt.Sprintf("unpin %+v", k))
	return nil
}
func (s *pinsWrites) OwnVersion() int64                             { return 0 }
func (s *pinsWrites) Version() (int64, error)                       { return 0, nil }
func (s *pinsWrites) CachedThread(pinned.Key) (CachedThread, error) { return CachedThread{}, nil }
func (s *pinsWrites) Member(string, string) bool                    { return false }
func (s *pinsWrites) UserInfo(string) (name string, isBot, ok bool) { return "", false, false }
func (s *pinsWrites) ReadThread(context.Context, pinned.Key) (CachedThread, error) {
	return CachedThread{}, nil
}

// Every action on a pinned thread, posted as the page posts it, is
// refused with a reason when its thread is not pinned in the active
// workspace (here a thread in a channel the user has not joined), and none of
// them writes a pin or opens a thread. preview-thread is quiet: it takes
// no outcome.
func TestPinnedActions_ARequestForAThreadNotPinnedIsRefused(t *testing.T) {
	app, _, pageURL := pageApp(t, nil)
	svc := &pinsWrites{}
	app.SetPinnedThreadService(svc)
	otherTeam := "slk has switched to another workspace, so nothing was done."
	notPinned := "That thread is not pinned, so nothing was done."
	n := 0
	for _, c := range []struct {
		typ, fields string
		why         string // the exact reason for a thread of the active workspace, "" for any
	}{
		{gui.ActionUnpinThread, ``, notPinned},
		{gui.ActionSettleThread, ``, notPinned},
		{gui.ActionUnsettleThread, ``, notPinned},
		{gui.ActionSnoozeThread, `,"until":"1h"`, notPinned},
		{gui.ActionWakeThread, ``, notPinned},
		{gui.ActionOpenPinnedThread, ``, "That thread is not in your sidebar, so nothing was done."},
		{gui.ActionUndoThreadMove, `,"move":7`, ""},
		{gui.ActionPinThread, ``, ""},
		{gui.ActionPinThreadInPlace, ``, ""},
		{gui.ActionPreviewThread, ``, ""},
	} {
		for _, team := range []string{"T1", "T2"} {
			n++
			id := fmt.Sprintf("pin%d", n)
			postAction(t, app, pageURL, fmt.Sprintf(`{"type":%q,"id":%q,"team":%q,"channel":"C9","thread":"9.0","message":""%s}`, c.typ, id, team, c.fields))
			outcome := regexp.MustCompile(`<i data-id="` + id + `" data-state="([a-z]+)">([^<]*)</i>`).FindStringSubmatch(pageThread(t, pageURL))
			switch {
			case c.typ == gui.ActionPreviewThread:
				if outcome != nil {
					t.Errorf("%s in %s: outcome %q; a quiet action takes none", c.typ, team, outcome[0])
				}
			case outcome == nil:
				t.Errorf("%s in %s: no outcome", c.typ, team)
			case outcome[1] != "refused" || outcome[2] == "":
				t.Errorf("%s in %s: %s %q; want refused with a reason", c.typ, team, outcome[1], outcome[2])
			case team == "T2" && outcome[2] != otherTeam:
				t.Errorf("%s in another workspace: %q; want %q", c.typ, outcome[2], otherTeam)
			case team == "T1" && c.why != "" && outcome[2] != c.why:
				t.Errorf("%s: %q; want %q", c.typ, outcome[2], c.why)
			}
		}
	}
	if len(svc.writes) != 0 {
		t.Errorf("refused actions wrote %v", svc.writes)
	}
	if got := app.threadPanel.ChannelID() + "/" + app.threadPanel.ThreadTS(); got != "C1/1.0" {
		t.Errorf("the thread panel shows %s; want C1/1.0, as before the actions", got)
	}
}
