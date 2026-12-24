package core

// IsDirectMessage reports whether a conversation of kind chType
// ("channel", "private", "dm", "group_dm" or "app") is a direct message:
// with one person, with a group of people or with an app. The Slack app
// names one without the "#" a channel's name takes, and so do slk's
// terminal and its page, which both ask here.
func IsDirectMessage(chType string) bool {
	switch chType {
	case "dm", "group_dm", "app":
		return true
	}
	return false
}
