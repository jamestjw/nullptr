package main

import (
	"bytes"
	"io"
	"log"
	"os"
	"os/exec"
	"strconv"
	"syscall"
)

const (
	setPipeSize        = 1031
	microphonePipeSize = 8192
	microphoneNode     = `{ media.class = Audio/Source node.name = nullptr-microphone ` +
		`node.description = "nullptr phone microphone" device.icon_name = audio-input-microphone }`
)

func findMicrophoneOpener() microphoneOpener {
	help, err := exec.Command("pw-cat", "--help").Output()
	if err != nil || !bytes.Contains(help, []byte("--raw")) {
		log.Print("phone microphone unavailable: it needs PipeWire's pw-cat with --raw support")
		return nil
	}
	return openPipeWireSource
}

type pipeWireSource struct {
	pipe    int
	process *exec.Cmd
}

func openPipeWireSource() (io.WriteCloser, error) {
	var pipe [2]int
	if err := syscall.Pipe2(pipe[:], syscall.O_CLOEXEC); err != nil {
		return nil, os.NewSyscallError("pipe2", err)
	}
	stdin := os.NewFile(uintptr(pipe[0]), "microphone")
	defer stdin.Close()
	// The pipe is the playback buffer. A small one keeps late audio from becoming lasting delay.
	_, _, errno := syscall.Syscall(syscall.SYS_FCNTL, uintptr(pipe[1]), setPipeSize, microphonePipeSize)
	if errno != 0 {
		syscall.Close(pipe[1])
		return nil, os.NewSyscallError("fcntl", errno)
	}
	if err := syscall.SetNonblock(pipe[1], true); err != nil {
		syscall.Close(pipe[1])
		return nil, os.NewSyscallError("fcntl", err)
	}
	process := exec.Command("pw-cat", "--playback", "--raw", "--format", "s16", "--rate", strconv.Itoa(microphoneRate),
		"--channels", "1", "--latency", "20ms", "--properties", microphoneNode, "-")
	process.Stdin = stdin
	process.Stderr = os.Stderr
	if err := process.Start(); err != nil {
		syscall.Close(pipe[1])
		return nil, err
	}
	return &pipeWireSource{pipe: pipe[1], process: process}, nil
}

func (s *pipeWireSource) Write(frame []byte) (int, error) {
	for {
		_, err := syscall.Write(s.pipe, frame)
		switch err {
		case nil, syscall.EAGAIN:
			return len(frame), nil
		case syscall.EINTR:
		default:
			return 0, os.NewSyscallError("write", err)
		}
	}
}

func (s *pipeWireSource) Close() error {
	syscall.Close(s.pipe)
	// pw-cat only reads its input while an app records, so it may never see the end of it.
	s.process.Process.Kill()
	s.process.Wait()
	return nil
}
