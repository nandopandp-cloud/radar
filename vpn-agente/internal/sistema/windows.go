//go:build windows

// Package sistema: o que depende do Windows.
package sistema

import (
	"context"
	"errors"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

type Windows struct {
	mu        sync.Mutex
	dnsFeito  map[string]time.Time
	firewall  time.Time
	avisados  map[string]time.Time
}

func Novo() *Windows {
	return &Windows{dnsFeito: map[string]time.Time{}, avisados: map[string]time.Time{}}
}

var (
	wtsapi32                   = windows.NewLazySystemDLL("wtsapi32.dll")
	procWTSSendMessageW        = wtsapi32.NewProc("WTSSendMessageW")
	procWTSQuerySessionInfoW   = wtsapi32.NewProc("WTSQuerySessionInformationW")
	procWTSFreeMemory          = wtsapi32.NewProc("WTSFreeMemory")
)

func sistema32(arq string) string {
	raiz := os.Getenv("SystemRoot")
	if raiz == "" {
		raiz = `C:\Windows`
	}
	return filepath.Join(raiz, "System32", arq)
}

// rodar um programa do Windows sem abrir janela.
func rodar(prog string, args ...string) (string, error) {
	cmd := exec.Command(prog, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
	out, err := cmd.CombinedOutput()
	if err != nil {
		return string(out), fmt.Errorf("%s %s: %v: %s", filepath.Base(prog), strings.Join(args, " "), err, strings.TrimSpace(string(out)))
	}
	return string(out), nil
}

/* ── Máquina ────────────────────────────────────────────────────────── */

// Desligar a máquina agora, fechando os programas abertos. Primeiro pela
// função do Windows feita para serviços (InitiateShutdown), com o privilégio
// de desligamento ativado; se falhar, pelo shutdown.exe.
func (w *Windows) Desligar(motivo string) error {
	errAPI := desligarPelaAPI("Radar VPN: " + motivo)
	if errAPI == nil {
		return nil
	}
	_, errExe := rodar(sistema32("shutdown.exe"), "/s", "/f", "/t", "0", "/d", "p:0:0", "/c", "Radar VPN: "+motivo)
	if errExe == nil {
		return nil
	}
	return fmt.Errorf("InitiateShutdown: %v; shutdown.exe: %v", errAPI, errExe)
}

var procInitiateShutdownW = windows.NewLazySystemDLL("advapi32.dll").NewProc("InitiateShutdownW")

func desligarPelaAPI(mensagem string) error {
	if err := ativarPrivilegio("SeShutdownPrivilege"); err != nil {
		return fmt.Errorf("privilégio de desligamento: %w", err)
	}
	msg, _ := windows.UTF16PtrFromString(mensagem)
	const (
		forcarOutros  = 0x00000001 // SHUTDOWN_FORCE_OTHERS: fecha os programas das sessões abertas
		forcarProprio = 0x00000002 // SHUTDOWN_FORCE_SELF
		desligarTudo  = 0x00000008 // SHUTDOWN_POWEROFF
		semEspera     = 0x00000020 // SHUTDOWN_GRACE_OVERRIDE
		planejado     = 0x80000000 // SHTDN_REASON_FLAG_PLANNED (motivo "Outro")
	)
	r, _, _ := procInitiateShutdownW.Call(0, uintptr(unsafe.Pointer(msg)), 0,
		forcarOutros|forcarProprio|desligarTudo|semEspera, planejado)
	if r != 0 {
		return windows.Errno(r)
	}
	return nil
}

// ativarPrivilegio no processo do serviço (o sistema tem o privilégio, mas ele vem desligado).
func ativarPrivilegio(nome string) error {
	var tok windows.Token
	if err := windows.OpenProcessToken(windows.CurrentProcess(), windows.TOKEN_ADJUST_PRIVILEGES|windows.TOKEN_QUERY, &tok); err != nil {
		return err
	}
	defer tok.Close()
	var luid windows.LUID
	if err := windows.LookupPrivilegeValue(nil, windows.StringToUTF16Ptr(nome), &luid); err != nil {
		return err
	}
	tp := windows.Tokenprivileges{PrivilegeCount: 1}
	tp.Privileges[0] = windows.LUIDAndAttributes{Luid: luid, Attributes: windows.SE_PRIVILEGE_ENABLED}
	if err := windows.AdjustTokenPrivileges(tok, false, &tp, 0, nil, nil); err != nil {
		return err
	}
	// AdjustTokenPrivileges "dá certo" mesmo sem conseguir: confere o último erro.
	if e := windows.GetLastError(); e == windows.ERROR_NOT_ALL_ASSIGNED {
		return e
	}
	return nil
}

func (w *Windows) TempoLigado() time.Duration {
	return windows.DurationSinceBoot()
}

func (w *Windows) NomeMaquina() string {
	h, _ := os.Hostname()
	return h
}

func (w *Windows) VersaoWindows() string { return VersaoWindows() }

// VersaoWindows: "Windows 11 Pro 23H2 (22631)". O Windows 11 ainda se chama
// "Windows 10" no registro; quem diz é o número da build.
func VersaoWindows() string {
	k, err := registry.OpenKey(registry.LOCAL_MACHINE, `SOFTWARE\Microsoft\Windows NT\CurrentVersion`, registry.QUERY_VALUE)
	if err != nil {
		return "Windows"
	}
	defer k.Close()
	nome, _, _ := k.GetStringValue("ProductName")
	versao, _, _ := k.GetStringValue("DisplayVersion")
	build, _, _ := k.GetStringValue("CurrentBuild")
	var n int
	fmt.Sscanf(build, "%d", &n)
	if n >= 22000 {
		nome = strings.Replace(nome, "Windows 10", "Windows 11", 1)
	}
	return strings.TrimSpace(fmt.Sprintf("%s %s (%s)", nome, versao, build))
}

func (w *Windows) Fuso() string {
	var tz windows.Timezoneinformation
	if _, err := windows.GetTimeZoneInformation(&tz); err != nil {
		return ""
	}
	return fmt.Sprintf("%s (UTC%+d)", windows.UTF16ToString(tz.StandardName[:]), -tz.Bias/60)
}

/* ── Telas na sessão de quem está usando ────────────────────────────── */

// CaminhoEdge: o Edge vem em todo Windows 10/11.
func CaminhoEdge() string {
	for _, raiz := range []registry.Key{registry.LOCAL_MACHINE, registry.CURRENT_USER} {
		if k, err := registry.OpenKey(raiz, `SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe`, registry.QUERY_VALUE); err == nil {
			v, _, err := k.GetStringValue("")
			k.Close()
			if err == nil && v != "" {
				return v
			}
		}
	}
	for _, p := range []string{os.Getenv("ProgramFiles(x86)"), os.Getenv("ProgramFiles")} {
		c := filepath.Join(p, `Microsoft\Edge\Application\msedge.exe`)
		if _, err := os.Stat(c); err == nil {
			return c
		}
	}
	return ""
}

// LinhaJanela: o Edge em modo aplicativo (sem barra de endereço), do tamanho pedido.
func LinhaJanela(url string, larg, alt int) (string, error) {
	edge := CaminhoEdge()
	if edge == "" {
		return "", errors.New("Edge não encontrado")
	}
	return fmt.Sprintf(`"%s" --app="%s" --window-size=%d,%d --new-window --no-first-run --no-default-browser-check`, edge, url, larg, alt), nil
}

// MostrarJanela na sessão ativa (o serviço roda como sistema, numa sessão sem tela).
func (w *Windows) MostrarJanela(url string, larg, alt int) error {
	sessao := windows.WTSGetActiveConsoleSessionId()
	if sessao == 0xFFFFFFFF {
		return errors.New("ninguém usando a máquina")
	}
	var tok windows.Token
	if err := windows.WTSQueryUserToken(sessao, &tok); err != nil {
		return fmt.Errorf("sem usuário na sessão: %w", err)
	}
	defer tok.Close()
	linha, err := LinhaJanela(url, larg, alt)
	if err != nil {
		return err
	}
	var env *uint16
	if err := windows.CreateEnvironmentBlock(&env, tok, false); err != nil {
		return err
	}
	defer windows.DestroyEnvironmentBlock(env)
	si := windows.StartupInfo{Desktop: windows.StringToUTF16Ptr(`winsta0\default`)}
	si.Cb = uint32(unsafe.Sizeof(si))
	var pi windows.ProcessInformation
	cmd := windows.StringToUTF16Ptr(linha)
	if err := windows.CreateProcessAsUser(tok, nil, cmd, nil, nil, false, windows.CREATE_UNICODE_ENVIRONMENT, env, nil, &si, &pi); err != nil {
		return err
	}
	windows.CloseHandle(pi.Thread)
	windows.CloseHandle(pi.Process)
	return nil
}

// Mensagem simples (caixa do Windows) na sessão ativa.
func (w *Windows) Mensagem(titulo, texto string, segundos int) {
	sessao := windows.WTSGetActiveConsoleSessionId()
	if sessao == 0xFFFFFFFF {
		return
	}
	t, _ := windows.UTF16FromString(titulo)
	m, _ := windows.UTF16FromString(texto)
	const estilo = 0x00000030 | 0x00001000 | 0x00040000 // MB_ICONWARNING | MB_SYSTEMMODAL | MB_TOPMOST
	var resposta uint32
	procWTSSendMessageW.Call(0, uintptr(sessao),
		uintptr(unsafe.Pointer(&t[0])), uintptr((len(t)-1)*2),
		uintptr(unsafe.Pointer(&m[0])), uintptr((len(m)-1)*2),
		estilo, uintptr(segundos), uintptr(unsafe.Pointer(&resposta)), 0)
}

// UsuarioDaSessao: o nome de login do Windows de uma sessão.
func UsuarioDaSessao(sessao uint32) string {
	var buf *uint16
	var tam uint32
	const wtsUserName = 5
	r, _, _ := procWTSQuerySessionInfoW.Call(0, uintptr(sessao), wtsUserName, uintptr(unsafe.Pointer(&buf)), uintptr(unsafe.Pointer(&tam)))
	if r == 0 || buf == nil {
		return ""
	}
	defer procWTSFreeMemory.Call(uintptr(unsafe.Pointer(buf)))
	return windows.UTF16PtrToString(buf)
}

/* ── Proteções ──────────────────────────────────────────────────────── */

const regraFirewall = "Radar VPN - DNS externo bloqueado"

func (w *Windows) AplicarProtecoes(dnsLocal bool) []error {
	var erros []error
	if dnsLocal {
		erros = append(erros, w.apontarDNS()...)
	}
	w.mu.Lock()
	refazer := time.Since(w.firewall) > 30*time.Minute
	if refazer {
		w.firewall = time.Now()
	}
	w.mu.Unlock()
	if refazer {
		if err := Firewall(); err != nil {
			erros = append(erros, err)
		}
		erros = append(erros, PoliticasNavegadores()...)
		if err := DesligarInicializacaoRapida(); err != nil {
			erros = append(erros, err)
		}
	}
	return erros
}

// apontarDNS de cada placa de rede para o agente (127.0.0.1 e ::1). Placa
// nova (outro Wi-Fi, celular roteando) entra na hora; as conhecidas, a cada 10 min.
func (w *Windows) apontarDNS() []error {
	ifs, err := net.Interfaces()
	if err != nil {
		return []error{err}
	}
	var erros []error
	for _, i := range ifs {
		if i.Flags&net.FlagLoopback != 0 || i.Flags&net.FlagUp == 0 {
			continue
		}
		w.mu.Lock()
		quando, ok := w.dnsFeito[i.Name]
		w.mu.Unlock()
		if ok && time.Since(quando) < 10*time.Minute {
			continue
		}
		nome := `name="` + i.Name + `"`
		if _, err := rodar(sistema32("netsh.exe"), "interface", "ipv4", "set", "dnsservers", nome, "source=static", "address=127.0.0.1", "register=none", "validate=no"); err != nil {
			erros = append(erros, err)
			continue
		}
		_, _ = rodar(sistema32("netsh.exe"), "interface", "ipv6", "set", "dnsservers", nome, "source=static", "address=::1", "register=none", "validate=no")
		w.mu.Lock()
		w.dnsFeito[i.Name] = time.Now()
		w.mu.Unlock()
	}
	return erros
}

// DNSAutomatico devolve as placas ao DNS da rede (desinstalação).
func DNSAutomatico() {
	ifs, _ := net.Interfaces()
	for _, i := range ifs {
		if i.Flags&net.FlagLoopback != 0 {
			continue
		}
		nome := `name="` + i.Name + `"`
		_, _ = rodar(sistema32("netsh.exe"), "interface", "ipv4", "set", "dnsservers", nome, "source=dhcp")
		_, _ = rodar(sistema32("netsh.exe"), "interface", "ipv6", "set", "dnsservers", nome, "source=dhcp")
	}
}

// Firewall: DNS só pelo agente. Bloqueia as portas 53 (DNS) e 853 (DNS
// criptografado) para fora da máquina; o agente usa DoH (porta 443).
func Firewall() error {
	RemoverFirewall()
	fora4 := "0.0.0.0-126.255.255.255,128.0.0.0-255.255.255.255"
	fora6 := "::2-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff"
	for _, proto := range []string{"UDP", "TCP"} {
		for _, faixa := range []string{fora4, fora6} {
			if _, err := rodar(sistema32("netsh.exe"), "advfirewall", "firewall", "add", "rule",
				"name="+regraFirewall, "dir=out", "action=block", "enable=yes", "profile=any",
				"protocol="+proto, "remoteport=53,853", "remoteip="+faixa); err != nil {
				return err
			}
		}
	}
	return nil
}

func RemoverFirewall() {
	_, _ = rodar(sistema32("netsh.exe"), "advfirewall", "firewall", "delete", "rule", "name="+regraFirewall)
}

type valorReg struct {
	caminho, nome string
	texto         *string
	numero        *uint32
}

func txt(s string) *string  { return &s }
func num(n uint32) *uint32  { return &n }

var politicas = []valorReg{
	// Chrome e Edge: sem DNS próprio por HTTPS e sem proxy (o que contornaria o filtro).
	{`SOFTWARE\Policies\Google\Chrome`, "DnsOverHttpsMode", txt("off"), nil},
	{`SOFTWARE\Policies\Google\Chrome`, "ProxySettings", txt(`{"ProxyMode":"direct"}`), nil},
	{`SOFTWARE\Policies\Microsoft\Edge`, "DnsOverHttpsMode", txt("off"), nil},
	{`SOFTWARE\Policies\Microsoft\Edge`, "ProxySettings", txt(`{"ProxyMode":"direct"}`), nil},
	{`SOFTWARE\Policies\BraveSoftware\Brave`, "DnsOverHttpsMode", txt("off"), nil},
	{`SOFTWARE\Policies\BraveSoftware\Brave`, "ProxySettings", txt(`{"ProxyMode":"direct"}`), nil},
	// Firefox: idem, e confiar no certificado da página de bloqueio (que está no Windows).
	{`SOFTWARE\Policies\Mozilla\Firefox\DNSOverHTTPS`, "Enabled", nil, num(0)},
	{`SOFTWARE\Policies\Mozilla\Firefox\DNSOverHTTPS`, "Locked", nil, num(1)},
	{`SOFTWARE\Policies\Mozilla\Firefox\Proxy`, "Mode", txt("none"), nil},
	{`SOFTWARE\Policies\Mozilla\Firefox\Proxy`, "Locked", nil, num(1)},
	{`SOFTWARE\Policies\Mozilla\Firefox\Certificates`, "ImportEnterpriseRoots", nil, num(1)},
}

func PoliticasNavegadores() []error {
	var erros []error
	for _, v := range politicas {
		k, _, err := registry.CreateKey(registry.LOCAL_MACHINE, v.caminho, registry.SET_VALUE)
		if err != nil {
			erros = append(erros, fmt.Errorf("%s: %w", v.caminho, err))
			continue
		}
		if v.texto != nil {
			err = k.SetStringValue(v.nome, *v.texto)
		} else {
			err = k.SetDWordValue(v.nome, *v.numero)
		}
		k.Close()
		if err != nil {
			erros = append(erros, fmt.Errorf("%s\\%s: %w", v.caminho, v.nome, err))
		}
	}
	return erros
}

// RemoverPoliticasNavegadores: só os valores que o Radar VPN pôs.
func RemoverPoliticasNavegadores() {
	for _, v := range politicas {
		if k, err := registry.OpenKey(registry.LOCAL_MACHINE, v.caminho, registry.SET_VALUE); err == nil {
			_ = k.DeleteValue(v.nome)
			k.Close()
		}
	}
}

// DesligarInicializacaoRapida: com ela, "desligar" é hibernar e o Windows
// não avisa o desligamento — o registro de uso ficaria errado.
func DesligarInicializacaoRapida() error {
	k, _, err := registry.CreateKey(registry.LOCAL_MACHINE, `SYSTEM\CurrentControlSet\Control\Session Manager\Power`, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()
	return k.SetDWordValue("HiberbootEnabled", 0)
}

/* ── Programas de desvio ────────────────────────────────────────────── */

// Sempre fechados, em qualquer pasta: Tor, VPNs e proxys.
var proibidos = map[string]string{
	"tor.exe": "Tor", "obfs4proxy.exe": "Tor", "lyrebird.exe": "Tor", "snowflake-client.exe": "Tor",
	"psiphon3.exe": "Psiphon", "psiphon.exe": "Psiphon", "psiphon-tunnel-core.exe": "Psiphon",
	"lantern.exe": "Lantern", "openvpn.exe": "OpenVPN", "openvpn-gui.exe": "OpenVPN", "wireguard.exe": "WireGuard",
	"protonvpn.exe": "Proton VPN", "protonvpn.client.exe": "Proton VPN", "windscribe.exe": "Windscribe",
	"nordvpn.exe": "NordVPN", "expressvpn.exe": "ExpressVPN", "hotspotshield.exe": "Hotspot Shield",
	"hsscp.exe": "Hotspot Shield", "tunnelbear.exe": "TunnelBear", "warp-svc.exe": "Cloudflare WARP",
	"cloudflare warp.exe": "Cloudflare WARP", "urbanvpn.exe": "Urban VPN", "outline.exe": "Outline",
	"v2ray.exe": "V2Ray", "xray.exe": "Xray", "clash.exe": "Clash", "clash-verge.exe": "Clash",
	"shadowsocks.exe": "Shadowsocks", "hiddify.exe": "Hiddify", "nekoray.exe": "NekoRay", "sing-box.exe": "sing-box",
	"vpnclient.exe": "SoftEther", "hola.exe": "Hola", "betternet.exe": "Betternet", "ultrasurf.exe": "UltraSurf",
	// Opera tem VPN embutida.
	"opera.exe": "Opera (VPN embutida)", "opera_gx.exe": "Opera GX (VPN embutida)",
}

// Navegadores só valem instalados (Arquivos de Programas, ou o Chrome por usuário):
// a versão portátil (ex.: dentro do Tor Browser) escapa das regras dos navegadores.
var navegadores = map[string]bool{"chrome.exe": true, "msedge.exe": true, "firefox.exe": true, "brave.exe": true, "vivaldi.exe": true, "waterfox.exe": true, "librewolf.exe": true}

func caminhoPermitido(exe, caminho string) bool {
	c := strings.ToLower(caminho)
	for _, base := range []string{os.Getenv("ProgramFiles"), os.Getenv("ProgramFiles(x86)"), os.Getenv("ProgramW6432")} {
		if base != "" && strings.HasPrefix(c, strings.ToLower(base)+`\`) {
			return true
		}
	}
	// Chrome e Brave instalados só para o usuário (sem administrador) seguem as regras do sistema.
	return strings.Contains(c, `\appdata\local\google\chrome\application\`) || strings.Contains(c, `\appdata\local\bravesoftware\brave-browser\application\`)
}

func (w *Windows) VigiarProcessos(ctx context.Context, aoDetectar func(programa, caminho, descricao string)) {
	t := time.NewTicker(3 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
		snap, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
		if err != nil {
			continue
		}
		var e windows.ProcessEntry32
		e.Size = uint32(unsafe.Sizeof(e))
		for err = windows.Process32First(snap, &e); err == nil; err = windows.Process32Next(snap, &e) {
			nome := strings.ToLower(windows.UTF16ToString(e.ExeFile[:]))
			descricao, proibido := proibidos[nome]
			if !proibido && !navegadores[nome] {
				continue
			}
			caminho := caminhoDoProcesso(e.ProcessID)
			if !proibido {
				if caminho == "" || caminhoPermitido(nome, caminho) {
					continue
				}
				descricao = "navegador portátil (fora das regras)"
			}
			if h, err := windows.OpenProcess(windows.PROCESS_TERMINATE, false, e.ProcessID); err == nil {
				_ = windows.TerminateProcess(h, 1)
				windows.CloseHandle(h)
			}
			chave := nome + "|" + caminho
			w.mu.Lock()
			ultimo := w.avisados[chave]
			novo := time.Since(ultimo) > 15*time.Minute
			if novo {
				w.avisados[chave] = time.Now()
			}
			w.mu.Unlock()
			if novo {
				aoDetectar(nome, caminho, descricao)
			}
		}
		windows.CloseHandle(snap)
	}
}

func caminhoDoProcesso(pid uint32) string {
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
	if err != nil {
		return ""
	}
	defer windows.CloseHandle(h)
	buf := make([]uint16, 1024)
	tam := uint32(len(buf))
	if err := windows.QueryFullProcessImageName(h, 0, &buf[0], &tam); err != nil {
		return ""
	}
	return windows.UTF16ToString(buf[:tam])
}
