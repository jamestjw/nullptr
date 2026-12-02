package main

import "testing"

func TestParseMagicDNS(t *testing.T) {
	for _, check := range []struct {
		status string
		want   string
	}{
		{`{"Self":{"DNSName":"Computer.Tailnet.ts.net."},"CurrentTailnet":{"MagicDNSEnabled":true}}`, "computer.tailnet.ts.net"},
		{`{"Self":{"DNSName":"computer.tailnet.ts.net."},"CurrentTailnet":{"MagicDNSEnabled":false}}`, ""},
		{`{"Self":{"DNSName":"computer.tailnet.ts.net."}}`, ""},
		{`{"Self":{"DNSName":"computer.example.net."},"CurrentTailnet":{"MagicDNSEnabled":true}}`, ""},
		{`{"Self":{"DNSName":"bad/name.tailnet.ts.net."},"CurrentTailnet":{"MagicDNSEnabled":true}}`, ""},
		{`{`, ""},
	} {
		if got := parseMagicDNS([]byte(check.status)); got != check.want {
			t.Errorf("parseMagicDNS(%s) = %q, want %q", check.status, got, check.want)
		}
	}
}
