package home

import (
	"testing"

	"kamaji/sensors"
)

func TestProcessSwitchBotAdvertisement(t *testing.T) {
	const mac = "F2:A9:C1:46:30:29"
	manufacturerData := make([]byte, 12)
	manufacturerData[8] = 5
	manufacturerData[9] = 0x80 | 21
	manufacturerData[10] = 55
	serviceData := []byte{0, 0, 80}

	for _, order := range []string{"combined", "battery first", "battery last"} {
		t.Run(order, func(t *testing.T) {
			h := NewHome()
			h.RegisterSensor(mac, "SwitchBot", "Living Room", sensors.SwitchbotIndoorOutdoorTempDecoder{})

			switch order {
			case "combined":
				h.ProcessAdvertisement(mac, sensors.SwitchbotManufacturerID, manufacturerData, sensors.SwittchBotServiceID, serviceData, -62)
			case "battery first":
				h.ProcessAdvertisement(mac, 0, nil, sensors.SwittchBotServiceID, serviceData, -62)
				h.ProcessAdvertisement(mac, sensors.SwitchbotManufacturerID, manufacturerData, 0, nil, -62)
			case "battery last":
				h.ProcessAdvertisement(mac, sensors.SwitchbotManufacturerID, manufacturerData, 0, nil, -62)
				h.ProcessAdvertisement(mac, 0, nil, sensors.SwittchBotServiceID, serviceData, -62)
			}

			latest := h.Sensors[mac].Latest
			if latest.Temperature == nil || *latest.Temperature != 21.5 {
				t.Error("expected temperature of 21.5°C")
			}
			if latest.Humidity == nil || *latest.Humidity != 55 {
				t.Error("expected humidity of 55%")
			}
			if latest.Battery == nil || *latest.Battery != 80 {
				t.Error("expected battery level of 80%")
			}
		})
	}
}
