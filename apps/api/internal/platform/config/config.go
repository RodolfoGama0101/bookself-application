package config

import (
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/url"
	"os"
	"strconv"
	"strings"
)

const (
	DefaultMaxBodyBytes          int64 = 65536
	DefaultSmallBodyBytes        int64 = 16384
	DefaultRateLimitReadPerMin         = 180
	DefaultRateLimitWritePerMin        = 60
	DefaultRateLimitSearchPerMin       = 30

	minBodyBytesLimit   int64 = 1024
	maxBodyBytesLimit   int64 = 1048576
	maxRateLimitPerMn         = 100000
	maxTrustedProxyHops       = 10
)

type Limits struct {
	MaxBodyBytes    int64
	SmallBodyBytes  int64
	ReadPerMinute   int
	WritePerMinute  int
	SearchPerMinute int
}

type Config struct {
	Port                     string
	AppEnv                   string
	GCPProjectID             string
	AuthMode                 string
	StorageBackend           string
	DataFile                 string
	FirestoreEmulatorHost    string
	FirebaseAuthEmulatorHost string
	GoogleBooksAPIKey        string
	TMDBAPIKey               string
	CORSAllowedOrigins       []string
	MaxBodyBytes             int64
	SmallBodyBytes           int64
	RateLimitReadPerMinute   int
	RateLimitWritePerMinute  int
	RateLimitSearchPerMinute int
	TrustedProxyHops         int
	ParseErrors              []string
}

func (c Config) IsLocal() bool {
	return c.AppEnv == "development" || c.AppEnv == "test"
}

func (c Config) IsProductionLike() bool {
	return c.AppEnv == "production" || c.AppEnv == "staging"
}

// LogValue redacts API keys so structured logging never exposes credentials.
func (c Config) LogValue() slog.Value {
	return slog.GroupValue(
		slog.String("port", c.Port),
		slog.String("app_env", c.AppEnv),
		slog.String("gcp_project_id", c.GCPProjectID),
		slog.String("auth_mode", c.AuthMode),
		slog.String("storage_backend", c.StorageBackend),
		slog.String("data_file", c.DataFile),
		slog.String("firestore_emulator_host", c.FirestoreEmulatorHost),
		slog.String("firebase_auth_emulator_host", c.FirebaseAuthEmulatorHost),
		slog.String("google_books_api_key", redactSecret(c.GoogleBooksAPIKey)),
		slog.String("tmdb_api_key", redactSecret(c.TMDBAPIKey)),
		slog.Int("cors_origins_count", len(c.CORSAllowedOrigins)),
		slog.Int64("max_body_bytes", c.EffectiveLimits().MaxBodyBytes),
		slog.Int64("small_body_bytes", c.EffectiveLimits().SmallBodyBytes),
		slog.Int("rate_limit_read_per_minute", c.EffectiveLimits().ReadPerMinute),
		slog.Int("rate_limit_write_per_minute", c.EffectiveLimits().WritePerMinute),
		slog.Int("rate_limit_search_per_minute", c.EffectiveLimits().SearchPerMinute),
		slog.Int("trusted_proxy_hops", c.TrustedProxyHops),
	)
}

func redactSecret(val string) string {
	if strings.TrimSpace(val) == "" {
		return ""
	}
	return "[REDACTED]"
}

func (c Config) EffectiveLimits() Limits {
	limits := Limits{
		MaxBodyBytes:    c.MaxBodyBytes,
		SmallBodyBytes:  c.SmallBodyBytes,
		ReadPerMinute:   c.RateLimitReadPerMinute,
		WritePerMinute:  c.RateLimitWritePerMinute,
		SearchPerMinute: c.RateLimitSearchPerMinute,
	}
	if limits.MaxBodyBytes == 0 {
		limits.MaxBodyBytes = DefaultMaxBodyBytes
	}
	if limits.SmallBodyBytes == 0 {
		limits.SmallBodyBytes = DefaultSmallBodyBytes
	}
	if limits.ReadPerMinute == 0 {
		limits.ReadPerMinute = DefaultRateLimitReadPerMin
	}
	if limits.WritePerMinute == 0 {
		limits.WritePerMinute = DefaultRateLimitWritePerMin
	}
	if limits.SearchPerMinute == 0 {
		limits.SearchPerMinute = DefaultRateLimitSearchPerMin
	}
	return limits
}

func Load() Config {
	port := strings.TrimSpace(os.Getenv("PORT"))
	if port == "" {
		port = "8080"
	}

	appEnv := strings.ToLower(strings.TrimSpace(os.Getenv("APP_ENV")))
	if appEnv == "" {
		appEnv = "development"
	}
	isLocalEnv := appEnv == "development" || appEnv == "test"

	projectID := strings.TrimSpace(os.Getenv("GCP_PROJECT_ID"))
	if projectID == "" && isLocalEnv {
		projectID = "bookself-local"
	}

	authMode := strings.ToLower(strings.TrimSpace(os.Getenv("AUTH_MODE")))
	if authMode == "" && isLocalEnv {
		authMode = "dev"
	}

	storageBackend := strings.ToLower(strings.TrimSpace(os.Getenv("STORAGE_BACKEND")))
	if storageBackend == "" && isLocalEnv {
		storageBackend = "memory"
	}

	dataFile := strings.TrimSpace(os.Getenv("DATA_FILE"))
	if dataFile == "" && isLocalEnv {
		dataFile = "tmp/bookself-data.json"
	}

	firestoreEmulatorHost := strings.TrimSpace(os.Getenv("FIRESTORE_EMULATOR_HOST"))
	firebaseAuthEmulatorHost := strings.TrimSpace(os.Getenv("FIREBASE_AUTH_EMULATOR_HOST"))
	googleBooksAPIKey := strings.TrimSpace(os.Getenv("GOOGLE_BOOKS_API_KEY"))
	tmdbAPIKey := strings.TrimSpace(os.Getenv("TMDB_API_KEY"))

	rawOrigins := strings.TrimSpace(os.Getenv("CORS_ALLOWED_ORIGINS"))
	if rawOrigins == "" && isLocalEnv {
		rawOrigins = "http://localhost:3000"
	}

	var origins []string
	if rawOrigins != "" {
		parts := strings.Split(rawOrigins, ",")
		origins = make([]string, 0, len(parts))
		for _, p := range parts {
			trimmed := strings.TrimSpace(p)
			if trimmed != "" {
				origins = append(origins, trimmed)
			}
		}
	}

	var parseErrors []string
	maxBodyBytes := parseEnvInt64("MAX_BODY_BYTES", DefaultMaxBodyBytes, minBodyBytesLimit, maxBodyBytesLimit, &parseErrors)
	smallBodyBytes := parseEnvInt64("SMALL_BODY_BYTES", DefaultSmallBodyBytes, minBodyBytesLimit, maxBodyBytesLimit, &parseErrors)
	rateRead := parseEnvInt("RATE_LIMIT_READ_PER_MINUTE", DefaultRateLimitReadPerMin, 1, maxRateLimitPerMn, &parseErrors)
	rateWrite := parseEnvInt("RATE_LIMIT_WRITE_PER_MINUTE", DefaultRateLimitWritePerMin, 1, maxRateLimitPerMn, &parseErrors)
	rateSearch := parseEnvInt("RATE_LIMIT_SEARCH_PER_MINUTE", DefaultRateLimitSearchPerMin, 1, maxRateLimitPerMn, &parseErrors)
	defaultTrustedProxyHops := 0
	if appEnv == "production" || appEnv == "staging" {
		defaultTrustedProxyHops = 1
	}
	trustedProxyHops := parseEnvInt("TRUSTED_PROXY_HOPS", defaultTrustedProxyHops, 0, maxTrustedProxyHops, &parseErrors)

	return Config{
		Port:                     port,
		AppEnv:                   appEnv,
		GCPProjectID:             projectID,
		AuthMode:                 authMode,
		StorageBackend:           storageBackend,
		DataFile:                 dataFile,
		FirestoreEmulatorHost:    firestoreEmulatorHost,
		FirebaseAuthEmulatorHost: firebaseAuthEmulatorHost,
		GoogleBooksAPIKey:        googleBooksAPIKey,
		TMDBAPIKey:               tmdbAPIKey,
		CORSAllowedOrigins:       origins,
		MaxBodyBytes:             maxBodyBytes,
		SmallBodyBytes:           smallBodyBytes,
		RateLimitReadPerMinute:   rateRead,
		RateLimitWritePerMinute:  rateWrite,
		RateLimitSearchPerMinute: rateSearch,
		TrustedProxyHops:         trustedProxyHops,
		ParseErrors:              parseErrors,
	}
}

func parseEnvInt64(name string, fallback, minVal, maxVal int64, parseErrors *[]string) int64 {
	raw := strings.TrimSpace(os.Getenv(name))
	if raw == "" {
		return fallback
	}
	parsed, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || parsed < minVal || parsed > maxVal {
		*parseErrors = append(*parseErrors, fmt.Sprintf("%s must be an integer between %d and %d", name, minVal, maxVal))
		return fallback
	}
	return parsed
}

func parseEnvInt(name string, fallback, minVal, maxVal int, parseErrors *[]string) int {
	raw := strings.TrimSpace(os.Getenv(name))
	if raw == "" {
		return fallback
	}
	parsed, err := strconv.Atoi(raw)
	if err != nil || parsed < minVal || parsed > maxVal {
		*parseErrors = append(*parseErrors, fmt.Sprintf("%s must be an integer between %d and %d", name, minVal, maxVal))
		return fallback
	}
	return parsed
}

func (c Config) Validate() error {
	var errs []error

	for _, pe := range c.ParseErrors {
		errs = append(errs, errors.New(pe))
	}

	if err := validatePort(c.Port); err != nil {
		errs = append(errs, fmt.Errorf("PORT: %w", err))
	}

	switch c.AppEnv {
	case "development", "test", "staging", "production":
	default:
		errs = append(errs, fmt.Errorf("APP_ENV must be one of development, test, staging, production (got %q)", c.AppEnv))
	}

	switch c.AuthMode {
	case "dev", "hybrid", "firebase":
	default:
		errs = append(errs, fmt.Errorf("AUTH_MODE must be one of dev, hybrid, firebase (got %q)", c.AuthMode))
	}

	switch c.StorageBackend {
	case "memory", "file", "firestore":
	default:
		errs = append(errs, fmt.Errorf("STORAGE_BACKEND must be one of memory, file, firestore (got %q)", c.StorageBackend))
	}

	if c.IsProductionLike() {
		if c.AuthMode != "firebase" {
			errs = append(errs, fmt.Errorf("AUTH_MODE must be firebase when APP_ENV=%s (got %q)", c.AppEnv, c.AuthMode))
		}
		if c.StorageBackend != "firestore" {
			errs = append(errs, fmt.Errorf("STORAGE_BACKEND must be firestore when APP_ENV=%s (got %q)", c.AppEnv, c.StorageBackend))
		}
	}

	if c.StorageBackend == "file" && strings.TrimSpace(c.DataFile) == "" {
		errs = append(errs, errors.New("DATA_FILE is required when STORAGE_BACKEND=file"))
	}

	needsProjectID := c.StorageBackend == "firestore" || c.AuthMode == "firebase" || c.AuthMode == "hybrid" || c.IsProductionLike()
	if needsProjectID {
		projectID := strings.TrimSpace(c.GCPProjectID)
		switch {
		case projectID == "":
			errs = append(errs, errors.New("GCP_PROJECT_ID is required for the configured environment and backends"))
		case strings.ContainsAny(projectID, " \t\r\n"):
			errs = append(errs, errors.New("GCP_PROJECT_ID cannot contain whitespace"))
		case c.IsProductionLike() && (projectID == "bookself-local" || strings.HasPrefix(strings.ToLower(projectID), "demo-")):
			errs = append(errs, fmt.Errorf("GCP_PROJECT_ID %q is reserved for local development", projectID))
		}
	}

	if err := validateEmulatorHost("FIRESTORE_EMULATOR_HOST", c.FirestoreEmulatorHost, c.IsProductionLike()); err != nil {
		errs = append(errs, err)
	}
	if err := validateEmulatorHost("FIREBASE_AUTH_EMULATOR_HOST", c.FirebaseAuthEmulatorHost, c.IsProductionLike()); err != nil {
		errs = append(errs, err)
	}

	if len(c.CORSAllowedOrigins) == 0 {
		errs = append(errs, errors.New("CORS_ALLOWED_ORIGINS must specify at least one allowed origin"))
	} else {
		for _, origin := range c.CORSAllowedOrigins {
			if err := validateOrigin(origin, c.IsProductionLike()); err != nil {
				errs = append(errs, fmt.Errorf("CORS_ALLOWED_ORIGINS entry %q: %w", origin, err))
			}
		}
	}

	if c.MaxBodyBytes != 0 && (c.MaxBodyBytes < minBodyBytesLimit || c.MaxBodyBytes > maxBodyBytesLimit) {
		errs = append(errs, fmt.Errorf("MAX_BODY_BYTES must be between %d and %d", minBodyBytesLimit, maxBodyBytesLimit))
	}
	if c.SmallBodyBytes != 0 && (c.SmallBodyBytes < minBodyBytesLimit || c.SmallBodyBytes > maxBodyBytesLimit) {
		errs = append(errs, fmt.Errorf("SMALL_BODY_BYTES must be between %d and %d", minBodyBytesLimit, maxBodyBytesLimit))
	}
	if c.MaxBodyBytes != 0 && c.SmallBodyBytes != 0 && c.SmallBodyBytes > c.MaxBodyBytes {
		errs = append(errs, errors.New("SMALL_BODY_BYTES cannot exceed MAX_BODY_BYTES"))
	}

	if c.RateLimitReadPerMinute < 0 || c.RateLimitReadPerMinute > maxRateLimitPerMn {
		errs = append(errs, fmt.Errorf("RATE_LIMIT_READ_PER_MINUTE must be between 1 and %d", maxRateLimitPerMn))
	}
	if c.RateLimitWritePerMinute < 0 || c.RateLimitWritePerMinute > maxRateLimitPerMn {
		errs = append(errs, fmt.Errorf("RATE_LIMIT_WRITE_PER_MINUTE must be between 1 and %d", maxRateLimitPerMn))
	}
	if c.RateLimitSearchPerMinute < 0 || c.RateLimitSearchPerMinute > maxRateLimitPerMn {
		errs = append(errs, fmt.Errorf("RATE_LIMIT_SEARCH_PER_MINUTE must be between 1 and %d", maxRateLimitPerMn))
	}
	if c.TrustedProxyHops < 0 || c.TrustedProxyHops > maxTrustedProxyHops {
		errs = append(errs, fmt.Errorf("TRUSTED_PROXY_HOPS must be between 0 and %d", maxTrustedProxyHops))
	}

	return errors.Join(errs...)
}

func validatePort(raw string) error {
	port, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil || port < 1 || port > 65535 {
		return errors.New("must be an integer between 1 and 65535")
	}
	return nil
}

func validateEmulatorHost(name, value string, productionLike bool) error {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return nil
	}
	if productionLike {
		return fmt.Errorf("%s must not be set in staging or production", name)
	}
	if strings.Contains(trimmed, "://") {
		return fmt.Errorf("%s must be host:port without URL scheme", name)
	}
	host, portStr, err := net.SplitHostPort(trimmed)
	if err != nil || strings.TrimSpace(host) == "" {
		return fmt.Errorf("%s must be a valid host:port", name)
	}
	if err := validatePort(portStr); err != nil {
		return fmt.Errorf("%s port %w", name, err)
	}
	return nil
}

func validateOrigin(origin string, productionLike bool) error {
	trimmed := strings.TrimSpace(origin)
	if trimmed == "" {
		return errors.New("cannot be empty")
	}
	if trimmed == "*" {
		if productionLike {
			return errors.New("wildcard '*' is forbidden in staging or production")
		}
		return nil
	}

	u, err := url.Parse(trimmed)
	if err != nil {
		return errors.New("invalid URL")
	}
	if u.Host == "" {
		return errors.New("must include host")
	}
	if u.User != nil {
		return errors.New("must not include userinfo")
	}
	if u.Path != "" || u.RawQuery != "" || u.Fragment != "" {
		return errors.New("must not include path, query or fragment")
	}

	scheme := strings.ToLower(u.Scheme)
	if productionLike {
		if scheme != "https" {
			return errors.New("must use https in staging or production")
		}
		if isLocalHost(u.Hostname()) {
			return errors.New("local or loopback origin is forbidden in staging or production")
		}
	} else if scheme != "http" && scheme != "https" {
		return errors.New("must use http or https scheme")
	}

	return nil
}

func isLocalHost(hostname string) bool {
	lower := strings.ToLower(strings.TrimSpace(hostname))
	if lower == "" {
		return true
	}
	if lower == "localhost" || strings.HasSuffix(lower, ".localhost") || strings.HasSuffix(lower, ".local") {
		return true
	}
	if ip := net.ParseIP(lower); ip != nil {
		return ip.IsLoopback() || ip.IsUnspecified()
	}
	return false
}
