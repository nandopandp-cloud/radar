package filtro

import "testing"

func TestDecidir(t *testing.T) {
	f := NovoFiltro()
	f.Trocar(Montagem{
		Infos:    []InfoCategoria{{ID: "noticias", Nome: "Notícias"}, {ID: "streaming", Nome: "Streaming"}},
		Dominios: [][]string{{"globo.com", "uol.com.br"}, {"netflix.com", "youtube.com"}},
		Liberar:  []string{"valor.globo.com", "gov.br"},
		Bloquear: []string{"exemplo.com", "receita.gov.br"},
	})
	casos := []struct {
		nome      string
		bloqueado bool
		cat       string
	}{
		{"g1.globo.com", true, "noticias"},
		{"valor.globo.com", false, ""},
		{"api.valor.globo.com.", false, ""},
		{"WWW.NETFLIX.COM", true, "streaming"},
		{"m.youtube.com", true, "streaming"},
		{"gov.br", false, ""},
		{"receita.gov.br", true, ""},           // regra mais específica vence
		{"servicos.receita.gov.br", true, ""},
		{"exemplo.com", true, ""},
		{"google.com", false, ""},
		{"radarmsa.vercel.app", false, ""},
	}
	for _, c := range casos {
		d := f.Decidir(c.nome)
		cat := ""
		if d.Categoria != nil {
			cat = d.Categoria.ID
		}
		if d.Bloqueado != c.bloqueado || cat != c.cat {
			t.Errorf("%s: esperado bloqueado=%v cat=%q, veio %v %q", c.nome, c.bloqueado, c.cat, d.Bloqueado, cat)
		}
	}
}
