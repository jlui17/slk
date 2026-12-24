package main

import "github.com/gammons/slk/internal/core"

// rememberSearchedChannels records, in the workspace's channel names,
// the name of each channel Slack's channel search found, and returns
// found as it was. A channel the user is not in has no row anywhere in
// slk, so until now slk learned its name only from a mention with no
// label; the search is Slack's own answer to slk, so its name is one
// slk can show and ask a join under (a mention's label is not: its
// author wrote it). The names go the way a resolved mention's do: the
// store tells the UI, which draws every mention of the channel again.
// Nothing is written to the cache, and no row joins the sidebar or the
// finder.
func rememberSearchedChannels(r *channelResolver, found []core.ChannelFinderItem) []core.ChannelFinderItem {
	for _, it := range found {
		if (it.Type == "channel" || it.Type == "private") && it.Name != "" {
			r.nameStore().Set(it.ID, it.Name)
		}
	}
	return found
}
