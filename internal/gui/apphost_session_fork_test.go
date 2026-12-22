package gui

import (
	"bufio"
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// A Claude Code session works at the app's short address as under the
// token: the panel's part, its moves on the event stream, and each of
// its actions (start, Continue, a prompt, stop) from the page.
func TestAppHost_ASessionWorksThere(t *testing.T) {
	srv, port := appServer(t, AppHost, appToken)
	host := AppHost + ":" + port

	// The event stream says the panel moved, and the part has it.
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, "http://127.0.0.1:"+port+"/events", nil)
	req.Host = host
	for k, v := range page(appToken, nil) {
		req.Header.Set(k, v)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("the event stream: %d", resp.StatusCode)
	}
	lines := make(chan map[string]uint64, 8)
	go func() {
		sc := bufio.NewScanner(resp.Body)
		for sc.Scan() {
			var v map[string]uint64
			// The parts' versions; a commit's line is {"version": n}.
			if rest, ok := strings.CutPrefix(sc.Text(), "data: "); ok && json.Unmarshal([]byte(rest), &v) == nil && !strings.HasPrefix(rest, `{"version"`) {
				lines <- v
			}
		}
	}()
	before := <-lines
	v := sessionPanelOf(pinned.StateStopped)
	v.Stopped = &SessionStopped{Why: "Stopped while slk was away. It was working when slk last saw it.", Continue: true}
	srv.store.SetSessionPanel(v)
	select {
	case v := <-lines:
		if v[partSession] == before[partSession] {
			t.Errorf("the stream's versions %v did not move the session's", v)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the stream said nothing of the panel")
	}
	got, body := asked(t, srv, http.MethodGet, host, "/part/"+partSession, page(appToken, nil), "")
	if got.StatusCode != http.StatusOK || !strings.Contains(body, `data-action="`+ActionContinueSession+`"`) {
		t.Errorf("the session's part: %d %q", got.StatusCode, body)
	}

	write := page(appToken, map[string]string{"Origin": "http://" + host, "Content-Type": "application/json"})
	target := `"team":"T1","channel":"C1","thread":"1.0","message":""`
	for i, act := range []string{
		`{"type":"start-session","id":"s1",` + target + `,"shown":"v1"}`,
		`{"type":"continue-session","id":"s2",` + target + `}`,
		`{"type":"send-to-session","id":"s3",` + target + `,"text":"check the build"}`,
		`{"type":"stop-session","id":"s4",` + target + `}`,
	} {
		if resp, body := asked(t, srv, http.MethodPost, host, "/action", write, act); resp.StatusCode != http.StatusAccepted {
			t.Errorf("action %d: %d %q", i, resp.StatusCode, body)
		}
	}
	var types []string
	for _, a := range queued(srv) {
		types = append(types, a.Type+" "+a.ID)
	}
	if want := "start-session s1,continue-session s2,send-to-session s3,stop-session s4"; strings.Join(types, ",") != want {
		t.Errorf("queued %v, want %s", types, want)
	}
	// Without the cookie none of it is served.
	if resp, _ := asked(t, srv, http.MethodPost, host, "/action", map[string]string{"Sec-Fetch-Site": "same-origin", "Origin": "http://" + host}, `{"type":"continue-session","id":"s5",`+target+`}`); resp.StatusCode != http.StatusNotFound {
		t.Errorf("Continue without the cookie: %d, want 404", resp.StatusCode)
	}
}
