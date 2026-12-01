package main

import (
	"context"

	slackclient "github.com/gammons/slk/internal/slack"
)

// threadsViewerFor is the client a workspace's Threads view pages load
// on. subscriptions.thread.getView answers a grid member's token with
// team_is_restricted, and the list is user-scoped across the grid, so a
// member workspace whose own call fails retries through the same-user
// org session, resolved at call time. This is upstream's
// orgFallbackThreadLister, which wraps its getView sweep; the fork
// loads the view a page at a time instead (docs/fork.md, "Threads load
// on demand").
func threadsViewerFor(router *workspaceRouter, wctx *WorkspaceContext) threadsViewer {
	if wctx.Client == nil || !wctx.Client.IsGridMember() {
		return wctx.Client
	}
	return orgFallbackThreadsViewer{
		own: wctx.Client,
		orgFn: func() threadsViewer {
			// Return through an explicit nil check: a nil
			// *slackclient.Client returned straight as the interface
			// would be a typed nil, non-nil to == and a panic when
			// called.
			if client := sameUserOrgClient(router, wctx); client != nil {
				return client
			}
			return nil
		},
	}
}

// orgFallbackThreadsViewer serves a page from the own viewer, and from
// the org session's only when the own call fails. With no org session
// connected the own error stands.
type orgFallbackThreadsViewer struct {
	own   threadsViewer
	orgFn func() threadsViewer
}

func (v orgFallbackThreadsViewer) GetThreadsView(ctx context.Context, cursor string) (slackclient.ThreadsViewPage, error) {
	page, err := v.own.GetThreadsView(ctx, cursor)
	if err == nil {
		return page, nil
	}
	var org threadsViewer
	if v.orgFn != nil {
		org = v.orgFn()
	}
	if org == nil {
		return page, err
	}
	return org.GetThreadsView(ctx, cursor)
}
