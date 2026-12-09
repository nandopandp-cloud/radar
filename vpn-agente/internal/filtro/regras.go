// Package filtro decide o que bloquear e serve o DNS e a página de bloqueio.
package filtro

import (
	"strings"
	"sync"
)

type InfoCategoria struct {
	ID, Nome, Icone string
}

// Decisao sobre um nome de site.
type Decisao struct {
	Bloqueado bool
	// Categoria que bloqueou (nula quando foi uma regra do André).
	Categoria *InfoCategoria
	// Por regra explícita do André (liberar/bloquear este site).
	PorRegra bool
}

// Filtro guarda as listas montadas. Trocar é atômico: quem consulta nunca vê meia lista.
type Filtro struct {
	mu         sync.RWMutex
	categorias map[string]uint16 // domínio → bits das categorias (até 16)
	infos      []InfoCategoria
	liberar    map[string]bool
	bloquear   map[string]bool
	ativo      bool
}

func NovoFiltro() *Filtro {
	return &Filtro{categorias: map[string]uint16{}, liberar: map[string]bool{}, bloquear: map[string]bool{}}
}

// Montagem: domínios por categoria + exceções. Chamado ao mudar a política ou as listas.
type Montagem struct {
	Infos    []InfoCategoria
	Dominios [][]string // mesmo índice de Infos
	Liberar  []string
	Bloquear []string
}

func (f *Filtro) Trocar(m Montagem) int {
	cats := make(map[string]uint16, 200000)
	for i, lista := range m.Dominios {
		if i >= 16 {
			break
		}
		bit := uint16(1) << i
		for _, d := range lista {
			cats[d] |= bit
		}
	}
	lib := map[string]bool{}
	for _, d := range m.Liberar {
		lib[Normalizar(d)] = true
	}
	blo := map[string]bool{}
	for _, d := range m.Bloquear {
		blo[Normalizar(d)] = true
	}
	f.mu.Lock()
	f.categorias, f.infos, f.liberar, f.bloquear, f.ativo = cats, m.Infos, lib, blo, true
	f.mu.Unlock()
	return len(cats)
}

// Normalizar um nome: minúsculo, sem ponto final nem "www." do começo.
func Normalizar(n string) string {
	n = strings.ToLower(strings.TrimSpace(n))
	n = strings.TrimSuffix(n, ".")
	return n
}

// Nunca bloqueados: o próprio Radar e o que o Windows precisa para funcionar.
var essenciais = []string{
	"radarmsa.vercel.app", "localhost", "local", "lan", "home.arpa", "in-addr.arpa", "ip6.arpa",
	"windowsupdate.com", "update.microsoft.com", "time.windows.com", "msftconnecttest.com", "msftncsi.com",
	"dsi.ut-capitole.fr", "raw.githubusercontent.com",
}

// Decidir sobre um nome. Do mais específico ao mais geral: a primeira regra
// explícita que aparecer vale (liberar valor.globo.com vence bloquear globo.com);
// sem regra, qualquer categoria de qualquer nível bloqueia.
func (f *Filtro) Decidir(nome string) Decisao {
	nome = Normalizar(nome)
	if nome == "" {
		return Decisao{}
	}
	for _, e := range essenciais {
		if nome == e || strings.HasSuffix(nome, "."+e) {
			return Decisao{}
		}
	}
	f.mu.RLock()
	defer f.mu.RUnlock()
	if !f.ativo {
		return Decisao{}
	}
	for s := nome; s != ""; s = pai(s) {
		if f.liberar[s] {
			return Decisao{PorRegra: true}
		}
		if f.bloquear[s] {
			return Decisao{Bloqueado: true, PorRegra: true}
		}
	}
	for s := nome; s != ""; s = pai(s) {
		if bits := f.categorias[s]; bits != 0 {
			for i := range f.infos {
				if bits&(1<<i) != 0 {
					info := f.infos[i]
					return Decisao{Bloqueado: true, Categoria: &info}
				}
			}
		}
	}
	return Decisao{}
}

// pai("a.b.c") = "b.c"; pai("c") = "".
func pai(s string) string {
	if i := strings.IndexByte(s, '.'); i >= 0 {
		return s[i+1:]
	}
	return ""
}
