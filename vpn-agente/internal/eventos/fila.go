// Package eventos guarda o registro de uso até conseguir mandar ao Radar.
// Fica em disco: sem internet (ou desligando), nada se perde.
package eventos

import (
	"bufio"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"os"
	"sync"
	"time"

	"radarvpn/internal/radar"
)

const maximo = 5000

type Fila struct {
	arq   string
	mu    sync.Mutex
	itens []radar.Evento
}

func Abrir(arq string) *Fila {
	f := &Fila{arq: arq}
	if a, err := os.Open(arq); err == nil {
		s := bufio.NewScanner(a)
		for s.Scan() {
			var e radar.Evento
			if json.Unmarshal(s.Bytes(), &e) == nil && e.Tipo != "" {
				f.itens = append(f.itens, e)
			}
		}
		a.Close()
	}
	return f
}

func novoID() string {
	b := make([]byte, 12)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

// Registrar um evento (com a hora confiável).
func (f *Fila) Registrar(tipo string, em time.Time, detalhe map[string]any) {
	e := radar.Evento{ID: novoID(), Tipo: tipo, Em: em.UTC(), Detalhe: detalhe}
	f.mu.Lock()
	defer f.mu.Unlock()
	f.itens = append(f.itens, e)
	if len(f.itens) > maximo {
		f.itens = f.itens[len(f.itens)-maximo:]
		f.regravar()
		return
	}
	if a, err := os.OpenFile(f.arq, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600); err == nil {
		b, _ := json.Marshal(e)
		_, _ = a.Write(append(b, '\n'))
		_ = a.Sync()
		a.Close()
	}
}

func (f *Fila) Pendentes(n int) []radar.Evento {
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.itens) < n {
		n = len(f.itens)
	}
	return append([]radar.Evento{}, f.itens[:n]...)
}

// Confirmar: o Radar recebeu os `n` primeiros.
func (f *Fila) Confirmar(n int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if n > len(f.itens) {
		n = len(f.itens)
	}
	f.itens = f.itens[n:]
	f.regravar()
}

func (f *Fila) regravar() {
	tmp := f.arq + ".novo"
	a, err := os.OpenFile(tmp, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	for _, e := range f.itens {
		b, _ := json.Marshal(e)
		_, _ = a.Write(append(b, '\n'))
	}
	_ = a.Sync()
	a.Close()
	_ = os.Rename(tmp, f.arq)
}
