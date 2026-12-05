package sensors

import (
	"fmt"
	"time"
)

const (
	SwitchbotManufacturerID = 0x0969
	SwittchBotServiceID     = 0xfd3d
)

const (
	sbServiceLength     = 3
	sbManufactureLength = 12
)

type SwitchbotIndoorOutdoorTempDecoder struct{}

func (d SwitchbotIndoorOutdoorTempDecoder) decode(id uint16, data []byte) (reading, error) {
	switch id {
	case SwitchbotManufacturerID:
		if len(data) != sbManufactureLength {
			return reading{}, fmt.Errorf("[switchbot] invalid data length: %d", len(data))
		}

		whole := float64(data[9] & 0x7F)
		fraction := float64(data[8]&0x0F) / 10
		temperature := whole + fraction
		humidity := float64(data[10] & 0x7F)

		negative := data[9]&0x80 == 0

		if negative {
			temperature = -temperature
		}

		return reading{
			Temperature: &temperature,
			Humidity:    &humidity,
			Timestamp:   time.Now(),
		}, nil

	case SwittchBotServiceID:
		if len(data) != sbServiceLength {
			return reading{}, fmt.Errorf("[switchbot] invalid data length: %d", len(data))
		}
		battery := int(data[2] & 0x7F)

		return reading{
			Battery:   &battery,
			Timestamp: time.Now(),
		}, nil
	}

	return reading{}, fmt.Errorf("[switchbot] invalid ID")
}
