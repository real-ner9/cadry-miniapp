package ai

import (
	"regexp"
	"strings"
)

var (
	emptyBrackets = regexp.MustCompile(`\s*[(\[]\s*(?i:id|user\s?id)?\s*[:=#]?\s*[)\]]`)
	idLabel       = regexp.MustCompile(`(?i)\b(?:user\s?)?id\s*[:=#]?\s*$`)
	spaceBefore   = regexp.MustCompile(`\s+([.,;:!?])`)
	manySpaces    = regexp.MustCompile(` {2,}`)
)

// withoutIDs takes the record ids the model was given out of text meant for
// a person. Models are told to call people by name, and still now and then
// write "Mark Volkov (b2c3d4e5-…)": an id means nothing to the reader, so it
// goes, together with the brackets or the "id:" label it came in.
func withoutIDs(text string, ids []string) string {
	found := false
	for _, id := range ids {
		if id == "" || !strings.Contains(text, id) {
			continue
		}
		found = true
		parts := strings.Split(text, id)
		for i := 0; i < len(parts)-1; i++ {
			parts[i] = idLabel.ReplaceAllString(parts[i], "")
		}
		text = strings.Join(parts, "")
	}
	if !found {
		return text
	}
	text = emptyBrackets.ReplaceAllString(text, "")
	text = spaceBefore.ReplaceAllString(text, "$1")
	return strings.TrimSpace(manySpaces.ReplaceAllString(text, " "))
}
