package slackclient

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/slack-go/slack"
)

func TestGetReplyAt(t *testing.T) {
	mock := &mockSlackAPI{
		getConversationRepliesFn: func(params *slack.GetConversationRepliesParameters) ([]slack.Message, bool, string, error) {
			if params.Timestamp != "1700000001.000000" || params.Latest != "1700000002.000000" ||
				!params.Inclusive || params.Limit != 2 || params.Cursor != "" {
				t.Errorf("params = %+v, want single targeted page", params)
			}
			return []slack.Message{
				{Msg: slack.Msg{Timestamp: "1700000001.000000", Text: "parent msg", User: "U1"}},
				{Msg: slack.Msg{Timestamp: "1700000002.000000", Text: "reply 1", User: "U2"}},
			}, true, "cursor_more", nil
		},
	}
	client := &Client{api: mock}

	m, err := client.GetReplyAt(context.Background(), "C123", "1700000001.000000", "1700000002.000000")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if m == nil || m.Text != "reply 1" {
		t.Fatalf("m = %+v, want reply 1 (no pagination despite hasMore)", m)
	}
}

// A latest= page can return the nearest-older reply when ts itself
// doesn't exist; GetReplyAt must report nil, not that neighbor.
func TestGetReplyAt_MissingTS(t *testing.T) {
	mock := &mockSlackAPI{
		getConversationRepliesFn: func(params *slack.GetConversationRepliesParameters) ([]slack.Message, bool, string, error) {
			return []slack.Message{
				{Msg: slack.Msg{Timestamp: "1700000001.000000", Text: "parent msg", User: "U1"}},
			}, false, "", nil
		},
	}
	client := &Client{api: mock}

	m, err := client.GetReplyAt(context.Background(), "C123", "1700000001.000000", "1700000009.000000")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if m != nil {
		t.Fatalf("m = %+v, want nil for a ts not in the thread", m)
	}
}

func (m *mockSlackAPI) GetConversationHistoryContext(_ context.Context, params *slack.GetConversationHistoryParameters) (*slack.GetConversationHistoryResponse, error) {
	return m.GetConversationHistory(params)
}

func (m *mockSlackAPI) GetConversationRepliesContext(_ context.Context, params *slack.GetConversationRepliesParameters) ([]slack.Message, bool, string, error) {
	return m.GetConversationReplies(params)
}

// blockingConvAPI never answers until the caller's ctx dies, standing
// in for a wedged users.conversations request.
type blockingConvAPI struct{ mockSlackAPI }

func (m *blockingConvAPI) GetConversationsForUserContext(ctx context.Context, params *slack.GetConversationsForUserParameters) ([]slack.Channel, string, error) {
	<-ctx.Done()
	return nil, "", ctx.Err()
}

func TestGetChannels_ForwardsContextIntoTheRequest(t *testing.T) {
	c := &Client{api: &blockingConvAPI{}}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Millisecond)
	defer cancel()
	_, err := c.GetChannels(ctx)
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("GetChannels err = %v, want the caller's deadline to reach the request", err)
	}
}

// authCtxAPI records the ctx auth.test was called with.
type authCtxAPI struct {
	mockSlackAPI
	got context.Context
}

func (m *authCtxAPI) AuthTestContext(ctx context.Context) (*slack.AuthTestResponse, error) {
	m.got = ctx
	return &slack.AuthTestResponse{TeamID: "T1", UserID: "U1", URL: "https://x.slack.com/"}, nil
}

func TestConnect_ForwardsContextToAuthTest(t *testing.T) {
	api := &authCtxAPI{}
	c := &Client{api: api}
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	if err := c.Connect(ctx); err != nil {
		t.Fatalf("Connect: %v", err)
	}
	if api.got == nil {
		t.Fatal("auth.test never saw a ctx")
	}
	if _, ok := api.got.Deadline(); !ok {
		t.Error("Connect dropped the caller's deadline on the way to auth.test")
	}
}

func TestGetUnreadCounts_HonorsContext(t *testing.T) {
	release := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		<-release
	}))
	t.Cleanup(func() {
		close(release)
		srv.Close()
	})

	c := &Client{
		token:      "xoxc-test",
		apiBaseURL: srv.URL + "/api/",
	}
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()

	start := time.Now()
	_, _, _, err := c.GetUnreadCounts(ctx)
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("GetUnreadCounts against a hung server: err = %v, want ctx deadline", err)
	}
	if elapsed := time.Since(start); elapsed > 5*time.Second {
		t.Errorf("returned after %s; the ctx cap did not take effect", elapsed)
	}
}

// A starred private channel or group DM sits in Starred with the channel
// and DM stars, in Slack's order, as in the Slack app. Stars now come from
// client.userBoot's starred list, which holds every kind of conversation.
func TestGetStarredChannels_ReadsGroupStars(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/client.userBoot" {
			_, _ = w.Write([]byte(`{"ok":false,"error":"unknown_method"}`))
			return
		}
		_, _ = w.Write([]byte(`{"ok":true,"starred":["C1","G1","D1"]}`))
	}))
	defer srv.Close()
	c := &Client{token: "xoxc-test", cookie: "d", apiBaseURL: srv.URL + "/api/"}

	got, err := c.GetStarredConversations(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"C1", "G1", "D1"}; !slices.Equal(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
}

// GetReplyAt and GetViewRaw run on a workspace's WebSocket event
// goroutine (the followed-thread lookup, a view_updated with no view),
// and the API client has no timeout of its own: each must give up when
// its ctx does, or a server that never answers stalls every later event
// of the workspace. GetMessageAt (the link preview) and PinCount take a
// ctx with a deadline too, which must bound them the same way.
func TestSingleMessageAndViewReads_HonorContext(t *testing.T) {
	release := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-release:
		case <-r.Context().Done():
		}
	}))
	t.Cleanup(func() {
		close(release)
		srv.Close()
	})
	c := &Client{
		api:        slack.New("xoxc-test", slack.OptionAPIURL(srv.URL+"/api/")),
		token:      "xoxc-test",
		apiBaseURL: srv.URL + "/api/",
	}
	reads := map[string]func(ctx context.Context) error{
		"GetReplyAt": func(ctx context.Context) error {
			_, err := c.GetReplyAt(ctx, "C1", "1.000", "1.000")
			return err
		},
		"GetMessageAt": func(ctx context.Context) error {
			_, err := c.GetMessageAt(ctx, "C1", "1.000")
			return err
		},
		"PinCount": func(ctx context.Context) error {
			_, err := c.PinCount(ctx, "C1")
			return err
		},
		"GetViewRaw": func(ctx context.Context) error {
			_, err := c.GetViewRaw(ctx, "V1")
			return err
		},
	}
	for name, read := range reads {
		t.Run(name, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
			defer cancel()
			done := make(chan error, 1)
			go func() { done <- read(ctx) }()
			select {
			case err := <-done:
				if !errors.Is(err, context.DeadlineExceeded) {
					t.Fatalf("err = %v, want the ctx deadline", err)
				}
			case <-time.After(5 * time.Second):
				t.Fatal("still waiting on a server that never answers 5s after the ctx deadline")
			}
		})
	}
}

// A bot's reply is named by the author ID its messages are keyed on
// (core.BotAuthorID: bot_id and username), so the Threads view's "last
// by" resolves to the same name as the reply itself, and two senders of
// one webhook stay apart.
func TestParseThreadsView_BotLastReplyByIsTheBotAuthorID(t *testing.T) {
	page, err := parseThreadsView([]byte(`{"ok":true,"has_more":false,"threads":[
		{"root_msg":{"user":"U1","channel":"C1","ts":"1.000000","thread_ts":"1.000000","latest_reply":"3.000000","subscribed":true},
		 "latest_replies":[
			{"bot_id":"B1","username":"deploys","ts":"2.000000","subtype":"bot_message"},
			{"bot_id":"B1","username":"alerts","ts":"3.000000","subtype":"bot_message"}]}]}`), "")
	if err != nil {
		t.Fatal(err)
	}
	if len(page.Threads) != 1 {
		t.Fatalf("threads = %d, want 1", len(page.Threads))
	}
	if got, want := page.Threads[0].LastReplyBy, core.BotAuthorID("B1", "alerts"); got != want {
		t.Errorf("LastReplyBy = %q, want %q", got, want)
	}
}
