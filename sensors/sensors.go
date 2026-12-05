// Package sensors
package sensors

import "time"

type Sensor struct {
	MAC            string
	Alias          string
	Room           string
	Latest         reading
	decoder        Decoder
	tempOffset     int16
	humidityOffset int16
}

type reading struct {
	Temperature *float64
	Humidity    *float64
	Battery     *int
	Timestamp   time.Time
	RSSI        int16
}

type Decoder interface {
	decode(manufacturerID uint16, data []byte) (reading, error)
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

	if reading.Battery != nil {
		s.Latest.Battery = reading.Battery
	}

	s.Latest.RSSI = rssi
	s.Latest.Timestamp = reading.Timestamp

	return nil
}

func NewSensor(MAC string, alias string, room string, decoder Decoder, tempOffset int16, humidityOffset int16) *Sensor {
	return &Sensor{
		MAC:            MAC,
		Alias:          alias,
		Room:           room,
		decoder:        decoder,
		tempOffset:     tempOffset,
		humidityOffset: humidityOffset,
	}
}
