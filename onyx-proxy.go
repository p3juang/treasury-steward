// onyx-proxy is a tiny local reverse proxy that lets the Gno toolchain
// (gnokey/gno) reach the Onyx testnet RPC from this VM.
//
// Why it exists: the VM's egress intercepts direct outbound TLS
// (a direct TLS handshake gets non-TLS bytes back), so Go programs
// that dial the RPC directly fail with "first record does not look
// like a TLS handshake". curl and Go's default HTTP client work
// because they honour the HTTPS_PROXY env var; the Gno toolchain
// builds its own HTTP client that ignores the proxy env. This proxy
// listens on plain HTTP locally and forwards over HTTPS through the
// egress proxy (default transport = proxy env aware).
//
// Usage:
//   go run onyx-proxy.go            # listens on 127.0.0.1:26657
//   gnokey query bank/balances/<addr> --remote 127.0.0.1:26657
//   gnokey maketx addpkg ... --remote 127.0.0.1:26657 --chainid onyx-1
//
// The upstream is the public Onyx RPC; nothing here touches keys.
package main

import (
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
)

func main() {
	target, err := url.Parse("https://rpc.latest.testnets.gno.land:443")
	if err != nil {
		log.Fatal(err)
	}
	proxy := httputil.NewSingleHostReverseProxy(target)
	proxy.Transport = http.DefaultTransport // honours HTTPS_PROXY env
	origDirector := proxy.Director
	proxy.Director = func(r *http.Request) {
		origDirector(r)
		r.Host = target.Host // upstream may route on Host
	}
	addr := "127.0.0.1:26657"
	log.Printf("onyx-proxy: http://%s -> %s", addr, target)
	log.Fatal(http.ListenAndServe(addr, proxy))
}
