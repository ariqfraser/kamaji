package sensors

import (
	"fmt"
	"time"
)

const GoveeManufacturerID = 0xEC88

type H5075Decoder struct{}

func (d H5075Decoder) decode(manufacturerID uint16, data []byte) (Reading, error) {
	if manufacturerID != GoveeManufacturerID {
		return Reading{}, fmt.Errorf("[h5075] invalid manufacturer ID: %d", manufacturerID)
	}

	if len(data) != 6 {
		return Reading{}, fmt.Errorf("[h5075] invalid data length: %d", len(data))
	}

	// Combine three individual bytes into one 24-bit integer.
	// uint32 prevents bits from being lost during shifting.
	raw := uint32(data[1])<<16 | // Shift 0x02 left by 16 bits.
		uint32(data[2])<<8 | // Shift 0x9F left by 8 bits.
		uint32(data[3]) // Keep 0x34 in its original position.

	// Extract and remove the sign bit.
	negative := raw&0x800000 != 0
	raw &= 0x7FFFFF

	// Extract temperature and humidity.
	temperature := float64(raw/1000) / 10
	humidity := float64(raw%1000) / 10

	if negative {
		temperature = -temperature
	}

	// Extract battery percentage.
	battery := int(data[4] & 0x7F)

	return Reading{
		Temperature: &temperature,
		Humidity:    &humidity,
		Battery:     &battery,
		Timestamp:   time.Now(),
	}, nil
}
