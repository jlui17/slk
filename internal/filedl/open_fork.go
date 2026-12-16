package filedl

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"strings"

	"github.com/gammons/slk/internal/slackhttp"
)

// Open fetches rawURL as Download does, with the same credentials tried
// in the same order, and hands back the body for the caller to read and
// close instead of saving it: the thread page streams a file to the
// browser, which saves it where the user is (internal/gui, files.go).
func (d *Downloader) Open(ctx context.Context, rawURL string) (io.ReadCloser, error) {
	if rawURL == "" {
		return nil, fmt.Errorf("no download URL")
	}
	auths := d.resolver.AuthsForURL(rawURL)
	if len(auths) == 0 {
		auths = []slackhttp.TeamAuth{{}}
	}
	teamID := slackhttp.TeamIDFromFilesURL(rawURL)
	var lastErr error
	for _, auth := range auths {
		resp, err := d.open(ctx, rawURL, auth)
		if err != nil {
			lastErr = err
			continue
		}
		// Slack's login page, a 200 text/html, is an auth failure, as
		// Download reads it.
		if resp.StatusCode != http.StatusOK || strings.HasPrefix(strings.ToLower(resp.Header.Get("Content-Type")), "text/html") {
			lastErr = fmt.Errorf("HTTP %d %q", resp.StatusCode, resp.Header.Get("Content-Type"))
			_, _ = io.Copy(io.Discard, resp.Body)
			resp.Body.Close()
			continue
		}
		d.resolver.Learn(teamID, auth)
		return resp.Body, nil
	}
	return nil, fmt.Errorf("open: %w", lastErr)
}

// open is get's request, answered before its body is read.
func (d *Downloader) open(ctx context.Context, rawURL string, auth slackhttp.TeamAuth) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, err
	}
	if auth.Token != "" {
		req.Header.Set("Authorization", "Bearer "+auth.Token)
	}
	if auth.DCookie != "" {
		req.Header.Set("Cookie", "d="+auth.DCookie)
	}
	return d.http.Do(req)
}
