package slackhttp

import (
	"context"
	"net/http"
)

type idempotentKey struct{}

// Idempotent returns a context for requests that may be sent a second
// time: reads, which change nothing at Slack however often they are
// asked.
//
// A server or a proxy closes a connection that has idled, and a request
// written on it as it closes gets no answer. net/http sends such a
// request again on a new connection when it is a GET; a POST it fails
// with EOF, since the server may have acted on it. Slack's reads are
// POSTs, so a read that must not fail that way is made under this
// context. Chrome, which the Slack app is built on, sends any request
// again in that case.
func Idempotent(ctx context.Context) context.Context {
	return context.WithValue(ctx, idempotentKey{}, true)
}

// markIdempotent tells net/http that a request made under Idempotent may
// be sent again, in the way its Transport documents: an Idempotency-Key
// header with no value, which is not sent, so the request on the wire is
// the one it was.
func markIdempotent(req *http.Request) *http.Request {
	if req.Context().Value(idempotentKey{}) == nil {
		return req
	}
	req = req.Clone(req.Context())
	if req.Header == nil {
		req.Header = http.Header{}
	}
	req.Header["Idempotency-Key"] = []string{}
	return req
}
