package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"kamaji/home"
	"kamaji/storage"
	"kamaji/systemstats"
)

type statsStreamRecorder struct {
	*httptest.ResponseRecorder
	cancel context.CancelFunc
}

type eventRecorder struct {
	header http.Header
	events chan []byte
}

func (w *eventRecorder) Header() http.Header            { return w.header }
func (*eventRecorder) WriteHeader(int)                  {}
func (*eventRecorder) Flush()                           {}
func (*eventRecorder) SetWriteDeadline(time.Time) error { return nil }
func (w *eventRecorder) Write(data []byte) (int, error) {
	w.events <- append([]byte(nil), data...)
	return len(data), nil
}

func (*statsStreamRecorder) SetWriteDeadline(time.Time) error { return nil }
func (w *statsStreamRecorder) Write(p []byte) (int, error) {
	n, err := w.ResponseRecorder.Write(p)
	if strings.HasPrefix(string(p), "event: system_stats\n") {
		w.cancel()
	}
	return n, err
}

func TestSystemRoutesAndSSEWithAndWithoutStorage(t *testing.T) {
	for _, unavailable := range []bool{false, true} {
		name := "available"
		if unavailable {
			name = "unavailable"
		}
		t.Run(name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "readings.db")
			if unavailable {
				path = t.TempDir()
			}
			db, err := storage.New(path)
			if err != nil {
				t.Fatal(err)
			}
			defer db.Close()
			a := New(home.NewHome(), db, 90*24*time.Hour)
			m := systemstats.New(path, 20*time.Millisecond, 7*24*time.Hour, db, a.Activity)
			a.WithSystemStats(m, 7*24*time.Hour)
			ctx, cancel := context.WithCancel(t.Context())
			done := make(chan struct{})
			go func() { defer close(done); m.Run(ctx) }()
			defer func() { cancel(); <-done }()
			waitForStorage(t, func() bool {
				s := m.Snapshot()
				return s.Latest != nil && (s.LastSavedAt != nil || s.StorageError != "")
			})
			handler := a.Handler()
			response := httptest.NewRecorder()
			handler.ServeHTTP(response, httptest.NewRequest("GET", "/api/v1/system/stats", nil))
			var state struct {
				systemstats.State
				Stale            bool
				SampleAgeSeconds *float64 `json:"sample_age_seconds"`
			}
			if err := json.Unmarshal(response.Body.Bytes(), &state); err != nil || response.Code != 200 || state.Latest == nil || state.Stale || state.SampleAgeSeconds == nil {
				t.Fatalf("snapshot: %s %v", response.Body, err)
			}
			if unavailable && state.StorageError == "" {
				t.Fatal("missing storage error")
			}
			streamCtx, stopStream := context.WithCancel(t.Context())
			defer stopStream()
			stream := &statsStreamRecorder{ResponseRecorder: httptest.NewRecorder(), cancel: stopStream}
			handler.ServeHTTP(stream, httptest.NewRequest("GET", "/api/v1/readings/live", nil).WithContext(streamCtx))
			if stream.Code != 200 || !strings.Contains(stream.Body.String(), "event: snapshot\n") || !strings.Contains(stream.Body.String(), "event: system_stats\n") || !strings.Contains(stream.Body.String(), state.Latest.RunID) {
				t.Fatalf("stream: %s", stream.Body)
			}
			for _, tc := range []struct {
				path   string
				status int
			}{
				{"/api/v1/system/stats/history?range=1h", 200},
				{"/api/v1/system/stats/history?from=invalid", 400},
				{"/api/v1/system/stats/history?sensor_id=study", 400},
				{"/api/v1/system/stats/history?range=1h&resolution=5m", 400},
				{"/api/v1/system/stats/history?range=90d", 400},
				{"/api/v1/system/stats/history?range=1h&range=6h", 400},
			} {
				response := httptest.NewRecorder()
				handler.ServeHTTP(response, httptest.NewRequest("GET", tc.path, nil))
				want := tc.status
				if unavailable && want == 200 {
					want = 503
				}
				if response.Code != want {
					t.Errorf("%s: got %d want %d (%s)", tc.path, response.Code, want, response.Body)
				}
			}
			response = httptest.NewRecorder()
			handler.ServeHTTP(response, httptest.NewRequest("POST", "/api/v1/system/stats", nil))
			if response.Code != http.StatusMethodNotAllowed {
				t.Fatalf("write route accepted: %d", response.Code)
			}
		})
	}
}

func TestSystemSSEUpdatesAndReconnect(t *testing.T) {
	path := filepath.Join(t.TempDir(), "readings.db")
	db, err := storage.New(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	a := New(home.NewHome(), db, 24*time.Hour)
	m := systemstats.New(path, 20*time.Millisecond, 7*24*time.Hour, db, a.Activity)
	a.WithSystemStats(m, 7*24*time.Hour)
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() { defer close(done); m.Run(ctx) }()
	defer func() { cancel(); <-done }()
	waitForStorage(t, func() bool { return m.Snapshot().LastSavedAt != nil })
	open := func() (*eventRecorder, context.CancelFunc, <-chan struct{}) {
		streamCtx, stop := context.WithCancel(t.Context())
		writer := &eventRecorder{header: make(http.Header), events: make(chan []byte, 32)}
		closed := make(chan struct{})
		go func() {
			defer close(closed)
			a.Handler().ServeHTTP(writer, httptest.NewRequest("GET", "/api/v1/readings/live", nil).WithContext(streamCtx))
		}()
		return writer, stop, closed
	}
	read := func(w *eventRecorder) systemstats.State {
		t.Helper()
		timeout := time.NewTimer(4 * time.Second)
		defer timeout.Stop()
		for {
			select {
			case data := <-w.events:
				if !strings.HasPrefix(string(data), "event: system_stats\ndata: ") {
					continue
				}
				var state systemstats.State
				if err := json.Unmarshal([]byte(strings.TrimSpace(strings.TrimPrefix(string(data), "event: system_stats\ndata: "))), &state); err != nil {
					t.Fatal(err)
				}
				return state
			case <-timeout.C:
				t.Fatal("system stats stream did not update")
			}
		}
	}
	first, stop, closed := open()
	defer func() { stop(); <-closed }()
	one := read(first)
	two := read(first)
	if one.Latest == nil || two.Latest == nil || one.Latest.RunID != two.Latest.RunID || !two.Latest.Timestamp.After(one.Latest.Timestamp) {
		t.Fatalf("stream did not publish a new sample: %+v %+v", one, two)
	}
	stop()
	<-closed
	reconnected, stopAgain, closedAgain := open()
	defer func() { stopAgain(); <-closedAgain }()
	again := read(reconnected)
	if again.Latest == nil || again.Latest.RunID != two.Latest.RunID || again.Latest.Timestamp.Before(two.Latest.Timestamp) {
		t.Fatalf("reconnect did not send current state: %+v", again)
	}
}
