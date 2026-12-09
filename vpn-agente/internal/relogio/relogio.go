// Package relogio dá a hora em que o agente confia: a do Radar.
//
// Usuário comum não muda o relógio do Windows, mas o agente não depende
// disso: a cada consulta ao Radar ele guarda a diferença entre a hora do
// servidor e a da máquina e corrige por ela. Se o relógio da máquina pular
// (alguém mexeu, ou a bateria da placa-mãe acabou), percebe comparando com o
// cronômetro interno, que não volta nem avança com o relógio.
package relogio

import (
	"sync"
	"time"
)

type Relogio struct {
	mu          sync.Mutex
	diferenca   time.Duration // hora do Radar − hora da máquina
	sincronizou bool
	ultimaParede time.Time    // última leitura do relógio da máquina (sem monotônico)
	ultimaMono   time.Time    // a mesma leitura, com o cronômetro
}

func Novo(diferencaSalva time.Duration) *Relogio {
	agora := time.Now()
	return &Relogio{diferenca: diferencaSalva, ultimaParede: agora.Round(0), ultimaMono: agora}
}

// Agora é a hora confiável.
func (r *Relogio) Agora() time.Time {
	r.mu.Lock()
	defer r.mu.Unlock()
	return time.Now().Round(0).Add(r.diferenca)
}

// Sincronizar ajusta pela hora do Radar. Devolve a diferença atual.
func (r *Relogio) Sincronizar(servidor time.Time) time.Duration {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.diferenca = servidor.Sub(time.Now().Round(0))
	r.sincronizou = true
	return r.diferenca
}

func (r *Relogio) Sincronizado() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.sincronizou
}

func (r *Relogio) Diferenca() time.Duration {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.diferenca
}

// Pulo confere se o relógio da máquina andou diferente do cronômetro desde a
// última conferência (chamar a cada poucos segundos). Devolve o tamanho do
// pulo quando passa de `limite`; zero caso contrário. Depois de suspensão o
// cronômetro do Windows para, então quem chama ignora a conferência logo
// após voltar da suspensão.
func (r *Relogio) Pulo(limite time.Duration) time.Duration {
	r.mu.Lock()
	defer r.mu.Unlock()
	agora := time.Now()
	parede := agora.Round(0).Sub(r.ultimaParede)
	mono := agora.Sub(r.ultimaMono)
	r.ultimaParede, r.ultimaMono = agora.Round(0), agora
	pulo := parede - mono
	if pulo > limite || pulo < -limite {
		// O relógio mudou: a diferença guardada não vale mais até a próxima sincronização.
		r.diferenca -= pulo
		return pulo
	}
	return 0
}

// Reiniciar a referência do cronômetro (ao voltar de suspensão).
func (r *Relogio) Reiniciar() {
	r.mu.Lock()
	defer r.mu.Unlock()
	agora := time.Now()
	r.ultimaParede, r.ultimaMono = agora.Round(0), agora
}
