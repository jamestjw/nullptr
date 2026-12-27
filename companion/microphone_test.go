package main

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

type testMicrophone struct {
	frames chan string
	closed chan struct{}
	err    error
}

func (m *testMicrophone) Write(frame []byte) (int, error) {
	if m.err != nil {
		return 0, m.err
	}
	m.frames <- string(frame)
	return len(frame), nil
}

func (m *testMicrophone) Close() error {
	close(m.closed)
	return nil
}

func startMicrophoneServer(t *testing.T, pending *pairing, device *testMicrophone, openErr error) (*httptest.Server, *companion) {
	t.Helper()
	c := &companion{
		driver:         make(testDriver, 16),
		openMicrophone: func() (io.WriteCloser, error) { return device, openErr },
		idle:           inputTimeout,
		token:          testToken,
		pairing:        pending,
	}
	handler := c.handler()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.RemoteAddr = "100.65.0.1:6123"
		handler.ServeHTTP(w, r)
	}))
	t.Cleanup(server.Close)
	t.Cleanup(c.stop)
	return server, c
}

func newTestMicrophone() *testMicrophone {
	return &testMicrophone{frames: make(chan string, 16), closed: make(chan struct{})}
}

func (m *testMicrophone) expectClosed(t *testing.T) {
	t.Helper()
	select {
	case <-m.closed:
	case <-time.After(3 * time.Second):
		t.Fatal("microphone was not closed")
	}
}

func dialMicrophone(t *testing.T, server *httptest.Server, token string, want int) *websocket.Conn {
	t.Helper()
	conn, response, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(server.URL, "http")+"/v1/microphone", bearer(token))
	if response == nil || response.StatusCode != want {
		t.Fatalf("upgrade status: got %v (%v), want %d", response, err, want)
	}
	if conn == nil {
		return nil
	}
	if err := conn.SetReadDeadline(time.Now().Add(3 * time.Second)); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	return conn
}

func expectClose(t *testing.T, conn *websocket.Conn, code int) {
	t.Helper()
	if _, _, err := conn.ReadMessage(); !websocket.IsCloseError(err, code) {
		t.Fatalf("close = %v, want code %d", err, code)
	}
}

func TestMicrophoneStreamsBesideInput(t *testing.T) {
	pending := newPairing()
	device := newTestMicrophone()
	server, _ := startMicrophoneServer(t, pending, device, nil)
	dialMicrophone(t, server, "incorrect", http.StatusUnauthorized)
	conn := dialMicrophone(t, server, testToken, http.StatusSwitchingProtocols)
	dialMicrophone(t, server, testToken, http.StatusConflict)
	postPair(t, server, pending.code, http.StatusConflict)
	input := dialInput(t, server, bearer(testToken), http.StatusSwitchingProtocols)
	input.Close()
	if err := conn.WriteMessage(websocket.BinaryMessage, []byte("pcm!")); err != nil {
		t.Fatal(err)
	}
	select {
	case frame := <-device.frames:
		if frame != "pcm!" {
			t.Fatalf("frame = %q", frame)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("no audio")
	}
	conn.Close()
	device.expectClosed(t)
}

func TestMicrophoneRejectsInvalidAudio(t *testing.T) {
	for name, message := range map[string]struct {
		kind int
		data string
		code int
	}{
		"text":        {websocket.TextMessage, "pcm!", websocket.CloseUnsupportedData},
		"half sample": {websocket.BinaryMessage, "pcm", websocket.CloseUnsupportedData},
		"empty":       {websocket.BinaryMessage, "", websocket.CloseUnsupportedData},
		"oversized":   {websocket.BinaryMessage, strings.Repeat("a", microphoneFrameLimit+2), websocket.CloseMessageTooBig},
	} {
		t.Run(name, func(t *testing.T) {
			device := newTestMicrophone()
			server, _ := startMicrophoneServer(t, nil, device, nil)
			conn := dialMicrophone(t, server, testToken, http.StatusSwitchingProtocols)
			if err := conn.WriteMessage(message.kind, []byte(message.data)); err != nil {
				t.Fatal(err)
			}
			expectClose(t, conn, message.code)
			device.expectClosed(t)
		})
	}
}

func TestMicrophoneReportsDeviceFailure(t *testing.T) {
	server, _ := startMicrophoneServer(t, nil, nil, errors.New("no audio server"))
	expectClose(t, dialMicrophone(t, server, testToken, http.StatusSwitchingProtocols), websocket.CloseInternalServerErr)

	device := newTestMicrophone()
	device.err = errors.New("audio server stopped")
	server, _ = startMicrophoneServer(t, nil, device, nil)
	conn := dialMicrophone(t, server, testToken, http.StatusSwitchingProtocols)
	if err := conn.WriteMessage(websocket.BinaryMessage, []byte("pcm!")); err != nil {
		t.Fatal(err)
	}
	expectClose(t, conn, websocket.CloseInternalServerErr)
	device.expectClosed(t)
}

func TestMicrophoneStopsWithCompanion(t *testing.T) {
	device := newTestMicrophone()
	server, c := startMicrophoneServer(t, nil, device, nil)
	conn := dialMicrophone(t, server, testToken, http.StatusSwitchingProtocols)
	c.stop()
	expectClose(t, conn, websocket.CloseGoingAway)
	device.expectClosed(t)
}

func TestMicrophoneSupportIsAdvertised(t *testing.T) {
	supported, _ := startMicrophoneServer(t, nil, newTestMicrophone(), nil)
	unsupported, _, _ := startTestServer(t, nil, inputTimeout, "100.65.0.1:6123")
	for want, server := range map[string]*httptest.Server{"1": supported, "0": unsupported} {
		req, err := http.NewRequest(http.MethodGet, server.URL+"/v1/status", nil)
		if err != nil {
			t.Fatal(err)
		}
		req.Header = bearer(testToken)
		res, err := server.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if got := res.Header.Get(microphoneHeader); got != want {
			t.Fatalf("microphone support = %q, want %q", got, want)
		}
	}
	dialMicrophone(t, unsupported, testToken, http.StatusNotFound)
}
