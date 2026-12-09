package horario

import (
	"testing"
	"time"

	"radarvpn/internal/comum"
)

func em(s string) time.Time {
	t, err := time.ParseInLocation("2006-01-02 15:04", s, comum.Brasilia)
	if err != nil {
		panic(err)
	}
	return t
}

func TestPermitido(t *testing.T) {
	r := Regra{Inicio: "06:00", Fim: "18:10"}
	casos := map[string]bool{
		"2026-12-09 05:59": false, "2026-12-09 06:00": true, "2026-12-09 12:00": true,
		"2026-12-09 18:09": true, "2026-12-09 18:10": false, "2026-12-09 23:00": false,
	}
	for s, esperado := range casos {
		if got := r.Permitido(em(s)); got != esperado {
			t.Errorf("%s: esperado %v, veio %v", s, esperado, got)
		}
	}
	ate := em("2026-12-09 19:30")
	r.LiberadoAte = &ate
	if !r.Permitido(em("2026-12-09 19:00")) || r.Permitido(em("2026-12-09 19:31")) {
		t.Error("liberação até 19:30 não respeitada")
	}
	if d := r.Desligamento(em("2026-12-09 17:00")); !d.Equal(ate) {
		t.Errorf("desligamento esperado 19:30, veio %v", d)
	}
	// Liberação que passa da meia-noite.
	madrugada := em("2026-12-10 01:00")
	r.LiberadoAte = &madrugada
	if !r.Permitido(em("2026-12-09 23:59")) || !r.Permitido(em("2026-12-10 00:30")) {
		t.Error("liberação de madrugada não respeitada")
	}
	// O fuso do Windows não importa: 21:10 UTC = 18:10 em Brasília.
	r.LiberadoAte = nil
	if r.Permitido(time.Date(2026, 12, 9, 21, 10, 0, 0, time.UTC)) {
		t.Error("deveria estar fora do horário às 18:10 de Brasília")
	}
}
