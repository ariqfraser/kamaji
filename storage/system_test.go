package storage

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"kamaji/systemstats"
)

func TestSystemMigrationPersistenceAndRunMarkers(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "readings.db")
	db, err := New(path)
	if err != nil {
		t.Fatal(err)
	}
	// Reproduce an existing v1 installation with sensor history.
	if _, err := db.writer.ExecContext(ctx, schema); err != nil {
		t.Fatal(err)
	}
	if _, err := db.writer.ExecContext(ctx, `INSERT INTO sensor_readings (sensor_id,observed_at,rssi) VALUES ('study',1000,-60)`); err != nil {
		t.Fatal(err)
	}
	base := time.Now().UTC().Truncate(time.Millisecond)
	first := systemstats.Run{ID: "first", BootID: new("boot-one"), StartedAt: base}
	if previous, err := db.BeginSystemRun(ctx, first); err != nil || previous != nil {
		t.Fatalf("first run: %+v %v", previous, err)
	}
	sample := systemstats.Sample{Timestamp: base, RunID: first.ID, BootID: first.BootID, MemoryAvailableBytes: new(uint64(0)), Errors: []string{}}
	if err := db.SaveSystemSample(ctx, sample); err != nil {
		t.Fatal(err)
	}
	db.Close()
	db, err = New(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	second := systemstats.Run{ID: "second", BootID: new("boot-two"), StartedAt: base.Add(time.Second)}
	previous, err := db.BeginSystemRun(ctx, second)
	if err != nil || previous == nil || previous.ID != first.ID || previous.EndedAt != nil {
		t.Fatalf("unclean marker not preserved: %+v %v", previous, err)
	}
	points, err := db.SystemHistory(ctx, base, base.Add(time.Millisecond))
	if err != nil || len(points) != 1 || points[0].MemoryAvailableBytes == nil || *points[0].MemoryAvailableBytes != 0 || points[0].CPUPercent != nil {
		t.Fatalf("system history: %+v %v", points, err)
	}
	if err := db.EndSystemRun(ctx, second.ID, base.Add(2*time.Second)); err != nil {
		t.Fatal(err)
	}
	previous, err = db.BeginSystemRun(ctx, systemstats.Run{ID: "third", StartedAt: base.Add(3 * time.Second)})
	if err != nil || previous == nil || previous.ID != second.ID || previous.EndedAt == nil {
		t.Fatalf("clean marker not preserved: %+v %v", previous, err)
	}
	var sensors, version int
	if err := db.reader.QueryRowContext(ctx, "SELECT COUNT(*) FROM sensor_readings").Scan(&sensors); err != nil || sensors != 1 {
		t.Fatalf("sensor history lost: %d %v", sensors, err)
	}
	if err := db.reader.QueryRowContext(ctx, "PRAGMA user_version").Scan(&version); err != nil || version != 2 {
		t.Fatalf("schema version %d: %v", version, err)
	}
	if n, err := db.PruneSystemSamples(ctx, base.Add(time.Millisecond)); err != nil || n != 1 {
		t.Fatalf("prune: %d %v", n, err)
	}
	points, err = db.SystemHistory(ctx, base, base.Add(time.Millisecond))
	if err != nil || len(points) != 0 {
		t.Fatalf("expired samples remain: %+v %v", points, err)
	}
	previous, err = db.BeginSystemRun(ctx, systemstats.Run{ID: "fourth", StartedAt: base.Add(4 * time.Second)})
	if err != nil || previous == nil || previous.ID != "third" || previous.EndedAt != nil {
		t.Fatalf("latest run must survive pruning: %+v %v", previous, err)
	}
}

func TestSystemHistoryLimitAndCancelledWrite(t *testing.T) {
	db, err := New(filepath.Join(t.TempDir(), "readings.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	ctx := t.Context()
	if err := db.initialize(ctx); err != nil {
		t.Fatal(err)
	}
	if _, err := db.writer.ExecContext(ctx, `WITH RECURSIVE sequence(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM sequence WHERE n < ?)
	INSERT INTO system_samples (observed_at,run_id,payload) SELECT n,'run','{}' FROM sequence`, MaxPoints+1); err != nil {
		t.Fatal(err)
	}
	if points, err := db.SystemHistory(ctx, time.UnixMilli(0), time.UnixMilli(MaxPoints+1)); err != nil || len(points) != MaxPoints {
		t.Fatalf("at limit: %d %v", len(points), err)
	}
	if points, err := db.SystemHistory(ctx, time.UnixMilli(0), time.UnixMilli(MaxPoints+2)); err != ErrTooManyPoints || points != nil {
		t.Fatalf("above limit: %d %v", len(points), err)
	}
	cancelled, cancel := context.WithCancel(ctx)
	cancel()
	if err := db.SaveSystemSample(cancelled, systemstats.Sample{Timestamp: time.Now(), RunID: "cancelled"}); err == nil {
		t.Fatal("cancelled write succeeded")
	}
}
