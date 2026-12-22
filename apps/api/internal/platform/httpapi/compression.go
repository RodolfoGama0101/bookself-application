package httpapi

import (
	"bufio"
	"bytes"
	"compress/gzip"
	"errors"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
)

const gzipMinBytes = 512

var gzipWriterPool = sync.Pool{
	New: func() any {
		gw, _ := gzip.NewWriterLevel(io.Discard, gzip.BestSpeed)
		return gw
	},
}

// addVary appends token to the Vary response header if it is not already present.
func addVary(h http.Header, token string) {
	trimmed := strings.TrimSpace(token)
	if trimmed == "" {
		return
	}
	for _, existing := range h.Values("Vary") {
		for _, part := range strings.Split(existing, ",") {
			if strings.EqualFold(strings.TrimSpace(part), trimmed) {
				return
			}
		}
	}
	h.Add("Vary", trimmed)
}

func acceptsGzip(header string) bool {
	if header == "" {
		return false
	}
	for _, part := range strings.Split(header, ",") {
		item := strings.TrimSpace(part)
		if item == "" {
			continue
		}
		segments := strings.Split(item, ";")
		encoding := strings.ToLower(strings.TrimSpace(segments[0]))
		if encoding != "gzip" {
			continue
		}
		q := 1.0
		for _, param := range segments[1:] {
			kv := strings.SplitN(strings.TrimSpace(param), "=", 2)
			if len(kv) == 2 && strings.EqualFold(strings.TrimSpace(kv[0]), "q") {
				parsed, err := strconv.ParseFloat(strings.TrimSpace(kv[1]), 64)
				if err != nil {
					q = 0
				} else {
					q = parsed
				}
			}
		}
		return q > 0
	}
	return false
}

func isCompressibleStatus(status int) bool {
	if status >= 100 && status < 200 {
		return false
	}
	return status != http.StatusNoContent && status != http.StatusNotModified
}

func isCompressibleContentType(contentType string) bool {
	ct := strings.ToLower(strings.TrimSpace(contentType))
	if ct == "" {
		return true
	}
	mediaType := strings.TrimSpace(strings.SplitN(ct, ";", 2)[0])
	switch {
	case mediaType == "application/json",
		strings.HasPrefix(mediaType, "text/"),
		mediaType == "application/javascript",
		mediaType == "text/javascript",
		mediaType == "image/svg+xml":
		return true
	default:
		return false
	}
}

type gzipResponseWriter struct {
	w           http.ResponseWriter
	buf         bytes.Buffer
	gz          *gzip.Writer
	status      int
	wroteHeader bool
	decided     bool
	compressing bool
}

func (g *gzipResponseWriter) Header() http.Header {
	return g.w.Header()
}

func (g *gzipResponseWriter) WriteHeader(code int) {
	if g.wroteHeader {
		return
	}
	g.status = code
	g.wroteHeader = true
	if !isCompressibleStatus(code) || g.w.Header().Get("Content-Encoding") != "" {
		g.decided = true
		g.compressing = false
		g.w.WriteHeader(code)
	}
}

func (g *gzipResponseWriter) startCompression() error {
	g.decided = true
	g.compressing = true
	g.w.Header().Del("Content-Length")
	g.w.Header().Set("Content-Encoding", "gzip")
	if !g.wroteHeader {
		g.status = http.StatusOK
		g.wroteHeader = true
	}
	g.w.WriteHeader(g.status)

	gw := gzipWriterPool.Get().(*gzip.Writer)
	gw.Reset(g.w)
	g.gz = gw
	if g.buf.Len() > 0 {
		_, err := g.gz.Write(g.buf.Bytes())
		g.buf.Reset()
		return err
	}
	return nil
}

func (g *gzipResponseWriter) passthrough() error {
	g.decided = true
	g.compressing = false
	if !g.wroteHeader {
		g.status = http.StatusOK
		g.wroteHeader = true
	}
	g.w.WriteHeader(g.status)
	if g.buf.Len() > 0 {
		_, err := g.w.Write(g.buf.Bytes())
		g.buf.Reset()
		return err
	}
	return nil
}

func (g *gzipResponseWriter) Write(p []byte) (int, error) {
	if !g.wroteHeader {
		g.status = http.StatusOK
		g.wroteHeader = true
	}
	if g.decided {
		if g.compressing {
			return g.gz.Write(p)
		}
		return g.w.Write(p)
	}

	if g.w.Header().Get("Content-Encoding") != "" ||
		!isCompressibleStatus(g.status) ||
		!isCompressibleContentType(g.w.Header().Get("Content-Type")) {
		if err := g.passthrough(); err != nil {
			return 0, err
		}
		return g.w.Write(p)
	}

	if g.buf.Len()+len(p) < gzipMinBytes {
		return g.buf.Write(p)
	}

	if err := g.startCompression(); err != nil {
		return 0, err
	}
	return g.gz.Write(p)
}

func (g *gzipResponseWriter) finish() {
	if !g.decided {
		if g.wroteHeader {
			_ = g.passthrough()
		}
		return
	}
	if g.compressing && g.gz != nil {
		_ = g.gz.Close()
		g.gz.Reset(io.Discard)
		gzipWriterPool.Put(g.gz)
		g.gz = nil
	}
}

func (g *gzipResponseWriter) Flush() {
	if !g.decided {
		if g.wroteHeader && isCompressibleStatus(g.status) && g.w.Header().Get("Content-Encoding") == "" && isCompressibleContentType(g.w.Header().Get("Content-Type")) && g.buf.Len() >= gzipMinBytes {
			_ = g.startCompression()
		} else {
			_ = g.passthrough()
		}
	}
	if g.compressing && g.gz != nil {
		_ = g.gz.Flush()
	}
	if flusher, ok := g.w.(http.Flusher); ok {
		flusher.Flush()
	}
}

func (g *gzipResponseWriter) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	if hj, ok := g.w.(http.Hijacker); ok {
		return hj.Hijack()
	}
	return nil, nil, errors.New("underlying ResponseWriter does not support hijacking")
}

func (g *gzipResponseWriter) Unwrap() http.ResponseWriter {
	return g.w
}

// Gzip compresses eligible HTTP responses of at least 512 bytes when the client accepts gzip.
func Gzip() func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			addVary(w.Header(), "Accept-Encoding")
			if r.Method == http.MethodHead || !acceptsGzip(r.Header.Get("Accept-Encoding")) {
				next.ServeHTTP(w, r)
				return
			}
			gw := &gzipResponseWriter{w: w, status: http.StatusOK}
			defer gw.finish()
			next.ServeHTTP(gw, r)
		})
	}
}
