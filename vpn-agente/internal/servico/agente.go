// Package servico é o Radar VPN rodando: horário, avisos, desligamento,
// filtro de sites e conversa com o Radar.
package servico

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sync"
	"time"

	"radarvpn/internal/comum"
	"radarvpn/internal/eventos"
	"radarvpn/internal/filtro"
	"radarvpn/internal/horario"
	"radarvpn/internal/paginas"
	"radarvpn/internal/radar"
	"radarvpn/internal/relogio"
)

// Config fica em config.json, na pasta do agente (só sistema e administradores leem).
type Config struct {
	Radar       string    `json:"radar"`
	Token       string    `json:"token"`
	InstaladoEm time.Time `json:"instaladoEm"`
	// Diferença da hora do Radar para a da máquina, em ms (sobrevive ao reinício).
	DiferencaMs int64 `json:"diferencaMs"`
}

func LerConfig(pasta string) (Config, error) {
	var c Config
	b, err := os.ReadFile(filepath.Join(pasta, "config.json"))
	if err != nil {
		return c, err
	}
	err = json.Unmarshal(b, &c)
	if c.Radar == "" {
		c.Radar = comum.RadarURL
	}
	return c, err
}

func SalvarConfig(pasta string, c Config) error {
	b, _ := json.MarshalIndent(c, "", "  ")
	tmp := filepath.Join(pasta, "config.json.novo")
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(pasta, "config.json"))
}

// Depois da instalação, um tempo sem cobrar o horário (quem instala à noite não vê a máquina desligar no meio).
const carenciaInstalacao = 15 * time.Minute

// Avisos antes do desligamento, do mais perto ao mais longe: vale o primeiro
// cuja janela contém o agora (senão o de 10 min esconderia os de 5 e de 1).
var avisosAntes = []time.Duration{time.Minute, 5 * time.Minute, 10 * time.Minute}

type Agente struct {
	sis    Sistema
	pasta  string
	cfg    Config
	rel    *relogio.Relogio
	up     *filtro.Upstream
	cli    *radar.Cliente
	filtro *filtro.Filtro
	listas *filtro.Listas
	fila   *eventos.Fila

	mu           sync.Mutex
	pol          *radar.Politica
	etag         string
	versaoFiltro string
	// Fora do horário: desliga em `foraAte` (contagem curta, depois de religar).
	foraAte     time.Time
	foraMotivo  string
	// O último desligamento programado visto enquanto ainda era horário:
	// chegada a hora, a máquina desliga na hora (sem nova contagem).
	desligamentoMarcado time.Time
	avisados    map[string]bool
	desligando  bool
	aposRetomar time.Time
	ultimaJanela time.Time
	tipoAviso    string
	pedidoTempo  *pedidoLocal
	liberacaoAvisada string

	sincronizar chan struct{}
	enviar      chan struct{}
}

type pedidoLocal struct {
	Minutos int       `json:"minutos"`
	Status  string    `json:"status"`
	Em      time.Time `json:"-"`
}

func Novo(sis Sistema, pasta string) (*Agente, error) {
	cfg, err := LerConfig(pasta)
	if err != nil {
		return nil, fmt.Errorf("configuração não encontrada (a máquina foi instalada?): %w", err)
	}
	if cfg.Token == "" {
		return nil, errors.New("máquina sem token: reinstale com um código do Radar")
	}
	up := filtro.NovoUpstream()
	a := &Agente{
		sis: sis, pasta: pasta, cfg: cfg,
		rel:         relogio.Novo(time.Duration(cfg.DiferencaMs) * time.Millisecond),
		up:          up,
		cli:         &radar.Cliente{Base: cfg.Radar, Token: cfg.Token, HTTP: up.ClienteHTTP(20 * time.Second)},
		filtro:      filtro.NovoFiltro(),
		listas:      &filtro.Listas{Pasta: filepath.Join(pasta, "listas"), HTTP: up.ClienteHTTP(3 * time.Minute)},
		fila:        eventos.Abrir(filepath.Join(pasta, "eventos.jsonl")),
		avisados:    map[string]bool{},
		sincronizar: make(chan struct{}, 1),
		enviar:      make(chan struct{}, 1),
	}
	// Política guardada: vale até falar com o Radar (sem internet, o horário e o filtro continuam).
	if b, err := os.ReadFile(filepath.Join(pasta, "politica.json")); err == nil {
		var p radar.Politica
		if json.Unmarshal(b, &p) == nil {
			a.pol = &p
		}
	}
	return a, nil
}

func (a *Agente) agora() time.Time { return a.rel.Agora() }

func (a *Agente) registrar(tipo string, detalhe map[string]any) {
	a.fila.Registrar(tipo, a.agora(), detalhe)
	select {
	case a.enviar <- struct{}{}:
	default:
	}
}

func (a *Agente) pedirSincronia() {
	select {
	case a.sincronizar <- struct{}{}:
	default:
	}
}

/* ── Estado de "estava rodando" (para saber se a máquina desligou sem o procedimento) ── */

type estadoArq struct {
	Rodando     bool      `json:"rodando"`
	UltimoSinal time.Time `json:"ultimoSinal"`
}

func (a *Agente) gravarEstado(rodando bool) {
	b, _ := json.Marshal(estadoArq{Rodando: rodando, UltimoSinal: a.agora()})
	_ = os.WriteFile(filepath.Join(a.pasta, "estado.json"), b, 0o600)
}

func (a *Agente) lerEstado() (estadoArq, bool) {
	var e estadoArq
	b, err := os.ReadFile(filepath.Join(a.pasta, "estado.json"))
	if err != nil {
		return e, false
	}
	return e, json.Unmarshal(b, &e) == nil
}

/* ── Rodar ──────────────────────────────────────────────────────────── */

// Rodar até o contexto acabar. `endDNS`/`endHTTP`/`endHTTPS` são as portas
// locais (no Windows: 127.0.0.1:53, :80 e :443).
func (a *Agente) Rodar(ctx context.Context, endDNS []string, endHTTP, endHTTPS string) error {
	ligouAgora := a.sis.TempoLigado() < 10*time.Minute
	if e, ok := a.lerEstado(); ok && e.Rodando && ligouAgora {
		a.fila.Registrar("desligou_inesperado", e.UltimoSinal, nil)
	}
	if ligouAgora {
		a.registrar("ligou", map[string]any{"windows": a.sis.VersaoWindows()})
	} else {
		a.registrar("agente_iniciado", map[string]any{"versao": comum.Versao})
	}
	a.gravarEstado(true)

	// Filtro: com as listas guardadas na hora; atualizadas em segundo plano.
	a.montarFiltro(false)
	ca, novo, err := filtro.CarregarOuCriarCA(a.pasta)
	if err != nil {
		log.Printf("certificado: %v", err)
	} else if novo {
		log.Printf("certificado novo criado (instale com o instalador)")
	}
	dns := &filtro.ServidorDNS{Filtro: a.filtro, Upstream: a.up, Enderecos: endDNS}
	dnsLocal := true
	if err := dns.Rodar(ctx); err != nil {
		// Sem o DNS local, não aponta a máquina para ele (a internet pararia).
		log.Printf("dns: %v", err)
		dnsLocal = false
	}
	if ca != nil {
		pb := &filtro.PaginaBloqueio{
			Filtro: a.filtro, CA: ca, Logo: paginas.Logo,
			HTML: func(site string, d filtro.Decisao) []byte {
				if d.Categoria != nil {
					return paginas.Bloqueio(site, d.Categoria.Nome, d.Categoria.Icone)
				}
				return paginas.Bloqueio(site, "", "")
			},
			Pedir: func(site, motivo string) error {
				err := a.cli.Pedir("site", site, 0, motivo)
				if err == nil {
					a.pedirSincronia()
				}
				return err
			},
		}
		if err := pb.Rodar(ctx, endHTTP, endHTTPS); err != nil {
			log.Printf("página de bloqueio: %v", err)
		}
	}
	go a.servirTelas(ctx)

	for _, e := range a.sis.AplicarProtecoes(dnsLocal) {
		log.Printf("proteção: %v", e)
	}
	go a.sis.VigiarProcessos(ctx, func(programa, caminho, descricao string) {
		a.registrar("desvio_bloqueado", map[string]any{"programa": programa, "caminho": caminho, "descricao": descricao})
	})

	// Primeira conversa com o Radar (até 10 s): hora certa e liberações recentes.
	c, cancelar := context.WithTimeout(ctx, 10*time.Second)
	a.sincronizarAgora(c)
	cancelar()

	// Ligou fora do horário?
	if ligouAgora {
		a.conferirReligar("religou")
	}

	go a.lacoEnvio(ctx)
	go a.lacoSincronia(ctx)
	go a.lacoListas(ctx)

	tique := time.NewTicker(time.Second)
	defer tique.Stop()
	var n int
	fuso := a.sis.Fuso()
	for {
		select {
		case <-ctx.Done():
			return nil
		case <-tique.C:
		}
		n++
		a.conferirHorario()
		if n%5 == 0 && time.Since(a.aposRetomar) > 30*time.Second {
			if pulo := a.rel.Pulo(2 * time.Minute); pulo != 0 {
				a.registrar("hora_alterada", map[string]any{"segundos": int(pulo.Seconds()), "descricao": fmt.Sprintf("relógio mudou %s", pulo.Round(time.Second))})
				a.pedirSincronia()
			}
		}
		if n%30 == 0 {
			if f := a.sis.Fuso(); f != fuso {
				a.registrar("fuso_alterado", map[string]any{"de": fuso, "para": f, "descricao": fmt.Sprintf("%s → %s", fuso, f)})
				fuso = f
			}
			a.gravarEstado(true)
		}
		if n%60 == 0 {
			// Uma placa de rede nova (Wi-Fi, celular roteando…) recebe o DNS do agente.
			for _, e := range a.sis.AplicarProtecoes(dnsLocal) {
				log.Printf("proteção: %v", e)
			}
		}
	}
}

/* ── Horário ────────────────────────────────────────────────────────── */

func (a *Agente) regra() (horario.Regra, int) {
	a.mu.Lock()
	defer a.mu.Unlock()
	r := horario.Regra{Inicio: "06:00", Fim: "18:10"}
	seg := 25
	if a.pol != nil {
		if a.pol.Horario.Inicio != "" {
			r.Inicio, r.Fim = a.pol.Horario.Inicio, a.pol.Horario.Fim
		}
		if a.pol.Horario.SegundosReligar > 0 {
			seg = a.pol.Horario.SegundosReligar
		}
		r.LiberadoAte = a.pol.LiberadoAteHora()
	}
	return r, seg
}

func (a *Agente) emCarencia() bool {
	return !a.cfg.InstaladoEm.IsZero() && time.Since(a.cfg.InstaladoEm) < carenciaInstalacao
}

// Ligou (ou voltou da suspensão) fora do horário: desliga em poucos segundos e avisa o André.
func (a *Agente) conferirReligar(motivo string) {
	r, seg := a.regra()
	agora := a.agora()
	if r.Permitido(agora) || a.emCarencia() {
		return
	}
	a.mu.Lock()
	a.foraAte = time.Now().Add(time.Duration(seg) * time.Second)
	a.foraMotivo = motivo
	a.mu.Unlock()
	a.registrar("religou_fora_do_horario", map[string]any{
		"descricao": fmt.Sprintf("às %s; desligada em %d s", agora.In(comum.Brasilia).Format("15:04"), seg),
	})
	a.abrirAviso("fora", true)
}

func (a *Agente) conferirHorario() {
	a.mu.Lock()
	if a.desligando {
		a.mu.Unlock()
		return
	}
	foraAte := a.foraAte
	a.mu.Unlock()
	r, seg := a.regra()
	agora := a.agora()

	if !foraAte.IsZero() {
		// Chegou liberação durante a contagem: segue a vida.
		if r.Permitido(agora) {
			a.mu.Lock()
			a.foraAte = time.Time{}
			a.mu.Unlock()
			a.abrirAviso("liberado", false)
			return
		}
		if time.Now().After(foraAte) {
			a.desligar("fora_do_horario")
		}
		return
	}
	d := r.Desligamento(agora)
	if !d.IsZero() {
		a.mu.Lock()
		a.desligamentoMarcado = d
		a.mu.Unlock()
	}
	if d.IsZero() {
		a.mu.Lock()
		marcado := a.desligamentoMarcado
		a.mu.Unlock()
		// Chegou a hora marcada (o fim do expediente ou da liberação): desliga agora.
		if !marcado.IsZero() && !agora.Before(marcado) && agora.Sub(marcado) < 10*time.Minute {
			a.registrar("desligamento_programado", map[string]any{"descricao": "fim do expediente às " + marcado.In(comum.Brasilia).Format("15:04")})
			a.desligar("fim_do_expediente")
			return
		}
		// Instalada há pouco, fora do horário: deixa terminar a instalação.
		if a.emCarencia() {
			return
		}
		// Ficou fora do horário com a máquina ligada (liberação encerrada no meio da noite, por exemplo):
		// contagem curta, com aviso — sem alerta de "religou".
		a.mu.Lock()
		a.foraAte = time.Now().Add(time.Duration(maximo(seg, 60)) * time.Second)
		a.foraMotivo = "fim"
		a.mu.Unlock()
		a.abrirAviso("fim", true)
		return
	}
	for _, antes := range avisosAntes {
		chave := fmt.Sprintf("%d-%d", d.Unix(), antes)
		if agora.After(d.Add(-antes)) && agora.Before(d) {
			a.mu.Lock()
			ja := a.avisados[chave]
			a.avisados[chave] = true
			a.mu.Unlock()
			if !ja {
				a.abrirAviso("fim", antes == time.Minute)
				a.pedirSincronia()
			}
			break
		}
	}
	if !agora.Before(d) {
		a.registrar("desligamento_programado", map[string]any{"descricao": "fim do expediente às " + d.In(comum.Brasilia).Format("15:04")})
		a.desligar("fim_do_expediente")
	}
}

func maximo(a, b int) int {
	if a > b {
		return a
	}
	return b
}

func (a *Agente) desligar(motivo string) {
	a.mu.Lock()
	if a.desligando {
		a.mu.Unlock()
		return
	}
	a.desligando = true
	a.mu.Unlock()
	a.gravarEstado(false)
	// Tenta mandar o registro antes (no máximo 4 s).
	c, cancelar := context.WithTimeout(context.Background(), 4*time.Second)
	a.enviarEventos(c)
	cancelar()
	log.Printf("desligando: %s", motivo)
	espera := 2 * time.Minute
	if err := a.sis.Desligar(motivo); err != nil {
		// Não deu: o André fica sabendo, e tenta de novo em 30 s.
		log.Printf("desligar: %v", err)
		a.registrar("desligamento_falhou", map[string]any{"descricao": err.Error()})
		espera = 30 * time.Second
	}
	// Se a máquina ainda estiver de pé depois da espera, tenta de novo.
	go func() {
		time.Sleep(espera)
		a.mu.Lock()
		a.desligando = false
		a.mu.Unlock()
	}()
}

// abrirAviso na tela de quem está usando. `forcar` abre mesmo com uma janela aberta há pouco.
func (a *Agente) abrirAviso(tipo string, forcar bool) {
	a.mu.Lock()
	a.tipoAviso = tipo
	aberta := time.Since(a.ultimaJanela) < 9*time.Second
	a.mu.Unlock()
	if aberta && !forcar {
		return // a janela já aberta se atualiza sozinha
	}
	url := fmt.Sprintf("http://127.0.0.1:%d/aviso", comum.PortaUI)
	if err := a.sis.MostrarJanela(url, 560, 700); err != nil {
		log.Printf("janela: %v", err)
		titulo, texto := "Radar VPN", "A máquina vai desligar no fim do expediente. Salve seus arquivos."
		if tipo == "fora" {
			texto = "Fora do horário de uso: esta máquina vai desligar em instantes."
		}
		go a.sis.Mensagem(titulo, texto, 30)
	}
}

/* ── Hooks do Windows (sessão, energia, desligamento) ───────────────── */

// Sessao: entrou, saiu, bloqueou, desbloqueou.
func (a *Agente) Sessao(tipo, usuario string) {
	det := map[string]any{}
	if usuario != "" {
		det["usuarioWindows"] = usuario
	}
	a.registrar(tipo, det)
}

func (a *Agente) Suspendendo() {
	a.registrar("suspendeu", nil)
	a.gravarEstado(false)
	c, cancelar := context.WithTimeout(context.Background(), 3*time.Second)
	a.enviarEventos(c)
	cancelar()
}

func (a *Agente) Retomou() {
	a.rel.Reiniciar()
	a.mu.Lock()
	a.aposRetomar = time.Now()
	a.desligando = false
	a.mu.Unlock()
	a.registrar("retomou", nil)
	a.gravarEstado(true)
	c, cancelar := context.WithTimeout(context.Background(), 8*time.Second)
	a.sincronizarAgora(c)
	cancelar()
	a.conferirReligar("retomou")
}

// Parado: um administrador parou o serviço (fica registrado, como alerta).
func (a *Agente) Parado() {
	a.registrar("agente_parado", nil)
	a.gravarEstado(false)
	c, cancelar := context.WithTimeout(context.Background(), 4*time.Second)
	a.enviarEventos(c)
	cancelar()
}

// Desligando: o Windows avisou que vai desligar (pelo botão ou pelo agente).
func (a *Agente) Desligando() {
	a.mu.Lock()
	programado := a.desligando
	a.mu.Unlock()
	if !programado {
		a.registrar("desligou", nil)
	} else {
		a.fila.Registrar("desligou", a.agora(), map[string]any{"pelo": "Radar VPN"})
	}
	a.gravarEstado(false)
	c, cancelar := context.WithTimeout(context.Background(), 4*time.Second)
	a.enviarEventos(c)
	cancelar()
}

/* ── Conversa com o Radar ───────────────────────────────────────────── */

func (a *Agente) sincronizarAgora(ctx context.Context) {
	a.mu.Lock()
	etag := a.etag
	if a.pol == nil {
		etag = ""
	}
	a.mu.Unlock()
	type res struct {
		p    *radar.Politica
		etag string
		hora time.Time
		err  error
	}
	ch := make(chan res, 1)
	go func() {
		p, e, h, err := a.cli.BuscarPolitica(etag)
		ch <- res{p, e, h, err}
	}()
	var r res
	select {
	case <-ctx.Done():
		return
	case r = <-ch:
	}
	if !r.hora.IsZero() {
		dif := a.rel.Sincronizar(r.hora)
		if d := dif.Milliseconds() - a.cfg.DiferencaMs; d > 5000 || d < -5000 {
			a.cfg.DiferencaMs = dif.Milliseconds()
			_ = SalvarConfig(a.pasta, a.cfg)
		}
	}
	if r.err != nil {
		if errors.Is(r.err, radar.ErrNaoAutorizado) {
			log.Printf("o Radar não reconhece mais esta máquina (desativada?)")
		}
		return
	}
	if r.p == nil {
		return
	}
	a.mu.Lock()
	a.pol, a.etag = r.p, r.etag
	a.atualizarPedidoTempo(r.p)
	liberado := r.p.LiberadoAte
	a.mu.Unlock()
	if b, err := json.Marshal(r.p); err == nil {
		_ = os.WriteFile(filepath.Join(a.pasta, "politica.json"), b, 0o600)
	}
	// Liberação nova de horário: avisa uma vez na tela.
	if liberado != nil && *liberado != a.liberacaoAvisada {
		if a.liberacaoAvisada != "" || a.pedidoTempoAprovado() {
			a.abrirAviso("liberado", true)
		}
		a.liberacaoAvisada = *liberado
	}
	if a.versaoDasListas() != a.versaoFiltro {
		go a.montarFiltro(false)
	}
}

func (a *Agente) pedidoTempoAprovado() bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.pedidoTempo != nil && a.pedidoTempo.Status == "aprovado"
}

// O pedido de tempo mais recente feito daqui: o status vem na política.
func (a *Agente) atualizarPedidoTempo(p *radar.Politica) {
	if a.pedidoTempo == nil {
		return
	}
	for _, pd := range p.Pedidos {
		if pd.Tipo == "tempo" {
			a.pedidoTempo.Status = pd.Status
			if pd.Minutos != nil {
				a.pedidoTempo.Minutos = *pd.Minutos
			}
			return
		}
	}
}

func (a *Agente) lacoSincronia(ctx context.Context) {
	for {
		espera := time.Minute
		r, _ := a.regra()
		d := r.Desligamento(a.agora())
		a.mu.Lock()
		pendente := a.pedidoTempo != nil && a.pedidoTempo.Status == "pendente"
		fora := !a.foraAte.IsZero()
		a.mu.Unlock()
		// Perto do desligamento, com pedido esperando resposta ou em contagem: pergunta mais vezes.
		if pendente || fora || (!d.IsZero() && time.Until(d) < 15*time.Minute) {
			espera = 10 * time.Second
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(espera):
		case <-a.sincronizar:
		}
		c, cancelar := context.WithTimeout(ctx, 20*time.Second)
		a.sincronizarAgora(c)
		cancelar()
	}
}

func (a *Agente) lacoEnvio(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(30 * time.Second):
		case <-a.enviar:
			time.Sleep(time.Second) // junta eventos que chegam juntos
		}
		c, cancelar := context.WithTimeout(ctx, 20*time.Second)
		a.enviarEventos(c)
		cancelar()
	}
}

func (a *Agente) enviarEventos(ctx context.Context) {
	for ctx.Err() == nil {
		lote := a.fila.Pendentes(200)
		if len(lote) == 0 {
			return
		}
		feito := make(chan error, 1)
		go func() { feito <- a.cli.EnviarEventos(lote) }()
		select {
		case <-ctx.Done():
			return
		case err := <-feito:
			if err != nil {
				return
			}
			a.fila.Confirmar(len(lote))
		}
	}
}

/* ── Filtro de sites ────────────────────────────────────────────────── */

func (a *Agente) versaoDasListas() string {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.pol == nil {
		return ""
	}
	b, _ := json.Marshal([]any{a.pol.Categorias, a.pol.Liberar, a.pol.Bloquear})
	return hash(b)
}

func hash(b []byte) string {
	var h uint64 = 1469598103934665603
	for _, c := range b {
		h ^= uint64(c)
		h *= 1099511628211
	}
	return fmt.Sprintf("%016x", h)
}

var montando sync.Mutex

// montarFiltro com as listas da política (cópias guardadas; `forcar` baixa de novo).
func (a *Agente) montarFiltro(forcar bool) {
	montando.Lock()
	defer montando.Unlock()
	a.mu.Lock()
	pol := a.pol
	a.mu.Unlock()
	if pol == nil {
		return
	}
	versao := a.versaoDasListas()
	m := filtro.Montagem{Liberar: pol.Liberar, Bloquear: pol.Bloquear}
	inicio := time.Now()
	for _, c := range pol.Categorias {
		m.Infos = append(m.Infos, filtro.InfoCategoria{ID: c.ID, Nome: c.Nome, Icone: c.Icone})
		dominios := append([]string{}, c.Dominios...)
		for _, url := range c.Fontes {
			d, err := a.listas.Dominios(url, forcar)
			if err != nil {
				log.Printf("lista %s: %v", url, err)
				continue
			}
			dominios = append(dominios, d...)
		}
		m.Dominios = append(m.Dominios, dominios)
	}
	n := a.filtro.Trocar(m)
	a.versaoFiltro = versao
	log.Printf("filtro montado: %d sites em %d categorias (%s)", n, len(m.Infos), time.Since(inicio).Round(time.Millisecond))
}

func (a *Agente) lacoListas(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(6 * time.Hour):
		}
		a.montarFiltro(false) // baixa de novo as que passaram de um dia
	}
}
