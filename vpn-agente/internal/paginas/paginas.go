// Package paginas guarda as telas do Radar VPN (identidade visual do Radar).
package paginas

import (
	"bytes"
	_ "embed"
	"html/template"
)

//go:embed estilo.css
var estilo string

//go:embed logo.png
var Logo []byte

//go:embed logo-completa.png
var LogoCompleta []byte

//go:embed bloqueio.html
var htmlBloqueio string

//go:embed aviso.html
var htmlAviso string

//go:embed instalador.html
var htmlInstalador string

var (
	tBloqueio   = template.Must(template.New("b").Parse(htmlBloqueio))
	tAviso      = template.Must(template.New("a").Parse(htmlAviso))
	tInstalador = template.Must(template.New("i").Parse(htmlInstalador))
)

type dadosPagina struct {
	Estilo    template.CSS
	Site      string
	Categoria string
	Icone     string
}

// Bloqueio: a página que aparece no lugar de um site bloqueado.
func Bloqueio(site, categoria, icone string) []byte {
	var b bytes.Buffer
	_ = tBloqueio.Execute(&b, dadosPagina{Estilo: template.CSS(estilo), Site: site, Categoria: categoria, Icone: icone})
	return b.Bytes()
}

// Aviso: a janela de desligamento (fim do expediente ou fora do horário).
func Aviso() []byte {
	var b bytes.Buffer
	_ = tAviso.Execute(&b, dadosPagina{Estilo: template.CSS(estilo)})
	return b.Bytes()
}

// Instalador: as telas do instalador.
func Instalador() []byte {
	var b bytes.Buffer
	_ = tInstalador.Execute(&b, dadosPagina{Estilo: template.CSS(estilo)})
	return b.Bytes()
}
