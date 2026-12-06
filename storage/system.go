package storage

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"

	"kamaji/systemstats"
)

const systemSchema = `
	CREATE TABLE system_runs (
		run_id TEXT PRIMARY KEY,
		boot_id TEXT,
		started_at INTEGER NOT NULL,
		ended_at INTEGER
	) WITHOUT ROWID;
	CREATE TABLE system_samples (
		observed_at INTEGER NOT NULL,
		run_id TEXT NOT NULL,
		payload TEXT NOT NULL,
		PRIMARY KEY (observed_at, run_id)
	) WITHOUT ROWID;
	CREATE INDEX system_samples_by_run ON system_samples (run_id);
	PRAGMA user_version = 2;
`

func (s *Store) BeginSystemRun(ctx context.Context, run systemstats.Run) (*systemstats.Run, error) {
	if err := s.initialize(ctx); err != nil {
		return nil, err
	}
	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var previous systemstats.Run
	var started int64
	var ended *int64
	err = tx.QueryRowContext(ctx, `SELECT run_id, boot_id, started_at, ended_at
		FROM system_runs WHERE run_id <> ? ORDER BY started_at DESC, run_id DESC LIMIT 1`, run.ID).
		Scan(&previous.ID, &previous.BootID, &started, &ended)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	var result *systemstats.Run
	if err == nil {
		previous.StartedAt = time.UnixMilli(started).UTC()
		if ended != nil {
			previous.EndedAt = new(time.UnixMilli(*ended).UTC())
		}
		result = &previous
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO system_runs (run_id, boot_id, started_at)
		VALUES (?, ?, ?) ON CONFLICT (run_id) DO NOTHING`, run.ID, run.BootID, run.StartedAt.UnixMilli()); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return result, nil
}

func (s *Store) SaveSystemSample(ctx context.Context, sample systemstats.Sample) error {
	payload, err := json.Marshal(sample)
	if err != nil {
		return err
	}
	_, err = s.writer.ExecContext(ctx, `INSERT INTO system_samples (observed_at, run_id, payload)
		VALUES (?, ?, ?) ON CONFLICT (observed_at, run_id) DO NOTHING`, sample.Timestamp.UnixMilli(), sample.RunID, string(payload))
	return err
}

func (s *Store) EndSystemRun(ctx context.Context, id string, ended time.Time) error {
	_, err := s.writer.ExecContext(ctx, `UPDATE system_runs SET ended_at = ? WHERE run_id = ?`, ended.UnixMilli(), id)
	return err
}

func (s *Store) PruneSystemSamples(ctx context.Context, before time.Time) (int64, error) {
	tx, err := s.writer.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	result, err := tx.ExecContext(ctx, `DELETE FROM system_samples WHERE (observed_at, run_id) IN (
		SELECT observed_at, run_id FROM system_samples WHERE observed_at < ?
		ORDER BY observed_at, run_id LIMIT ?
	)`, before.UnixMilli(), pruneBatchSize)
	if err != nil {
		return 0, err
	}
	n, err := result.RowsAffected()
	if err != nil {
		return 0, err
	}
	// Retain the latest run even after a long outage, so the next startup can
	// still report an unclean exit. Bound cleanup independently of sample rows.
	if _, err := tx.ExecContext(ctx, `DELETE FROM system_runs WHERE run_id IN (
		SELECT run_id FROM system_runs WHERE started_at < ?
		AND run_id <> (SELECT run_id FROM system_runs ORDER BY started_at DESC, run_id DESC LIMIT 1)
		AND NOT EXISTS (SELECT 1 FROM system_samples WHERE system_samples.run_id = system_runs.run_id)
		LIMIT ?
	)`, before.UnixMilli(), pruneBatchSize); err != nil {
		return 0, err
	}
	return n, tx.Commit()
}

func (s *Store) SystemHistory(ctx context.Context, from, to time.Time) ([]systemstats.Sample, error) {
	rows, err := s.reader.QueryContext(ctx, `SELECT payload FROM system_samples
		WHERE observed_at >= ? AND observed_at < ? ORDER BY observed_at, run_id LIMIT ?`,
		from.UnixMilli(), to.UnixMilli(), MaxPoints+1)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	points := make([]systemstats.Sample, 0)
	for rows.Next() {
		if len(points) == MaxPoints {
			return nil, ErrTooManyPoints
		}
		var payload string
		if err := rows.Scan(&payload); err != nil {
			return nil, err
		}
		var sample systemstats.Sample
		if err := json.Unmarshal([]byte(payload), &sample); err != nil {
			return nil, err
		}
		points = append(points, sample)
	}
	return points, rows.Err()
}
