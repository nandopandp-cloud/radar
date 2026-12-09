//go:build windows

// "Instalar Radar VPN.exe": as telas (no Edge, sem barra de endereço) rodam
// como o usuário; a instalação em si roda numa cópia com administrador, que
// o Windows pede ao clicar em Instalar.
package main

import (
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"

	"radarvpn/internal/comum"
	"radarvpn/internal/instalacao"
	"radarvpn/internal/paginas"
	"radarvpn/internal/sistema"
)

//go:embed carga/RadarVPN.exe
var agenteExe []byte

func main() {
	if len(os.Args) > 1 && os.Args[1] == "trabalhar" {
		trabalhar(os.Args[2:])
		return
	}
	telas()
}

/* ── A cópia com administrador ───────────────────────────────────────── */

func trabalhar(args []string) {
	var codigo, nome, arqProgresso string
	atualizar := false
	for i := 0; i < len(args); i++ {
		switch args[i] {
		case "--codigo":
			i++
			codigo = args[i]
		case "--nome":
			i++
			nome = args[i]
		case "--progresso":
			i++
			arqProgresso = args[i]
		case "--atualizar":
			atualizar = true
		}
	}
	informar := func(p instalacao.Progresso) {
		b, _ := json.Marshal(p)
		_ = os.WriteFile(arqProgresso+".novo", b, 0o644)
		_ = os.Rename(arqProgresso+".novo", arqProgresso)
	}
	if err := instalacao.Instalar(codigo, nome, atualizar, agenteExe, informar); err != nil {
		os.Exit(1)
	}
}

/* ── As telas ────────────────────────────────────────────────────────── */

var (
	mu           sync.Mutex
	ultimoSinal  = time.Now()
	arqProgresso string
)

func telas() {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		caixa("Radar VPN", "Não foi possível abrir o instalador: "+err.Error())
		return
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("content-type", "text/html; charset=utf-8")
		_, _ = w.Write(paginas.Instalador())
	})
	mux.HandleFunc("/logo.png", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("content-type", "image/png")
		_, _ = w.Write(paginas.Logo)
	})
	mux.HandleFunc("/info", func(w http.ResponseWriter, r *http.Request) {
		nome, _ := os.Hostname()
		instalada, _ := os.ReadFile(filepath.Join(comum.PastaPrograma(), "versao.txt"))
		_, errExe := os.Stat(filepath.Join(comum.PastaPrograma(), "RadarVPN.exe"))
		responder(w, 200, map[string]any{
			"versao": comum.Versao, "maquina": nome, "instalado": errExe == nil,
			"versaoInstalada": strings.TrimSpace(string(instalada)),
		})
	})
	mux.HandleFunc("/instalar", instalar)
	mux.HandleFunc("/progresso", func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		arq := arqProgresso
		mu.Unlock()
		if b, err := os.ReadFile(arq); err == nil && arq != "" {
			w.Header().Set("content-type", "application/json")
			_, _ = w.Write(b)
			return
		}
		passos := instalacao.PassosIniciais()
		passos[0].Estado = "agora"
		responder(w, 200, instalacao.Progresso{Passos: passos})
	})
	mux.HandleFunc("/vivo", func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		ultimoSinal = time.Now()
		mu.Unlock()
		w.WriteHeader(204)
	})
	mux.HandleFunc("/fechar", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(204)
		go func() { time.Sleep(300 * time.Millisecond); os.Exit(0) }()
	})
	go func() { _ = http.Serve(ln, soLocal(mux)) }()

	url := fmt.Sprintf("http://%s/", ln.Addr().String())
	if err := abrir(url); err != nil {
		caixa("Radar VPN", "Não encontrei o Microsoft Edge para mostrar o instalador.\n\nAbra no navegador: "+url)
	}
	// Fecharam a janela: o instalador sai sozinho.
	for {
		time.Sleep(5 * time.Second)
		mu.Lock()
		parado := time.Since(ultimoSinal)
		mu.Unlock()
		if parado > 2*time.Minute {
			return
		}
	}
}

func soLocal(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.Host, "127.0.0.1:") {
			http.Error(w, "proibido", 403)
			return
		}
		h.ServeHTTP(w, r)
	})
}

func responder(w http.ResponseWriter, codigo int, v any) {
	w.Header().Set("content-type", "application/json")
	w.WriteHeader(codigo)
	_ = json.NewEncoder(w).Encode(v)
}

func instalar(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(405)
		return
	}
	var corpo struct {
		Codigo    string `json:"codigo"`
		Nome      string `json:"nome"`
		Atualizar bool   `json:"atualizar"`
	}
	_ = json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&corpo)
	arq := filepath.Join(os.TempDir(), fmt.Sprintf("radarvpn-instalacao-%d.json", time.Now().UnixNano()))
	args := []string{"trabalhar", "--progresso", arq}
	if corpo.Atualizar {
		args = append(args, "--atualizar")
	} else {
		args = append(args, "--codigo", corpo.Codigo, "--nome", corpo.Nome)
	}
	if err := comoAdministrador(args); err != nil {
		msg := "Não foi possível começar: " + err.Error()
		if errors.Is(err, windows.ERROR_CANCELLED) {
			msg = "A instalação precisa da senha de administrador do Windows."
		}
		responder(w, 400, map[string]string{"erro": msg})
		return
	}
	mu.Lock()
	arqProgresso = arq
	mu.Unlock()
	responder(w, 200, map[string]bool{"ok": true})
}

// comoAdministrador: o Windows mostra o pedido de senha (UAC).
func comoAdministrador(args []string) error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	partes := make([]string, len(args))
	for i, a := range args {
		partes[i] = syscall.EscapeArg(a)
	}
	return windows.ShellExecute(0, windows.StringToUTF16Ptr("runas"), windows.StringToUTF16Ptr(exe),
		windows.StringToUTF16Ptr(strings.Join(partes, " ")), nil, windows.SW_HIDE)
}

func abrir(url string) error {
	edge := sistema.CaminhoEdge()
	if edge == "" {
		return errors.New("sem Edge")
	}
	cmd := exec.Command(edge, "--app="+url, "--window-size=620,780", "--new-window", "--no-first-run", "--no-default-browser-check")
	return cmd.Start()
}

var procMessageBoxW = windows.NewLazySystemDLL("user32.dll").NewProc("MessageBoxW")

func caixa(titulo, texto string) {
	t, _ := windows.UTF16PtrFromString(titulo)
	m, _ := windows.UTF16PtrFromString(texto)
	procMessageBoxW.Call(0, uintptr(unsafe.Pointer(m)), uintptr(unsafe.Pointer(t)), 0x40)
}
