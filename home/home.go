// Package home defines the home struct
package home

import (
	"fmt"

	"kamaji/sensors"
)

type home struct {
	Sensors map[string]*sensors.Sensor
}

func (home *home) RegisterSensor(MAC string, alias string, room string, decoder sensors.Decoder) {
	home.Sensors[MAC] = sensors.NewSensor(MAC, alias, room, decoder)
}

func (home *home) ProcessAdvertisement(
	MAC string,
	manufacturerID uint16,
	manufacturerData []byte,
	serviceUUID string,
	serviceData []byte,
	rssi int16,
) {
	_, ok := home.Sensors[MAC]
	if ok {
		fmt.Printf("%s %d %s %d\n", MAC, manufacturerID, serviceUUID, rssi)
		// 	sensor.Decode(id, data)
		// 	fmt.Printf("%s [%s] \"%s\" %s\t%.1f°C %.1f%% %d%%\n", sensor.Latest.Timestamp.Format(time.RFC3339), sensor.MAC, sensor.Alias, sensor.Room, *sensor.Latest.Temperature, *sensor.Latest.Humidity, sensor.Latest.Battery)
	}
}

func NewHome() *home {
	return &home{Sensors: make(map[string]*sensors.Sensor)}
}
