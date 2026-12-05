// Package home defines the home struct
package home

import (
	"fmt"
	"time"

	"kamaji/sensors"
)

type home struct {
	Sensors map[string]*sensors.Sensor
}

func (home *home) RegisterSensor(MAC string, alias string, room string, decoder sensors.Decoder, tempOffset int16, humidityOffset int16) {
	home.Sensors[MAC] = sensors.NewSensor(MAC, alias, room, decoder, tempOffset, humidityOffset)
}

func (home *home) ProcessAdvertisement(
	MAC string,
	manufacturerID uint16,
	manufacturerData []byte,
	serviceUUID uint16,
	serviceData []byte,
	rssi int16,
) {
	sensor, ok := home.Sensors[MAC]
	if !ok {
		return
	}
	// fmt.Printf("%s %d %d %d\n", MAC, manufacturerID, serviceUUID, rssi)

	decoded := len(manufacturerData) > 0 && sensor.Decode(manufacturerID, manufacturerData, rssi) == nil
	if serviceUUID != 0 && sensor.Decode(serviceUUID, serviceData, rssi) == nil {
		decoded = true
	}
	latest := sensor.Latest
	if !decoded || latest.Temperature == nil || latest.Humidity == nil {
		return
	}

	battery := "unknown"
	if latest.Battery != nil {
		battery = fmt.Sprintf("%d%%", *latest.Battery)
	}
	fmt.Printf("%s %s %s\n", latest.Timestamp.Format(time.RFC3339), sensor.Alias, sensor.Room)
	fmt.Printf("mac=%s\trssi=%d\n", MAC, rssi)
	fmt.Printf("%.1f°C %.1f%% %s\n\n", *latest.Temperature, *latest.Humidity, battery)
}

func NewHome() *home {
	return &home{Sensors: make(map[string]*sensors.Sensor)}
}
