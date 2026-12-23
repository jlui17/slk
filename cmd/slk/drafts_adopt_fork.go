package main

import "context"

// A save writes over a draft it had to list only once.
//
// update, told its draft is gone, makes a new one; create, told one
// exists, lists the drafts and updates the one it finds (adopt). Each
// calls the other, so a Slack that lists a draft as live, refuses its
// update as gone and refuses a new one as existing sent them round
// until the caller's time ran out, call after call with the
// conversation's lock held. The update create makes for an adopted
// draft carries a mark in its context (adoptedIn), and a create reached
// under that mark does not adopt again: it answers hands off, as a
// create without adopt always did.

type adoptedKey struct{}

// adoptedIn is ctx for the update of a draft create has just adopted.
func adoptedIn(ctx context.Context) context.Context {
	return context.WithValue(ctx, adoptedKey{}, true)
}

// mayAdopt reports whether a create under ctx may still adopt.
func mayAdopt(ctx context.Context) bool { return ctx.Value(adoptedKey{}) == nil }
