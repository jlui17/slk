package main

import (
	"context"
	"errors"
	"testing"

	slackclient "github.com/gammons/slk/internal/slack"
)

// threadsViewerFor routes a grid member workspace's Threads view pages
// through the same-user org session when its own call fails; off a grid
// the workspace's own client serves them alone. Ported from upstream's
// TestThreadSubscriptionListerFor, which tests the same routing for
// its getView sweep.
func TestThreadsViewerFor(t *testing.T) {
	member := &WorkspaceContext{TeamID: "T1", Client: slackclient.NewSessionClient("T1", "E1", "U1")}
	org := &WorkspaceContext{TeamID: "E1", Client: slackclient.NewSessionClient("E1", "E1", "U1")}
	plain := &WorkspaceContext{TeamID: "T9", Client: slackclient.NewSessionClient("T9", "", "U9")}

	router := newWorkspaceRouter()
	router.Add(member)
	got := threadsViewerFor(router, member)
	noOrg, ok := got.(orgFallbackThreadsViewer)
	if !ok || noOrg.orgFn == nil || noOrg.orgFn() != nil {
		t.Fatalf("a grid member without its org session got a %T; want the wrapper resolving no org", got)
	}
	if got := threadsViewerFor(router, plain); got != threadsViewer(plain.Client) {
		t.Fatal("a non-grid workspace did not get its own client")
	}

	router.Add(org)
	fallback, ok := threadsViewerFor(router, member).(orgFallbackThreadsViewer)
	if !ok {
		t.Fatal("a grid member with its org session did not get the fallback viewer")
	}
	if fallback.own != threadsViewer(member.Client) || fallback.orgFn() != threadsViewer(org.Client) {
		t.Fatal("the fallback viewer did not pair the member's own client with the org session's, resolved at call time")
	}
}

// orgFallbackThreadsViewer passes the own page through, falls back to
// the org session's on its failure, reports the org session's error when
// both fail, and keeps the own error when no org session is connected.
// Ported from upstream's TestOrgFallbackThreadLister.
func TestOrgFallbackThreadsViewer(t *testing.T) {
	restricted := errors.New("subscriptions.thread.getView: team_is_restricted")
	orgErr := errors.New("org also failed")
	own := &fakeThreadsViewer{page: slackclient.ThreadsViewPage{NextCursor: "own"}}
	org := &fakeThreadsViewer{page: slackclient.ThreadsViewPage{NextCursor: "org"}}
	v := orgFallbackThreadsViewer{own: own, orgFn: func() threadsViewer { return org }}

	page, err := v.GetThreadsView(context.Background(), "c1")
	if err != nil || page.NextCursor != "own" {
		t.Fatalf("own-success path = (%+v, %v); want the own page", page, err)
	}
	if len(org.cursors) != 0 {
		t.Fatal("the org viewer ran although the own viewer succeeded")
	}

	own.err = restricted
	page, err = v.GetThreadsView(context.Background(), "c2")
	if err != nil || page.NextCursor != "org" || len(org.cursors) != 1 || org.cursors[0] != "c2" {
		t.Fatalf("fallback path = (%+v, %v, cursors %v); want the org session's page for c2", page, err, org.cursors)
	}

	org.err = orgErr
	if _, err := v.GetThreadsView(context.Background(), ""); err != orgErr {
		t.Fatalf("both-failed path = %v; want the org session's error", err)
	}

	alone := orgFallbackThreadsViewer{own: own, orgFn: func() threadsViewer { return nil }}
	if _, err := alone.GetThreadsView(context.Background(), ""); err != restricted {
		t.Fatalf("no-org path = %v; want the own error", err)
	}
}
