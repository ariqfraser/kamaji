package main

import (
	"net/http"
	"path/filepath"
)

// Only the dashboard entry point, its assets and the external config are public.
func dashboardHandler(api http.Handler, dir, floorplan string) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/api/", api)
	mux.Handle("/settings.json", settingsHandler(filepath.Join(filepath.Dir(floorplan), "settings.json")))
	serveDashboard := func(w http.ResponseWriter, r *http.Request) {
		http.ServeFile(w, r, filepath.Join(dir, "index.html"))
	}
	for _, path := range []string{"/{$}", "/analytics/floorplan", "/analytics/system", "/analytics/sensors", "/settings/floorplan"} {
		mux.HandleFunc("GET "+path, serveDashboard)
	}
	mux.HandleFunc("GET /assets/{file}", func(w http.ResponseWriter, r *http.Request) {
		file := r.PathValue("file")
		if !filepath.IsLocal(file) || filepath.Base(file) != file {
			http.NotFound(w, r)
			return
		}
		http.ServeFile(w, r, filepath.Join(dir, "assets", file))
	})
	mux.HandleFunc("GET /floorplan.json", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		http.ServeFile(w, r, floorplan)
	})
	return mux
}
