package gui

import (
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/pinned"
)

// jumpPinnedSidebar is a sidebar of five pinned threads: three in the
// list, one working below it, one on the Settled shelf, all invented.
func jumpPinnedSidebar() PinnedSidebar {
	row := func(ch, ts, title string, w pinned.Word) PinnedRow {
		return PinnedRow{Key: pinned.Key{Team: "T1", Channel: ch, Thread: ts}, Glyph: "hash", Where: "kiosk-app", Title: title, Word: w}
	}
	waits := pinned.Word{Kind: pinned.KindAgentWaits, Text: "Waits for you", Shape: pinned.ShapePause, Tone: pinned.ToneAmber, Weight: 600}
	working := pinned.Word{Kind: pinned.KindWorking, Text: "Working", Shape: pinned.ShapeArc, Tone: pinned.ToneBlue, Weight: 600}
	at := pinned.Word{Kind: pinned.KindTime, Text: "9:41 AM"}
	return PinnedSidebar{
		TeamID: "T1", Workspace: "Tidewater Bikes",
		Top: []PinnedRow{
			row("C1", "1.000100", "Receipt printer retries <script>x</script>", waits),
			row("C1", "2.000100", "Kiosk 4 checkout freezes", at),
			row("C2", "3.000100", "Van rota for Saturday", at),
		},
		ListWorking: []PinnedRow{row("C1", "4.000100", "Kiosk map tiles", working)},
		Shelves:     []PinnedShelf{{Group: pinned.Settled, Name: "Settled", Rows: []PinnedRow{row("C3", "5.000100", "Kiosk copy for rentals", at)}}},
	}
}

// Jump's "Pinned threads": with pinned=1 the search answers the pinned
// threads first, in the sidebar's order, four with nothing typed and the
// matching titles for typed text, each with its row's word; without it,
// or for another workspace, none.
func TestJump_PinnedThreads(t *testing.T) {
	store, srv := serveTest(t, nil)
	store.SetJump(Jump{TeamID: "T1", Find: func(q string, remote bool) []JumpRow {
		return []JumpRow{{ListRow: ListRow{ID: "C1", Name: "kiosk-app", Type: "channel"}, Joined: true}}
	}})
	store.SetPinned(jumpPinnedSidebar())
	search := func(path string) []jumpShown {
		t.Helper()
		resp, err := http.Get(srv.URL() + path)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		body, _ := io.ReadAll(resp.Body)
		var got struct{ Rows []jumpShown }
		if err := json.Unmarshal(body, &got); err != nil {
			t.Fatalf("%s: %v: %s", path, err, body)
		}
		return got.Rows
	}
	ids := func(rows []jumpShown) string {
		var out []string
		for _, r := range rows {
			out = append(out, r.Group+":"+r.ID)
		}
		return strings.Join(out, " ")
	}

	if got, want := ids(search("jump?q=&pinned=1")), "pinned:C1/1.000100 pinned:C1/2.000100 pinned:C2/3.000100 pinned:C1/4.000100 rest:C1"; got != want {
		t.Errorf("nothing typed:\n got %s\nwant %s", got, want)
	}
	if got, want := ids(search("jump?q="+url.QueryEscape("kiosk")+"&pinned=1")), "pinned:C1/2.000100 pinned:C1/4.000100 pinned:C3/5.000100 rest:C1"; got != want {
		t.Errorf("kiosk typed:\n got %s\nwant %s", got, want)
	}
	if got, want := ids(search("jump?q=")), "rest:C1"; got != want {
		t.Errorf("without pinned=1:\n got %s\nwant %s", got, want)
	}
	rows := search("jump?q=re&pinned=1")
	if len(rows) == 0 || rows[0].ID != "C1/1.000100" {
		t.Fatalf("re typed: %s", ids(rows))
	}
	for _, w := range []string{`<span class="nm"><u>Re</u>ceipt printer retries &lt;script&gt;x&lt;/script&gt;</span>`, `<span class="sec">kiosk-app</span>`, `data-tone="amber"`, `Waits for you`} {
		if !strings.Contains(rows[0].HTML, w) {
			t.Errorf("row lacks %s:\n%s", w, rows[0].HTML)
		}
	}
	if strings.Contains(rows[0].HTML, "<script>") {
		t.Errorf("a title is not escaped: %s", rows[0].HTML)
	}

	other := jumpPinnedSidebar()
	other.TeamID = "T2"
	store.SetPinned(other)
	if got, want := ids(search("jump?q=&pinned=1")), "rest:C1"; got != want {
		t.Errorf("another workspace's pinned threads:\n got %s\nwant %s", got, want)
	}
}
