// Package sensors
package sensors

import "time"

type Sensor struct {
	ID             string
	MAC            string
	Alias          string
	Room           string
	Latest         Reading
	decoder        Decoder
	tempOffset     int16
	humidityOffset int16
}

type Reading struct {
	Temperature      *float64  `json:"temperature"`
	Humidity         *float64  `json:"humidity"`
	Battery          *int      `json:"battery"`
	Timestamp        time.Time `json:"timestamp,omitzero"` // Last climate reading.
	BatteryTimestamp time.Time `json:"battery_timestamp,omitzero"`
	RSSI             int16     `json:"rssi"`
	ClimateRSSI      int16     `json:"-"`
}

type Decoder interface {
	decode(manufacturerID uint16, data []byte) (Reading, error)
}

func (s *Sensor) Decode(id uint16, data []byte, rssi int16) error {
	reading, err := s.decoder.decode(id, data)
	if err != nil {
		return err
	}

	if reading.Temperature != nil {
		temp := *reading.Temperature + float64(s.tempOffset)
		s.Latest.Temperature = &temp
	}

	if reading.Humidity != nil {
		humidity := *reading.Humidity + float64(s.humidityOffset)
		s.Latest.Humidity = &humidity
	}

	if reading.Temperature != nil || reading.Humidity != nil {
		s.Latest.Timestamp = reading.Timestamp
		s.Latest.ClimateRSSI = rssi
	}
	if reading.Battery != nil {
		s.Latest.Battery = reading.Battery
		s.Latest.BatteryTimestamp = reading.Timestamp
	}

	s.Latest.RSSI = rssi

	return nil
}

func NewSensor(id, mac, alias, room string, decoder Decoder, tempOffset, humidityOffset int16) *Sensor {
	return &Sensor{
		ID:             id,
		MAC:            mac,
		Alias:          alias,
		Room:           room,
		decoder:        decoder,
		tempOffset:     tempOffset,
		humidityOffset: humidityOffset,
	}
}
