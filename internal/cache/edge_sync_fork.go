package cache

import "slices"

// writesNone says whether ApplyMembership writes no row for queriedIDs:
// the answer names each as failed and none as a member, so each keeps
// what it had. ApplyMembership then begins no transaction: one takes
// the write lock as it begins (dsnPragmas), and with nothing to write
// it waited on another writer, and failed as locked after the busy
// timeout, for no row.
func (s MembershipSnapshot) writesNone(queriedIDs []string) bool {
	for _, id := range queriedIDs {
		if slices.Contains(s.memberIDs, id) || !slices.Contains(s.failedIDs, id) {
			return false
		}
	}
	return true
}
