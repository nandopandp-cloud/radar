// Package comum guarda o que todo o agente compartilha: versão, endereços e pastas.
package comum

import (
	"os"
	"path/filepath"
	"runtime"
	"time"
)

// Versao do agente (o Radar mostra no painel do André).
const Versao = "1.0.1"

// RadarURL é o endereço do Radar. Pode ser trocado na configuração (testes).
const RadarURL = "https://radarmsa.vercel.app"

// NomeServico é o nome do serviço do Windows.
const NomeServico = "RadarVPN"

// PortaUI é a porta local (só 127.0.0.1) das telas de aviso e do pedido de mais tempo.
const PortaUI = 47780

// Brasilia: o horário da MSA. O Brasil não tem horário de verão desde 2019;
// usar um fuso fixo faz o fuso escolhido no Windows não mudar nada.
var Brasilia = time.FixedZone("BRT", -3*3600)

// PastaDados é onde ficam token, certificado, listas e a fila de eventos.
// No Windows, C:\ProgramData\RadarVPN — acessível só ao sistema e aos administradores.
func PastaDados() string {
	if d := os.Getenv("RADARVPN_DADOS"); d != "" {
		return d
	}
	if runtime.GOOS == "windows" {
		base := os.Getenv("ProgramData")
		if base == "" {
			base = `C:\ProgramData`
		}
		return filepath.Join(base, "RadarVPN")
	}
	return filepath.Join(os.TempDir(), "radarvpn-dados")
}

// PastaPrograma é onde o executável fica instalado.
func PastaPrograma() string {
	if runtime.GOOS == "windows" {
		base := os.Getenv("ProgramFiles")
		if base == "" {
			base = `C:\Program Files`
		}
		return filepath.Join(base, "Radar VPN")
	}
	return filepath.Join(os.TempDir(), "radarvpn-programa")
}
