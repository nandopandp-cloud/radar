// Package horario decide se a máquina pode estar ligada agora.
package horario

import (
	"fmt"
	"time"

	"radarvpn/internal/comum"
)

// Regra do horário: das `Inicio` às `Fim` (Brasília), todos os dias; fora
// disso, só com liberação do André até `LiberadoAte`.
type Regra struct {
	Inicio, Fim string
	LiberadoAte *time.Time
}

func hm(s string) (int, error) {
	var h, m int
	if _, err := fmt.Sscanf(s, "%d:%d", &h, &m); err != nil || h < 0 || h > 23 || m < 0 || m > 59 {
		return 0, fmt.Errorf("horário inválido: %q", s)
	}
	return h*60 + m, nil
}

// Hoje no horário hh:mm (Brasília) do dia de `agora`.
func Hoje(agora time.Time, hhmm string) time.Time {
	min, err := hm(hhmm)
	if err != nil {
		min = 18*60 + 10
	}
	a := agora.In(comum.Brasilia)
	return time.Date(a.Year(), a.Month(), a.Day(), min/60, min%60, 0, 0, comum.Brasilia)
}

// Permitido: está dentro do horário, ou liberado.
func (r Regra) Permitido(agora time.Time) bool {
	if r.LiberadoAte != nil && agora.Before(*r.LiberadoAte) {
		return true
	}
	return !agora.Before(Hoje(agora, r.Inicio)) && agora.Before(Hoje(agora, r.Fim))
}

// Desligamento: quando a máquina desliga hoje (o fim do expediente, ou o fim
// da liberação, o que for mais tarde). Zero se já está fora do horário.
func (r Regra) Desligamento(agora time.Time) time.Time {
	if !r.Permitido(agora) {
		return time.Time{}
	}
	fim := Hoje(agora, r.Fim)
	if r.LiberadoAte != nil && r.LiberadoAte.After(fim) {
		fim = *r.LiberadoAte
	}
	// Liberação que acaba antes do fim do expediente não encurta o dia.
	if agora.After(fim) {
		return time.Time{}
	}
	return fim
}
