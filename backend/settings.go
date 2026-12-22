package main

import (
	_ "embed"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sync"
)

//go:embed defaults/settings.json
var defaultSettings []byte

type colourStop struct {
	At  *float64 `json:"at"`
	Hex string   `json:"hex"`
}
type colours struct {
	Temperature []colourStop `json:"temperature"`
	Humidity    []colourStop `json:"humidity"`
}
type settings struct {
	Theme   string  `json:"theme"`
	Colours colours `json:"colours"`
}

var hexColour = regexp.MustCompile("^#[0-9a-fA-F]{6}$")

func (s settings) valid() bool {
	if s.Theme != "system" && s.Theme != "dark" && s.Theme != "light" {
		return false
	}
	if len(s.Colours.Temperature) != 5 || len(s.Colours.Humidity) != 2 {
		return false
	}
	for n, stops := range [][]colourStop{s.Colours.Temperature, s.Colours.Humidity} {
		for i, v := range stops {
			if v.At == nil || !hexColour.MatchString(v.Hex) || i > 0 && *v.At <= *stops[i-1].At || n == 1 && (*v.At < 0 || *v.At > 100) {
				return false
			}
		}
	}
	return true
}
func saveSettings(path string, s settings) error {
	f, err := os.CreateTemp(filepath.Dir(path), ".settings-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	enc := json.NewEncoder(f)
	enc.SetIndent("", "  ")
	err = enc.Encode(s)
	if closeErr := f.Close(); err != nil {
		return err
	} else if closeErr != nil {
		return closeErr
	}
	return os.Rename(f.Name(), path)
}
func settingsHandler(path string) http.Handler {
	var mu sync.Mutex
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if r.Method != "GET" && r.Method != "PATCH" {
			w.Header().Set("Allow", "GET, PATCH")
			http.Error(w, "Method not allowed", 405)
			return
		}
		var patch struct {
			Theme   *string  `json:"theme"`
			Colours *colours `json:"colours"`
		}
		if r.Method == "PATCH" {
			dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192))
			dec.DisallowUnknownFields()
			if r.Header.Get("Content-Type") != "application/json" || dec.Decode(&patch) != nil || dec.Decode(new(any)) != io.EOF || patch.Theme == nil && patch.Colours == nil {
				http.Error(w, "Invalid settings", 400)
				return
			}
		}
		mu.Lock()
		defer mu.Unlock()
		data, err := os.ReadFile(path)
		missing := errors.Is(err, os.ErrNotExist)
		if missing {
			data = defaultSettings
		}
		var s settings
		if err != nil && !missing || json.Unmarshal(data, &s) != nil || !s.valid() {
			http.Error(w, "Cannot read settings", 500)
			return
		}
		if patch.Theme != nil {
			s.Theme = *patch.Theme
		}
		if patch.Colours != nil {
			s.Colours = *patch.Colours
		}
		if !s.valid() {
			http.Error(w, "Invalid settings", 400)
			return
		}
		if missing || r.Method == "PATCH" {
			if saveSettings(path, s) != nil {
				http.Error(w, "Cannot save settings", 500)
				return
			}
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(s)
	})
}
