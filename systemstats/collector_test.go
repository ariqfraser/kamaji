package systemstats

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestProcCollectorRatesMissingCountersAndResets(t *testing.T) {
	root := t.TempDir()
	write := func(name, data string) {
		t.Helper()
		path := filepath.Join(root, name)
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write("proc/sys/kernel/random/boot_id", "boot-one\n")
	write("proc/uptime", "3600.5 2000.0")
	write("proc/loadavg", "0.25 0.20 0.10 1/50 1")
	write("sys/class/thermal/thermal_zone0/temp", "32500")
	write("proc/meminfo", "MemTotal: 450000 kB\nMemAvailable: 100000 kB\nSwapTotal: 50000 kB\nSwapFree: 40000 kB\n")
	write("proc/self/status", "Name: kamaji\nVmRSS: 20000 kB\n")
	write("proc/stat", "cpu 100 0 20 800 50 10 10 10 5 0\n")
	write("proc/self/stat", "1 (kamaji ) with spaces) S 0 0 0 0 0 0 0 0 0 0 10 5\n")
	write("proc/vmstat", "pswpin 10\npswpout 20\noom_kill 0\n")
	write("proc/diskstats", "179 0 mmcblk0 1 0 100 0 1 0 200 0 0 100 0\n179 1 mmcblk0p1 1 0 99999 0 1 0 99999 0 0 99999 0\n")
	c := &linuxCollector{proc: filepath.Join(root, "proc"), sys: filepath.Join(root, "sys"), diskPath: root,
		diskFree: func(string) (*uint64, error) { return new(uint64(123456)), nil }}
	first := c.collect()
	if len(first.Errors) != 0 {
		t.Fatalf("collection errors: %v", first.Errors)
	}
	if first.CPUPercent != nil || first.DiskReadBytesPerSecond != nil || first.SwapInBytesPerSecond != nil {
		t.Fatal("rates must be null without a previous observation")
	}
	if first.MemoryAvailableBytes == nil || *first.MemoryAvailableBytes != 102400000 ||
		first.SwapUsedBytes == nil || *first.SwapUsedBytes != 10240000 ||
		first.TemperatureC == nil || *first.TemperatureC != 32.5 ||
		first.ProcessRSSBytes == nil || *first.ProcessRSSBytes != 20480000 {
		t.Fatalf("wrong units or missing values: %+v", first)
	}
	write("proc/stat", "cpu 140 0 30 840 55 10 10 15 5 0\n")
	write("proc/self/stat", "1 (kamaji ) with spaces) S 0 0 0 0 0 0 0 0 0 0 15 10\n")
	write("proc/vmstat", "pswpin 12\npswpout 23\noom_kill 1\n")
	write("proc/diskstats", "179 0 mmcblk0 1 0 120 0 1 0 240 0 0 200 0\n")
	c.previous.at = time.Now().Add(-10 * time.Second)
	second := c.collect()
	if second.CPUPercent == nil || *second.CPUPercent != 55 || second.IOWaitPercent == nil || *second.IOWaitPercent != 5 ||
		second.ProcessCPUPercent == nil || *second.ProcessCPUPercent != 10 || second.OOMKills == nil || *second.OOMKills != 1 {
		t.Fatalf("wrong CPU deltas: %+v", second)
	}
	if second.DiskReadBytesPerSecond == nil || *second.DiskReadBytesPerSecond < 1020 || *second.DiskReadBytesPerSecond > 1025 ||
		second.DiskWriteBytesPerSecond == nil || *second.DiskWriteBytesPerSecond < 2040 || *second.DiskWriteBytesPerSecond > 2050 {
		t.Fatalf("wrong disk deltas: %+v", second)
	}
	write("proc/stat", "cpu 1 0 1 1 1 0 0 0\n")
	write("proc/diskstats", "179 0 mmcblk0 1 0 1 0 1 0 1 0 0 1 0\n")
	write("proc/vmstat", "pswpin 1\npswpout 1\n")
	reset := c.collect()
	if reset.CPUPercent != nil || reset.DiskWriteBytesPerSecond != nil || reset.SwapOutBytesPerSecond != nil {
		t.Fatal("counter reset produced bogus rates")
	}
	if err := os.Remove(filepath.Join(root, "sys/class/thermal/thermal_zone0/temp")); err != nil {
		t.Fatal(err)
	}
	missing := c.collect()
	if missing.TemperatureC != nil || !strings.Contains(strings.Join(missing.Errors, " "), "thermal_zone0/temp") {
		t.Fatal("missing sensor must be null with an error")
	}
}
