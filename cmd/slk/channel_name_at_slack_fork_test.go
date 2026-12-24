package main

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/slack-go/slack"
)

// A mention written with a label costs Slack nothing while its message
// is only loaded. Asked for the channel's name (the reader acted on the
// mention), the resolver asks Slack once, holds the name and tells the
// UI, and answers the next question from what it holds.
func TestNameAtSlack_AsksOnceAndOnlyWhenAsked(t *testing.T) {
	asked := 0
	hold := make(chan struct{}) // a lookup the loading started would wait here
	held := true
	r := newChannelResolver("T1", nil, func(_ context.Context, id string) (*slack.Channel, error) {
		if held {
			<-hold
		}
		asked++
		ch := &slack.Channel{}
		ch.ID, ch.Name, ch.IsChannel = id, "roof-deck", true
		return ch, nil
	})
	told := map[string]string{}
	r.nameStore().NotifyFrom(0, func(id, name string) { told[id] = name })

	resolveMessageMentions(core.MessageItem{Text: "everyone please read <#C41|announcements>"}, newUserNameFill(nil), nil, nil, r)
	if _, asking := r.inflight.Load("C41"); asking {
		t.Fatal("loading a message with a labelled mention started a lookup of its channel")
	}
	close(hold)
	held = false

	for i := range 2 {
		name, err := r.nameAtSlack(context.Background(), "C41")
		if name != "roof-deck" || err != nil || asked != 1 {
			t.Errorf("question %d: %q, %v, Slack asked %d times; want roof-deck from one request", i+1, name, err, asked)
		}
	}
	if !maps.Equal(told, map[string]string{"C41": "roof-deck"}) {
		t.Errorf("the UI was told %v, want C41 as roof-deck", told)
	}
}

// When Slack does not show the channel, or what it shows is no channel,
// the question is answered with why, nothing is held, and the next
// question asks Slack again: there is no wait after a failure.
func TestNameAtSlack_SaysWhySlackGaveNoName(t *testing.T) {
	notFound := fmt.Errorf("getting conversation C41: %w", errors.New("channel_not_found"))
	for _, c := range []struct {
		name   string
		answer func(*slack.Channel) error
		is     error
	}{
		{"Slack refuses", func(*slack.Channel) error { return notFound }, notFound},
		{"a direct message", func(ch *slack.Channel) error { ch.ID, ch.Name, ch.IsIM = "C41", "cleo", true; return nil }, nil},
		{"another conversation", func(ch *slack.Channel) error { ch.ID, ch.Name, ch.IsChannel = "C99", "other", true; return nil }, nil},
		{"no name", func(ch *slack.Channel) error { ch.ID, ch.IsChannel = "C41", true; return nil }, nil},
	} {
		t.Run(c.name, func(t *testing.T) {
			asked := 0
			r := newChannelResolver("T1", nil, func(context.Context, string) (*slack.Channel, error) {
				asked++
				ch := &slack.Channel{}
				if err := c.answer(ch); err != nil {
					return nil, err
				}
				return ch, nil
			})
			for i := range 2 {
				name, err := r.nameAtSlack(context.Background(), "C41")
				if name != "" || err == nil || (c.is != nil && !errors.Is(err, c.is)) {
					t.Errorf("question %d: %q, %v; want no name and why", i+1, name, err)
				}
			}
			if _, has := r.nameStore().Get("C41"); has || asked != 2 {
				t.Errorf("held a name: %v; Slack asked %d times, want once a question", has, asked)
			}
		})
	}
	// The question does not wait on Slack past the time an answer still
	// counts as the click's own (10 s): the lookup has a limit inside it.
	var limit time.Duration
	r := newChannelResolver("T1", nil, func(ctx context.Context, _ string) (*slack.Channel, error) {
		if by, ok := ctx.Deadline(); ok {
			limit = time.Until(by)
		}
		return nil, context.DeadlineExceeded
	})
	if _, err := r.nameAtSlack(context.Background(), "C41"); !errors.Is(err, context.DeadlineExceeded) || limit <= 0 || limit >= 10*time.Second {
		t.Errorf("Slack never answering: %v, with %s to answer in; want the deadline's error and a limit under 10 s", err, limit)
	}
	if name, err := (*channelResolver)(nil).nameAtSlack(context.Background(), "C41"); name != "" || err == nil {
		t.Errorf("with no resolver: %q, %v", name, err)
	}
}
