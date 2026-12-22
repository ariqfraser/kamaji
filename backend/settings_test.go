package main

import (
	"encoding/json"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

func TestSharedSettings(t *testing.T) {
	path := filepath.Join(t.TempDir(), "settings.json")
	call := func(method, body string, status int) settings {
		r := httptest.NewRequest(method, "/settings.json", strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		settingsHandler(path).ServeHTTP(w, r)
		if w.Code != status {
			t.Fatal(w.Code, w.Body)
		}
		var s settings
		if status == 200 {
			if err := json.Unmarshal(w.Body.Bytes(), &s); err != nil {
				t.Fatal(err)
			}
		}
		return s
	}
	s := call("GET", "", 200)
	call("PATCH", `{"theme":"dark"}`, 200)
	s.Colours.Temperature[0].Hex = "#112233"
	patch, _ := json.Marshal(map[string]colours{"colours": s.Colours})
	call("PATCH", string(patch), 200)
	call("PATCH", `{"colours":{}}`, 400)
	call("PATCH", `{"theme":"bad"}`, 400)
	got := call("GET", "", 200)
	if got.Theme != "dark" || got.Colours.Temperature[0].Hex != "#112233" {
		t.Fatal(got)
	}
}
