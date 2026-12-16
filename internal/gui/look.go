package gui

// ActionLook is a page's report of what someone is looking at on it: the
// conversation and the thread whose newest message is on screen while
// the page is visible, has focus and had the reader's input lately
// (look.js). It does nothing by itself: slk's own rule marks read what
// arrives there, as it does while its terminal has focus. A page sends
// it when what it sees changes, and again every few seconds while it
// sees anything, since slk stops counting a report that is not renewed.
const ActionLook = "look"

// Look is a page's report. The action's TeamID is the workspace the
// page shows.
type Look struct {
	// Page names the page that reports, one name per load, so two pages
	// report apart.
	Page string `json:"page"`
	// Seen is what has its newest message on screen, as the page names a
	// column's place (its data-thread): "C1/" for a conversation,
	// "C1/1.0" for a thread. Empty: nobody is looking.
	Seen []string `json:"seen"`
}
