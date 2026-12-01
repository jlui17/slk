package main

import (
	"context"
	"testing"
	"testing/synctest"
	"time"

	"github.com/gammons/slk/internal/bootstrap"
	"github.com/gammons/slk/internal/slack/boot"
	"github.com/gammons/slk/internal/slackhttp"
)

// slowBoot is a client.userBoot that answers after d.
type slowBoot struct {
	d       time.Duration
	starred []string
}

func (b slowBoot) UserBoot(ctx context.Context) (*boot.Result, error) {
	select {
	case <-time.After(b.d):
		return &boot.Result{Starred: b.starred}, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// slowCounts is a client.counts that answers after d.
type slowCounts struct{ d time.Duration }

func (c slowCounts) Counts(ctx context.Context) (bootstrap.Counts, error) {
	select {
	case <-time.After(c.d):
		return bootstrap.Counts{}, nil
	case <-ctx.Done():
		return bootstrap.Counts{}, ctx.Err()
	}
}

// A boot whose calls each finish inside bootCallTimeout can take longer
// than bootCallTimeout as a whole. The Starred section still fills from
// that boot's starred list: the section store's own deadline covers its
// own request, not the wait for bootstrap.Run.
func TestRunBootChains_SlowBootStillFillsStarred(t *testing.T) {
	srv := newFakeSlack(t, map[string]string{
		"/api/users.conversations":        `{"ok":true,"channels":[],"response_metadata":{"next_cursor":""}}`,
		"/api/users.channelSections.list": `{"ok":true,"channel_sections":[{"channel_section_id":"ST","type":"stars","next_channel_section_id":"CH","channel_ids_page":{"channel_ids":[],"count":0}},{"channel_section_id":"CH","name":"Channels","type":"channels","channel_ids_page":{"channel_ids":[],"count":0}}],"cursor":""}`,
	})
	client := newTestClient(t, srv.Server)
	client.HTTPClient().Transport.(*slackhttp.BrowserTransport).Inner = handlerTransport{srv.Config.Handler}

	synctest.Test(t, func(t *testing.T) {
		step := bootCallTimeout * 2 / 3
		deps := bootstrap.Deps{
			WorkspaceID: "T1",
			Boot:        slowBoot{d: step, starred: []string{"C_STAR"}},
			Counts:      slowCounts{d: step},
		}
		b := runBootChains(context.Background(), client, deps, true)
		if b.err != nil {
			t.Fatalf("bootstrap.Run: %v", b.err)
		}
		if b.sectionStoreErr != nil {
			t.Fatalf("section store bootstrap: %v", b.sectionStoreErr)
		}
		if section, ok := b.sectionStore.SectionForChannel("C_STAR"); !ok || section != "ST" {
			t.Errorf("C_STAR section = %q (found %t), want ST: the starred list of a %s boot was dropped", section, ok, 2*step)
		}
	})
}
