package main

// waitForAvatarBackfills returns once every avatar backfill that has
// reached users.info has ended. A backfill holds one of the resolver's
// round-trip slots from before users.info until it returns, so holding
// every slot shows none is running.
//
// TestRequestAvatar_DoesNotBlockTheCaller ended on the last request's
// arrival, on upstream's word that no backfill touches the cache after
// that. That stopped holding when the backfill began to record the
// deactivated flag once users.info answers: a backfill that opened a
// cache connection while t.TempDir's RemoveAll emptied the folder left a
// file behind, and the removal failed with "directory not empty".
func waitForAvatarBackfills(r *userResolver) {
	for i := 0; i < cap(r.sem); i++ {
		r.sem <- struct{}{}
	}
	for i := 0; i < cap(r.sem); i++ {
		<-r.sem
	}
}
