package slackclient

import (
	"context"
	"encoding/json"
	"net/url"
	"testing"

	"github.com/slack-go/slack"
)

// sentBlockJSON is block as the blocks form value carries it: a
// one-element array.
func sentBlockJSON(t *testing.T, block *slack.RichTextBlock) string {
	t.Helper()
	if block == nil {
		t.Fatal("no block returned")
	}
	j, err := json.Marshal([]slack.Block{block})
	if err != nil {
		t.Fatal(err)
	}
	return string(j)
}

// The block a send returns is the block it posted, so the sender's copy
// draws what Slack stores: on the plain path, for a reply, and with the
// chips applied.
func TestSendReturnsTheBlockItPosted(t *testing.T) {
	t.Run("message", func(t *testing.T) {
		api, getForm, closeFn := newTestSlackAPI(t, "")
		defer closeFn()
		c := &Client{api: api}
		_, _, block, err := c.SendMessage(context.Background(), "C1", "**hello**\n\n- one\n- two")
		if err != nil {
			t.Fatal(err)
		}
		if got, posted := sentBlockJSON(t, block), getForm().Get("blocks"); got != posted {
			t.Errorf("returned block %s, posted %s", got, posted)
		}
	})
	t.Run("reply", func(t *testing.T) {
		api, getForm, closeFn := newTestSlackAPI(t, "")
		defer closeFn()
		c := &Client{api: api}
		_, _, block, err := c.SendReply(context.Background(), "C1", "1700000000.000100", "first\n\nsecond", false)
		if err != nil {
			t.Fatal(err)
		}
		if got, posted := sentBlockJSON(t, block), getForm().Get("blocks"); got != posted {
			t.Errorf("returned block %s, posted %s", got, posted)
		}
	})
	t.Run("chips", func(t *testing.T) {
		c, s := newChipServer(t, pendingReply, true)
		_, _, block, err := c.SendMessage(context.Background(), "D0EXAMPLE01", "see "+chipURL)
		if err != nil {
			t.Fatal(err)
		}
		reqs := s.recorded()
		var post url.Values
		for _, r := range reqs {
			if r.path == "/api/chat.postMessage" {
				post = r.form
			}
		}
		if got := sentBlockJSON(t, block); got != post.Get("blocks") {
			t.Errorf("returned block %s, posted %s", got, post.Get("blocks"))
		}
	})
	t.Run("empty", func(t *testing.T) {
		api, _, closeFn := newTestSlackAPI(t, "")
		defer closeFn()
		c := &Client{api: api}
		if _, _, block, _ := c.SendMessage(context.Background(), "C1", ""); block != nil {
			t.Errorf("empty message returned block %+v", block)
		}
	})
}
