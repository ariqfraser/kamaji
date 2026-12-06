package api

import (
	"bufio"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"kamaji/home"
	"kamaji/sensors"
	"kamaji/storage"
)

func TestLiveStreamsAndHistoryShareCalibratedReadings(t *testing.T) {
	db, err := storage.New(filepath.Join(t.TempDir(), "readings.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	h := home.NewHome()
	h.RegisterSensor("study", "mac", "Govee", "Study", sensors.H5075Decoder{}, 0, -15)
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() {
		defer close(done)
		db.Run(ctx, h.Snapshot, 100*time.Millisecond, 90*24*time.Hour)
	}()
	defer func() {
		cancel()
		<-done
	}()
	waitForStorage(t, func() bool { return db.State().Ready })
	server := httptest.NewServer(New(h, db, 90*24*time.Hour).Handler())
	defer server.Close()
	client := server.Client()
	client.Timeout = 5 * time.Second

	var streams []*bufio.Reader
	for range 3 {
		response, err := client.Get(server.URL + "/api/v1/readings/live")
		if err != nil {
			t.Fatal(err)
		}
		defer response.Body.Close()
		if response.StatusCode != http.StatusOK {
			t.Fatalf("stream failed: %s", response.Status)
		}
		reader := bufio.NewReader(response.Body)
		readSnapshot(t, reader)
		streams = append(streams, reader)
	}
	h.ProcessAdvertisement("mac", sensors.GoveeManufacturerID, []byte{0, 0x02, 0xa2, 0x3b, 75, 0}, 0, nil, -58)
	waitForStorage(t, func() bool { return !db.State().LastCommit.IsZero() })
	response, err := client.Get(server.URL + "/api/v1/sensors/study/readings?range=1h&resolution=raw")
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		t.Fatalf("history failed: %s", response.Status)
	}
	var history struct {
		Readings []storage.Point
	}
	if err := json.NewDecoder(response.Body).Decode(&history); err != nil || len(history.Readings) != 1 {
		t.Fatalf("history: %+v, %v", history, err)
	}
	point := history.Readings[0]
	if point.Humidity == nil || *point.Humidity != 45.3 {
		t.Fatalf("uncalibrated history: %+v", point)
	}
	for _, stream := range streams {
		sensor := readSnapshot(t, stream)
		if sensor.Latest == nil || sensor.Latest.Humidity == nil || *sensor.Latest.Humidity != *point.Humidity ||
			sensor.Latest.Timestamp.UnixMilli() != point.Timestamp.UnixMilli() {
			t.Fatalf("live snapshot diverged from history: %+v", sensor)
		}
	}
}

func waitForStorage(t *testing.T, ready func() bool) {
	t.Helper()
	timeout := time.NewTimer(4 * time.Second)
	defer timeout.Stop()
	retry := time.NewTicker(10 * time.Millisecond)
	defer retry.Stop()
	for !ready() {
		select {
		case <-timeout.C:
			t.Fatal("storage did not become ready")
		case <-retry.C:
		}
	}
}

func TestLiveReadingsWhileStorageIsUnavailable(t *testing.T) {
	db, err := storage.New(t.TempDir()) // A directory cannot be opened as the SQLite file.
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	h := home.NewHome()
	h.RegisterSensor("study", "mac", "Govee", "Study", sensors.H5075Decoder{}, 0, -15)
	api := New(h, db, 90*24*time.Hour)
	server := httptest.NewServer(api.Handler())
	defer server.Close()
	client := server.Client()
	client.Timeout = 5 * time.Second

	openStream := func() *http.Response {
		t.Helper()
		response, err := client.Get(server.URL + "/api/v1/readings/live")
		if err != nil {
			t.Fatal(err)
		}
		if response.StatusCode != http.StatusOK || response.Header.Get("Content-Type") != "text/event-stream" {
			response.Body.Close()
			t.Fatalf("unexpected stream response: %v %v", response.Status, response.Header)
		}
		return response
	}
	response := openStream()
	defer response.Body.Close()
	reader := bufio.NewReader(response.Body)
	first := readSnapshot(t, reader)
	if first.ID != "study" || !first.Stale || first.Latest != nil {
		t.Fatalf("initial snapshot: %+v", first)
	}

	history, err := client.Get(server.URL + "/api/v1/readings?range=1h")
	if err != nil {
		t.Fatal(err)
	}
	history.Body.Close()
	if history.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("history with failed storage: %s", history.Status)
	}
	h.ProcessAdvertisement("mac", sensors.GoveeManufacturerID, []byte{0, 0x02, 0xa2, 0x3b, 75, 0}, 0, nil, -58)
	fresh := readSnapshot(t, reader)
	if fresh.Stale || fresh.Latest == nil || fresh.Latest.Humidity == nil || *fresh.Latest.Humidity != 45.3 {
		t.Fatalf("updated snapshot: %+v", fresh)
	}
	response.Body.Close()
	reconnected := openStream()
	defer reconnected.Body.Close()
	if again := readSnapshot(t, bufio.NewReader(reconnected.Body)); again.Latest == nil ||
		!again.Latest.Timestamp.Equal(fresh.Latest.Timestamp) {
		t.Fatalf("reconnected snapshot: %+v", again)
	}
}

func readSnapshot(t *testing.T, reader *bufio.Reader) liveSensor {
	t.Helper()
	event, err := reader.ReadString('\n')
	if err != nil || event != "event: snapshot\n" {
		t.Fatalf("stream event: %q, %v", event, err)
	}
	line, err := reader.ReadString('\n')
	if err != nil || !strings.HasPrefix(line, "data: ") {
		t.Fatalf("stream data: %q, %v", line, err)
	}
	var data []liveSensor
	if err := json.Unmarshal([]byte(strings.TrimPrefix(line, "data: ")), &data); err != nil || len(data) != 1 {
		t.Fatalf("snapshot: %+v, %v", data, err)
	}
	if separator, err := reader.ReadString('\n'); err != nil || separator != "\n" {
		t.Fatalf("snapshot separator: %q, %v", separator, err)
	}
	return data[0]
}

func TestHistoryValidationAndReadOnlyRoutes(t *testing.T) {
	db, err := storage.New(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	h := home.NewHome()
	h.RegisterSensor("study", "mac", "Govee", "Study", sensors.H5075Decoder{}, 0, 0)
	handler := New(h, db, 90*24*time.Hour).Handler()
	cases := []struct {
		method string
		path   string
		status int
	}{
		{"GET", "/api/v1/readings?from=2026-12-05T09:00:00Z", 400},
		{"GET", "/api/v1/readings?range=1h&range=6h", 400},
		{"GET", "/api/v1/readings?range=1h&resolution=1m", 400},
		{"GET", "/api/v1/readings?sensor_id=missing", 404},
		{"GET", "/api/v1/sensors/missing", 404},
		{"GET", "/api/v1/sensors/study", 200},
		{"GET", "/api/v1/health", 200},
		{"POST", "/api/v1/readings", 405},
		{"HEAD", "/api/v1/readings/live", 200},
	}
	for _, tt := range cases {
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, httptest.NewRequest(tt.method, tt.path, nil))
		if response.Code != tt.status {
			t.Errorf("%s %s = %d, want %d (%s)", tt.method, tt.path, response.Code, tt.status, response.Body)
		}
	}
}
