package filtro

import (
	"context"
	"encoding/binary"
	"errors"
	"io"
	"log"
	"net"
	"strings"
	"time"

	"golang.org/x/net/dns/dnsmessage"
)

// ServidorDNS: o DNS da máquina aponta para cá (127.0.0.1). Nome bloqueado
// responde 127.0.0.1 — onde a página de bloqueio atende; o resto vai para fora
// pelo DoH.
type ServidorDNS struct {
	Filtro   *Filtro
	Upstream *Upstream
	// Endereços de escuta (no Windows, 127.0.0.1:53 e [::1]:53).
	Enderecos []string
}

func (s *ServidorDNS) Rodar(ctx context.Context) error {
	var algum bool
	for _, end := range s.Enderecos {
		if pc, err := net.ListenPacket("udp", end); err == nil {
			algum = true
			go s.servirUDP(ctx, pc)
		} else {
			log.Printf("dns: udp %s: %v", end, err)
		}
		if ln, err := net.Listen("tcp", end); err == nil {
			go s.servirTCP(ctx, ln)
		} else {
			log.Printf("dns: tcp %s: %v", end, err)
		}
	}
	if !algum {
		return errors.New("não consegui abrir a porta do DNS")
	}
	return nil
}

func (s *ServidorDNS) servirUDP(ctx context.Context, pc net.PacketConn) {
	go func() { <-ctx.Done(); pc.Close() }()
	buf := make([]byte, 4096)
	for {
		n, de, err := pc.ReadFrom(buf)
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			continue
		}
		pergunta := append([]byte{}, buf[:n]...)
		go func() {
			if r := s.Responder(ctx, pergunta); r != nil {
				if len(r) > 1232 {
					r = truncar(pergunta)
				}
				_, _ = pc.WriteTo(r, de)
			}
		}()
	}
}

func (s *ServidorDNS) servirTCP(ctx context.Context, ln net.Listener) {
	go func() { <-ctx.Done(); ln.Close() }()
	for {
		c, err := ln.Accept()
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			continue
		}
		go func() {
			defer c.Close()
			_ = c.SetDeadline(time.Now().Add(10 * time.Second))
			var tam [2]byte
			if _, err := io.ReadFull(c, tam[:]); err != nil {
				return
			}
			pergunta := make([]byte, binary.BigEndian.Uint16(tam[:]))
			if _, err := io.ReadFull(c, pergunta); err != nil {
				return
			}
			r := s.Responder(ctx, pergunta)
			if r == nil {
				return
			}
			binary.BigEndian.PutUint16(tam[:], uint16(len(r)))
			_, _ = c.Write(append(tam[:], r...))
		}()
	}
}

// Responder a uma pergunta crua.
func (s *ServidorDNS) Responder(ctx context.Context, pergunta []byte) []byte {
	var p dnsmessage.Parser
	h, err := p.Start(pergunta)
	if err != nil {
		return nil
	}
	q, err := p.Question()
	if err != nil {
		return nil
	}
	nome := strings.ToLower(strings.TrimSuffix(q.Name.String(), "."))

	// Firefox pergunta isto para saber se pode ligar o DNS por HTTPS sozinho: "não pode".
	if nome == "use-application-dns.net" {
		return montar(h, q, dnsmessage.RCodeNameError, nil)
	}
	if d := s.Filtro.Decidir(nome); d.Bloqueado {
		if q.Type == dnsmessage.TypeA {
			return montar(h, q, dnsmessage.RCodeSuccess, []byte{127, 0, 0, 1})
		}
		// AAAA, HTTPS/SVCB e o resto: resposta vazia (o navegador usa o IPv4 acima).
		return montar(h, q, dnsmessage.RCodeSuccess, nil)
	}
	c, cancelar := context.WithTimeout(ctx, 7*time.Second)
	defer cancelar()
	r, err := s.Upstream.Perguntar(c, pergunta)
	if err != nil {
		return montar(h, q, dnsmessage.RCodeServerFailure, nil)
	}
	return r
}

func montar(h dnsmessage.Header, q dnsmessage.Question, rcode dnsmessage.RCode, ipv4 []byte) []byte {
	b := dnsmessage.NewBuilder(nil, dnsmessage.Header{
		ID: h.ID, Response: true, RecursionDesired: h.RecursionDesired, RecursionAvailable: true, RCode: rcode,
	})
	b.EnableCompression()
	_ = b.StartQuestions()
	_ = b.Question(q)
	if ipv4 != nil {
		_ = b.StartAnswers()
		var a [4]byte
		copy(a[:], ipv4)
		_ = b.AResource(dnsmessage.ResourceHeader{Name: q.Name, Type: dnsmessage.TypeA, Class: dnsmessage.ClassINET, TTL: 30}, dnsmessage.AResource{A: a})
	}
	r, _ := b.Finish()
	return r
}

// Resposta grande demais para UDP: avisa (TC) para o Windows perguntar por TCP.
func truncar(pergunta []byte) []byte {
	var p dnsmessage.Parser
	h, err := p.Start(pergunta)
	if err != nil {
		return nil
	}
	q, err := p.Question()
	if err != nil {
		return nil
	}
	b := dnsmessage.NewBuilder(nil, dnsmessage.Header{ID: h.ID, Response: true, Truncated: true, RecursionDesired: h.RecursionDesired, RecursionAvailable: true})
	_ = b.StartQuestions()
	_ = b.Question(q)
	r, _ := b.Finish()
	return r
}
