package filtro

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"errors"
	"math/big"
	"net"
	"os"
	"path/filepath"
	"sync"
	"time"
)

// Certificado da página de bloqueio. Cada máquina gera o seu na instalação
// e só ela confia nele (fica no repositório de certificados da própria
// máquina). Sem isso, um site HTTPS bloqueado mostraria um erro de
// segurança do navegador no lugar da página amigável.
type CA struct {
	cert  *x509.Certificate
	chave *ecdsa.PrivateKey
	der   []byte

	mu    sync.Mutex
	folhas map[string]*tls.Certificate
}

const nomeCA = "Radar VPN - MSA (certificado desta maquina)"

// CarregarOuCriarCA: lê da pasta do agente, ou cria um novo (devolve `novo`).
func CarregarOuCriarCA(pasta string) (ca *CA, novo bool, err error) {
	arqCert, arqChave := filepath.Join(pasta, "ca.pem"), filepath.Join(pasta, "ca-chave.pem")
	if c, e1 := os.ReadFile(arqCert); e1 == nil {
		if k, e2 := os.ReadFile(arqChave); e2 == nil {
			if ca, err := lerCA(c, k); err == nil {
				return ca, false, nil
			}
		}
	}
	chave, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, false, err
	}
	serie, _ := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 120))
	modelo := &x509.Certificate{
		SerialNumber:          serie,
		Subject:               pkix.Name{CommonName: nomeCA, Organization: []string{"MSA"}},
		NotBefore:             time.Now().Add(-24 * time.Hour),
		NotAfter:              time.Now().AddDate(15, 0, 0),
		KeyUsage:              x509.KeyUsageCertSign | x509.KeyUsageCRLSign | x509.KeyUsageDigitalSignature,
		BasicConstraintsValid: true,
		IsCA:                  true,
		MaxPathLenZero:        true,
	}
	der, err := x509.CreateCertificate(rand.Reader, modelo, modelo, &chave.PublicKey, chave)
	if err != nil {
		return nil, false, err
	}
	kder, _ := x509.MarshalECPrivateKey(chave)
	_ = os.MkdirAll(pasta, 0o700)
	if err := os.WriteFile(arqChave, pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: kder}), 0o600); err != nil {
		return nil, false, err
	}
	if err := os.WriteFile(arqCert, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), 0o644); err != nil {
		return nil, false, err
	}
	cert, _ := x509.ParseCertificate(der)
	return &CA{cert: cert, chave: chave, der: der, folhas: map[string]*tls.Certificate{}}, true, nil
}

func lerCA(c, k []byte) (*CA, error) {
	bc, _ := pem.Decode(c)
	bk, _ := pem.Decode(k)
	if bc == nil || bk == nil {
		return nil, errors.New("certificado ilegível")
	}
	cert, err := x509.ParseCertificate(bc.Bytes)
	if err != nil {
		return nil, err
	}
	chave, err := x509.ParseECPrivateKey(bk.Bytes)
	if err != nil {
		return nil, err
	}
	return &CA{cert: cert, chave: chave, der: bc.Bytes, folhas: map[string]*tls.Certificate{}}, nil
}

// DER do certificado (para instalar no Windows).
func (ca *CA) DER() []byte { return ca.der }

// Certificado para um site bloqueado (feito na hora, guardado em memória).
func (ca *CA) Para(host string) (*tls.Certificate, error) {
	if host == "" {
		host = "bloqueado.radarvpn"
	}
	ca.mu.Lock()
	defer ca.mu.Unlock()
	if c, ok := ca.folhas[host]; ok && time.Now().Before(c.Leaf.NotAfter.Add(-24*time.Hour)) {
		return c, nil
	}
	chave, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, err
	}
	serie, _ := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 120))
	modelo := &x509.Certificate{
		SerialNumber: serie,
		Subject:      pkix.Name{CommonName: host},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().AddDate(0, 0, 30),
		KeyUsage:     x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
	}
	if ip := net.ParseIP(host); ip != nil {
		modelo.IPAddresses = []net.IP{ip}
	} else {
		modelo.DNSNames = []string{host}
	}
	der, err := x509.CreateCertificate(rand.Reader, modelo, ca.cert, &chave.PublicKey, ca.chave)
	if err != nil {
		return nil, err
	}
	folha, _ := x509.ParseCertificate(der)
	c := &tls.Certificate{Certificate: [][]byte{der, ca.der}, PrivateKey: chave, Leaf: folha}
	if len(ca.folhas) > 2000 {
		ca.folhas = map[string]*tls.Certificate{}
	}
	ca.folhas[host] = c
	return c, nil
}
