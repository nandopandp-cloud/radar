package filtro

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"math/rand/v2"
	"net"
	"net/http"
	"sync"
	"time"

	"golang.org/x/net/dns/dnsmessage"
)

// Os servidores de DNS lá fora, por HTTPS (DoH), pelo endereço IP: o agente
// não depende de DNS nenhum para achar o próprio DNS. E, como é HTTPS na
// porta 443, o bloqueio da porta 53 no firewall não atrapalha o agente.
var servidoresDoH = []string{
	"https://1.1.1.1/dns-query",
	"https://8.8.8.8/dns-query",
	"https://1.0.0.1/dns-query",
	"https://8.8.4.4/dns-query",
}

type Upstream struct {
	cli   *http.Client
	mu    sync.Mutex
	cache map[string]itemCache
}

type itemCache struct {
	resposta []byte
	expira   time.Time
}

func NovoUpstream() *Upstream {
	return &Upstream{
		cli: &http.Client{
			Timeout: 6 * time.Second,
			Transport: &http.Transport{
				ForceAttemptHTTP2:   true,
				MaxIdleConnsPerHost: 8,
				IdleConnTimeout:     90 * time.Second,
				Proxy:               nil, // proxy configurado pelo usuário não vale para o agente
			},
		},
		cache: map[string]itemCache{},
	}
}

// Perguntar repassa uma pergunta DNS crua e devolve a resposta crua (com o mesmo ID).
func (u *Upstream) Perguntar(ctx context.Context, pergunta []byte) ([]byte, error) {
	if len(pergunta) < 12 {
		return nil, errors.New("pergunta curta")
	}
	id := pergunta[:2]
	chave := string(pergunta[2:])
	u.mu.Lock()
	if c, ok := u.cache[chave]; ok && time.Now().Before(c.expira) {
		u.mu.Unlock()
		r := append([]byte{}, c.resposta...)
		copy(r, id)
		return r, nil
	}
	u.mu.Unlock()

	semID := append([]byte{0, 0}, pergunta[2:]...)
	var ultimo error
	// Começa por um servidor ao acaso e tenta os outros se falhar.
	inicio := rand.IntN(len(servidoresDoH))
	for i := range servidoresDoH {
		url := servidoresDoH[(inicio+i)%len(servidoresDoH)]
		req, _ := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(semID))
		req.Header.Set("content-type", "application/dns-message")
		req.Header.Set("accept", "application/dns-message")
		res, err := u.cli.Do(req)
		if err != nil {
			ultimo = err
			continue
		}
		corpo, err := io.ReadAll(io.LimitReader(res.Body, 65535))
		res.Body.Close()
		if err != nil || res.StatusCode != 200 || len(corpo) < 12 {
			ultimo = fmt.Errorf("%s: %d %v", url, res.StatusCode, err)
			continue
		}
		u.guardar(chave, corpo)
		r := append([]byte{}, corpo...)
		copy(r, id)
		return r, nil
	}
	return nil, ultimo
}

// guardar no cache pelo menor TTL da resposta (entre 30 s e 10 min).
func (u *Upstream) guardar(chave string, resposta []byte) {
	var p dnsmessage.Parser
	if _, err := p.Start(resposta); err != nil {
		return
	}
	_ = p.SkipAllQuestions()
	ttl := uint32(600)
	for {
		h, err := p.AnswerHeader()
		if err != nil {
			break
		}
		if h.TTL < ttl {
			ttl = h.TTL
		}
		_ = p.SkipAnswer()
	}
	if ttl < 30 {
		ttl = 30
	}
	u.mu.Lock()
	defer u.mu.Unlock()
	if len(u.cache) > 20000 {
		u.cache = map[string]itemCache{}
	}
	u.cache[chave] = itemCache{resposta: resposta, expira: time.Now().Add(time.Duration(ttl) * time.Second)}
}

// Endereços de um nome, pelo DoH (usado pelas conexões do próprio agente).
func (u *Upstream) Enderecos(ctx context.Context, host string) ([]net.IP, error) {
	if ip := net.ParseIP(host); ip != nil {
		return []net.IP{ip}, nil
	}
	nome, err := dnsmessage.NewName(dnsFQDN(host))
	if err != nil {
		return nil, err
	}
	var ips []net.IP
	for _, tipo := range []dnsmessage.Type{dnsmessage.TypeA, dnsmessage.TypeAAAA} {
		b := dnsmessage.NewBuilder(nil, dnsmessage.Header{ID: uint16(rand.IntN(65535)), RecursionDesired: true})
		_ = b.StartQuestions()
		_ = b.Question(dnsmessage.Question{Name: nome, Type: tipo, Class: dnsmessage.ClassINET})
		pergunta, _ := b.Finish()
		resposta, err := u.Perguntar(ctx, pergunta)
		if err != nil {
			continue
		}
		var p dnsmessage.Parser
		if _, err := p.Start(resposta); err != nil {
			continue
		}
		_ = p.SkipAllQuestions()
		for {
			h, err := p.AnswerHeader()
			if err != nil {
				break
			}
			switch h.Type {
			case dnsmessage.TypeA:
				r, _ := p.AResource()
				ips = append(ips, net.IP(r.A[:]))
			case dnsmessage.TypeAAAA:
				r, _ := p.AAAAResource()
				ips = append(ips, net.IP(r.AAAA[:]))
			default:
				_ = p.SkipAnswer()
			}
		}
		if len(ips) > 0 && tipo == dnsmessage.TypeA {
			break // IPv4 basta
		}
	}
	if len(ips) == 0 {
		return nil, fmt.Errorf("não achei o endereço de %s", host)
	}
	return ips, nil
}

// Discar: conexões do agente resolvem nomes pelo DoH, nunca pelo DNS da máquina.
func (u *Upstream) Discar(ctx context.Context, rede, endereco string) (net.Conn, error) {
	host, porta, err := net.SplitHostPort(endereco)
	if err != nil {
		return nil, err
	}
	ips, err := u.Enderecos(ctx, host)
	if err != nil {
		return nil, err
	}
	d := net.Dialer{Timeout: 8 * time.Second}
	var ultimo error
	for _, ip := range ips {
		c, err := d.DialContext(ctx, rede, net.JoinHostPort(ip.String(), porta))
		if err == nil {
			return c, nil
		}
		ultimo = err
	}
	return nil, ultimo
}

// ClienteHTTP para o agente falar com o Radar e baixar listas sem passar pelo filtro.
func (u *Upstream) ClienteHTTP(timeout time.Duration) *http.Client {
	return &http.Client{
		Timeout: timeout,
		Transport: &http.Transport{
			DialContext:         u.Discar,
			ForceAttemptHTTP2:   true,
			MaxIdleConnsPerHost: 4,
			IdleConnTimeout:     90 * time.Second,
			Proxy:               nil,
		},
	}
}

func dnsFQDN(n string) string {
	if len(n) > 0 && n[len(n)-1] == '.' {
		return n
	}
	return n + "."
}
