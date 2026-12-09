#!/usr/bin/env bash
#
# Gera o instalador do Radar VPN para Windows (64 bits):
#   dist/Instalar Radar VPN.exe   ← vai no pendrive (já leva o agente dentro)
#
# Uso: ./compilar.sh
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.local/go/bin:$PATH"
export GOOS=windows GOARCH=amd64 CGO_ENABLED=0

# unsafeptr: a leitura dos dados de sessão do Windows (EventData) é o uso documentado.
go vet -unsafeptr=false ./...
GOOS= GOARCH= go test ./internal/horario/ ./internal/filtro/

mkdir -p dist
VERSAO=$(sed -n 's/^const Versao = "\(.*\)"/\1/p' internal/comum/comum.go)

# Ícone do Radar, nome e versão nos executáveis (Propriedades → Detalhes no Windows).
winres() {
  go run github.com/tc-hib/go-winres@v0.3.3 simply --arch amd64 --manifest gui \
    --icon ../../internal/paginas/icone-256.png --product-name "Radar VPN" --copyright "MSA" \
    --product-version "$VERSAO" --file-version "$VERSAO" "$@"
}
( cd cmd/radarvpn && GOOS= GOARCH= winres --file-description "Radar VPN" --original-filename RadarVPN.exe --out rsrc )
( cd cmd/instalador && GOOS= GOARCH= winres --file-description "Instalador do Radar VPN" --original-filename "Instalar Radar VPN.exe" --out rsrc )
# O agente (serviço): sem janela de console.
go build -trimpath -ldflags "-s -w -H=windowsgui" -o cmd/instalador/carga/RadarVPN.exe ./cmd/radarvpn
# O instalador leva o agente dentro.
go build -trimpath -ldflags "-s -w -H=windowsgui" -o "dist/Instalar Radar VPN.exe" ./cmd/instalador

ls -lh "dist/Instalar Radar VPN.exe"
shasum -a 256 "dist/Instalar Radar VPN.exe"
