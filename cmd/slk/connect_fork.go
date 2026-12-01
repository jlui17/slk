package main

import (
	"context"
	"sync"

	"github.com/gammons/slk/internal/bootstrap"
	"github.com/gammons/slk/internal/service"
	slackclient "github.com/gammons/slk/internal/slack"
	"github.com/slack-go/slack"
)

// bootChains holds the results of connectWorkspace's three independent
// boot request chains.
type bootChains struct {
	res *bootstrap.Result
	err error

	// sectionStore is nil unless useSlackSections was set.
	sectionStore    *service.SectionStore
	sectionStoreErr error

	channels    []slack.Channel
	channelsErr error
}

// runBootChains runs bootstrap.Run, users.conversations and, when
// useSlackSections is set, the section-store bootstrap concurrently and
// returns once all have finished. connectWorkspace consumes the results
// in upstream's serial order: the channel-item build reads the section
// store, and GetChannels' fallback reads res. Exactly the same requests
// as the serial order made — only the timing differs (docs/fork.md
// records why the call pattern itself is load-bearing).
func runBootChains(ctx context.Context, client *slackclient.Client, deps bootstrap.Deps, useSlackSections bool) bootChains {
	var b bootChains
	var wg sync.WaitGroup
	resReady := make(chan struct{})
	wg.Add(2)
	go func() {
		defer wg.Done()
		defer close(resReady)
		b.res, b.err = bootstrap.Run(ctx, boundBootstrapDeps(deps, bootCallTimeout))
	}()
	go func() {
		defer wg.Done()
		b.channels, b.channelsErr = client.GetChannels(ctx)
	}()
	if useSlackSections {
		wg.Add(1)
		go func() {
			defer wg.Done()
			b.sectionStore = service.NewSectionStore()
			sctx, scancel := bootCtx(ctx)
			defer scancel()
			b.sectionStoreErr = b.sectionStore.Bootstrap(sctx, bootStarredClient{Client: client, boot: ctx, ready: resReady, chains: &b})
		}()
	}
	wg.Wait()
	return b
}

// bootStarredClient is upstream's bootSectionsClient for the overlapped
// boot: the section store's starred IDs come from bootstrap.Run's
// client.userBoot, which is still running when channelSections.list
// goes out, so GetStarredConversations waits for it rather than asking
// for a second userBoot. It waits under boot, the boot's own ctx, not
// the ctx the section store passes: that one is bootCallTimeout for the
// store's whole bootstrap, while bootstrap.Run is bounded per call and
// can take longer in all, and runBootChains waits for it either way.
type bootStarredClient struct {
	*slackclient.Client
	boot   context.Context
	ready  <-chan struct{}
	chains *bootChains
}

func (c bootStarredClient) GetStarredConversations(context.Context) ([]string, error) {
	select {
	case <-c.ready:
	case <-c.boot.Done():
		return nil, c.boot.Err()
	}
	if c.chains.err != nil {
		return nil, c.chains.err
	}
	return c.chains.res.Starred, nil
}
