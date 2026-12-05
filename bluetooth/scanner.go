// Package bluetooth scans for sensor advertisements.
package bluetooth

// PayloadIDs identifies a sensor's manufacturer and optional 16-bit service.
type PayloadIDs struct {
	ManufacturerID uint16
	ServiceUUID    uint16
}

type AdvertisementHandler func(
	MAC string,
	manufacturerID uint16,
	manufacturerData []byte,
	serviceUUID uint16,
	serviceData []byte,
	rssi int16,
)

func reportAdvertisement(handler AdvertisementHandler, mac string, ids PayloadIDs, manufacturer, service []byte, rssi int16) {
	if len(manufacturer) == 0 && len(service) == 0 {
		return
	}
	if len(service) == 0 {
		ids.ServiceUUID = 0
	}
	handler(mac, ids.ManufacturerID, manufacturer, ids.ServiceUUID, service, rssi)
}
