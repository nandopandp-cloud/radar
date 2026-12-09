package filtro

import (
	"archive/tar"
	"bufio"
	"compress/gzip"
	"crypto/sha1"
	"encoding/hex"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// As listas por categoria: baixadas da fonte (UT1, HaGeZi) e guardadas na
// pasta do agente. Atualiza uma vez por dia; sem internet, usa a cópia.
type Listas struct {
	Pasta string
	HTTP  *http.Client
}

const validadeLista = 24 * time.Hour

func (l *Listas) arquivo(url string) string {
	h := sha1.Sum([]byte(url))
	return filepath.Join(l.Pasta, hex.EncodeToString(h[:8])+".txt")
}

// Dominios de uma fonte: da cópia, se ainda vale; senão baixa (e cai para a
// cópia velha se não der).
func (l *Listas) Dominios(url string, forcar bool) ([]string, error) {
	arq := l.arquivo(url)
	if st, err := os.Stat(arq); err == nil && !forcar && time.Since(st.ModTime()) < validadeLista {
		return lerArquivo(arq)
	}
	dominios, err := l.baixar(url)
	if err != nil {
		if velhos, e := lerArquivo(arq); e == nil {
			return velhos, nil
		}
		return nil, err
	}
	_ = os.MkdirAll(l.Pasta, 0o700)
	tmp := arq + ".novo"
	if err := os.WriteFile(tmp, []byte(strings.Join(dominios, "\n")), 0o600); err == nil {
		_ = os.Rename(tmp, arq)
	}
	return dominios, nil
}

func (l *Listas) baixar(url string) ([]string, error) {
	res, err := l.HTTP.Get(url)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return nil, fmt.Errorf("%s: %d", url, res.StatusCode)
	}
	corpo := io.LimitReader(res.Body, 64<<20)
	if strings.HasSuffix(url, ".tar.gz") {
		return lerTarUT1(corpo)
	}
	return lerTexto(corpo)
}

// UT1: um .tar.gz com <categoria>/domains dentro.
func lerTarUT1(r io.Reader) ([]string, error) {
	gz, err := gzip.NewReader(r)
	if err != nil {
		return nil, err
	}
	tr := tar.NewReader(gz)
	for {
		h, err := tr.Next()
		if err != nil {
			return nil, fmt.Errorf("pacote sem lista de domínios: %w", err)
		}
		if strings.HasSuffix(h.Name, "/domains") {
			return lerTexto(tr)
		}
	}
}

// Um domínio por linha; # comenta; IPs e lixo ficam de fora.
func lerTexto(r io.Reader) ([]string, error) {
	var saida []string
	s := bufio.NewScanner(r)
	s.Buffer(make([]byte, 64*1024), 1024*1024)
	for s.Scan() {
		linha := strings.TrimSpace(s.Text())
		if linha == "" || linha[0] == '#' || linha[0] == '!' {
			continue
		}
		if i := strings.IndexAny(linha, " \t#"); i >= 0 {
			linha = linha[:i]
		}
		linha = strings.TrimPrefix(Normalizar(linha), "*.")
		if !strings.Contains(linha, ".") || net.ParseIP(linha) != nil || len(linha) > 253 {
			continue
		}
		saida = append(saida, linha)
	}
	return saida, s.Err()
}

func lerArquivo(arq string) ([]string, error) {
	f, err := os.Open(arq)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return lerTexto(f)
}
