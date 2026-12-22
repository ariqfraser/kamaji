package bluetooth

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/godbus/dbus/v5"
)

const (
	bluez           = "org.bluez"
	adapterPath     = dbus.ObjectPath("/org/bluez/hci0")
	adapterIF       = bluez + ".Adapter1"
	deviceIF        = bluez + ".Device1"
	busIF           = "org.freedesktop.DBus"
	objectManagerIF = "org.freedesktop.DBus.ObjectManager"
	propertiesIF    = "org.freedesktop.DBus.Properties"
)

type scanDevice struct {
	mac         string
	ids         PayloadIDs
	serviceUUID string
	rssi        int16
}

// A private connection delivers signals in order through one bounded queue.
// Restart the scan on overflow so data loss is visible and memory stays bounded.
type scanSignals struct {
	pending chan *dbus.Signal
	cancel  context.CancelCauseFunc
}

func (s scanSignals) DeliverSignal(_, _ string, signal *dbus.Signal) {
	select {
	case s.pending <- signal:
	default:
		s.cancel(errors.New("Bluetooth event queue overflow"))
	}
}

// Scan runs continuous LE discovery and reports matching payloads until the
// scan fails. Closing the private bus connection releases BlueZ's discovery
// session and removes the match rules.
func Scan(targets map[string]PayloadIDs, handler AdvertisementHandler) error {
	return scan(context.Background(), targets, handler)
}

func scan(ctx context.Context, targets map[string]PayloadIDs, handler AdvertisementHandler) error {
	devices := make(map[dbus.ObjectPath]*scanDevice, len(targets))
	for mac, ids := range targets {
		path := dbus.ObjectPath(string(adapterPath) + "/dev_" + strings.ReplaceAll(strings.ToUpper(mac), ":", "_"))
		device := &scanDevice{mac: mac, ids: ids}
		if ids.ServiceUUID != 0 {
			device.serviceUUID = fmt.Sprintf("%08x-0000-1000-8000-00805f9b34fb", ids.ServiceUUID)
		}
		devices[path] = device
	}

	scanCtx, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	signals := scanSignals{pending: make(chan *dbus.Signal, 64), cancel: cancel}
	conn, err := dbus.ConnectSystemBus(dbus.WithContext(scanCtx), dbus.WithSignalHandler(signals))
	if err != nil {
		return fmt.Errorf("connect to system D-Bus: %w", err)
	}
	defer conn.Close()

	setup, stopSetup := context.WithTimeout(conn.Context(), 15*time.Second)
	err = startDiscovery(setup, conn, devices)
	stopSetup()
	if err != nil {
		if cause := context.Cause(scanCtx); cause != nil {
			return cause
		}
		return err
	}

	for conn.Context().Err() == nil {
		select {
		case <-conn.Context().Done():
		case signal := <-signals.pending:
			if err := processSignal(signal, devices, handler); err != nil {
				return err
			}
		}
	}
	if cause := context.Cause(scanCtx); cause != nil {
		return cause
	}
	return errors.New("system D-Bus disconnected")
}

func startDiscovery(ctx context.Context, conn *dbus.Conn, devices map[dbus.ObjectPath]*scanDevice) error {
	matchProperties := func(path dbus.ObjectPath, iface string) error {
		return conn.AddMatchSignalContext(ctx, dbus.WithMatchSender(bluez),
			dbus.WithMatchInterface(propertiesIF), dbus.WithMatchMember("PropertiesChanged"),
			dbus.WithMatchObjectPath(path), dbus.WithMatchArg(0, iface))
	}
	matchObjects := func(path dbus.ObjectPath) error {
		return conn.AddMatchSignalContext(ctx, dbus.WithMatchSender(bluez),
			dbus.WithMatchInterface(objectManagerIF), dbus.WithMatchObjectPath("/"),
			dbus.WithMatchArgPath(0, string(path)))
	}
	if err := conn.AddMatchSignalContext(ctx, dbus.WithMatchSender(busIF),
		dbus.WithMatchInterface(busIF), dbus.WithMatchMember("NameOwnerChanged"),
		dbus.WithMatchArg(0, bluez)); err != nil {
		return fmt.Errorf("watch BlueZ owner: %w", err)
	}
	if err := matchProperties(adapterPath, adapterIF); err != nil {
		return fmt.Errorf("watch Bluetooth adapter: %w", err)
	}
	if err := matchObjects(adapterPath); err != nil {
		return fmt.Errorf("watch adapter removal: %w", err)
	}
	for path := range devices {
		if err := matchProperties(path, deviceIF); err != nil {
			return fmt.Errorf("watch sensor %s: %w", path, err)
		}
		if err := matchObjects(path); err != nil {
			return fmt.Errorf("watch sensor discovery %s: %w", path, err)
		}
	}

	adapter := conn.Object(bluez, adapterPath)
	// Request repeated payload notifications so steady readings can still
	// prove the sensor is alive. Match rules limit which signals reach Kamaji.
	filter := map[string]dbus.Variant{
		"Transport":     dbus.MakeVariant("le"),
		"DuplicateData": dbus.MakeVariant(true),
	}
	if err := adapter.CallWithContext(ctx, adapterIF+".SetDiscoveryFilter", 0, filter).Err; err != nil {
		return fmt.Errorf("set Bluetooth discovery filter: %w", err)
	}
	if err := adapter.CallWithContext(ctx, adapterIF+".StartDiscovery", 0).Err; err != nil {
		return fmt.Errorf("start Bluetooth discovery: %w", err)
	}
	return nil
}

func processSignal(signal *dbus.Signal, devices map[dbus.ObjectPath]*scanDevice, handler AdvertisementHandler) error {
	if len(signal.Body) < 2 {
		return nil
	}
	switch signal.Name {
	case busIF + ".NameOwnerChanged":
		if owner, _ := signal.Body[1].(string); owner != "" {
			return errors.New("BlueZ disappeared or restarted")
		}
	case propertiesIF + ".PropertiesChanged":
		changes, _ := signal.Body[1].(map[string]dbus.Variant)
		if signal.Path == adapterPath {
			for _, name := range []string{"Powered", "Discovering"} {
				if value, ok := changes[name].Value().(bool); ok && !value {
					return fmt.Errorf("Bluetooth adapter %s became false", name)
				}
			}
		} else if device := devices[signal.Path]; device != nil {
			if len(signal.Body) == 3 {
				invalidated, _ := signal.Body[2].([]string)
				for _, name := range invalidated {
					if name == "RSSI" {
						device.rssi = 0
					}
				}
			}
			device.report(changes, handler)
		}
	case objectManagerIF + ".InterfacesAdded":
		path, _ := signal.Body[0].(dbus.ObjectPath)
		if device := devices[path]; device != nil {
			interfaces, _ := signal.Body[1].(map[string]map[string]dbus.Variant)
			properties := interfaces[deviceIF]
			// A newly created object with RSSI can carry the first scan result.
			if _, ok := properties["RSSI"].Value().(int16); ok {
				device.report(properties, handler)
			}
		}
	case objectManagerIF + ".InterfacesRemoved":
		path, _ := signal.Body[0].(dbus.ObjectPath)
		interfaces, _ := signal.Body[1].([]string)
		for _, iface := range interfaces {
			if path == adapterPath && iface == adapterIF {
				return errors.New("Bluetooth adapter removed")
			}
			if device := devices[path]; device != nil && iface == deviceIF {
				device.rssi = 0
			}
		}
	}
	return nil
}

func (d *scanDevice) report(properties map[string]dbus.Variant, handler AdvertisementHandler) {
	if rssi, ok := properties["RSSI"].Value().(int16); ok {
		d.rssi = rssi
	}
	manufacturerData, _ := properties["ManufacturerData"].Value().(map[uint16]dbus.Variant)
	manufacturer, _ := manufacturerData[d.ids.ManufacturerID].Value().([]byte)
	serviceData, _ := properties["ServiceData"].Value().(map[string]dbus.Variant)
	service, _ := serviceData[d.serviceUUID].Value().([]byte)
	reportAdvertisement(handler, d.mac, d.ids, manufacturer, service, d.rssi)
}
