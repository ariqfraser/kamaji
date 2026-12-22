package storage

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"strings"
	"time"
)

const MaxPoints = 2000

var ErrTooManyPoints = errors.New("reduce the time range or choose a coarser resolution")

type HistoryQuery struct {
	SensorIDs []string
	From      time.Time
	To        time.Time
	Bucket    time.Duration
}

type Point struct {
	SensorID         string     `json:"sensor_id"`
	Timestamp        time.Time  `json:"timestamp"`
	Temperature      *float64   `json:"temperature"`
	Humidity         *float64   `json:"humidity"`
	Battery          *int       `json:"battery,omitempty"`
	BatteryTimestamp *time.Time `json:"battery_timestamp,omitempty"`
	RSSI             *int16     `json:"rssi,omitempty"`
	Count            int        `json:"count,omitempty"`
}

// History returns rows in timestamp order, with the sensor ID breaking ties.
func (s *Store) History(ctx context.Context, q HistoryQuery) ([]Point, error) {
	if q.Bucket > 0 {
		return s.aggregate(ctx, q)
	}
	where := " WHERE observed_at >= ? AND observed_at < ?"
	args := []any{q.From.UnixMilli(), q.To.UnixMilli()}
	if len(q.SensorIDs) > 0 {
		where += " AND sensor_id IN (?" + strings.Repeat(",?", len(q.SensorIDs)-1) + ")"
		for _, id := range q.SensorIDs {
			args = append(args, id)
		}
	}
	args = append(args, MaxPoints+1)
	rows, err := s.reader.QueryContext(ctx, `SELECT sensor_id, observed_at, temperature, humidity, battery, battery_at, rssi
		FROM sensor_readings`+where+" ORDER BY observed_at, sensor_id LIMIT ?", args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	points := make([]Point, 0)
	for rows.Next() {
		if len(points) == MaxPoints {
			return nil, ErrTooManyPoints
		}
		var point Point
		var observedAt int64
		var batteryAt *int64
		if err := rows.Scan(&point.SensorID, &observedAt, &point.Temperature, &point.Humidity, &point.Battery,
			&batteryAt, &point.RSSI); err != nil {
			return nil, err
		}
		point.Timestamp = time.UnixMilli(observedAt).UTC()
		if batteryAt != nil {
			timestamp := time.UnixMilli(*batteryAt).UTC()
			point.BatteryTimestamp = &timestamp
		}
		points = append(points, point)
	}
	return points, rows.Err()
}

func (s *Store) aggregate(ctx context.Context, q HistoryQuery) ([]Point, error) {
	start := q.From.UTC().Truncate(q.Bucket)
	if q.To.After(start.Add(MaxPoints * q.Bucket)) {
		return nil, ErrTooManyPoints
	}
	tx, err := s.reader.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	ids := slices.Clone(q.SensorIDs)
	if len(ids) == 0 {
		ids, err = historicalSensorIDs(ctx, tx)
		if err != nil {
			return nil, err
		}
	}
	slices.Sort(ids)
	ids = slices.Compact(ids)

	// Each bucket uses the primary key to scan only its sensor and time range.
	// A single read transaction gives all buckets the same database snapshot.
	statement, err := tx.PrepareContext(ctx, `
		SELECT AVG(temperature), AVG(humidity), COUNT(*) FROM sensor_readings
		WHERE sensor_id = ? AND observed_at >= ? AND observed_at < ?
	`)
	if err != nil {
		return nil, err
	}
	defer statement.Close()
	points := make([]Point, 0)
	for ; start.Before(q.To) && len(ids) > 0; start = start.Add(q.Bucket) {
		from, to := start, start.Add(q.Bucket)
		if from.Before(q.From) {
			from = q.From
		}
		if to.After(q.To) {
			to = q.To
		}
		for _, id := range ids {
			point := Point{SensorID: id, Timestamp: start}
			row := statement.QueryRowContext(ctx, id, from.UnixMilli(), to.UnixMilli())
			if err := row.Scan(&point.Temperature, &point.Humidity, &point.Count); err != nil {
				return nil, err
			}
			if point.Count == 0 {
				continue
			}
			if len(points) == MaxPoints {
				return nil, ErrTooManyPoints
			}
			points = append(points, point)
		}
	}
	return points, tx.Commit()
}

func historicalSensorIDs(ctx context.Context, tx *sql.Tx) ([]string, error) {
	// Walk distinct IDs via the leading column of the primary key.
	rows, err := tx.QueryContext(ctx, `
		WITH RECURSIVE sensor_ids(id) AS (
			SELECT MIN(sensor_id) FROM sensor_readings
			UNION ALL
			SELECT (SELECT MIN(sensor_id) FROM sensor_readings WHERE sensor_id > sensor_ids.id)
			FROM sensor_ids WHERE id IS NOT NULL
		)
		SELECT id FROM sensor_ids WHERE id IS NOT NULL
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}
