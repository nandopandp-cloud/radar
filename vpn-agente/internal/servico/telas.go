package servico

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"strings"
	"time"

	"radarvpn/internal/comum"
	"radarvpn/internal/paginas"
)

// As telas de aviso (desligamento, fora do horário, liberação), em
// http://127.0.0.1:47780 — só a própria máquina alcança.
func (a *Agente) servirTelas(ctx context.Context) {
	mux := http.NewServeMux()
	mux.HandleFunc("/aviso", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("content-type", "text/html; charset=utf-8")
		w.Header().Set("cache-control", "no-store")
		_, _ = w.Write(paginas.Aviso())
	})
	mux.HandleFunc("/logo.png", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("content-type", "image/png")
		_, _ = w.Write(paginas.Logo)
	})
	mux.HandleFunc("/estado", a.telaEstado)
	mux.HandleFunc("/pedir-tempo", a.telaPedirTempo)

	srv := &http.Server{
		Handler:           soLocal(mux),
		ReadHeaderTimeout: 5 * time.Second,
		ErrorLog:          log.New(io.Discard, "", 0),
	}
	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", comum.PortaUI))
	if err != nil {
		log.Printf("telas: %v", err)
		return
	}
	go func() { <-ctx.Done(); _ = srv.Close() }()
	_ = srv.Serve(ln)
}

// Só pelo endereço local (um site não consegue mandar pedidos para cá se fingindo de outro nome).
func soLocal(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != fmt.Sprintf("127.0.0.1:%d", comum.PortaUI) {
			http.Error(w, "proibido", http.StatusForbidden)
			return
		}
		if r.Method == http.MethodPost && !strings.HasPrefix(r.Header.Get("content-type"), "application/json") {
			http.Error(w, "proibido", http.StatusForbidden)
			return
		}
		h.ServeHTTP(w, r)
	})
}

func (a *Agente) telaEstado(w http.ResponseWriter, r *http.Request) {
	agora := a.agora()
	regra, _ := a.regra()
	a.mu.Lock()
	a.ultimaJanela = time.Now() // a janela pergunta a cada 5 s: está aberta
	tipo := a.tipoAviso
	foraAte := a.foraAte
	var pedido *pedidoLocal
	if a.pedidoTempo != nil {
		p := *a.pedidoTempo
		pedido = &p
	}
	usuario := ""
	if a.pol != nil {
		usuario = a.pol.Maquina.UsuarioNome
	}
	a.mu.Unlock()

	var desligaEm time.Time
	if !foraAte.IsZero() {
		desligaEm = agora.Add(time.Until(foraAte))
	} else {
		desligaEm = regra.Desligamento(agora)
		if tipo == "" {
			tipo = "fim"
		}
	}
	if !regra.Permitido(agora) && foraAte.IsZero() {
		tipo = "fora"
	}
	estado := map[string]any{
		"agora": agora.Format(time.RFC3339Nano), "tipo": tipo, "inicio": regra.Inicio, "fim": regra.Fim,
		"usuarioNome": usuario, "opcoes": []int{15, 30, 60, 120}, "pedidoTempo": pedido,
	}
	if !desligaEm.IsZero() {
		estado["desligaEm"] = desligaEm.Format(time.RFC3339Nano)
		estado["desligaEmHora"] = desligaEm.In(comum.Brasilia).Format("15:04")
	}
	w.Header().Set("content-type", "application/json")
	w.Header().Set("cache-control", "no-store")
	_ = json.NewEncoder(w).Encode(estado)
}

func (a *Agente) telaPedirTempo(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	var corpo struct {
		Minutos int    `json:"minutos"`
		Motivo  string `json:"motivo"`
	}
	_ = json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&corpo)
	w.Header().Set("content-type", "application/json")
	a.mu.Lock()
	if a.pedidoTempo != nil && a.pedidoTempo.Status == "pendente" && time.Since(a.pedidoTempo.Em) < 30*time.Minute {
		a.mu.Unlock()
		_, _ = w.Write([]byte(`{"ok":true,"repetido":true}`))
		return
	}
	a.mu.Unlock()
	if err := a.cli.Pedir("tempo", "", corpo.Minutos, strings.TrimSpace(corpo.Motivo)); err != nil {
		w.WriteHeader(http.StatusBadGateway)
		_ = json.NewEncoder(w).Encode(map[string]string{"erro": "Não consegui enviar o pedido: " + err.Error()})
		return
	}
	a.mu.Lock()
	a.pedidoTempo = &pedidoLocal{Minutos: corpo.Minutos, Status: "pendente", Em: time.Now()}
	a.mu.Unlock()
	a.pedirSincronia()
	_, _ = w.Write([]byte(`{"ok":true}`))
}
