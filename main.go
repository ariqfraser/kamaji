package main

import (
	"fmt"
	"os"
	"time"

	"kamaji/bluetooth"
	"kamaji/home"
	"kamaji/sensors"
)

const (
	SwitchbotMac1 = "F2:A9:C1:46:30:29"
	SwitchbotMac2 = "C5:85:C2:C6:13:71"
	SwitchbotMac3 = "F2:A9:C2:46:4C:7D"
)
const GoveeMac1 = "A4:C1:38:8A:D3:E2"

func main() {
	home := home.NewHome()
	home.RegisterSensor(GoveeMac1, "Govee Temp/R.H", "Study", sensors.H5075Decoder{}, 0, -15)
	home.RegisterSensor(SwitchbotMac1, "Switchbot Temp/R.H", "Living Room", sensors.SwitchbotIndoorOutdoorTempDecoder{}, 0, 0)
	home.RegisterSensor(SwitchbotMac2, "Switchbot Temp/R.H", "Bedroom", sensors.SwitchbotIndoorOutdoorTempDecoder{}, 0, 0)
	home.RegisterSensor(SwitchbotMac3, "Switchbot Temp/R.H", "Hallway", sensors.SwitchbotIndoorOutdoorTempDecoder{}, 0, 0)

	fmt.Printf("Home sensors: %v\n", home.Sensors)

	switchBot := bluetooth.PayloadIDs{
		ManufacturerID: sensors.SwitchbotManufacturerID,
		ServiceUUID:    sensors.SwittchBotServiceID,
	}
	targets := map[string]bluetooth.PayloadIDs{
		GoveeMac1:     {ManufacturerID: sensors.GoveeManufacturerID},
		SwitchbotMac1: switchBot,
		SwitchbotMac2: switchBot,
		SwitchbotMac3: switchBot,
	}
	const retryInterval = 5 * time.Second
	for {
		err := bluetooth.Scan(targets, home.ProcessAdvertisement)
		fmt.Fprintf(os.Stderr, "Bluetooth scan stopped (%v), retrying in %s\n", err, retryInterval)
		time.Sleep(retryInterval)
	}
}
