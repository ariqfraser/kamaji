package bluetooth

import (
	"bytes"
	"context"
	"os"
	"testing"
	"time"

	"github.com/godbus/dbus/v5"
)

type testAdapter struct {
	filter map[string]dbus.Variant
	ready  chan struct{}
}

func (a *testAdapter) SetDiscoveryFilter(filter map[string]dbus.Variant) *dbus.Error {
	a.filter = filter
	return nil
}

func (a *testAdapter) StartDiscovery() *dbus.Error {
	close(a.ready)
	return nil
}

func TestScanBlueZ(t *testing.T) {
	address := os.Getenv("KAMAJI_TEST_BUS_ADDRESS")
	if address == "" {
		t.Skip("set KAMAJI_TEST_BUS_ADDRESS to a private test bus address")
	}
	t.Setenv("DBUS_SYSTEM_BUS_ADDRESS", address)
	bus, err := dbus.Connect(address)
	if err != nil {
		t.Fatal(err)
	}
	defer bus.Close()

	adapter := &testAdapter{ready: make(chan struct{})}
	if err := bus.Export(adapter, adapterPath, adapterIF); err != nil {
		t.Fatal(err)
	}
	if reply, err := bus.RequestName(bluez, dbus.NameFlagDoNotQueue); err != nil || reply != dbus.RequestNameReplyPrimaryOwner {
		t.Fatalf("register fake BlueZ service: reply %v, error %v", reply, err)
	}

	const mac = "F2:A9:C1:46:30:29"
	const path = dbus.ObjectPath("/org/bluez/hci0/dev_F2_A9_C1_46_30_29")
	const serviceUUID = "0000fd3d-0000-1000-8000-00805f9b34fb"
	ids := PayloadIDs{ManufacturerID: 0x0969, ServiceUUID: 0xfd3d}
	type event struct {
		mac                   string
		manufacturerID, uuid  uint16
		manufacturer, service []byte
		rssi                  int16
	}
	events := make(chan event, 16)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	done := make(chan error, 1)
	go func() {
		done <- scan(ctx, map[string]PayloadIDs{mac: ids}, func(mac string, id uint16, manufacturer []byte, uuid uint16, service []byte, rssi int16) {
			events <- event{mac, id, uuid, manufacturer, service, rssi}
		})
	}()
	select {
	case <-adapter.ready:
	case err := <-done:
		t.Fatalf("scan setup: %v", err)
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	if adapter.filter["Transport"].Value() != "le" || adapter.filter["DuplicateData"].Value() != true {
		t.Fatalf("unexpected discovery filter: %v", adapter.filter)
	}

	emit := func(path dbus.ObjectPath, name string, args ...any) {
		t.Helper()
		if err := bus.Emit(path, name, args...); err != nil {
			t.Fatal(err)
		}
	}
	changed := func(path dbus.ObjectPath, properties map[string]dbus.Variant) {
		t.Helper()
		emit(path, propertiesIF+".PropertiesChanged", deviceIF, properties, []string{})
	}
	check := func(manufacturer, service []byte, uuid uint16, rssi int16) {
		t.Helper()
		select {
		case got := <-events:
			if got.mac != mac || got.manufacturerID != ids.ManufacturerID || got.uuid != uuid ||
				!bytes.Equal(got.manufacturer, manufacturer) || !bytes.Equal(got.service, service) || got.rssi != rssi {
				t.Fatalf("unexpected advertisement: %+v", got)
			}
		case err := <-done:
			t.Fatalf("scan stopped: %v", err)
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		}
	}

	climate := []byte{1, 2, 3}
	initial := map[string]dbus.Variant{
		"RSSI": dbus.MakeVariant(int16(-60)),
		"ManufacturerData": dbus.MakeVariant(map[uint16]dbus.Variant{
			ids.ManufacturerID: dbus.MakeVariant(climate),
			0xffff:             dbus.MakeVariant([]byte{0}),
		}),
	}
	changed("/org/bluez/hci0/dev_00_00_00_00_00_01", initial)
	changed(path, map[string]dbus.Variant{"RSSI": dbus.MakeVariant(int16(-91))})
	emit("/", objectManagerIF+".InterfacesAdded", path, map[string]map[string]dbus.Variant{deviceIF: initial})
	check(climate, nil, 0, -60)

	battery := []byte{0, 0, 80}
	service := map[string]dbus.Variant{
		"ServiceData": dbus.MakeVariant(map[string]dbus.Variant{
			serviceUUID:                            dbus.MakeVariant(battery),
			"0000fd3d-1234-1000-8000-00805f9b34fb": dbus.MakeVariant([]byte{0, 0, 20}),
		}),
	}
	changed(path, map[string]dbus.Variant{"RSSI": dbus.MakeVariant(int16(-62))})
	changed(path, service)
	check(nil, battery, ids.ServiceUUID, -62)

	changed(path, initial)
	changed(path, initial)
	check(climate, nil, 0, -60)
	check(climate, nil, 0, -60)

	emit("/", objectManagerIF+".InterfacesRemoved", path, []string{deviceIF})
	changed(path, service)
	check(nil, battery, ids.ServiceUUID, 0)

	if _, err := bus.ReleaseName(bluez); err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-done:
		if err == nil || err.Error() != "BlueZ disappeared or restarted" {
			t.Fatalf("unexpected scan stop: %v", err)
		}
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
}

func TestScanQueueOverflowCancels(t *testing.T) {
	ctx, cancel := context.WithCancelCause(context.Background())
	defer cancel(nil)
	queue := scanSignals{pending: make(chan *dbus.Signal, 1), cancel: cancel}
	first := &dbus.Signal{Name: "first"}
	queue.DeliverSignal("", "", first)
	queue.DeliverSignal("", "", &dbus.Signal{Name: "overflow"})

	if cause := context.Cause(ctx); cause == nil || cause.Error() != "Bluetooth event queue overflow" {
		t.Fatalf("unexpected cancellation cause: %v", cause)
	}
	if got := <-queue.pending; got != first {
		t.Fatalf("wanted the first event still queued, got %v", got)
	}
}
