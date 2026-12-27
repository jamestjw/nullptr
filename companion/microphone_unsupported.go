//go:build !linux

package main

func findMicrophoneOpener() microphoneOpener { return nil }
