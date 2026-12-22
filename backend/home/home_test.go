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
			h.RegisterSensor("living-room", mac, "SwitchBot", "Living Room", sensors.SwitchbotIndoorOutdoorTempDecoder{}, 0, 0)

			switch order {
			case "combined":
				h.ProcessAdvertisement(mac, sensors.SwitchbotManufacturerID, manufacturerData, sensors.SwittchBotServiceID, serviceData, -62)
			case "battery first":
				h.ProcessAdvertisement(mac, 0, nil, sensors.SwittchBotServiceID, serviceData, -62)
				if !h.Snapshot()[0].Latest.Timestamp.IsZero() {
					t.Fatal("battery-only advertisement set the climate timestamp")
				}
				h.ProcessAdvertisement(mac, sensors.SwitchbotManufacturerID, manufacturerData, 0, nil, -62)
			case "battery last":
				h.ProcessAdvertisement(mac, sensors.SwitchbotManufacturerID, manufacturerData, 0, nil, -62)
				climateTime := h.Snapshot()[0].Latest.Timestamp
				h.ProcessAdvertisement(mac, 0, nil, sensors.SwittchBotServiceID, serviceData, -62)
				if !h.Snapshot()[0].Latest.Timestamp.Equal(climateTime) {
					t.Error("battery update changed the climate timestamp")
				}
			}

			latest := h.Snapshot()[0].Latest
			if latest.Temperature == nil || *latest.Temperature != 21.5 {
				t.Error("expected temperature of 21.5°C")
			}
			if latest.Humidity == nil || *latest.Humidity != 55 {
				t.Error("expected humidity of 55%")
			}
			if latest.Battery == nil || *latest.Battery != 80 {
				t.Error("expected battery level of 80%")
			}
			if latest.Timestamp.IsZero() || latest.BatteryTimestamp.IsZero() {
				t.Error("expected both climate and battery timestamps")
			}
		})
	}
}

func TestProcessGoveeAdvertisementAppliesCalibration(t *testing.T) {
	const mac = "A4:C1:38:8A:D3:E2"
	h := NewHome()
	h.RegisterSensor("study", mac, "Govee", "Study", sensors.H5075Decoder{}, 0, -15)
	h.ProcessAdvertisement(mac, sensors.GoveeManufacturerID, []byte{0, 0x02, 0xa2, 0x3b, 75, 0}, 0, nil, -58)

	latest := h.Snapshot()[0].Latest
	if latest.Temperature == nil || *latest.Temperature != 17.2 ||
		latest.Humidity == nil || *latest.Humidity != 45.3 ||
		latest.Battery == nil || *latest.Battery != 75 {
		t.Fatal("expected 17.2°C, 45.3% calibrated humidity and 75% battery")
	}
	if latest.Timestamp.IsZero() || !latest.BatteryTimestamp.Equal(latest.Timestamp) {
		t.Fatal("expected both reading timestamps from the same Govee advertisement")
	}
}
