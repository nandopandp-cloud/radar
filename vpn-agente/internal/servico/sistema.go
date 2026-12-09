package servico

import (
	"context"
	"time"
)

// Sistema: o que depende do Windows (no Mac, para testes, só registra no log).
type Sistema interface {
	// Desligar a máquina agora (forçando o fechamento dos programas).
	Desligar(motivo string) error
	// Há quanto tempo a máquina está ligada.
	TempoLigado() time.Duration
	NomeMaquina() string
	VersaoWindows() string
	// Abrir uma janela (Edge sem barra de endereço) na sessão de quem está usando a máquina.
	MostrarJanela(url string, largura, altura int) error
	// Caixa de mensagem simples na tela de quem está usando (se a janela não abrir).
	Mensagem(titulo, texto string, segundos int)
	// Proteções: DNS das placas de rede (só com o DNS local de pé), firewall,
	// navegadores, inicialização rápida.
	AplicarProtecoes(dnsLocal bool) []error
	// Programas de desvio (Tor, VPNs, navegador portátil): fecha e avisa.
	VigiarProcessos(ctx context.Context, aoDetectar func(programa, caminho, descricao string))
	// Fuso escolhido no Windows (só para registrar trocas; o agente não depende dele).
	Fuso() string
}
