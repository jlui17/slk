package gui

import (
	"encoding/json"
	"net/url"
	"slices"
	"testing"
)

// The filter answers from the list slk rendered last, by the sidebar's
// rule (case and accents do not count), in the list's order, and names
// the workspace the list is for.
func TestListFilterAnswersFromTheListRendered(t *testing.T) {
	store, srv := serveTest(t, nil)
	store.SetList(List{TeamID: "T1", Workspace: "Tidewater Bikes", Sections: []ListSection{
		{Key: "S1", Name: "Channels", Rows: []ListRow{{ID: "C1", Name: "kiosk-app"}, {ID: "C2", Name: "launch-checklist"}}},
		{Key: "S2", Name: "Direct messages", Rows: []ListRow{{ID: "D1", Name: "Tomás Varga"}, {ID: "D2", Name: "Ines Okafor"}}},
	}})
	for _, c := range []struct {
		q    string
		want []string
	}{
		{"", []string{"C1", "C2", "D1", "D2"}},
		{"K", []string{"C1", "C2", "D2"}},
		{"tomas", []string{"D1"}},
		{"MÁS", []string{"D1"}},
		{"in", []string{"D2"}},
		{"nothing like it", []string{}},
	} {
		resp, body := get(t, srv.URL()+"list-filter?q="+url.QueryEscape(c.q))
		var got struct {
			Team string   `json:"team"`
			IDs  []string `json:"ids"`
		}
		if err := json.Unmarshal([]byte(body), &got); err != nil || resp.StatusCode != 200 {
			t.Fatalf("%q: %d %s", c.q, resp.StatusCode, body)
		}
		if got.Team != "T1" || !slices.Equal(got.IDs, c.want) {
			t.Errorf("%q: %s %q, want T1 %q", c.q, got.Team, got.IDs, c.want)
		}
	}
	store.SetList(List{})
	if _, body := get(t, srv.URL()+"list-filter?q=k"); body != `{"team":"","ids":[]}` {
		t.Errorf("with no list: %s", body)
	}
}
