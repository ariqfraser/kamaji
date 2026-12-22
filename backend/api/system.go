package api

import (
	"context"
	"errors"
	"log"
	"net/http"
	"net/url"
	"time"

	"kamaji/storage"
	"kamaji/systemstats"
)

func (a *API) systemStats(w http.ResponseWriter, _ *http.Request) {
	if a.stats == nil {
		writeError(w, http.StatusServiceUnavailable, "system stats unavailable")
		return
	}
	state := a.stats.Snapshot()
	var age *float64
	stale := true
	if state.Latest != nil {
		age = new(max(0, time.Since(state.Latest.Timestamp).Seconds()))
		stale = *age > 3*state.IntervalSeconds
	}
	writeJSON(w, http.StatusOK, struct {
		systemstats.State
		SampleAgeSeconds *float64 `json:"sample_age_seconds"`
		Stale            bool     `json:"stale"`
	}{state, age, stale})
}

func (a *API) systemHistory(w http.ResponseWriter, r *http.Request) {
	if a.stats == nil {
		writeError(w, http.StatusServiceUnavailable, "system stats unavailable")
		return
	}
	params, err := url.ParseQuery(r.URL.RawQuery)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid query string")
		return
	}
	if params.Has("sensor_id") {
		writeError(w, http.StatusBadRequest, "sensor_id is not available on system history")
		return
	}
	if !params.Has("resolution") {
		params.Set("resolution", "raw")
	}
	if !params.Has("range") && !params.Has("from") && !params.Has("to") {
		params.Set("range", "1h")
	}
	query, resolution, err := parseHistory(params, time.Now().UTC(), a.statsRetention)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if resolution != "raw" {
		writeError(w, http.StatusBadRequest, "system history supports raw resolution; narrow the time range for at most 2000 samples")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	samples, err := a.store.SystemHistory(ctx, query.From, query.To)
	switch {
	case errors.Is(err, storage.ErrTooManyPoints):
		writeError(w, http.StatusBadRequest, "too many system samples; narrow the time range for at most 2000 samples")
	case err != nil:
		if r.Context().Err() == nil {
			log.Printf("system stats history: %v", err)
			writeError(w, http.StatusServiceUnavailable, "system history unavailable")
		}
	default:
		writeJSON(w, http.StatusOK, struct {
			From       time.Time            `json:"from"`
			To         time.Time            `json:"to"`
			Resolution string               `json:"resolution"`
			Samples    []systemstats.Sample `json:"samples"`
		}{query.From, query.To, resolution, samples})
	}
}
