package storage

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"kamaji/home"
	"kamaji/sensors"
)

func TestReadingsSurviveReopenAndRespectRetention(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "kamaji # readings.db")
	db, err := New(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	if err := db.initialize(ctx); err != nil {
		t.Fatal(err)
	}
	base := time.Date(2026, 12, 6, 12, 0, 0, 0, time.UTC)
	samples := []home.SensorSnapshot{
		{ID: "study", Latest: sensors.Reading{Temperature: new(16.0), Timestamp: base, ClimateRSSI: -60}},
		{ID: "hallway", Latest: sensors.Reading{Temperature: new(18.0), Timestamp: base}},
		{ID: "battery-only", Latest: sensors.Reading{Battery: new(76), BatteryTimestamp: base}},
	}
	since := base.Add(-time.Minute)
	for range 2 {
		if wrote, err := db.save(ctx, samples, since); !wrote || err != nil {
			t.Fatalf("save: committed=%v err=%v", wrote, err)
		}
	}
	latest := base.Add(time.Minute)
	samples = []home.SensorSnapshot{
		{ID: "study", Latest: sensors.Reading{Temperature: new(20.0), Humidity: new(0.0), Battery: new(0),
			Timestamp: latest, BatteryTimestamp: base, ClimateRSSI: -55}},
	}
	if _, err := db.save(ctx, samples, since); err != nil {
		t.Fatal(err)
	}
	if wrote, err := db.save(ctx, samples, latest); wrote || err != nil {
		t.Fatalf("stale batch: committed=%v err=%v", wrote, err)
	}
	db.Close()

	reopened, err := New(path)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	if err := reopened.initialize(ctx); err != nil {
		t.Fatal(err)
	}
	query := HistoryQuery{From: base, To: latest.Add(time.Millisecond)}
	points, err := reopened.History(ctx, query)
	if err != nil || len(points) != 3 {
		t.Fatalf("raw points: %+v, %v", points, err)
	}
	if points[0].SensorID != "hallway" || points[1].SensorID != "study" || !points[2].Timestamp.Equal(latest) {
		t.Fatalf("unexpected order or timestamp: %+v", points)
	}
	point := points[2]
	if point.Humidity == nil || *point.Humidity != 0 || point.Battery == nil || *point.Battery != 0 ||
		point.BatteryTimestamp == nil || !point.BatteryTimestamp.Equal(base) || point.RSSI == nil || *point.RSSI != -55 {
		t.Fatalf("zero values or independent telemetry timestamps lost: %+v", point)
	}
	query.SensorIDs = []string{"study"}
	query.Bucket = 5 * time.Minute
	points, err = reopened.History(ctx, query)
	if err != nil || len(points) != 1 || points[0].Count != 2 || points[0].Temperature == nil || *points[0].Temperature != 18 {
		t.Fatalf("aggregate points: %+v, %v", points, err)
	}
	if n, err := reopened.prune(ctx, latest); n != 2 || err != nil {
		t.Fatalf("prune: removed=%d err=%v", n, err)
	}
	query.Bucket, query.SensorIDs = 0, nil
	points, err = reopened.History(ctx, query)
	if err != nil || len(points) != 1 || !points[0].Timestamp.Equal(latest) {
		t.Fatalf("retained points: %+v, %v", points, err)
	}
}

func TestWorkerRecoversWhenDatabasePathBecomesAvailable(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	parent := filepath.Join(t.TempDir(), "data")
	if err := os.WriteFile(parent, nil, 0600); err != nil {
		t.Fatal(err)
	}
	db, err := New(filepath.Join(parent, "readings.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err := db.initialize(ctx); err == nil {
		t.Fatal("initialized SQLite under a file")
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		db.Run(ctx, func() []home.SensorSnapshot {
			return []home.SensorSnapshot{
				{ID: "study", Latest: sensors.Reading{Temperature: new(19.0), Timestamp: time.Now()}},
			}
		}, 50*time.Millisecond, 24*time.Hour)
	}()
	defer func() {
		cancel()
		<-done
	}()
	if err := os.Rename(parent, parent+".blocked"); err != nil {
		t.Fatal(err)
	}
	ticker := time.NewTicker(10 * time.Millisecond)
	defer ticker.Stop()
	for state := db.State(); !state.Ready || state.LastCommit.IsZero(); state = db.State() {
		select {
		case <-ticker.C:
		case <-ctx.Done():
			t.Fatal("SQLite worker did not recover and commit a sample")
		}
	}
	now := time.Now()
	points, err := db.History(ctx, HistoryQuery{From: now.Add(-time.Minute), To: now.Add(time.Millisecond)})
	if err != nil || len(points) == 0 || points[0].Temperature == nil || *points[0].Temperature != 19 {
		t.Fatalf("history after recovery: %+v, %v", points, err)
	}
}

func TestHistoryPointLimit(t *testing.T) {
	db, err := New(filepath.Join(t.TempDir(), "readings.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	ctx := t.Context()
	if err := db.initialize(ctx); err != nil {
		t.Fatal(err)
	}
	if _, err := db.writer.ExecContext(ctx, `
		WITH RECURSIVE sequence(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM sequence WHERE n < ?)
		INSERT INTO sensor_readings (sensor_id, observed_at, temperature, rssi)
		SELECT 'study', n, 19, -60 FROM sequence
	`, MaxPoints+1); err != nil {
		t.Fatal(err)
	}
	query := HistoryQuery{From: time.UnixMilli(0), To: time.UnixMilli(MaxPoints + 1)}
	if points, err := db.History(ctx, query); err != nil || len(points) != MaxPoints {
		t.Fatalf("got %d points at the limit: %v", len(points), err)
	}
	query.To = query.To.Add(time.Millisecond)
	if points, err := db.History(ctx, query); err != ErrTooManyPoints || len(points) != 0 {
		t.Fatalf("got %d points above the limit: %v", len(points), err)
	}
}

func BenchmarkHistory(b *testing.B) {
	ctx := b.Context()
	path := filepath.Join(b.TempDir(), "readings.db")
	db, err := New(path)
	if err != nil {
		b.Fatal(err)
	}
	defer db.Close()
	if err := db.initialize(ctx); err != nil {
		b.Fatal(err)
	}
	from := time.Unix(1_800_057_600, 0).UTC().Truncate(24 * time.Hour)
	to := from.Add(90 * 24 * time.Hour)
	if _, err := db.writer.ExecContext(ctx, `
		WITH RECURSIVE minutes(n) AS (VALUES(0) UNION ALL SELECT n+1 FROM minutes WHERE n < 129599),
		sensors(id) AS (VALUES('bedroom'), ('hallway'), ('living-room'), ('study'))
		INSERT INTO sensor_readings (sensor_id, observed_at, temperature, humidity, battery, battery_at, rssi)
		SELECT id, ? + n * 60000, 17 + (n % 10) / 2.0, 50 + n % 20, 75, ? + n * 60000, -60
		FROM sensors CROSS JOIN minutes
	`, from.UnixMilli(), from.UnixMilli()); err != nil {
		b.Fatal(err)
	}
	if _, err := db.writer.ExecContext(ctx, "PRAGMA wal_checkpoint(TRUNCATE)"); err != nil {
		b.Fatal(err)
	}
	info, err := os.Stat(path)
	if err != nil {
		b.Fatal(err)
	}
	b.Logf("SQLite file: %d bytes for 518400 readings after checkpoint", info.Size())
	b.Run("one_sensor_raw_24h", func(b *testing.B) {
		query := HistoryQuery{SensorIDs: []string{"study"}, From: to.Add(-24 * time.Hour), To: to}
		for b.Loop() {
			points, err := db.History(b.Context(), query)
			if err != nil || len(points) != 1440 {
				b.Fatalf("history returned %d points: %v", len(points), err)
			}
		}
	})
	b.Run("four_sensors_daily_90d", func(b *testing.B) {
		query := HistoryQuery{From: from, To: to, Bucket: 24 * time.Hour}
		for b.Loop() {
			points, err := db.History(b.Context(), query)
			if err != nil || len(points) != 360 {
				b.Fatalf("history returned %d points: %v", len(points), err)
			}
		}
	})
}

func TestWriterLockAllowsHistoryAndRecovers(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	db, err := New(filepath.Join(t.TempDir(), "readings.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err := db.initialize(ctx); err != nil {
		t.Fatal(err)
	}
	other, err := New(db.path)
	if err != nil {
		t.Fatal(err)
	}
	defer other.Close()
	conn, err := other.writer.Conn(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	now := time.Now()
	batch := []home.SensorSnapshot{{ID: "study", Latest: sensors.Reading{Temperature: new(12.0), Timestamp: now}}}
	since := now.Add(-time.Minute)
	if _, err := conn.ExecContext(ctx, "BEGIN IMMEDIATE"); err != nil {
		t.Fatal(err)
	}
	if _, err := db.save(ctx, batch, since); err == nil {
		t.Fatal("a competing writer should block the batch")
	}
	q := HistoryQuery{From: since, To: now.Add(time.Second)}
	if points, err := db.History(ctx, q); err != nil || len(points) != 0 {
		t.Fatalf("history during writer lock: %+v, %v", points, err)
	}
	if _, err := conn.ExecContext(ctx, "ROLLBACK"); err != nil {
		t.Fatal(err)
	}
	if _, err := db.save(ctx, batch, since); err != nil {
		t.Fatal(err)
	}
	if points, err := db.History(ctx, q); err != nil || len(points) != 1 {
		t.Fatalf("history after recovery: %+v, %v", points, err)
	}
}
