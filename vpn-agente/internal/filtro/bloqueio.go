package filtro

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"io"
	"log"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

// PaginaBloqueio: o que aparece no lugar de um site bloqueado.
type PaginaBloqueio struct {
	Filtro *Filtro
	CA     *CA
	// Monta o HTML da página (vem do pacote de páginas, com a identidade do Radar).
	HTML func(site string, d Decisao) []byte
	Logo []byte
	// Pedido de acesso: manda para o Radar (o André responde no módulo VPN).
	Pedir func(site, motivo string) error
	// Avisa o agente de cada página de bloqueio mostrada (para o registro).
	AoMostrar func(site string, d Decisao)

	mu      sync.Mutex
	pedidos map[string]time.Time
}

func (p *PaginaBloqueio) Rodar(ctx context.Context, http80, https443 string) error {
	mux := http.NewServeMux()
	mux.HandleFunc("/", p.atender)
	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second, ErrorLog: log.New(io.Discard, "", 0)}
	srvTLS := &http.Server{
		Handler: mux, ReadHeaderTimeout: 10 * time.Second, ErrorLog: log.New(io.Discard, "", 0),
		TLSConfig: &tls.Config{
			MinVersion: tls.VersionTLS12,
			GetCertificate: func(h *tls.ClientHelloInfo) (*tls.Certificate, error) {
				return p.CA.Para(Normalizar(h.ServerName))
			},
		},
	}
	l80, err := net.Listen("tcp", http80)
	if err != nil {
		return err
	}
	l443, err := net.Listen("tcp", https443)
	if err != nil {
		l80.Close()
		return err
	}
	go func() { _ = srv.Serve(l80) }()
	go func() { _ = srvTLS.ServeTLS(l443, "", "") }()
	go func() {
		<-ctx.Done()
		c, cancelar := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancelar()
		_ = srv.Shutdown(c)
		_ = srvTLS.Shutdown(c)
	}()
	return nil
}

func (p *PaginaBloqueio) atender(w http.ResponseWriter, r *http.Request) {
	site := Normalizar(r.Host)
	if h, _, err := net.SplitHostPort(site); err == nil {
		site = h
	}
	w.Header().Set("cache-control", "no-store")
	switch r.URL.Path {
	case "/__radarvpn/logo.png":
		w.Header().Set("content-type", "image/png")
		w.Header().Set("cache-control", "max-age=86400")
		_, _ = w.Write(p.Logo)
		return
	case "/__radarvpn/pedir":
		p.pedir(w, r, site)
		return
	}
	// Só telas recebem a página; imagens, scripts e chamadas de sites bloqueados recebem um "não" curto.
	if !strings.Contains(r.Header.Get("accept"), "text/html") {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	d := p.Filtro.Decidir(site)
	if p.AoMostrar != nil {
		p.AoMostrar(site, d)
	}
	w.Header().Set("content-type", "text/html; charset=utf-8")
	w.WriteHeader(http.StatusForbidden)
	_, _ = w.Write(p.HTML(site, d))
}

func (p *PaginaBloqueio) pedir(w http.ResponseWriter, r *http.Request, site string) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	var corpo struct {
		Motivo string `json:"motivo"`
	}
	_ = json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&corpo)
	// Um pedido por site a cada 10 min (evita clique repetido virar uma pilha para o André).
	p.mu.Lock()
	if p.pedidos == nil {
		p.pedidos = map[string]time.Time{}
	}
	quando, ja := p.pedidos[site]
	if !ja || time.Since(quando) > 10*time.Minute {
		p.pedidos[site] = time.Now()
	}
	p.mu.Unlock()
	w.Header().Set("content-type", "application/json")
	if ja && time.Since(quando) <= 10*time.Minute {
		_, _ = w.Write([]byte(`{"ok":true,"repetido":true}`))
		return
	}
	if err := p.Pedir(site, strings.TrimSpace(corpo.Motivo)); err != nil {
		p.mu.Lock()
		delete(p.pedidos, site)
		p.mu.Unlock()
		w.WriteHeader(http.StatusBadGateway)
		_ = json.NewEncoder(w).Encode(map[string]string{"erro": "Não consegui enviar agora. Confira a internet e tente de novo."})
		return
	}
	_, _ = w.Write([]byte(`{"ok":true}`))
}
