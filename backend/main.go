package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/netip"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"kamaji/api"
	"kamaji/bluetooth"
	"kamaji/home"
	"kamaji/sensors"
	"kamaji/storage"
	"kamaji/systemstats"
)

const (
	SwitchbotMac1 = "F2:A9:C1:46:30:29"
	SwitchbotMac2 = "C5:85:C2:C6:13:71"
	SwitchbotMac3 = "F2:A9:C2:46:4C:7D"
)
const GoveeMac1 = "A4:C1:38:8A:D3:E2"

func main() {
	userHome, _ := os.UserHomeDir()
	path := flag.String("db", filepath.Join(userHome, ".kamaji", "readings.db"), "SQLite database path")
	listen := flag.String("listen", "127.0.0.1:8080", "HTTP address on loopback or a trusted LAN IP")
	interval := flag.Duration("sample-interval", time.Minute, "interval between saved reading batches")
	retentionDays := flag.Int("retention-days", 90, "days of SQLite history to keep")
	statsInterval := flag.Duration("stats-interval", 10*time.Second, "interval between system stats samples")
	statsRetentionDays := flag.Int("stats-retention-days", 7, "days of system stats history to keep")
	dashboardDir := flag.String("dashboard-dir", filepath.Join(userHome, ".kamaji", "dashboard"), "compiled dashboard directory")
	floorplanPath := flag.String("floorplan", filepath.Join(userHome, ".kamaji", "floorplan.json"), "external floorplan JSON file")
	flag.Parse()
	if *interval <= 0 || *retentionDays < 1 || time.Duration(*retentionDays) > (1<<63-1)/(24*time.Hour) {
		log.Fatal("sample interval and retention days must be positive and within range")
	}
	if *path == "" {
		log.Fatal("database path cannot be empty")
	}
	if *statsInterval < time.Second || *statsRetentionDays < 1 || time.Duration(*statsRetentionDays) > (1<<63-1)/(24*time.Hour) {
		log.Fatal("stats interval must be at least 1s and stats retention days must be positive and within range")
	}
	log.SetFlags(log.Ldate | log.Ltime | log.Lmicroseconds | log.LUTC)
	if err := run(*path, *listen, *interval, time.Duration(*retentionDays)*24*time.Hour, *dashboardDir, *floorplanPath,
		*statsInterval, time.Duration(*statsRetentionDays)*24*time.Hour); err != nil {
		log.Fatal(err)
	}
}

func run(path, listen string, interval, retention time.Duration, dashboardDir, floorplanPath string, statsInterval, statsRetention time.Duration) error {
	host, _, err := net.SplitHostPort(listen)
	if err != nil {
		return fmt.Errorf("HTTP listen address: %w", err)
	}
	ip, ipErr := netip.ParseAddr(host)
	if host != "localhost" && (ipErr != nil || !(ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast())) {
		return errors.New("listen address must specify localhost, a loopback IP, or a private LAN IP")
	}
	listener, err := net.Listen("tcp", listen)
	if err != nil {
		return err
	}
	defer listener.Close()
	store, err := storage.New(path)
	if err != nil {
		return err
	}
	defer store.Close()

	registry := home.NewHome()
	registry.RegisterSensor("study", GoveeMac1, "Govee Temp/R.H", "Study", sensors.H5075Decoder{}, 0, -15)
	registry.RegisterSensor("living-room", SwitchbotMac1, "Switchbot Temp/R.H", "Living Room", sensors.SwitchbotIndoorOutdoorTempDecoder{}, 0, 0)
	registry.RegisterSensor("bedroom", SwitchbotMac2, "Switchbot Temp/R.H", "Bedroom", sensors.SwitchbotIndoorOutdoorTempDecoder{}, 0, 0)
	registry.RegisterSensor("hallway", SwitchbotMac3, "Switchbot Temp/R.H", "Hallway", sensors.SwitchbotIndoorOutdoorTempDecoder{}, 0, 0)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	service := api.New(registry, store, retention)
	stats := systemstats.New(path, statsInterval, statsRetention, store, service.Activity)
	service.WithSystemStats(stats, statsRetention)
	server := &http.Server{
		Handler:           dashboardHandler(service.Handler(), dashboardDir, floorplanPath),
		BaseContext:       func(net.Listener) context.Context { return ctx },
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    8 << 10,
	}
	workerDone := make(chan struct{})
	go func() {
		defer close(workerDone)
		store.Run(ctx, registry.Snapshot, interval, retention)
	}()
	go scanBluetooth(ctx, registry, service)
	statsDone := make(chan struct{})
	go func() {
		defer close(statsDone)
		stats.Run(ctx)
	}()

	serveErr := make(chan error, 1)
	go func() {
		log.Printf("Kamaji HTTP listening on %s", listener.Addr())
		serveErr <- server.Serve(listener)
	}()
	select {
	case <-ctx.Done():
	case err = <-serveErr:
		stop()
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if shutdownErr := server.Shutdown(shutdown); shutdownErr != nil {
		server.Close()
		log.Printf("HTTP shutdown: %v", shutdownErr)
	}
	<-workerDone
	<-statsDone
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}

func scanBluetooth(ctx context.Context, registry *home.Home, service *api.API) {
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
	for ctx.Err() == nil {
		service.SetScanning(true)
		err := bluetooth.Scan(targets, registry.ProcessAdvertisement)
		service.SetScanning(false)
		log.Printf("Bluetooth scan stopped (%v), retrying in %s", err, retryInterval)
		timer := time.NewTimer(retryInterval)
		select {
		case <-timer.C:
		case <-ctx.Done():
			timer.Stop()
		}
	}
}
