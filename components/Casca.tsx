'use client';

import { useEffect, useState } from 'react';
import { LogoRadar, MarcaRadar } from '@/components/Logo';
import {
  IconeBalao, IconeCalendario, IconeDuploEsquerda, IconeEquipe, IconeGrafico, IconeLampada,
  IconeEscudo, IconeLista, IconeMais, IconeMenu, IconePasta, IconeSair, IconeSino, IconeUsuario,
} from '@/components/icones';
import { Avatar } from '@/components/Avatar';
import { RodapeCreditos } from '@/components/RodapeCreditos';
import { useChat } from '@/components/chat/ProvedorChat';
import { ComStatus } from '@/components/chat/StatusChat';
import { apagarGuardados } from '@/lib/guardado-local';
import type { SessaoUI } from '@/lib/tipos';

export type Aba =
  | 'painel' | 'calendario' | 'demandas' | 'arquivos' | 'chat' | 'alertas' | 'equipe' | 'vpn' | 'perfil';

/** Preferência de barra recolhida, para reabrir o app do mesmo jeito. */
const CHAVE_RECOLHIDA = 'radar_barra_recolhida';

const ITENS: {
  id: Aba; rotulo: string; Icone: typeof IconeCalendario;
  soAdmin?: boolean; soDocumentos?: boolean; soChat?: boolean; soVpn?: boolean;
}[] = [
  { id: 'painel', rotulo: 'Dashboard', Icone: IconeGrafico, soAdmin: true },
  { id: 'calendario', rotulo: 'Calendário', Icone: IconeCalendario },
  { id: 'demandas', rotulo: 'Minhas demandas', Icone: IconeLista },
  { id: 'arquivos', rotulo: 'Documentos', Icone: IconePasta, soDocumentos: true },
  { id: 'chat', rotulo: 'Conversas', Icone: IconeBalao, soChat: true },
  { id: 'alertas', rotulo: 'Alertas', Icone: IconeSino, soAdmin: true },
  { id: 'equipe', rotulo: 'Equipe', Icone: IconeEquipe, soAdmin: true },
  { id: 'vpn', rotulo: 'Radar VPN', Icone: IconeEscudo, soVpn: true },
];

export function Casca({
  sessao,
  aba,
  aoTrocarAba,
  atrasadas,
  novas = 0,
  pendenciasVpn = 0,
  aoNovaDemanda,
  children,
}: {
  /** Demandas novas para a pessoa, ainda não abertas (selo em Calendário e Demandas). */
  novas?: number;
  /** Radar VPN: pedidos esperando resposta + alertas não vistos. */
  pendenciasVpn?: number;
  sessao: SessaoUI;
  aba: Aba;
  aoTrocarAba: (a: Aba) => void;
  atrasadas: number;
  aoNovaDemanda: () => void;
  children: React.ReactNode;
}) {
  const [menuAberto, setMenuAberto] = useState(false);
  const [recolhida, setRecolhida] = useState(false);

  /*
   * A preferência só é lida depois da montagem: no servidor não há
   * localStorage, e ler durante o render faria o HTML divergir do cliente.
   */
  useEffect(() => {
    try {
      setRecolhida(localStorage.getItem(CHAVE_RECOLHIDA) === '1');
    } catch {
      // Navegador sem storage (aba privada, cookies bloqueados): segue expandida.
    }
  }, []);

  function alternarRecolhida() {
    setRecolhida((atual) => {
      const proxima = !atual;
      try {
        localStorage.setItem(CHAVE_RECOLHIDA, proxima ? '1' : '0');
      } catch {
        // Sem storage a escolha vale só para esta sessão.
      }
      return proxima;
    });
  }

  const itens = ITENS.filter((i) => (
    (!i.soAdmin || sessao.perfil === 'ADMIN')
    && (!i.soDocumentos || Boolean(sessao.documentos))
    && (!i.soChat || Boolean(sessao.chat))
    && (!i.soVpn || Boolean(sessao.vpn))
  ));
  const chat = useChat();
  const naoLidas = chat?.ativo ? chat.naoLidas : 0;
  const cargo = sessao.perfil === 'ADMIN' ? 'Administrador' : 'Analista da MSA';

  const personificando = sessao.personificadoPor ?? null;

  /*
   * Barra inferior do celular: o botão de nova demanda fica no meio, com as
   * abas divididas dos dois lados. Admin tem as mesmas abas da sidebar;
   * analista, as dele e o perfil.
   */
  const abasInferiores: { id: Aba; rotulo: string; Icone: typeof IconeCalendario }[] =
    sessao.perfil === 'ADMIN'
      ? [
          { id: 'painel', rotulo: 'Dashboard', Icone: IconeGrafico },
          { id: 'calendario', rotulo: 'Calendário', Icone: IconeCalendario },
          { id: 'demandas', rotulo: 'Demandas', Icone: IconeLista },
          { id: 'equipe', rotulo: 'Equipe', Icone: IconeEquipe },
        ]
      : [
          { id: 'calendario', rotulo: 'Calendário', Icone: IconeCalendario },
          { id: 'demandas', rotulo: 'Demandas', Icone: IconeLista },
          ...(sessao.documentos
            ? [{ id: 'arquivos' as Aba, rotulo: 'Documentos', Icone: IconePasta }]
            : []),
          { id: 'perfil', rotulo: 'Perfil', Icone: IconeUsuario },
        ];
  const meio = Math.ceil(abasInferiores.length / 2);

  const abaInferior = ({ id, rotulo, Icone }: (typeof abasInferiores)[number]) => (
    <button
      key={id}
      className="barra-inferior-item"
      aria-current={aba === id}
      onClick={() => aoTrocarAba(id)}
    >
      <span className="barra-inferior-icone">
        <Icone size={22} />
        {novas > 0 && (id === 'calendario' || id === 'demandas') && (
          <span className="barra-inferior-badge" aria-label={`${novas} ${novas === 1 ? 'demanda nova' : 'demandas novas'}`}>
            {novas > 99 ? '99+' : novas}
          </span>
        )}
      </span>
      <span>{rotulo}</span>
    </button>
  );

  async function encerrarAcesso() {
    await fetch('/api/auth/encerrar-acesso', { method: 'POST' });
    window.location.href = '/login';
  }

  return (
    <div
      className={`casca${recolhida ? ' barra-recolhida' : ''}${
        personificando ? ' com-faixa-acesso' : ''
      }`}
    >
      {/* Faixa fixa no topo: enquanto ela estiver visível, tudo que for feito
          será registrado com o nome da pessoa personificada. */}
      {personificando && (
        <div className="faixa-acesso" role="status">
          <span className="faixa-acesso-texto">
            <strong>Você está na conta de {sessao.nome}.</strong> Acesso aberto por{' '}
            {personificando.nome}. Tudo que você fizer aqui será registrado como
            sendo desta pessoa.
          </span>
          <button className="faixa-acesso-sair" onClick={encerrarAcesso}>
            Encerrar acesso
          </button>
        </div>
      )}
      <aside className={`barra-lateral${menuAberto ? ' aberta' : ''}`}>
        <div className="barra-topo">
          {recolhida ? <LogoRadar size={34} /> : <MarcaRadar />}
          <button
            className="btn-recolher"
            onClick={alternarRecolhida}
            aria-label={recolhida ? 'Expandir menu' : 'Recolher menu'}
            aria-expanded={!recolhida}
            title={recolhida ? 'Expandir menu' : 'Recolher menu'}
          >
            <IconeDuploEsquerda size={17} />
          </button>
        </div>

        <nav className="navegacao">
          {itens.map(({ id, rotulo, Icone }) => {
            const nome = id === 'demandas' && sessao.perfil === 'ADMIN' ? 'Demandas' : rotulo;
            return (
              <button
                key={id}
                className="nav-item"
                aria-current={id === 'chat' ? Boolean(chat?.bandeja) : aba === id}
                onClick={() => {
                  // Conversas não é uma página: abre (ou minimiza) a bandeja sobre a tela atual.
                  if (id === 'chat') chat?.setBandeja((b) => !b);
                  else aoTrocarAba(id);
                  setMenuAberto(false);
                }}
                /* Recolhida, o rótulo some da tela: o title vira a única pista. */
                title={recolhida ? nome : undefined}
              >
                <span className="nav-icone-caixa"><Icone className="nav-icone" /></span>
                <span className="nav-rotulo">{nome}</span>
                {id === 'alertas' && atrasadas > 0 && (
                  <span className="nav-badge">{atrasadas}</span>
                )}
                {id === 'vpn' && pendenciasVpn > 0 && (
                  <span className="nav-badge" title="Pedidos e alertas do Radar VPN">{pendenciasVpn > 99 ? '99+' : pendenciasVpn}</span>
                )}
                {(id === 'calendario' || id === 'demandas') && novas > 0 && (
                  <span
                    className="nav-badge nav-badge-novas"
                    title={`${novas} ${novas === 1 ? 'demanda nova' : 'demandas novas'} para você`}
                    aria-label={`${novas} ${novas === 1 ? 'demanda nova' : 'demandas novas'}`}
                  >
                    {novas > 99 ? '99+' : novas}
                  </span>
                )}
                {id === 'chat' && naoLidas > 0 && (
                  <span className="nav-badge nav-badge-chat">{naoLidas > 99 ? '99+' : naoLidas}</span>
                )}
              </button>
            );
          })}
        </nav>

        {/* <div className="dica">
          <div className="dica-icone"><IconeLampada size={17} /></div>
          <div className="dica-titulo">Mantenha suas demandas em dia</div>
          <div className="dica-texto">
            Organização hoje, menos preocupações amanhã.
          </div>
        </div> */}

        <div className="barra-rodape">
          <button
            className="perfil-linha"
            aria-current={aba === 'perfil'}
            onClick={() => { aoTrocarAba('perfil'); setMenuAberto(false); }}
            title={recolhida ? sessao.nome : 'Minha conta'}
          >
            <ComStatus id={sessao.id}><Avatar nome={sessao.nome} avatar={sessao.avatar} /></ComStatus>
            <div className="perfil-texto">
              <div className="perfil-nome">{sessao.nome}</div>
              <div className="perfil-cargo">{cargo}</div>
            </div>
          </button>
          <button
            className="btn-sair-barra"
            title={recolhida ? 'Sair' : undefined}
            onClick={async () => {
              await fetch('/api/auth/logout', { method: 'POST' });
              await apagarGuardados();
              window.location.href = '/login';
            }}
          >
            <span className="nav-icone-caixa"><IconeSair className="nav-icone" /></span>
            <span className="nav-rotulo">Sair</span>
          </button>
        </div>
      </aside>

      {menuAberto && (
        <div className="veu" style={{ zIndex: 39 }} onClick={() => setMenuAberto(false)} />
      )}

      <div className="principal">
        {/* Só no celular, onde a sidebar vira gaveta aberta pelo menu. */}
        <header className="topo-celular">
          <button
            className="topo-celular-botao"
            onClick={() => setMenuAberto(true)}
            aria-label={naoLidas > 0 ? `Abrir menu (${naoLidas} mensagens não lidas)` : 'Abrir menu'}
          >
            <IconeMenu size={21} />
            {naoLidas > 0 && sessao.perfil === 'ADMIN' && <span className="topo-celular-ponto chat-ponto" />}
          </button>
          <MarcaRadar size={34} />
          <div className="topo-celular-acoes">
            {/* Admin já tem o sino aqui; para não espremer a marca, o aviso dele vai no menu. */}
            {sessao.chat && sessao.perfil !== 'ADMIN' && (
              <button
                className="topo-celular-botao"
                onClick={() => chat?.setBandeja(true)}
                aria-label={naoLidas > 0 ? `Conversas: ${naoLidas} não lidas` : 'Conversas'}
              >
                <IconeBalao size={20} />
                {naoLidas > 0 && <span className="topo-celular-ponto" />}
              </button>
            )}
            {sessao.perfil === 'ADMIN' && (
              <button
                className="topo-celular-botao"
                onClick={() => aoTrocarAba('alertas')}
                aria-label={atrasadas > 0 ? `Alertas: ${atrasadas} atrasadas` : 'Alertas'}
              >
                <IconeSino size={20} />
                {atrasadas > 0 && <span className="topo-celular-ponto" />}
              </button>
            )}
            <button
              className="topo-celular-avatar"
              onClick={() => aoTrocarAba('perfil')}
              aria-label="Minha conta"
            >
              <ComStatus id={sessao.id}><Avatar nome={sessao.nome} avatar={sessao.avatar} /></ComStatus>
            </button>
          </div>
        </header>

        <main className="conteudo">
          <div className="conteudo-largo">{children}</div>
        </main>

        <RodapeCreditos />
      </div>

      <nav className="barra-inferior" aria-label="Navegação principal">
        {abasInferiores.slice(0, meio).map(abaInferior)}
        <button className="barra-inferior-nova" onClick={aoNovaDemanda} aria-label="Nova demanda">
          <IconeMais size={26} />
        </button>
        {abasInferiores.slice(meio).map(abaInferior)}
      </nav>
    </div>
  );
}
