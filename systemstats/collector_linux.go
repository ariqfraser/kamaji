//go:build linux

package systemstats

import (
	"path/filepath"

	"golang.org/x/sys/unix"
)

func newCollector(path string) func() Sample {
	c := &linuxCollector{proc: "/proc", sys: "/sys", diskPath: filepath.Dir(path), diskFree: diskAvailable}
	return c.collect
}

func diskAvailable(path string) (*uint64, error) {
	var fs unix.Statfs_t
	if err := unix.Statfs(path, &fs); err != nil {
		return nil, err
	}
	return new(uint64(fs.Bavail) * uint64(fs.Bsize)), nil
}
