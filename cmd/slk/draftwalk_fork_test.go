package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"math/rand"
	"slices"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/draftmodel"
	slackclient "github.com/gammons/slk/internal/slack"
	"github.com/gammons/slk/internal/slack/mrkdwn"
)

// The walk of the draft engine. internal/ui's walk of sends and drafts
// runs the real App against draftmodel.Slack, which says what a save, a
// discard, a send and a list leave at Slack. This walk holds the real
// draftEngine and sendWithDraft to those rules: two engines (two slks
// of one account) make seeded random calls against walkSlack, a fake of
// Slack's drafts API that takes, refuses, or takes and answers with an
// error, and the same calls go to a draftmodel.Slack. After every call
// Slack's drafts, its messages, and which drafts each engine knows of
// must be what the model says.

var (
	draftWalkSeed  = flag.Int64("draftwalk.seed", 0, "run the draft engine walk with this one seed (0: the gate's seeds)")
	draftWalkSeeds = flag.Int("draftwalk.seeds", 0, "how many seeds the draft engine walk runs, from 1 (0: the gate's count)")
)

const (
	draftWalkGateSeeds = 300
	draftWalkSteps     = 60
	draftWalkTeam      = "T1"
)

var errWalkNetwork = errors.New("the answer never came")

// walkDraft is one draft at walkSlack.
type walkDraft struct {
	id   string
	dest draftDest
	text string
	rev  int
}

// walkSlack is Slack's drafts API and chat.postMessage for one account.
// Its rules are the ones the engine's own comments name: a conversation
// has one draft, a second create answers attached_draft_exists, a call
// on a draft that is gone answers draft_already_sent when a message
// marked it sent and draft_not_found when it was deleted, and a message
// sent with a draft marks that draft sent. how is the outcome of the
// next call that would change something; the calls after it are taken.
type walkSlack struct {
	drafts   []*walkDraft // the active ones
	sent     []string     // the ids of the drafts a message marked sent
	messages []draftmodel.Message
	nextID   int
	how      draftmodel.Outcome
	armed    bool
}

// outcome is how the call being made is answered.
func (s *walkSlack) outcome() draftmodel.Outcome {
	if !s.armed {
		return draftmodel.Took
	}
	s.armed = false
	return s.how
}

func (s *walkSlack) byID(id string) *walkDraft {
	for _, d := range s.drafts {
		if d.id == id {
			return d
		}
	}
	return nil
}

func (s *walkSlack) byDest(dest draftDest) *walkDraft {
	for _, d := range s.drafts {
		if d.dest == dest {
			return d
		}
	}
	return nil
}

func (s *walkSlack) remove(d *walkDraft) {
	s.drafts = slices.DeleteFunc(s.drafts, func(x *walkDraft) bool { return x == d })
}

// gone is Slack's refusal of a call on the draft id, which is not
// active.
func (s *walkSlack) gone(method, id string) error {
	code := "draft_not_found"
	if slices.Contains(s.sent, id) {
		code = "draft_already_sent"
	}
	return &slackclient.DraftRejectedError{Method: method, Code: code}
}

func (d *walkDraft) wire() slackclient.Draft {
	out := slackclient.Draft{ID: d.id, LastUpdatedTS: fmt.Sprintf("%d.0", d.rev),
		Destinations: []slackclient.DraftDestination{{ChannelID: d.dest.channelID, ThreadTS: d.dest.threadTS}}}
	if block := mrkdwn.Convert(d.text); block != nil {
		out.Blocks = slack.Blocks{BlockSet: []slack.Block{block}}
	}
	return out
}

func (s *walkSlack) ListDrafts(context.Context) ([]slackclient.Draft, error) {
	var out []slackclient.Draft
	for _, d := range s.drafts {
		out = append(out, d.wire())
	}
	return out, nil
}

func (s *walkSlack) CreateDraft(_ context.Context, w slackclient.DraftWrite) (slackclient.Draft, error) {
	dest := draftDest{w.ChannelID, w.ThreadTS}
	if s.byDest(dest) != nil {
		return slackclient.Draft{}, &slackclient.DraftRejectedError{Method: "drafts.create", Code: "attached_draft_exists"}
	}
	how := s.outcome()
	if how == draftmodel.Refused {
		return slackclient.Draft{}, errWalkNetwork
	}
	s.nextID++
	d := &walkDraft{id: fmt.Sprintf("Dr%d", s.nextID), dest: dest, text: w.Text, rev: 1}
	s.drafts = append(s.drafts, d)
	if how == draftmodel.TookThenError {
		return slackclient.Draft{}, errWalkNetwork
	}
	return d.wire(), nil
}

func (s *walkSlack) UpdateDraft(_ context.Context, id string, w slackclient.DraftWrite) (slackclient.Draft, error) {
	d := s.byID(id)
	if d == nil {
		return slackclient.Draft{}, s.gone("drafts.update", id)
	}
	how := s.outcome()
	if how == draftmodel.Refused {
		return slackclient.Draft{}, errWalkNetwork
	}
	d.text = w.Text
	d.rev++
	if how == draftmodel.TookThenError {
		return slackclient.Draft{}, errWalkNetwork
	}
	return d.wire(), nil
}

func (s *walkSlack) DeleteDraft(_ context.Context, id string) error {
	d := s.byID(id)
	if d == nil {
		return s.gone("drafts.delete", id)
	}
	how := s.outcome()
	if how == draftmodel.Refused {
		return errWalkNetwork
	}
	s.remove(d)
	if how == draftmodel.TookThenError {
		return errWalkNetwork
	}
	return nil
}

func (s *walkSlack) post(channelID, threadTS, text string, with *slackclient.DraftRef) (string, string, *slack.RichTextBlock, error) {
	var d *walkDraft
	if with != nil {
		if d = s.byID(with.ID); d == nil {
			// Nothing is posted: Slack refuses a message whose draft is gone.
			return "", "", nil, fmt.Errorf("sending message: %w", slack.SlackErrorResponse{Err: "draft_already_sent"})
		}
		if with.LastUpdatedTS != d.wire().LastUpdatedTS {
			// Nor one whose draft is newer than the caller holds it.
			return "", "", nil, fmt.Errorf("sending message: %w", slack.SlackErrorResponse{Err: "draft_has_conflict"})
		}
	}
	how := s.outcome()
	if how == draftmodel.Refused {
		return "", "", nil, errWalkNetwork
	}
	s.messages = append(s.messages, draftmodel.Message{Key: core.DraftKey{TeamID: draftWalkTeam, ChannelID: channelID, ThreadTS: threadTS}, Text: text})
	if d != nil {
		s.remove(d)
		s.sent = append(s.sent, d.id)
	}
	if how == draftmodel.TookThenError {
		return "", "", nil, errWalkNetwork
	}
	return fmt.Sprintf("%d.0", len(s.messages)), text, nil, nil
}

func (s *walkSlack) SendMessage(_ context.Context, channelID, text string) (string, string, *slack.RichTextBlock, error) {
	return s.post(channelID, "", text, nil)
}

func (s *walkSlack) SendReply(_ context.Context, channelID, threadTS, text string, _ bool) (string, string, *slack.RichTextBlock, error) {
	return s.post(channelID, threadTS, text, nil)
}

func (s *walkSlack) SendDraft(_ context.Context, channelID, threadTS, text string, _ bool, ref slackclient.DraftRef) (string, string, *slack.RichTextBlock, error) {
	return s.post(channelID, threadTS, text, &ref)
}

// draftWalkRun makes the seed's calls and returns what each did and the
// first difference from the model, "" when there is none.
func draftWalkRun(seed int64, steps int) (said []string, failed string) {
	rng := rand.New(rand.NewSource(seed))
	ctx := context.Background()
	real, model := &walkSlack{}, draftmodel.New()
	engines := []*draftEngine{newDraftEngine(real, draftWalkTeam), newDraftEngine(real, draftWalkTeam)}
	devices := []*draftmodel.Device{draftmodel.NewDevice(), draftmodel.NewDevice()}
	dests := []draftDest{{"C1", ""}, {"C1", "1.000001"}, {"C2", ""}}
	for n := 1; n <= steps; n++ {
		i := rng.Intn(2)
		dest := dests[rng.Intn(len(dests))]
		key := core.DraftKey{TeamID: draftWalkTeam, ChannelID: dest.channelID, ThreadTS: dest.threadTS}
		how := []draftmodel.Outcome{draftmodel.Took, draftmodel.Took, draftmodel.Took, draftmodel.Refused, draftmodel.TookThenError}[rng.Intn(5)]
		text := fmt.Sprintf("w%03d", n)
		real.how, real.armed = how, true
		var op string
		var got, want any
		switch rng.Intn(8) {
		case 0, 1, 2:
			op = fmt.Sprintf("saves %q for %s", text, swDestName(dest))
			res, err := engines[i].Save(ctx, dest, text, time.Unix(int64(n), 0), nil)
			got = draftmodel.SaveWorked
			switch {
			case errors.Is(err, core.ErrDraftHandsOff):
				got = draftmodel.SaveHandsOff
			case errors.Is(err, core.ErrDraftSent):
				got = draftmodel.SaveSent
			case err != nil:
				got = draftmodel.SaveFailed
			case res.Replaced:
				got = draftmodel.SaveWroteOver
			}
			want = model.Save(devices[i], key, text, how)
		case 3:
			op = "discards the draft of " + swDestName(dest)
			got, want = engines[i].Discard(ctx, dest) == nil, model.Discard(devices[i], key, how)
		case 4, 5:
			op = fmt.Sprintf("sends %q to %s", text, swDestName(dest))
			_, _, _, err := sendWithDraft(ctx, real, engines[i], dest.channelID, dest.threadTS, text, false)
			got, want = err == nil, model.Send(devices[i], key, text, how)
		default:
			op, how = "lists the drafts", draftmodel.Took
			real.armed = false
			_, err := engines[i].Load(ctx)
			model.List(devices[i], draftWalkTeam)
			got, want = err == nil, true
		}
		said = append(said, fmt.Sprintf("slk %d %s, and Slack %s", i+1, op, how))
		if got != want {
			return said, fmt.Sprintf("the engine's answer to its caller was: %v; the model's is: %v", got, want)
		}
		if why := draftWalkDiff(real, model, engines, devices, dests); why != "" {
			return said, why
		}
	}
	return said, ""
}

func swDestName(d draftDest) string {
	if d.threadTS != "" {
		return d.channelID + "/" + d.threadTS
	}
	return d.channelID
}

// draftWalkDiff is the first difference between Slack and the model.
func draftWalkDiff(real *walkSlack, model *draftmodel.Slack, engines []*draftEngine, devices []*draftmodel.Device, dests []draftDest) string {
	for _, dest := range dests {
		key := core.DraftKey{TeamID: draftWalkTeam, ChannelID: dest.channelID, ThreadTS: dest.threadTS}
		got, has := "", false
		if d := real.byDest(dest); d != nil {
			got, has = d.text, true
		}
		want, wants := model.Drafts[key]
		if has != wants || got != want.Text {
			return fmt.Sprintf("Slack's draft of %s is %q (there: %v) and the model's is %q (there: %v)", swDestName(dest), got, has, want.Text, wants)
		}
		for i, e := range engines {
			ent, knows := e.entry(dest)
			_, modelKnows := devices[i].Knows[key]
			if knows != modelKnows {
				return fmt.Sprintf("slk %d's engine knows a draft of %s: %v (%+v); the model says: %v", i+1, swDestName(dest), knows, ent, modelKnows)
			}
			// It knows the draft Slack has now, or a stale one, as the model does.
			current := has && real.byDest(dest).id == ent.id
			if knows && current != (want.ID == devices[i].Knows[key] && wants) {
				return fmt.Sprintf("slk %d's engine knows the draft %s of %s, which is Slack's present one: %v; the model says: %v", i+1, ent.id, swDestName(dest), current, !current)
			}
		}
	}
	var got, want []string
	for _, m := range real.messages {
		got = append(got, m.Key.ChannelID+"/"+m.Key.ThreadTS+" "+m.Text)
	}
	for _, m := range model.Messages {
		want = append(want, m.Key.ChannelID+"/"+m.Key.ThreadTS+" "+m.Text)
	}
	sort.Strings(got)
	sort.Strings(want)
	if !slices.Equal(got, want) {
		return fmt.Sprintf("Slack's messages are %v and the model's are %v", got, want)
	}
	return ""
}

// TestDraftWalk_TheEngineDoesWhatTheModelSays is the walk.
func TestDraftWalk_TheEngineDoesWhatTheModelSays(t *testing.T) {
	first, last := int64(1), int64(draftWalkGateSeeds)
	if *draftWalkSeeds != 0 {
		last = int64(*draftWalkSeeds)
	}
	if *draftWalkSeed != 0 {
		first, last = *draftWalkSeed, *draftWalkSeed
	}
	for seed := first; seed <= last; seed++ {
		said, failed := draftWalkRun(seed, draftWalkSteps)
		if failed == "" {
			continue
		}
		// The shortest run of this seed that fails: its first steps.
		t.Fatalf("draft engine walk, seed %d, failed at call %d. Run it again with: tools/go.sh test ./cmd/slk/ -run TestDraftWalk_TheEngineDoesWhatTheModelSays -draftwalk.seed=%d\n  %s\nThen: %s\nEither the engine (cmd/slk/drafts.go) is wrong, or internal/draftmodel/slack.go no longer says what it does: internal/ui's send walk runs on that model, so change the model only with that walk passing.",
			seed, len(said), seed, strings.Join(said, "\n  "), failed)
	}
}
