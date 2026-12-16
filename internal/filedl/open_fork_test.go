package filedl

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"github.com/gammons/slk/internal/slackhttp"
)

// Open streams the file with the credentials Download sends, and saves
// nothing.
func TestOpenStreamsTheFileAndSavesNothing(t *testing.T) {
	var gotAuth string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		w.Write([]byte("a,b,c"))
	}))
	defer srv.Close()
	dir := t.TempDir()
	d := New(slackhttp.NewAuthResolver(nil), dir)
	body, err := d.Open(context.Background(), srv.URL+"/report.csv")
	if err != nil {
		t.Fatal(err)
	}
	got, _ := io.ReadAll(body)
	body.Close()
	if string(got) != "a,b,c" {
		t.Errorf("body = %q", got)
	}
	if gotAuth != "" {
		t.Errorf("a URL no workspace claims was sent Authorization %q", gotAuth)
	}
	if entries, _ := os.ReadDir(dir); len(entries) != 0 {
		t.Errorf("Open saved %d files", len(entries))
	}
}

// Slack's login page, and any answer but 200, is a failure, as for
// Download.
func TestOpenRefusesWhatDownloadRefuses(t *testing.T) {
	for _, c := range []struct {
		name   string
		answer func(http.ResponseWriter)
	}{
		{"login page", func(w http.ResponseWriter) {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Write([]byte("<html><body>Slack login</body></html>"))
		}},
		{"403", func(w http.ResponseWriter) { w.WriteHeader(http.StatusForbidden) }},
	} {
		t.Run(c.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { c.answer(w) }))
			defer srv.Close()
			d := New(slackhttp.NewAuthResolver(nil), t.TempDir())
			if body, err := d.Open(context.Background(), srv.URL+"/report.csv"); err == nil {
				body.Close()
				t.Fatal("Open took it")
			}
		})
	}
}
