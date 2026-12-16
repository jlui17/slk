package newmessagepicker

// Rank is the picker's list for query, in its order, as the picker shows
// it once query is typed into it: users ranked by the picker's own
// filter, without currentUserID. It keeps nothing, so any number of
// goroutines may rank one users slice at once, as the thread page's
// people picker does.
func Rank(users []User, currentUserID, query string) []User {
	m := Model{users: users, currentUserID: currentUserID, query: query}
	m.filter()
	out := make([]User, len(m.filtered))
	for i, idx := range m.filtered {
		out[i] = users[idx]
	}
	return out
}
