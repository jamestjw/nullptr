package main

import (
	"crypto/subtle"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"maps"
	"math"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

const (
	inputTimeout     = 15 * time.Second
	pingInterval     = 5 * time.Second
	writeTimeout     = time.Second
	nativeOrigin     = "https://nullptr.invalid"
	keyboardHeader   = "X-Nullptr-Keyboard"
	mediaHeader      = "X-Nullptr-Media"
	microphoneHeader = "X-Nullptr-Microphone"
)

var tailnet = netip.MustParsePrefix("100.64.0.0/10")

type companion struct {
	driver         inputDriver
	openMicrophone microphoneOpener
	tokenFile      string
	idle           time.Duration
	magicDNS       string

	mu        sync.Mutex
	token     string
	pairing   *pairing
	active    *clientSession
	recording *clientSession
	stopping  bool
}

func (c *companion) handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /v1/pair", c.pair)
	mux.HandleFunc("GET /v1/input", c.input)
	mux.HandleFunc("GET /v1/status", c.status)
	if c.openMicrophone != nil {
		mux.HandleFunc("GET /v1/microphone", c.microphone)
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host, _, err := net.SplitHostPort(r.RemoteAddr)
		peer, parseErr := netip.ParseAddr(host)
		if err != nil || parseErr != nil || !tailnet.Contains(peer) {
			http.Error(w, "Tailscale IPv4 required", http.StatusForbidden)
			return
		}
		if _, present := r.Header["Origin"]; present &&
			(r.Method != http.MethodGet || r.URL.Path != "/v1/input" || !inputOriginAllowed(r)) {
			http.Error(w, "browser origin forbidden", http.StatusForbidden)
			return
		}
		mux.ServeHTTP(w, r)
	})
}

func inputOriginAllowed(r *http.Request) bool {
	origins, present := r.Header["Origin"]
	return !present || (len(origins) == 1 && origins[0] == nativeOrigin)
}

func (c *companion) currentPairingPrompt(address string) (pairingPrompt, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.stopping {
		return pairingPrompt{}, false
	}
	if c.pairing == nil || !time.Now().Before(c.pairing.expires) {
		c.pairing = newPairing()
	}
	return c.pairing.prompt(address, c.magicDNS), true
}

func (c *companion) pair(w http.ResponseWriter, r *http.Request) {
	var request struct {
		Code string `json:"code"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1024))
	if err != nil || json.Unmarshal(body, &request) != nil {
		http.Error(w, "invalid pairing request", http.StatusBadRequest)
		return
	}

	c.mu.Lock()
	defer c.mu.Unlock()
	if c.stopping {
		http.Error(w, "companion stopping", http.StatusServiceUnavailable)
		return
	}
	p := c.pairing
	now := time.Now()
	if p == nil || !now.Before(p.expires) {
		http.Error(w, "invalid or expired pairing code", http.StatusUnauthorized)
		return
	}
	if elapsed := now.Sub(p.windowStart); elapsed >= pairWindow {
		p.windowStart = now
		p.failed = 0
	}
	if p.failed >= pairAttempts {
		retry := math.Ceil(time.Until(p.windowStart.Add(pairWindow)).Seconds())
		w.Header().Set("Retry-After", fmt.Sprintf("%.0f", max(1, retry)))
		http.Error(w, "too many pairing attempts", http.StatusTooManyRequests)
		return
	}
	if subtle.ConstantTimeCompare([]byte(p.code), []byte(strings.ToLower(request.Code))) != 1 {
		p.failed++
		http.Error(w, "invalid or expired pairing code", http.StatusUnauthorized)
		return
	}
	if c.active != nil || c.recording != nil {
		http.Error(w, "client already connected", http.StatusConflict)
		return
	}

	token := randomHex(tokenBytes)
	if err := saveToken(c.tokenFile, token); err != nil {
		log.Printf("save token: %v", err)
		http.Error(w, "could not save credential", http.StatusInternalServerError)
		return
	}
	c.token = token
	c.pairing = nil
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	json.NewEncoder(w).Encode(struct {
		Token string `json:"token"`
	}{Token: token})
}

func (c *companion) input(w http.ResponseWriter, r *http.Request) {
	session := c.upgrade(w, r, &c.active)
	if session == nil {
		return
	}
	defer c.finish(session, &c.active)
	peer, _, _ := net.SplitHostPort(r.RemoteAddr)
	connected := time.Now()
	log.Printf("input websocket connected peer=%s", peer)
	endReason := session.run(c.driver, c.idle)
	log.Printf("input websocket disconnected peer=%s duration=%s reason=%q", peer, time.Since(connected).Round(time.Millisecond), endReason)
}

func (c *companion) capabilities() http.Header {
	microphone := "0"
	if c.openMicrophone != nil {
		microphone = "1"
	}
	return http.Header{keyboardHeader: {"1"}, mediaHeader: {"1"}, microphoneHeader: {microphone}}
}

func (c *companion) status(w http.ResponseWriter, r *http.Request) {
	c.mu.Lock()
	defer c.mu.Unlock()
	w.Header().Set("Cache-Control", "no-store")
	if c.inputAuthorized(w, r) {
		maps.Copy(w.Header(), c.capabilities())
		w.WriteHeader(http.StatusNoContent)
	}
}

func (c *companion) upgrade(w http.ResponseWriter, r *http.Request, slot **clientSession) *clientSession {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.stopping {
		http.Error(w, "companion stopping", http.StatusServiceUnavailable)
		return nil
	}
	if !c.inputAuthorized(w, r) {
		return nil
	}
	if *slot != nil {
		http.Error(w, "client already connected", http.StatusConflict)
		return nil
	}
	upgrader := websocket.Upgrader{HandshakeTimeout: writeTimeout, CheckOrigin: inputOriginAllowed}
	conn, err := upgrader.Upgrade(w, r, c.capabilities())
	if err != nil {
		return nil
	}
	*slot = &clientSession{conn: conn, done: make(chan struct{})}
	return *slot
}

func (c *companion) finish(session *clientSession, slot **clientSession) {
	c.mu.Lock()
	defer c.mu.Unlock()
	*slot = nil
	close(session.done)
}

func (c *companion) inputAuthorized(w http.ResponseWriter, r *http.Request) bool {
	auth := r.Header.Values("Authorization")
	if len(auth) == 1 && validBearer(auth[0], c.token) {
		return true
	}
	w.Header().Set("WWW-Authenticate", "Bearer")
	http.Error(w, "valid bearer token required", http.StatusUnauthorized)
	return false
}

func validBearer(header, token string) bool {
	scheme, credential, found := strings.Cut(header, " ")
	return token != "" && found && strings.EqualFold(scheme, "Bearer") &&
		subtle.ConstantTimeCompare([]byte(credential), []byte(token)) == 1
}

func (c *companion) stop() {
	c.mu.Lock()
	c.stopping = true
	sessions := []*clientSession{c.active, c.recording}
	c.mu.Unlock()
	for _, session := range sessions {
		if session == nil {
			continue
		}
		session.close(websocket.CloseGoingAway, "companion stopping")
		session.conn.Close()
		<-session.done
	}
}
