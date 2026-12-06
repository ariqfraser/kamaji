package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"time"
)

func (a *API) live(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		select {
		case a.streams <- struct{}{}:
			defer func() { <-a.streams }()
		default:
			writeError(w, http.StatusServiceUnavailable, "live stream limit reached")
			return
		}
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-store")
	if r.Method == http.MethodHead {
		return
	}

	write := func(event []byte) error {
		controller := http.NewResponseController(w)
		if err := controller.SetWriteDeadline(time.Now().Add(5 * time.Second)); err != nil {
			return err
		}
		if _, err := w.Write(event); err != nil {
			return err
		}
		if err := controller.Flush(); err != nil {
			return err
		}
		return controller.SetWriteDeadline(time.Time{})
	}
	var last []byte
	sendSnapshot := func() error {
		data, err := json.Marshal(a.liveSensors())
		if err != nil || bytes.Equal(data, last) {
			return err
		}
		last = data
		return write([]byte("event: snapshot\ndata: " + string(data) + "\n\n"))
	}
	if err := sendSnapshot(); err != nil {
		return
	}
	var lastStats []byte
	sendStats := func() error {
		if a.stats == nil {
			return nil
		}
		state := a.stats.Snapshot()
		data, err := json.Marshal(state)
		if err != nil || bytes.Equal(data, lastStats) {
			return err
		}
		lastStats = data
		return write([]byte("event: system_stats\ndata: " + string(data) + "\n\n"))
	}
	if err := sendStats(); err != nil {
		return
	}
	updates := time.NewTicker(time.Second)
	defer updates.Stop()
	heartbeat := time.NewTicker(15 * time.Second)
	defer heartbeat.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case <-updates.C:
			if err := sendSnapshot(); err != nil {
				return
			}
			if err := sendStats(); err != nil {
				return
			}
		case <-heartbeat.C:
			if err := write([]byte(": keepalive\n\n")); err != nil {
				return
			}
		}
	}
}
