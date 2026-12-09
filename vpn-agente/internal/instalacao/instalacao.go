//go:build windows

// Package instalacao põe e tira o Radar VPN de uma máquina (precisa de administrador).
package instalacao

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
	"golang.org/x/sys/windows/svc"
	"golang.org/x/sys/windows/svc/mgr"

	"radarvpn/internal/comum"
	"radarvpn/internal/filtro"
	"radarvpn/internal/radar"
	"radarvpn/internal/servico"
	"radarvpn/internal/sistema"
)

type Passo struct {
	ID     string `json:"id"`
	Nome   string `json:"nome"`
	Estado string `json:"estado"` // "", "agora", "feito", "falhou"
}

type Progresso struct {
	Passos      []Passo `json:"passos"`
	Erro        string  `json:"erro,omitempty"`
	Concluido   bool    `json:"concluido"`
	UsuarioNome string  `json:"usuarioNome,omitempty"`
}

func PassosIniciais() []Passo {
	return []Passo{
		{ID: "radar", Nome: "Conectando ao Radar"},
		{ID: "programa", Nome: "Copiando o programa"},
		{ID: "certificado", Nome: "Preparando a página de bloqueio"},
		{ID: "navegadores", Nome: "Configurando Chrome, Edge e Firefox"},
		{ID: "servico", Nome: "Ligando a proteção"},
	}
}

const chaveDesinstalar = `SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\RadarVPN`

func caminhoExe() string { return filepath.Join(comum.PastaPrograma(), "RadarVPN.exe") }

func rodar(prog string, args ...string) error {
	cmd := exec.Command(prog, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
	out, err := cmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("%s: %v: %s", filepath.Base(prog), err, strings.TrimSpace(string(out)))
	}
	return nil
}

func sys32(a string) string { return filepath.Join(os.Getenv("SystemRoot"), "System32", a) }

// Instalar (ou atualizar, mantendo o pareamento). `exe` é o RadarVPN.exe que vai dentro do instalador.
func Instalar(codigo, nome string, atualizar bool, exe []byte, informar func(Progresso)) error {
	p := Progresso{Passos: PassosIniciais()}
	passo := func(id, estado string) {
		for i := range p.Passos {
			if p.Passos[i].ID == id {
				p.Passos[i].Estado = estado
			}
		}
		informar(p)
	}
	falhar := func(id string, err error) error {
		p.Erro = err.Error()
		passo(id, "falhou")
		return err
	}
	pasta := comum.PastaDados()

	// 1. Radar: troca o código pelo token (na atualização, usa o que já existe).
	passo("radar", "agora")
	var cfg servico.Config
	var pol *radar.Politica
	if atualizar {
		c, err := servico.LerConfig(pasta)
		if err != nil || c.Token == "" {
			return falhar("radar", errors.New("não achei a instalação anterior; instale com um código novo"))
		}
		cfg = c
	} else {
		up := filtro.NovoUpstream()
		cli := &radar.Cliente{Base: comum.RadarURL, HTTP: up.ClienteHTTP(30 * time.Second)}
		token, politica, err := cli.Parear(codigo, nome, sistema.VersaoWindows())
		if err != nil {
			return falhar("radar", err)
		}
		cfg = servico.Config{Radar: comum.RadarURL, Token: token, InstaladoEm: time.Now()}
		pol = politica
		if pol != nil {
			p.UsuarioNome = pol.Maquina.UsuarioNome
		}
	}
	passo("radar", "feito")

	// 2. Programa: para o serviço (se houver) e troca o executável.
	passo("programa", "agora")
	pararServico()
	if err := os.MkdirAll(comum.PastaPrograma(), 0o755); err != nil {
		return falhar("programa", err)
	}
	if err := escreverComTentativas(caminhoExe(), exe); err != nil {
		return falhar("programa", err)
	}
	_ = os.WriteFile(filepath.Join(comum.PastaPrograma(), "versao.txt"), []byte(comum.Versao), 0o644)
	passo("programa", "feito")

	// 3. Pasta de dados (só sistema e administradores), configuração e certificado.
	passo("certificado", "agora")
	if err := os.MkdirAll(pasta, 0o700); err != nil {
		return falhar("certificado", err)
	}
	if err := rodar(sys32("icacls.exe"), pasta, "/inheritance:r", "/grant:r", "*S-1-5-18:(OI)(CI)F", "*S-1-5-32-544:(OI)(CI)F"); err != nil {
		return falhar("certificado", err)
	}
	if err := servico.SalvarConfig(pasta, cfg); err != nil {
		return falhar("certificado", err)
	}
	if pol != nil {
		if b, err := json.Marshal(pol); err == nil {
			_ = os.WriteFile(filepath.Join(pasta, "politica.json"), b, 0o600)
		}
	}
	ca, _, err := filtro.CarregarOuCriarCA(pasta)
	if err != nil {
		return falhar("certificado", err)
	}
	cer := filepath.Join(pasta, "ca.cer")
	if err := os.WriteFile(cer, ca.DER(), 0o644); err != nil {
		return falhar("certificado", err)
	}
	if err := rodar(sys32("certutil.exe"), "-addstore", "-f", "Root", cer); err != nil {
		return falhar("certificado", err)
	}
	passo("certificado", "feito")

	// 4. Navegadores e inicialização rápida.
	passo("navegadores", "agora")
	if errs := sistema.PoliticasNavegadores(); len(errs) > 0 {
		return falhar("navegadores", errs[0])
	}
	_ = sistema.DesligarInicializacaoRapida()
	passo("navegadores", "feito")

	// 5. Serviço do Windows (o resto — DNS, firewall — o próprio serviço aplica ao começar).
	passo("servico", "agora")
	if err := criarServico(); err != nil {
		return falhar("servico", err)
	}
	registrarDesinstalacao()
	if err := iniciarServico(); err != nil {
		return falhar("servico", err)
	}
	passo("servico", "feito")
	p.Concluido = true
	informar(p)
	return nil
}

func escreverComTentativas(arq string, dados []byte) error {
	var err error
	for i := 0; i < 20; i++ {
		if err = os.WriteFile(arq, dados, 0o755); err == nil {
			return nil
		}
		time.Sleep(500 * time.Millisecond) // o serviço antigo pode demorar a soltar o arquivo
	}
	return err
}

func criarServico() error {
	m, err := mgr.Connect()
	if err != nil {
		return err
	}
	defer m.Disconnect()
	cfg := mgr.Config{
		DisplayName:      "Radar VPN",
		Description:      "Política de uso de internet e horário das máquinas da MSA (Radar).",
		StartType:        mgr.StartAutomatic,
		ServiceStartName: "LocalSystem",
		ErrorControl:     mgr.ErrorNormal,
	}
	s, err := m.OpenService(comum.NomeServico)
	if err == nil {
		cfg.BinaryPathName = fmt.Sprintf(`"%s" servico`, caminhoExe())
		err = s.UpdateConfig(cfg)
	} else {
		s, err = m.CreateService(comum.NomeServico, caminhoExe(), cfg, "servico")
	}
	if err != nil {
		return err
	}
	defer s.Close()
	// Caiu? Volta em 3 s, sempre.
	acoes := []mgr.RecoveryAction{
		{Type: mgr.ServiceRestart, Delay: 3 * time.Second},
		{Type: mgr.ServiceRestart, Delay: 3 * time.Second},
		{Type: mgr.ServiceRestart, Delay: 10 * time.Second},
	}
	if err := s.SetRecoveryActions(acoes, 3600); err != nil {
		return err
	}
	return s.SetRecoveryActionsOnNonCrashFailures(true)
}

func iniciarServico() error {
	m, err := mgr.Connect()
	if err != nil {
		return err
	}
	defer m.Disconnect()
	s, err := m.OpenService(comum.NomeServico)
	if err != nil {
		return err
	}
	defer s.Close()
	if err := s.Start(); err != nil && !errors.Is(err, windows.ERROR_SERVICE_ALREADY_RUNNING) {
		return err
	}
	for i := 0; i < 40; i++ {
		st, err := s.Query()
		if err == nil && st.State == svc.Running {
			return nil
		}
		time.Sleep(250 * time.Millisecond)
	}
	return errors.New("o serviço não respondeu a tempo")
}

func pararServico() {
	m, err := mgr.Connect()
	if err != nil {
		return
	}
	defer m.Disconnect()
	s, err := m.OpenService(comum.NomeServico)
	if err != nil {
		return
	}
	defer s.Close()
	_, _ = s.Control(svc.Stop)
	for i := 0; i < 40; i++ {
		st, err := s.Query()
		if err != nil || st.State == svc.Stopped {
			return
		}
		time.Sleep(250 * time.Millisecond)
	}
}

func registrarDesinstalacao() {
	k, _, err := registry.CreateKey(registry.LOCAL_MACHINE, chaveDesinstalar, registry.SET_VALUE)
	if err != nil {
		return
	}
	defer k.Close()
	_ = k.SetStringValue("DisplayName", "Radar VPN")
	_ = k.SetStringValue("DisplayVersion", comum.Versao)
	_ = k.SetStringValue("Publisher", "MSA · Radar")
	_ = k.SetStringValue("DisplayIcon", caminhoExe())
	_ = k.SetStringValue("InstallLocation", comum.PastaPrograma())
	_ = k.SetStringValue("UninstallString", fmt.Sprintf(`"%s" desinstalar`, caminhoExe()))
	_ = k.SetDWordValue("NoModify", 1)
	_ = k.SetDWordValue("NoRepair", 1)
}

// Desinstalar tudo (só administrador). Avisa o Radar antes.
func Desinstalar() error {
	pasta := comum.PastaDados()
	if cfg, err := servico.LerConfig(pasta); err == nil && cfg.Token != "" {
		up := filtro.NovoUpstream()
		cli := &radar.Cliente{Base: cfg.Radar, Token: cfg.Token, HTTP: up.ClienteHTTP(10 * time.Second)}
		_ = cli.EnviarEventos([]radar.Evento{{ID: fmt.Sprintf("rem%d", time.Now().UnixNano()), Tipo: "agente_removido", Em: time.Now().UTC()}})
	}
	pararServico()
	if m, err := mgr.Connect(); err == nil {
		if s, err := m.OpenService(comum.NomeServico); err == nil {
			_ = s.Delete()
			s.Close()
		}
		m.Disconnect()
	}
	sistema.RemoverFirewall()
	sistema.DNSAutomatico()
	sistema.RemoverPoliticasNavegadores()
	_ = rodar(sys32("certutil.exe"), "-delstore", "Root", "Radar VPN - MSA (certificado desta maquina)")
	_ = registry.DeleteKey(registry.LOCAL_MACHINE, chaveDesinstalar)
	_ = os.RemoveAll(pasta)
	// O próprio executável está rodando: sai do disco depois (no próximo reinício).
	exe := caminhoExe()
	_ = windows.MoveFileEx(windows.StringToUTF16Ptr(exe), nil, windows.MOVEFILE_DELAY_UNTIL_REBOOT)
	_ = os.Remove(filepath.Join(comum.PastaPrograma(), "versao.txt"))
	return nil
}
