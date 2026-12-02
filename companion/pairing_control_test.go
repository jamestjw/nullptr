//go:build linux || darwin

package main

import (
	"net/http"
	"net/netip"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestLivePairingPromptPreservesInputUntilReplacement(t *testing.T) {
	server, c, driver := startTestServer(t, nil, inputTimeout, "100.65.0.1:6123")
	c.magicDNS = "computer.tailnet.ts.net"
	address := netip.MustParseAddrPort("100.64.1.2:47823")
	closeControl, err := startPairingControl(c, address)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		closeControl()
		os.RemoveAll(filepath.Dir(pairingControlPath(c.tokenFile, address.Port())))
	})

	conn := dialInput(t, server, bearer(testToken), http.StatusSwitchingProtocols)
	c.mu.Lock()
	done := c.active.done
	c.mu.Unlock()

	prompt, err := requestPairingPrompt(c.tokenFile, address.Port())
	if err != nil {
		t.Fatal(err)
	}
	if prompt.Address != address.String() || prompt.MagicDNS != c.magicDNS ||
		prompt.Code == "" || !time.Now().Before(prompt.Expires) {
		t.Fatal("expected a live pairing code for the companion's address")
	}
	again, err := requestPairingPrompt(c.tokenFile, address.Port())
	if err != nil || again.Address != prompt.Address || again.MagicDNS != prompt.MagicDNS ||
		again.Code != prompt.Code || !again.Expires.Equal(prompt.Expires) {
		t.Fatalf("expected the same unexpired pairing prompt: %v", err)
	}

	postPair(t, server, prompt.Code, http.StatusConflict)
	sendRecord(t, conn, `{"type":"move","dx":2,"dy":-1}`)
	driver.expect(t, "move 2 -1")
	if _, err := os.Stat(c.tokenFile); !os.IsNotExist(err) {
		t.Fatalf("displaying the QR changed the credential file: %v", err)
	}

	conn.Close()
	select {
	case <-done:
	case <-time.After(3 * time.Second):
		t.Fatal("input session did not disconnect")
	}

	token := postPair(t, server, prompt.Code, http.StatusOK)
	postPair(t, server, prompt.Code, http.StatusUnauthorized)
	dialInput(t, server, bearer(testToken), http.StatusUnauthorized)
	dialInput(t, server, bearer(token), http.StatusSwitchingProtocols)
}
