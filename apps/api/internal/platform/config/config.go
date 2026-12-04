package config

import (
	"os"
	"strings"
)

type Config struct {
	Port               string
	AppEnv             string
	GCPProjectID       string
	AuthMode           string
	StorageBackend     string
	DataFile           string
	GoogleBooksAPIKey  string
	TMDBAPIKey         string
	CORSAllowedOrigins []string
}

func Load() Config {
	port := strings.TrimSpace(os.Getenv("PORT"))
	if port == "" {
		port = "8080"
	}

	appEnv := strings.TrimSpace(os.Getenv("APP_ENV"))
	if appEnv == "" {
		appEnv = "development"
	}

	projectID := strings.TrimSpace(os.Getenv("GCP_PROJECT_ID"))
	if projectID == "" {
		projectID = "bookself-local"
	}

	authMode := strings.TrimSpace(os.Getenv("AUTH_MODE"))
	if authMode == "" {
		authMode = "dev"
	}

	storageBackend := strings.TrimSpace(os.Getenv("STORAGE_BACKEND"))
	if storageBackend == "" {
		storageBackend = "memory"
	}

	dataFile := strings.TrimSpace(os.Getenv("DATA_FILE"))
	if dataFile == "" {
		dataFile = "tmp/bookself-data.json"
	}

	googleBooksAPIKey := strings.TrimSpace(os.Getenv("GOOGLE_BOOKS_API_KEY"))
	tmdbAPIKey := strings.TrimSpace(os.Getenv("TMDB_API_KEY"))

	rawOrigins := strings.TrimSpace(os.Getenv("CORS_ALLOWED_ORIGINS"))
	if rawOrigins == "" {
		rawOrigins = "http://localhost:3000"
	}

	parts := strings.Split(rawOrigins, ",")
	origins := make([]string, 0, len(parts))
	for _, p := range parts {
		trimmed := strings.TrimSpace(p)
		if trimmed != "" {
			origins = append(origins, trimmed)
		}
	}

	return Config{
		Port:               port,
		AppEnv:             appEnv,
		GCPProjectID:       projectID,
		AuthMode:           authMode,
		StorageBackend:     storageBackend,
		DataFile:           dataFile,
		GoogleBooksAPIKey:  googleBooksAPIKey,
		TMDBAPIKey:         tmdbAPIKey,
		CORSAllowedOrigins: origins,
	}
}
