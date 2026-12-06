package systemstats

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"time"
)

type blockedStore struct {
	blocked atomic.Bool
	saved   atomic.Int64
	ended   atomic.Bool
}

func (s *blockedStore) BeginSystemRun(context.Context, Run) (*Run, error) {
	return &Run{ID: "previous"}, nil
}
func (s *blockedStore) SaveSystemSample(ctx context.Context, _ Sample) error {
	if s.blocked.Load() {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(100 * time.Millisecond):
			return errors.New("database locked")
		}
	}
	s.saved.Add(1)
	return nil
}
func (*blockedStore) PruneSystemSamples(context.Context, time.Time) (int64, error) { return 0, nil }
func (s *blockedStore) EndSystemRun(context.Context, string, time.Time) error {
	s.ended.Store(true)
	return nil
}

func TestMonitorKeepsSamplingDuringBlockedWritesAndRecovers(t *testing.T) {
	store := &blockedStore{}
	store.blocked.Store(true)
	m := New("unused", 5*time.Millisecond, 24*time.Hour, store, func() Activity { return Activity{ActiveStreams: 2, Scanning: true} })
	var collected atomic.Uint64
	m.collect = func() Sample { return Sample{MemoryAvailableBytes: new(collected.Add(1))} }
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() { defer close(done); m.Run(ctx) }()
	defer func() { cancel(); <-done }()
	wait := func(ready func() bool) {
		t.Helper()
		deadline := time.NewTimer(3 * time.Second)
		defer deadline.Stop()
		ticker := time.NewTicker(5 * time.Millisecond)
		defer ticker.Stop()
		for !ready() {
			select {
			case <-deadline.C:
				t.Fatal("monitor did not make progress")
			case <-ticker.C:
			}
		}
	}
	wait(func() bool { return collected.Load() >= 10 && m.Snapshot().StorageError != "" })
	state := m.Snapshot()
	if state.Latest == nil || state.Latest.ActiveStreams != 2 || !state.Latest.Scanning || state.LastSavedAt != nil || state.PreviousRun == nil {
		t.Fatalf("wrong live state while storage blocked: %+v", state)
	}
	store.blocked.Store(false)
	wait(func() bool { s := m.Snapshot(); return s.LastSavedAt != nil && s.StorageError == "" })
	if store.saved.Load() == 0 {
		t.Fatal("storage never recovered")
	}
}

func TestMonitorWritesCleanShutdownMarker(t *testing.T) {
	store := &blockedStore{}
	m := New("unused", time.Second, 24*time.Hour, store, nil)
	m.collect = func() Sample { return Sample{} }
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() { defer close(done); m.Run(ctx) }()
	deadline := time.After(3 * time.Second)
	for store.saved.Load() == 0 {
		select {
		case <-deadline:
			cancel()
			<-done
			t.Fatal("sample not saved")
		case <-time.After(time.Millisecond):
		}
	}
	cancel()
	<-done
	if !store.ended.Load() {
		t.Fatal("missing clean shutdown marker")
	}
}
