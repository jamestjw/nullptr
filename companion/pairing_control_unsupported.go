//go:build !linux && !darwin

package main

import (
	"errors"
	"net/netip"
)

var errPairingControlUnsupported = errors.New("local pairing control requires Linux or macOS")

func startPairingControl(*companion, netip.AddrPort) (func(), error) {
	return nil, errPairingControlUnsupported
}

func requestPairingPrompt(string, uint16) (pairingPrompt, error) {
	return pairingPrompt{}, errPairingControlUnsupported
}
