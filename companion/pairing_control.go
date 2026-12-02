//go:build linux || darwin

package main

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/netip"
	"os"
	"path/filepath"
	"syscall"
	"time"
)

const pairingControlTimeout = 3 * time.Second

func pairingControlPath(tokenFile string, port uint16) string {
	// Use a short path that does not depend on the service and shell sharing TMPDIR.
	key := sha256.Sum256([]byte(tokenFile))
	dir := fmt.Sprintf("/tmp/nullptr-%d-%x", os.Geteuid(), key[:8])
	return filepath.Join(dir, fmt.Sprintf("pair-%d.sock", port))
}

func startPairingControl(c *companion, address netip.AddrPort) (func(), error) {
	socket := pairingControlPath(c.tokenFile, address.Port())
	dir := filepath.Dir(socket)
	if err := os.Mkdir(dir, 0700); err != nil && !errors.Is(err, os.ErrExist) {
		return nil, err
	}
	if err := checkPairingControlDir(dir); err != nil {
		return nil, err
	}

	lock, err := os.OpenFile(socket+".lock", os.O_CREATE|os.O_RDWR|syscall.O_NOFOLLOW, 0600)
	if err != nil {
		return nil, err
	}
	listener, err := listenPairingControl(socket, lock)
	if err != nil {
		lock.Close()
		return nil, err
	}
	go servePairingControl(listener, c, address.String())
	return func() {
		listener.Close()
		lock.Close()
	}, nil
}

func checkPairingControlDir(dir string) error {
	info, err := os.Lstat(dir)
	if err != nil {
		return err
	}
	if !info.IsDir() || info.Mode().Perm() != 0700 || info.Sys().(*syscall.Stat_t).Uid != uint32(os.Geteuid()) {
		return fmt.Errorf("invalid pairing control directory %s; expected a user-owned 0700 directory", dir)
	}
	return nil
}

func listenPairingControl(socket string, lock *os.File) (*net.UnixListener, error) {
	if err := syscall.Flock(int(lock.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		return nil, fmt.Errorf("lock pairing socket %s: %w", socket, err)
	}
	if err := os.Remove(socket); err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	return net.ListenUnix("unix", &net.UnixAddr{Name: socket, Net: "unix"})
}

func servePairingControl(listener *net.UnixListener, c *companion, address string) {
	for {
		conn, err := listener.AcceptUnix()
		if err != nil {
			if !errors.Is(err, net.ErrClosed) {
				log.Printf("accept pairing control: %v", err)
			}
			return
		}
		conn.SetWriteDeadline(time.Now().Add(pairingControlTimeout))
		if prompt, ok := c.currentPairingPrompt(address); ok {
			json.NewEncoder(conn).Encode(prompt)
		}
		conn.Close()
	}
}

func requestPairingPrompt(tokenFile string, port uint16) (pairingPrompt, error) {
	var prompt pairingPrompt
	socket := pairingControlPath(tokenFile, port)
	if err := checkPairingControlDir(filepath.Dir(socket)); err != nil {
		return prompt, fmt.Errorf("cannot reach the running companion for port %d: %w", port, err)
	}
	conn, err := net.DialTimeout("unix", socket, pairingControlTimeout)
	if err != nil {
		return prompt, fmt.Errorf("cannot reach the running companion for port %d: %w", port, err)
	}
	defer conn.Close()
	if err := conn.SetReadDeadline(time.Now().Add(pairingControlTimeout)); err != nil {
		return prompt, err
	}
	if err := json.NewDecoder(io.LimitReader(conn, 1024)).Decode(&prompt); err != nil {
		return prompt, fmt.Errorf("read pairing details from the companion: %w", err)
	}
	return prompt, nil
}
