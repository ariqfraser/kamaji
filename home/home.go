// Package home defines the home struct
package home

import (
	"cmp"
	"fmt"
	"slices"
	"sync"
	"time"

	"kamaji/sensors"
)

type Home struct {
	mu      sync.RWMutex
	sensors map[string]*sensors.Sensor
}

type SensorSnapshot struct {
	ID     string
	Alias  string
	Room   string
	Latest sensors.Reading
}

func NewHome() *Home {
	return &Home{sensors: make(map[string]*sensors.Sensor)}
}

func (h *Home) RegisterSensor(id, mac, alias, room string, decoder sensors.Decoder, tempOffset, humidityOffset int16) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.sensors[mac] = sensors.NewSensor(id, mac, alias, room, decoder, tempOffset, humidityOffset)
}

func (h *Home) Snapshot() []SensorSnapshot {
	h.mu.RLock()
	result := make([]SensorSnapshot, 0, len(h.sensors))
	for _, sensor := range h.sensors {
		latest := sensor.Latest
		latest.Temperature = copyValue(latest.Temperature)
		latest.Humidity = copyValue(latest.Humidity)
		latest.Battery = copyValue(latest.Battery)
		latest.Timestamp = latest.Timestamp.UTC()
		latest.BatteryTimestamp = latest.BatteryTimestamp.UTC()
		result = append(result, SensorSnapshot{ID: sensor.ID, Alias: sensor.Alias, Room: sensor.Room, Latest: latest})
	}
	h.mu.RUnlock()
	slices.SortFunc(result, func(a, b SensorSnapshot) int { return cmp.Compare(a.ID, b.ID) })
	return result
}

func copyValue[T any](value *T) *T {
	if value == nil {
		return nil
	}
	return new(*value)
}

func (h *Home) ProcessAdvertisement(
	mac string,
	manufacturerID uint16,
	manufacturerData []byte,
	serviceUUID uint16,
	serviceData []byte,
	rssi int16,
) {
	h.mu.Lock()
	sensor, ok := h.sensors[mac]
	if !ok {
		h.mu.Unlock()
		return
	}
	decoded := len(manufacturerData) > 0 && sensor.Decode(manufacturerID, manufacturerData, rssi) == nil
	if serviceUUID != 0 && sensor.Decode(serviceUUID, serviceData, rssi) == nil {
		decoded = true
	}
	latest := sensor.Latest
	h.mu.Unlock()
	if !decoded || latest.Temperature == nil || latest.Humidity == nil {
		return
	}

	battery := "unknown"
	if latest.Battery != nil {
		battery = fmt.Sprintf("%d%%", *latest.Battery)
	}
	fmt.Printf("%s %s %s\nmac=%s\trssi=%d\n%.1f°C %.1f%% %s\n\n",
		latest.Timestamp.Format(time.RFC3339), sensor.Alias, sensor.Room, mac, rssi,
		*latest.Temperature, *latest.Humidity, battery)
}
