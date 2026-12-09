//go:build !windows

// Package sistema: o que depende do Windows. Fora dele (testes no Mac), só registra no log.
package sistema

import (
	"context"
	"log"
	"os"
	"time"
)

type Windows struct{ Inicio time.Time }

func Novo() *Windows { return &Windows{Inicio: time.Now()} }

func (w *Windows) Desligar(motivo string) error { log.Printf("[teste] DESLIGARIA a máquina: %s", motivo); return nil }
func (w *Windows) TempoLigado() time.Duration   { return time.Since(w.Inicio) }
func (w *Windows) NomeMaquina() string          { h, _ := os.Hostname(); return h }
func (w *Windows) VersaoWindows() string        { return "teste (não é Windows)" }
func (w *Windows) MostrarJanela(url string, larg, alt int) error {
	log.Printf("[teste] abriria a janela %s", url)
	return nil
}
func (w *Windows) Mensagem(titulo, texto string, s int)  { log.Printf("[teste] mensagem: %s — %s", titulo, texto) }
func (w *Windows) AplicarProtecoes(dnsLocal bool) []error { return nil }
func (w *Windows) VigiarProcessos(ctx context.Context, f func(p, c, d string)) { <-ctx.Done() }
func (w *Windows) Fuso() string                           { z, _ := time.Now().Zone(); return z }
