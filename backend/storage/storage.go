package storage

import (
	"context"
	"database/sql"
	"fmt"
	"log"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"kamaji/home"

	_ "modernc.org/sqlite"
)

const schema = `
	CREATE TABLE sensor_readings (
		sensor_id TEXT NOT NULL,
		observed_at INTEGER NOT NULL,
		temperature REAL,
		humidity REAL,
		battery INTEGER,
		battery_at INTEGER,
		rssi INTEGER NOT NULL,
		PRIMARY KEY (sensor_id, observed_at)
	) WITHOUT ROWID;
	CREATE INDEX readings_by_time ON sensor_readings (observed_at, sensor_id);
	PRAGMA user_version = 1;
`

const pruneBatchSize = 4096

type State struct {
	Ready      bool      `json:"ready"`
	LastCommit time.Time `json:"last_commit,omitzero"`
}

type Store struct {
	path        string
	writer      *sql.DB
	reader      *sql.DB
	state       atomic.Pointer[State]
	initMu      sync.Mutex
	initialized bool
}

func New(path string) (*Store, error) {
	path, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	uriPath := filepath.ToSlash(path)
	if !strings.HasPrefix(uriPath, "/") {
		uriPath = "/" + uriPath
	}
	uri := url.URL{Scheme: "file", Path: uriPath}
	writer, err := sql.Open("sqlite", uri.String()+"?mode=rwc&_pragma=busy_timeout(250)&_pragma=synchronous(FULL)")
	if err != nil {
		return nil, err
	}
	writer.SetMaxOpenConns(1)
	reader, err := sql.Open("sqlite", uri.String()+"?mode=ro&_pragma=busy_timeout(250)")
	if err != nil {
		writer.Close()
		return nil, err
	}
	reader.SetMaxOpenConns(2)
	return &Store{path: path, writer: writer, reader: reader}, nil
}

func (s *Store) Close() {
	s.reader.Close()
	s.writer.Close()
}

func (s *Store) State() State {
	if state := s.state.Load(); state != nil {
		return *state
	}
	return State{}
}

func (s *Store) initialize(ctx context.Context) error {
	s.initMu.Lock()
	defer s.initMu.Unlock()
	if s.initialized {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(s.path), 0700); err != nil {
		return err
	}
	var mode string
	if err := s.writer.QueryRowContext(ctx, "PRAGMA journal_mode = WAL").Scan(&mode); err != nil {
		return err
	}
	if mode != "wal" {
		return fmt.Errorf("SQLite journal mode is %q, want WAL", mode)
	}
	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var version int
	if err := tx.QueryRowContext(ctx, "PRAGMA user_version").Scan(&version); err != nil {
		return err
	}
	switch version {
	case 0:
		if _, err := tx.ExecContext(ctx, schema); err != nil {
			return err
		}
	case 1:
	case 2:
	default:
		return fmt.Errorf("unsupported SQLite schema version %d", version)
	}
	if version < 2 {
		if _, err := tx.ExecContext(ctx, systemSchema); err != nil {
			return err
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	s.initialized = true
	return nil
}

// Run owns database initialization, writes, and retention. Snapshot performs
// only an in-memory copy so the scanner never waits for SQLite.
func (s *Store) Run(ctx context.Context, snapshot func() []home.SensorSnapshot, interval, retention time.Duration) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	state := State{}
	var nextPrune time.Time
	lastSnapshot := time.Now()
	for sample := false; ; sample = true {
		previous := state
		now := time.Now()
		since := lastSnapshot
		lastSnapshot = now
		work, cancel := context.WithTimeout(ctx, 5*time.Second)
		err := s.cycle(work, snapshot, sample, now, since, retention, &nextPrune, &state)
		cancel()
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			log.Printf("SQLite storage degraded: %v", err)
		} else if !previous.Ready {
			log.Printf("SQLite storage ready: %s", s.path)
		}
		s.state.Store(&State{Ready: err == nil, LastCommit: state.LastCommit})
		state.Ready = err == nil
		select {
		case <-ticker.C:
		case <-ctx.Done():
			return
		}
	}
}

func (s *Store) cycle(ctx context.Context, snapshot func() []home.SensorSnapshot, sample bool, now, since time.Time, retention time.Duration, nextPrune *time.Time, state *State) error {
	if !state.Ready {
		if err := s.initialize(ctx); err != nil {
			return fmt.Errorf("initialize: %w", err)
		}
	}
	if sample {
		committed, err := s.save(ctx, snapshot(), since)
		if err != nil {
			return fmt.Errorf("save batch: %w", err)
		}
		if committed {
			state.LastCommit = time.Now().UTC()
		}
	}
	if !now.Before(*nextPrune) {
		n, err := s.prune(ctx, now.Add(-retention))
		if err != nil {
			return fmt.Errorf("prune: %w", err)
		}
		if n < pruneBatchSize {
			*nextPrune = now.Add(24 * time.Hour)
		}
	}
	return nil
}

func (s *Store) save(ctx context.Context, readings []home.SensorSnapshot, since time.Time) (bool, error) {
	var tx *sql.Tx
	var insert *sql.Stmt
	for _, sensor := range readings {
		latest := sensor.Latest
		if !latest.Timestamp.After(since) {
			continue
		}
		if tx == nil {
			var err error
			tx, err = s.writer.BeginTx(ctx, nil)
			if err != nil {
				return false, err
			}
			defer tx.Rollback()
			insert, err = tx.PrepareContext(ctx, `
				INSERT INTO sensor_readings
				(sensor_id, observed_at, temperature, humidity, battery, battery_at, rssi) VALUES (?, ?, ?, ?, ?, ?, ?)
				ON CONFLICT (sensor_id, observed_at) DO NOTHING
			`)
			if err != nil {
				return false, err
			}
			defer insert.Close()
		}
		var batteryAt any
		if !latest.BatteryTimestamp.IsZero() {
			batteryAt = latest.BatteryTimestamp.UnixMilli()
		}
		if _, err := insert.ExecContext(ctx, sensor.ID, latest.Timestamp.UnixMilli(), latest.Temperature,
			latest.Humidity, latest.Battery, batteryAt, latest.ClimateRSSI); err != nil {
			return false, err
		}
	}
	if tx == nil {
		return false, nil
	}
	err := tx.Commit()
	return err == nil, err
}

func (s *Store) prune(ctx context.Context, before time.Time) (int64, error) {
	result, err := s.writer.ExecContext(ctx, `
		DELETE FROM sensor_readings WHERE (observed_at, sensor_id) IN (
			SELECT observed_at, sensor_id FROM sensor_readings
			WHERE observed_at < ? ORDER BY observed_at, sensor_id LIMIT ?
		)
	`, before.UnixMilli(), pruneBatchSize)
	if err != nil {
		return 0, err
	}
	return result.RowsAffected()
}
