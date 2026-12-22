package systemstats

import (
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

type counters struct {
	total, idle, wait, process, swapIn, swapOut, read, written, busy uint64
	cpuOK, processOK, swapOK, diskOK                                 bool
	at                                                               time.Time
}

type linuxCollector struct {
	proc, sys, diskPath string
	diskFree            func(string) (*uint64, error)
	previous            counters
}

func (c *linuxCollector) collect() Sample {
	s := Sample{Errors: []string{}}
	next := counters{at: time.Now()}
	read := func(root, name string) string {
		data, err := os.ReadFile(filepath.Join(root, name))
		if err != nil {
			s.Errors = append(s.Errors, fmt.Sprintf("%s: %v", name, err))
			return ""
		}
		return strings.TrimSpace(string(data))
	}
	if id := read(c.proc, "sys/kernel/random/boot_id"); id != "" {
		s.BootID = &id
	}
	if fields := strings.Fields(read(c.proc, "uptime")); len(fields) > 0 {
		s.UptimeSeconds = number(fields[0], &s, "uptime")
	}
	if fields := strings.Fields(read(c.proc, "loadavg")); len(fields) > 0 {
		s.Load1 = number(fields[0], &s, "loadavg")
	}
	if temp := read(c.sys, "class/thermal/thermal_zone0/temp"); temp != "" {
		if v := number(temp, &s, "temperature"); v != nil {
			s.TemperatureC = new(*v / 1000)
		}
	}
	mem := keyValues(read(c.proc, "meminfo"))
	s.MemoryTotalBytes = kibibytes(mem, "MemTotal")
	s.MemoryAvailableBytes = kibibytes(mem, "MemAvailable")
	s.SwapTotalBytes = kibibytes(mem, "SwapTotal")
	if free := kibibytes(mem, "SwapFree"); free != nil && s.SwapTotalBytes != nil && *free <= *s.SwapTotalBytes {
		s.SwapUsedBytes = new(*s.SwapTotalBytes - *free)
	}
	if len(mem) > 0 && (s.MemoryTotalBytes == nil || s.MemoryAvailableBytes == nil) {
		s.Errors = append(s.Errors, "meminfo: memory counters unavailable")
	}
	s.ProcessRSSBytes = kibibytes(keyValues(read(c.proc, "self/status")), "VmRSS")
	for line := range strings.SplitSeq(read(c.proc, "stat"), "\n") {
		fields := strings.Fields(line)
		if len(fields) < 9 || fields[0] != "cpu" {
			continue
		}
		next.cpuOK = true
		// Guest counters are already included in user/nice; count only the first eight.
		for i, field := range fields[1:9] {
			n, err := strconv.ParseUint(field, 10, 64)
			if err != nil {
				next.cpuOK = false
				break
			}
			next.total += n
			if i == 3 {
				next.idle = n
			}
			if i == 4 {
				next.wait = n
			}
		}
		break
	}
	if !next.cpuOK {
		s.Errors = append(s.Errors, "stat: CPU counters unavailable")
	}
	// The comm field can contain spaces and parentheses. Fields after its final
	// closing parenthesis start at field 3 (state); utime/stime are fields 14/15.
	stat := read(c.proc, "self/stat")
	if end := strings.LastIndexByte(stat, ')'); end >= 0 {
		fields := strings.Fields(stat[end+1:])
		if len(fields) > 12 {
			u, uErr := strconv.ParseUint(fields[11], 10, 64)
			v, vErr := strconv.ParseUint(fields[12], 10, 64)
			next.process, next.processOK = u+v, uErr == nil && vErr == nil
		}
	}
	if !next.processOK {
		s.Errors = append(s.Errors, "self/stat: process CPU counters unavailable")
	}
	vm := keyValues(read(c.proc, "vmstat"))
	s.OOMKills = unsigned(vm, "oom_kill")
	if in, out := unsigned(vm, "pswpin"), unsigned(vm, "pswpout"); in != nil && out != nil {
		next.swapIn, next.swapOut, next.swapOK = *in, *out, true
	}
	// Kamaji's Pi boots from mmcblk0. Do not include its partitions a second time.
	for line := range strings.SplitSeq(read(c.proc, "diskstats"), "\n") {
		fields := strings.Fields(line)
		if len(fields) < 14 || fields[2] != "mmcblk0" {
			continue
		}
		r, rErr := strconv.ParseUint(fields[5], 10, 64)
		w, wErr := strconv.ParseUint(fields[9], 10, 64)
		b, bErr := strconv.ParseUint(fields[12], 10, 64)
		next.read, next.written, next.busy = r, w, b
		next.diskOK = rErr == nil && wErr == nil && bErr == nil
		break
	}
	if !next.diskOK {
		s.Errors = append(s.Errors, "diskstats: mmcblk0 counters unavailable")
	}
	// A new database directory may not exist yet; use its nearest existing parent.
	path := c.diskPath
	for {
		available, err := c.diskFree(path)
		if err == nil {
			s.DiskAvailableBytes = available
			break
		}
		parent := filepath.Dir(path)
		if !os.IsNotExist(err) || parent == path {
			s.Errors = append(s.Errors, fmt.Sprintf("statfs: %v", err))
			break
		}
		path = parent
	}
	p := c.previous
	seconds := next.at.Sub(p.at).Seconds()
	if p.cpuOK && next.cpuOK && next.total > p.total && next.idle >= p.idle && next.wait >= p.wait {
		total, idle, wait := next.total-p.total, next.idle-p.idle, next.wait-p.wait
		if idle+wait <= total {
			s.CPUPercent = new(100 * float64(total-idle-wait) / float64(total))
			s.IOWaitPercent = new(100 * float64(wait) / float64(total))
		}
		if p.processOK && next.processOK && next.process >= p.process {
			// Normalized to the machine's total CPU capacity; Pi Zero W has one core.
			s.ProcessCPUPercent = new(100 * float64(next.process-p.process) / float64(total))
		}
	}
	if !p.at.IsZero() && seconds > 0 {
		if p.swapOK && next.swapOK {
			s.SwapInBytesPerSecond = rate(next.swapIn, p.swapIn, float64(os.Getpagesize()), seconds)
			s.SwapOutBytesPerSecond = rate(next.swapOut, p.swapOut, float64(os.Getpagesize()), seconds)
		}
		if p.diskOK && next.diskOK {
			s.DiskReadBytesPerSecond = rate(next.read, p.read, 512, seconds)
			s.DiskWriteBytesPerSecond = rate(next.written, p.written, 512, seconds)
			s.DiskBusyPercent = rate(next.busy, p.busy, 0.1, seconds)
		}
	}
	c.previous = next
	return s
}

func rate(current, previous uint64, scale, seconds float64) *float64 {
	if current < previous {
		return nil
	}
	return new(float64(current-previous) * scale / seconds)
}

func number(text string, sample *Sample, field string) *float64 {
	n, err := strconv.ParseFloat(text, 64)
	if err != nil || math.IsNaN(n) || math.IsInf(n, 0) {
		sample.Errors = append(sample.Errors, field+": invalid number")
		return nil
	}
	return &n
}

func keyValues(text string) map[string]string {
	values := make(map[string]string)
	for line := range strings.SplitSeq(text, "\n") {
		fields := strings.Fields(line)
		if len(fields) >= 2 {
			values[strings.TrimSuffix(fields[0], ":")] = fields[1]
		}
	}
	return values
}

func unsigned(values map[string]string, key string) *uint64 {
	n, err := strconv.ParseUint(values[key], 10, 64)
	if err != nil {
		return nil
	}
	return &n
}

func kibibytes(values map[string]string, key string) *uint64 {
	if n := unsigned(values, key); n != nil {
		return new(*n * 1024)
	}
	return nil
}
