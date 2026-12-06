package api

import (
	"encoding/json"
	"net/http"
	"sync/atomic"
	"time"

	"kamaji/home"
	"kamaji/sensors"
	"kamaji/storage"
	"kamaji/systemstats"
)

const staleAfter = 2 * time.Minute

type API struct {
	home           *home.Home
	store          *storage.Store
	retention      time.Duration
	scanning       atomic.Bool
	streams        chan struct{}
	stats          *systemstats.Monitor
	statsRetention time.Duration
}

// WithSystemStats is configured before serving requests.
func (a *API) WithSystemStats(stats *systemstats.Monitor, retention time.Duration) *API {
	a.stats, a.statsRetention = stats, retention
	return a
}

func (a *API) Activity() systemstats.Activity {
	return systemstats.Activity{ActiveStreams: len(a.streams), Scanning: a.scanning.Load()}
}

func New(h *home.Home, store *storage.Store, retention time.Duration) *API {
	return &API{home: h, store: store, retention: retention, streams: make(chan struct{}, 4)}
}

func (a *API) SetScanning(scanning bool) {
	a.scanning.Store(scanning)
}

func (a *API) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/v1/health", a.health)
	mux.HandleFunc("GET /api/v1/sensors", a.listSensors)
	mux.HandleFunc("GET /api/v1/sensors/{id}", a.sensor)
	mux.HandleFunc("GET /api/v1/sensors/{id}/readings", a.history)
	mux.HandleFunc("GET /api/v1/readings", a.history)
	mux.HandleFunc("GET /api/v1/readings/live", a.live)
	mux.HandleFunc("GET /api/v1/system/stats", a.systemStats)
	mux.HandleFunc("GET /api/v1/system/stats/history", a.systemHistory)
	return mux
}

func (a *API) health(w http.ResponseWriter, _ *http.Request) {
	storageState := a.store.State()
	scanning := a.scanning.Load()
	status := "degraded"
	if scanning && storageState.Ready {
		status = "ok"
	}
	writeJSON(w, http.StatusOK, struct {
		Status   string        `json:"status"`
		Scanning bool          `json:"scanning"`
		Storage  storage.State `json:"storage"`
	}{status, scanning, storageState})
}

type liveSensor struct {
	ID     string           `json:"id"`
	Alias  string           `json:"alias"`
	Room   string           `json:"room"`
	Stale  bool             `json:"stale"`
	Latest *sensors.Reading `json:"latest"`
}

func (a *API) liveSensors() []liveSensor {
	snapshot := a.home.Snapshot()
	result := make([]liveSensor, 0, len(snapshot))
	cutoff := time.Now().Add(-staleAfter)
	for _, sensor := range snapshot {
		read := sensor.Latest
		item := liveSensor{
			ID: sensor.ID, Alias: sensor.Alias, Room: sensor.Room,
			Stale: !read.Timestamp.After(cutoff),
		}
		if !read.Timestamp.IsZero() || !read.BatteryTimestamp.IsZero() {
			item.Latest = &read
		}
		result = append(result, item)
	}
	return result
}

func (a *API) listSensors(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, a.liveSensors())
}

func (a *API) sensor(w http.ResponseWriter, r *http.Request) {
	for _, sensor := range a.liveSensors() {
		if sensor.ID == r.PathValue("id") {
			writeJSON(w, http.StatusOK, sensor)
			return
		}
	}
	writeError(w, http.StatusNotFound, "unknown sensor")
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(5 * time.Second))
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, struct {
		Error string `json:"error"`
	}{message})
}
