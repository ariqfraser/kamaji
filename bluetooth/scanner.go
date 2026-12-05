// Package bluetooth does shenanigans
package bluetooth

import (
	"fmt"
	"strings"

	ble "tinygo.org/x/bluetooth"
)

type AdvertisementHandler func(
	MAC string,
	manufacturerID uint16,
	manufacturerData []byte,
	serviceUUID uint16,
	serviceData []byte,
	rssi int16,
)

func Scan(handler AdvertisementHandler) error {
	adapter := ble.DefaultAdapter

	if err := adapter.Enable(); err != nil {
		return fmt.Errorf("enable Bluetooth: %w", err)
	}

	return adapter.Scan(func(
		adapter *ble.Adapter,
		device ble.ScanResult,
	) {
		mac := strings.ToUpper(device.Address.String())
		// fmt.Printf(
		//     "%s manufacturer=%+v service=%+v\n",
		//     mac,
		//     device.ManufacturerData(),
		//     device.ServiceData(),
		// )
		bleData := struct {
			manufacturerID   uint16
			serviceUUID      uint16
			manufacturerData []byte
			serviceData      []byte
			rssi             int16
		}{rssi: device.RSSI}

		for _, service := range device.ServiceData() {
			bleData.serviceUUID = service.UUID.Get16Bit()
			bleData.serviceData = service.Data
		}

		for _, m := range device.ManufacturerData() {
			bleData.manufacturerData = m.Data
			bleData.manufacturerID = m.CompanyID
		}

		handler(mac, bleData.manufacturerID, bleData.manufacturerData, bleData.serviceUUID, bleData.serviceData, bleData.rssi)
	})
}
