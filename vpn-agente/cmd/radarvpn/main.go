// RadarVPN.exe — o agente do Radar VPN.
//
//	RadarVPN.exe servico      (o Windows roda assim, como serviço)
//	RadarVPN.exe depurar      (no console, para testes)
//	RadarVPN.exe desinstalar  (administrador)
//	RadarVPN.exe versao
package main

import (
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"

	"radarvpn/internal/comum"
)

func main() {
	modo := ""
	if len(os.Args) > 1 {
		modo = os.Args[1]
	}
	switch modo {
	case "versao":
		fmt.Println("Radar VPN", comum.Versao)
	case "depurar":
		log.SetOutput(io.MultiWriter(os.Stderr, arquivoDeLog()))
		depurar()
	case "desinstalar":
		desinstalar()
	default:
		log.SetOutput(arquivoDeLog())
		servir()
	}
}

// Log em <pasta de dados>\radarvpn.log (recomeça ao passar de 2 MB).
func arquivoDeLog() io.Writer {
	pasta := comum.PastaDados()
	_ = os.MkdirAll(pasta, 0o700)
	arq := filepath.Join(pasta, "radarvpn.log")
	if st, err := os.Stat(arq); err == nil && st.Size() > 2<<20 {
		_ = os.Rename(arq, arq+".1")
	}
	f, err := os.OpenFile(arq, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return io.Discard
	}
	return f
}
