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
# O agente (serviço): sem janela de console.
go build -trimpath -ldflags "-s -w -H=windowsgui" -o cmd/instalador/carga/RadarVPN.exe ./cmd/radarvpn
# O instalador leva o agente dentro.
go build -trimpath -ldflags "-s -w -H=windowsgui" -o "dist/Instalar Radar VPN.exe" ./cmd/instalador

ls -lh "dist/Instalar Radar VPN.exe"
shasum -a 256 "dist/Instalar Radar VPN.exe"
