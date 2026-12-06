//go:build !linux

package systemstats

func newCollector(_ string) func() Sample {
	return func() Sample {
		return Sample{Errors: []string{"OS metrics require Linux; Go runtime metrics are available"}}
	}
}
