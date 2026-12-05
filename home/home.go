// Package home defines the home struct
package home

import "kamaji/sensors"

type home struct {
	Sensors map[string]*sensors.Sensor
}

func (home *home) RegisterSensor(MAC string, alias string, room string, decoder sensors.Decoder) {
	home.Sensors[MAC] = sensors.NewSensor(MAC, alias, room, decoder)
}

func NewHome() *home {
	return &home{Sensors: make(map[string]*sensors.Sensor)}
}
