package systemstats

import (
	"context"
	"crypto/rand"
	"log"
	"runtime"
	"runtime/metrics"
	"sync"
	"time"
)

// Sample is immutable after publication. Unsupported or not-yet-measurable
// counters are null, rather than a misleading zero.
type Sample struct {
	Timestamp               time.Time `json:"timestamp"`
	RunID                   string    `json:"run_id"`
	BootID                  *string   `json:"boot_id"`
	UptimeSeconds           *float64  `json:"uptime_seconds"`
	CPUPercent              *float64  `json:"cpu_percent"`
	IOWaitPercent           *float64  `json:"io_wait_percent"`
	Load1                   *float64  `json:"load_1"`
	TemperatureC            *float64  `json:"temperature_c"`
	MemoryTotalBytes        *uint64   `json:"memory_total_bytes"`
	MemoryAvailableBytes    *uint64   `json:"memory_available_bytes"`
	SwapTotalBytes          *uint64   `json:"swap_total_bytes"`
	SwapUsedBytes           *uint64   `json:"swap_used_bytes"`
	SwapInBytesPerSecond    *float64  `json:"swap_in_bytes_per_second"`
	SwapOutBytesPerSecond   *float64  `json:"swap_out_bytes_per_second"`
	OOMKills                *uint64   `json:"oom_kills"`
	DiskAvailableBytes      *uint64   `json:"disk_available_bytes"`
	DiskReadBytesPerSecond  *float64  `json:"disk_read_bytes_per_second"`
	DiskWriteBytesPerSecond *float64  `json:"disk_write_bytes_per_second"`
	DiskBusyPercent         *float64  `json:"disk_busy_percent"`
	ProcessRSSBytes         *uint64   `json:"process_rss_bytes"`
	ProcessCPUPercent       *float64  `json:"process_cpu_percent"`
	GoHeapBytes             uint64    `json:"go_heap_bytes"`
	Goroutines              int       `json:"goroutines"`
	ActiveStreams           int       `json:"active_streams"`
	Scanning                bool      `json:"scanning"`
	Errors                  []string  `json:"errors"`
}

type Run struct {
	ID        string     `json:"id"`
	BootID    *string    `json:"boot_id"`
	StartedAt time.Time  `json:"started_at"`
	EndedAt   *time.Time `json:"ended_at"`
}

type State struct {
	Latest              *Sample    `json:"latest"`
	IntervalSeconds     float64    `json:"interval_seconds"`
	LastSavedAt         *time.Time `json:"last_saved_at"`
	LastWriteDurationMS *float64   `json:"last_write_duration_ms"`
	StorageError        string     `json:"storage_error,omitempty"`
	PreviousRun         *Run       `json:"previous_run"`
}

type Activity struct {
	ActiveStreams int
	Scanning      bool
}

type Persistence interface {
	BeginSystemRun(context.Context, Run) (*Run, error)
	SaveSystemSample(context.Context, Sample) error
	PruneSystemSamples(context.Context, time.Time) (int64, error)
	EndSystemRun(context.Context, string, time.Time) error
}

type Monitor struct {
	mu        sync.Mutex
	state     State
	collect   func() Sample
	activity  func() Activity
	store     Persistence
	interval  time.Duration
	retention time.Duration
}

func New(path string, interval, retention time.Duration, store Persistence, activity func() Activity) *Monitor {
	return &Monitor{
		collect: newCollector(path), store: store, activity: activity,
		interval: interval, retention: retention,
		state: State{IntervalSeconds: interval.Seconds()},
	}
}

func (m *Monitor) Snapshot() State {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.state
}

// Run samples even when persistence is unavailable. A single-slot mailbox
// replaces pending work with the newest sample: no unbounded queue during a stall.
func (m *Monitor) Run(ctx context.Context) {
	run := Run{ID: rand.Text(), StartedAt: time.Now().UTC()}
	pending := make(chan Sample, 1)
	done := make(chan struct{})
	go func() {
		defer close(done)
		m.persist(ctx, run, pending)
	}()
	defer func() { close(pending); <-done }()
	ticker := time.NewTicker(m.interval)
	defer ticker.Stop()
	heap := []metrics.Sample{{Name: "/memory/classes/heap/objects:bytes"}}
	for {
		sample := m.collect()
		sample.Timestamp, sample.RunID = time.Now().UTC(), run.ID
		metrics.Read(heap)
		sample.GoHeapBytes = heap[0].Value.Uint64()
		sample.Goroutines = runtime.NumGoroutine()
		if sample.Errors == nil {
			sample.Errors = []string{}
		}
		if m.activity != nil {
			activity := m.activity()
			sample.ActiveStreams, sample.Scanning = activity.ActiveStreams, activity.Scanning
		}
		m.mu.Lock()
		m.state.Latest = &sample
		m.mu.Unlock()
		select {
		case pending <- sample:
		default:
			select {
			case <-pending:
			default:
			}
			pending <- sample
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (m *Monitor) persist(ctx context.Context, run Run, pending <-chan Sample) {
	started := false
	var nextPrune time.Time
	defer func() {
		if !started {
			return
		}
		end, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		if err := m.store.EndSystemRun(end, run.ID, time.Now().UTC()); err != nil {
			log.Printf("system stats shutdown marker: %v", err)
		} else {
			log.Printf("system stats clean shutdown run_id=%s", run.ID)
		}
	}()
	for {
		select {
		case <-ctx.Done():
			return
		case sample, ok := <-pending:
			if !ok {
				return
			}
			work, cancel := context.WithTimeout(ctx, 2*time.Second)
			var err error
			if !started {
				run.BootID = sample.BootID
				var previous *Run
				previous, err = m.store.BeginSystemRun(work, run)
				if err == nil {
					started = true
					m.mu.Lock()
					m.state.PreviousRun = previous
					m.mu.Unlock()
					log.Printf("system stats started run_id=%s", run.ID)
					if previous != nil && previous.EndedAt == nil {
						log.Printf("system stats previous run exited uncleanly run_id=%s", previous.ID)
					}
				}
			}
			before := time.Now()
			if err == nil {
				err = m.store.SaveSystemSample(work, sample)
			}
			duration := time.Since(before).Seconds() * 1000
			m.mu.Lock()
			previousError := m.state.StorageError
			if err != nil {
				m.state.StorageError = err.Error()
			} else {
				m.state.StorageError = ""
				m.state.LastSavedAt = &sample.Timestamp
				m.state.LastWriteDurationMS = &duration
			}
			m.mu.Unlock()
			if err != nil && previousError != err.Error() {
				log.Printf("system stats persistence failed: %v", err)
			} else if err == nil && previousError != "" {
				log.Print("system stats persistence recovered")
			}
			cancel()
			if err == nil && !time.Now().Before(nextPrune) {
				prune, stop := context.WithTimeout(ctx, 2*time.Second)
				n, pruneErr := m.store.PruneSystemSamples(prune, time.Now().Add(-m.retention))
				stop()
				if pruneErr != nil {
					log.Printf("system stats retention: %v", pruneErr)
				} else if n < 4096 {
					nextPrune = time.Now().Add(time.Hour)
				}
			}
		}
	}
}
