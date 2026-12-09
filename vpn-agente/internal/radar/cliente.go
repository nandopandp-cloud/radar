// Package radar fala com o Radar (/api/vpn/agente/*).
package radar

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"

	"radarvpn/internal/comum"
)

type Categoria struct {
	ID       string   `json:"id"`
	Nome     string   `json:"nome"`
	Icone    string   `json:"icone"`
	Fontes   []string `json:"fontes"`
	Dominios []string `json:"dominios"`
}

type Pedido struct {
	ID           string  `json:"id"`
	Tipo         string  `json:"tipo"`
	Dominio      *string `json:"dominio"`
	Minutos      *int    `json:"minutos"`
	Status       string  `json:"status"`
	RespondidoEm *string `json:"respondidoEm"`
}

// Politica é o que o André decidiu para esta máquina.
type Politica struct {
	Versao  string `json:"versao"`
	Maquina struct {
		ID          string `json:"id"`
		Nome        string `json:"nome"`
		UsuarioNome string `json:"usuarioNome"`
	} `json:"maquina"`
	Horario struct {
		Inicio          string `json:"inicio"`
		Fim             string `json:"fim"`
		Fuso            string `json:"fuso"`
		SegundosReligar int    `json:"segundosReligar"`
	} `json:"horario"`
	LiberadoAte *string `json:"liberadoAte"`
	Perfil      *struct {
		ID   string `json:"id"`
		Nome string `json:"nome"`
	} `json:"perfil"`
	Categorias []Categoria `json:"categorias"`
	Liberar    []string    `json:"liberar"`
	Bloquear   []string    `json:"bloquear"`
	Pedidos    []Pedido    `json:"pedidos"`
}

// LiberadoAteHora: a liberação de horário, se houver.
func (p *Politica) LiberadoAteHora() *time.Time {
	if p == nil || p.LiberadoAte == nil {
		return nil
	}
	t, err := time.Parse(time.RFC3339Nano, *p.LiberadoAte)
	if err != nil {
		return nil
	}
	return &t
}

type Evento struct {
	ID      string         `json:"id"`
	Tipo    string         `json:"tipo"`
	Em      time.Time      `json:"em"`
	Detalhe map[string]any `json:"detalhe,omitempty"`
}

type Cliente struct {
	Base  string
	Token string
	HTTP  *http.Client
}

var ErrNaoAutorizado = errors.New("máquina não autorizada no Radar")

func (c *Cliente) pedir(metodo, caminho string, corpo any, cab map[string]string) (*http.Response, error) {
	var r io.Reader
	if corpo != nil {
		b, err := json.Marshal(corpo)
		if err != nil {
			return nil, err
		}
		r = bytes.NewReader(b)
	}
	req, err := http.NewRequest(metodo, c.Base+caminho, r)
	if err != nil {
		return nil, err
	}
	if corpo != nil {
		req.Header.Set("content-type", "application/json")
	}
	if c.Token != "" {
		req.Header.Set("authorization", "Bearer "+c.Token)
	}
	req.Header.Set("x-radar-vpn-versao", comum.Versao)
	req.Header.Set("user-agent", "RadarVPN/"+comum.Versao)
	for k, v := range cab {
		req.Header.Set(k, v)
	}
	res, err := c.HTTP.Do(req)
	if err != nil {
		return nil, err
	}
	if res.StatusCode == 401 {
		res.Body.Close()
		return nil, ErrNaoAutorizado
	}
	return res, nil
}

func erroDaResposta(res *http.Response) error {
	var e struct {
		Erro string `json:"erro"`
	}
	_ = json.NewDecoder(io.LimitReader(res.Body, 8192)).Decode(&e)
	if e.Erro != "" {
		return errors.New(e.Erro)
	}
	return fmt.Errorf("o Radar respondeu %d", res.StatusCode)
}

// Parear troca o código de instalação pelo token da máquina.
func (c *Cliente) Parear(codigo, nome, windows string) (string, *Politica, error) {
	res, err := c.pedir("POST", "/api/vpn/agente/parear", map[string]string{
		"codigo": codigo, "nome": nome, "windows": windows, "versao": comum.Versao,
	}, nil)
	if err != nil {
		return "", nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != 201 {
		return "", nil, erroDaResposta(res)
	}
	var r struct {
		Token    string    `json:"token"`
		Politica *Politica `json:"politica"`
	}
	if err := json.NewDecoder(res.Body).Decode(&r); err != nil {
		return "", nil, err
	}
	return r.Token, r.Politica, nil
}

// BuscarPolitica pergunta se algo mudou (etag). Sempre devolve a hora do Radar.
// `nova` é nula quando nada mudou (304).
func (c *Cliente) BuscarPolitica(etag string) (nova *Politica, novoEtag string, horaRadar time.Time, err error) {
	cab := map[string]string{}
	if etag != "" {
		cab["if-none-match"] = etag
	}
	inicio := time.Now()
	res, err := c.pedir("GET", "/api/vpn/agente/politica", nil, cab)
	if err != nil {
		return nil, "", time.Time{}, err
	}
	defer res.Body.Close()
	// Hora do Radar, descontando metade do tempo de ida e volta.
	if h, e := time.Parse(time.RFC3339Nano, res.Header.Get("x-radar-agora")); e == nil {
		horaRadar = h.Add(time.Since(inicio) / 2)
	}
	switch res.StatusCode {
	case 304:
		return nil, etag, horaRadar, nil
	case 200:
		var p Politica
		if err := json.NewDecoder(res.Body).Decode(&p); err != nil {
			return nil, "", horaRadar, err
		}
		return &p, res.Header.Get("etag"), horaRadar, nil
	default:
		return nil, "", horaRadar, erroDaResposta(res)
	}
}

func (c *Cliente) EnviarEventos(eventos []Evento) error {
	res, err := c.pedir("POST", "/api/vpn/agente/eventos", map[string]any{"eventos": eventos}, nil)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return erroDaResposta(res)
	}
	return nil
}

// Pedir: tipo "site" (dominio) ou "tempo" (minutos).
func (c *Cliente) Pedir(tipo, dominio string, minutos int, motivo string) error {
	corpo := map[string]any{"tipo": tipo, "motivo": motivo}
	if dominio != "" {
		corpo["dominio"] = dominio
	}
	if minutos > 0 {
		corpo["minutos"] = minutos
	}
	res, err := c.pedir("POST", "/api/vpn/agente/pedidos", corpo, nil)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 && res.StatusCode != 201 {
		return erroDaResposta(res)
	}
	return nil
}
