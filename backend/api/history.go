package api

import (
	"context"
	"errors"
	"log"
	"net/http"
	"net/url"
	"slices"
	"time"

	"kamaji/home"
	"kamaji/storage"
)

var historyRanges = map[string]time.Duration{
	"1h":  time.Hour,
	"6h":  6 * time.Hour,
	"24h": 24 * time.Hour,
	"7d":  7 * 24 * time.Hour,
	"30d": 30 * 24 * time.Hour,
	"90d": 90 * 24 * time.Hour,
}

var resolutions = map[string]time.Duration{
	"raw": 0,
	"5m":  5 * time.Minute,
	"1h":  time.Hour,
	"1d":  24 * time.Hour,
}

func (a *API) history(w http.ResponseWriter, r *http.Request) {
	params, err := url.ParseQuery(r.URL.RawQuery)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid query string")
		return
	}
	query, resolution, err := parseHistory(params, time.Now().UTC(), a.retention)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if id := r.PathValue("id"); id != "" {
		if len(query.SensorIDs) != 0 {
			writeError(w, http.StatusBadRequest, "sensor_id is available on multi-sensor history")
			return
		}
		query.SensorIDs = []string{id}
	}
	if len(query.SensorIDs) != 0 {
		snapshot := a.home.Snapshot()
		for _, id := range query.SensorIDs {
			if !slices.ContainsFunc(snapshot, func(sensor home.SensorSnapshot) bool { return sensor.ID == id }) {
				writeError(w, http.StatusNotFound, "unknown sensor")
				return
			}
		}
	}
	timeout := 5 * time.Second
	if query.Bucket != 0 {
		// A full retention-window aggregate takes several seconds on ARMv6.
		timeout = 15 * time.Second
	}
	ctx, cancel := context.WithTimeout(r.Context(), timeout)
	defer cancel()
	points, err := a.store.History(ctx, query)
	switch {
	case errors.Is(err, storage.ErrTooManyPoints):
		writeError(w, http.StatusBadRequest, err.Error())
	case err != nil:
		if r.Context().Err() == nil {
			log.Printf("SQLite history: %v", err)
			writeError(w, http.StatusServiceUnavailable, "history unavailable")
		}
	default:
		writeJSON(w, http.StatusOK, struct {
			From       time.Time       `json:"from"`
			To         time.Time       `json:"to"`
			Resolution string          `json:"resolution"`
			Readings   []storage.Point `json:"readings"`
		}{query.From, query.To, resolution, points})
	}
}

func parseHistory(params url.Values, now time.Time, retention time.Duration) (storage.HistoryQuery, string, error) {
	var q storage.HistoryQuery
	for key, values := range params {
		switch key {
		case "from", "to", "range", "resolution":
			if len(values) != 1 || values[0] == "" {
				return q, "", errors.New("each range and resolution parameter needs one value")
			}
		case "sensor_id":
			for _, id := range values {
				if id == "" {
					return q, "", errors.New("sensor_id cannot be empty")
				}
			}
			q.SensorIDs = values
		default:
			return q, "", errors.New("unknown query parameter")
		}
	}

	resolution := params.Get("resolution")
	if resolution == "" {
		resolution = "5m"
	}
	bucket, ok := resolutions[resolution]
	if !ok {
		return q, "", errors.New("resolution must be raw, 5m, 1h or 1d")
	}
	q.Bucket = bucket

	from, to, preset := params.Get("from"), params.Get("to"), params.Get("range")
	if from != "" || to != "" {
		if from == "" || to == "" || preset != "" {
			return q, "", errors.New("provide both from and to, or use range")
		}
		var fromErr, toErr error
		q.From, fromErr = time.Parse(time.RFC3339, from)
		q.To, toErr = time.Parse(time.RFC3339, to)
		if fromErr != nil || toErr != nil {
			return q, "", errors.New("from and to must be RFC3339 timestamps")
		}
	} else {
		if preset == "" {
			preset = "24h"
		}
		window, ok := historyRanges[preset]
		if !ok {
			return q, "", errors.New("range must be 1h, 6h, 24h, 7d, 30d or 90d")
		}
		q.From, q.To = now.Add(-window), now
	}
	q.From, q.To = q.From.UTC().Truncate(time.Millisecond), q.To.UTC().Truncate(time.Millisecond)
	if q.From.UnixMilli() < 0 || !q.From.Before(q.To) || q.To.Sub(q.From) > retention {
		return q, "", errors.New("history bounds must be ordered and within the configured retention duration")
	}
	return q, resolution, nil
}
