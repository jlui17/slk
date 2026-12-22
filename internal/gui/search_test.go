package gui

import (
	"net/http"
	"net/url"
	"strings"
	"testing"
)

// A message search reaches Slack only from the page: it is a POST under
// the write checks, so another page in the browser or a rebinding name
// searches nothing as the user.
func TestSearchAsksSlackOnlyForThePage(t *testing.T) {
	store, srv := serveTest(t, nil)
	asked := 0
	store.SetSearch(Search{TeamID: "T1", Run: func(string) SearchFound {
		asked++
		return SearchFound{}
	}})
	u, _ := url.Parse(srv.URL())
	for _, c := range []struct {
		name string
		edit func(*http.Request)
		want int
	}{
		{"another origin", func(r *http.Request) { r.Header.Set("Origin", "http://elsewhere.example") }, http.StatusForbidden},
		{"no Origin, a cross-site fetch", func(r *http.Request) { r.Header.Del("Origin"); r.Header.Set("Sec-Fetch-Site", "cross-site") }, http.StatusForbidden},
		{"another Host", func(r *http.Request) { r.Host = "rebound.example:80" }, http.StatusForbidden},
		{"a form", func(r *http.Request) { r.Header.Set("Content-Type", "application/x-www-form-urlencoded") }, http.StatusUnsupportedMediaType},
		{"the page", nil, http.StatusOK},
	} {
		req, _ := http.NewRequest(http.MethodPost, srv.URL()+"search", strings.NewReader(`{"team":"T1","query":"deploy"}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", "http://"+u.Host)
		if c.edit != nil {
			c.edit(req)
		}
		before := asked
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		if resp.StatusCode != c.want || (asked > before) != (c.want == http.StatusOK) {
			t.Errorf("%s: %d and Slack asked %d times, want %d", c.name, resp.StatusCode, asked-before, c.want)
		}
	}
}
