//go:build !windows

package main

import (
	"context"
	"log"

	"radarvpn/internal/comum"
	"radarvpn/internal/servico"
	"radarvpn/internal/sistema"
)

// Fora do Windows só existe o modo de testes, em portas altas.
func servir() { depurar() }

func depurar() {
	agente, err := servico.Novo(sistema.Novo(), comum.PastaDados())
	if err != nil {
		log.Fatal(err)
	}
	_ = agente.Rodar(context.Background(), []string{"127.0.0.1:5353"}, "127.0.0.1:8080", "127.0.0.1:8443")
}

func desinstalar() { log.Println("só no Windows") }
