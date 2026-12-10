package ai

import "testing"

func TestWithoutIDs(t *testing.T) {
	ids := []string{"f2a3b4c5-d6e7-4f5a-9b0c-1d2e3f4a5b6c", "cmb2c3d4e5"}
	cases := map[string]string{
		"Рекомендую Бертрама Гилфойла (f2a3b4c5-d6e7-4f5a-9b0c-1d2e3f4a5b6c) как основного.": "Рекомендую Бертрама Гилфойла как основного.",
		"Марк Волков (id: cmb2c3d4e5) сильный инженер.":                                      "Марк Волков сильный инженер.",
		"Pick cmb2c3d4e5, then Mark [ID cmb2c3d4e5].":                                        "Pick, then Mark.",
		"Candidate id=cmb2c3d4e5 is stronger.":                                               "Candidate is stronger.",
		"Nothing to remove (really).":                                                        "Nothing to remove (really).",
	}
	for in, want := range cases {
		if got := withoutIDs(in, ids); got != want {
			t.Errorf("withoutIDs(%q) = %q, want %q", in, got, want)
		}
	}
}
