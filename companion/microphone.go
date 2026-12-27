package main

import (
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"time"

	"github.com/gorilla/websocket"
)

const (
	microphoneTimeout = 5 * time.Second
	microphoneRate    = 48000
	// Pipe writes up to this size are atomic, so a dropped frame cannot split a sample.
	microphoneFrameLimit = 4096
)

type microphoneOpener func() (io.WriteCloser, error)

func (c *companion) microphone(w http.ResponseWriter, r *http.Request) {
	session := c.upgrade(w, r, &c.recording)
	if session == nil {
		return
	}
	defer c.finish(session, &c.recording)
	peer, _, _ := net.SplitHostPort(r.RemoteAddr)
	device, err := c.openMicrophone()
	if err != nil {
		log.Printf("open microphone: %v", err)
		session.close(websocket.CloseInternalServerErr, "microphone unavailable")
		session.conn.Close()
		return
	}
	defer device.Close()
	connected := time.Now()
	log.Printf("microphone connected peer=%s", peer)
	endReason := session.runMicrophone(device)
	log.Printf("microphone disconnected peer=%s duration=%s reason=%q", peer, time.Since(connected).Round(time.Millisecond), endReason)
}

func (s *clientSession) runMicrophone(device io.Writer) (endReason string) {
	defer s.conn.Close()
	s.conn.SetReadLimit(microphoneFrameLimit)
	for {
		if err := s.conn.SetReadDeadline(time.Now().Add(microphoneTimeout)); err != nil {
			return fmt.Sprintf("set read deadline: %v", err)
		}
		kind, frame, err := s.conn.ReadMessage()
		if err != nil {
			return readEndReason(err)
		}
		if kind != websocket.BinaryMessage || len(frame) == 0 || len(frame)%2 != 0 {
			s.close(websocket.CloseUnsupportedData, "expected 16-bit PCM")
			return "peer sent invalid audio"
		}
		if _, err := device.Write(frame); err != nil {
			s.close(websocket.CloseInternalServerErr, "microphone unavailable")
			return fmt.Sprintf("write audio: %v", err)
		}
	}
}
