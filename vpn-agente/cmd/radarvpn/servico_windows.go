//go:build windows

package main

import (
	"context"
	"log"
	"os"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/svc"

	"radarvpn/internal/comum"
	"radarvpn/internal/instalacao"
	"radarvpn/internal/servico"
	"radarvpn/internal/sistema"
)

var portasDNS = []string{"127.0.0.1:53", "[::1]:53"}

type manipulador struct{}

func (manipulador) Execute(args []string, pedidos <-chan svc.ChangeRequest, status chan<- svc.Status) (bool, uint32) {
	status <- svc.Status{State: svc.StartPending}
	sis := sistema.Novo()
	agente, err := servico.Novo(sis, comum.PastaDados())
	if err != nil {
		log.Printf("não deu para começar: %v", err)
		return true, 1
	}
	ctx, cancelar := context.WithCancel(context.Background())
	feito := make(chan struct{})
	go func() {
		defer close(feito)
		if err := agente.Rodar(ctx, portasDNS, "127.0.0.1:80", "127.0.0.1:443"); err != nil {
			log.Printf("agente: %v", err)
		}
	}()
	aceita := svc.AcceptStop | svc.AcceptShutdown | svc.AcceptPreShutdown | svc.AcceptSessionChange | svc.AcceptPowerEvent
	status <- svc.Status{State: svc.Running, Accepts: aceita}
	log.Printf("Radar VPN %s rodando", comum.Versao)

	for p := range pedidos {
		switch p.Cmd {
		case svc.Interrogate:
			status <- p.CurrentStatus
		case svc.Stop:
			// Só administrador consegue parar o serviço; fica registrado para o André.
			agente.Parado()
			status <- svc.Status{State: svc.StopPending}
			cancelar()
			esperar(feito)
			return false, 0
		case svc.Shutdown, svc.PreShutdown:
			agente.Desligando()
			status <- svc.Status{State: svc.StopPending}
			cancelar()
			esperar(feito)
			return false, 0
		case svc.SessionChange:
			sessao := uint32(0)
			if p.EventData != 0 {
				sessao = (*windows.WTSSESSION_NOTIFICATION)(unsafe.Pointer(p.EventData)).SessionID
			}
			tipo := map[uint32]string{
				windows.WTS_SESSION_LOGON: "entrou", windows.WTS_SESSION_LOGOFF: "saiu",
				windows.WTS_SESSION_LOCK: "bloqueou", windows.WTS_SESSION_UNLOCK: "desbloqueou",
			}[p.EventType]
			if tipo != "" {
				go agente.Sessao(tipo, sistema.UsuarioDaSessao(sessao))
			}
		case svc.PowerEvent:
			const suspender, retomarAuto, retomar = 4, 18, 7
			switch p.EventType {
			case suspender:
				agente.Suspendendo()
			case retomarAuto, retomar:
				go agente.Retomou()
			}
		}
	}
	cancelar()
	return false, 0
}

func esperar(feito <-chan struct{}) {
	select {
	case <-feito:
	case <-time.After(5 * time.Second):
	}
}

func servir() {
	if ehServico, err := svc.IsWindowsService(); err != nil || !ehServico {
		log.Printf("rodando fora do serviço: use \"RadarVPN.exe depurar\" para testes")
		os.Exit(2)
	}
	if err := svc.Run(comum.NomeServico, manipulador{}); err != nil {
		log.Printf("serviço: %v", err)
	}
}

func depurar() {
	agente, err := servico.Novo(sistema.Novo(), comum.PastaDados())
	if err != nil {
		log.Fatal(err)
	}
	_ = agente.Rodar(context.Background(), portasDNS, "127.0.0.1:80", "127.0.0.1:443")
}

func desinstalar() {
	if !windows.GetCurrentProcessToken().IsElevated() {
		mensagem("Radar VPN", "Só um administrador pode remover o Radar VPN.")
		return
	}
	if !confirmar("Remover o Radar VPN", "Remover o Radar VPN desta máquina?\n\nO filtro de sites, o desligamento automático e o registro de uso param. O administrador do Radar é avisado.") {
		return
	}
	if err := instalacao.Desinstalar(); err != nil {
		mensagem("Radar VPN", "Não foi possível remover: "+err.Error())
		return
	}
	mensagem("Radar VPN", "O Radar VPN foi removido. Reinicie a máquina para terminar.")
}

var (
	user32          = windows.NewLazySystemDLL("user32.dll")
	procMessageBoxW = user32.NewProc("MessageBoxW")
)

func caixa(titulo, texto string, estilo uintptr) uintptr {
	t, _ := windows.UTF16PtrFromString(titulo)
	m, _ := windows.UTF16PtrFromString(texto)
	r, _, _ := procMessageBoxW.Call(0, uintptr(unsafe.Pointer(m)), uintptr(unsafe.Pointer(t)), estilo)
	return r
}

func mensagem(titulo, texto string) { caixa(titulo, texto, 0x40) }

func confirmar(titulo, texto string) bool {
	const mbOkCancel, mbIconWarning, idOk = 0x1, 0x30, 1
	return caixa(titulo, texto, mbOkCancel|mbIconWarning) == idOk
}
