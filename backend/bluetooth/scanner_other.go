//go:build !linux

package bluetooth

import (
	"fmt"
	"strings"

	ble "tinygo.org/x/bluetooth"
)

func Scan(targets map[string]PayloadIDs, handler AdvertisementHandler) error {
	adapter := ble.DefaultAdapter
	if err := adapter.Enable(); err != nil {
		return fmt.Errorf("enable Bluetooth: %w", err)
	}
	return adapter.Scan(func(_ *ble.Adapter, device ble.ScanResult) {
		mac := strings.ToUpper(device.Address.String())
		ids, ok := targets[mac]
		if !ok {
			return
		}

		var manufacturer, service []byte
		for _, entry := range device.ManufacturerData() {
			if entry.CompanyID == ids.ManufacturerID {
				manufacturer = entry.Data
				break
			}
		}
		if ids.ServiceUUID != 0 {
			for _, entry := range device.ServiceData() {
				if entry.UUID.Is16Bit() && entry.UUID.Get16Bit() == ids.ServiceUUID {
					service = entry.Data
					break
				}
			}
		}
		reportAdvertisement(handler, mac, ids, manufacturer, service, device.RSSI)
	})
}
