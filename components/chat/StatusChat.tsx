'use client';

import { useEffect, useRef, useState } from 'react';
import { IconeBaixo } from '@/components/icones';
import { useChat } from '@/components/chat/ProvedorChat';
import { nomeDoStatus, STATUS_CHAT, type StatusChat } from '@/lib/chat';

const CLASSE: Record<StatusChat, string> = {
  DISPONIVEL: 'disponivel',
  OCUPADO: 'ocupado',
  EM_REUNIAO: 'em-reuniao',
  AUSENTE: 'ausente',
  OFFLINE: 'offline',
};

/** A bolinha colorida do status. */
export function PontoStatus({ status, className = '' }: { status: StatusChat; className?: string }) {
  return (
    <span
      className={`status-ponto status-${CLASSE[status]}${className ? ` ${className}` : ''}`}
      title={nomeDoStatus(status)}
      aria-label={nomeDoStatus(status)}
      role="img"
    />
  );
}

/** Uma foto com a bolinha do status da pessoa no canto. Sem o chat ligado, só a foto. */
export function ComStatus({ id, children }: { id: string; children: React.ReactNode }) {
  const chat = useChat();
  if (!chat?.ativo) return <>{children}</>;
  return (
    <span className="com-status">
      {children}
      <PontoStatus status={chat.statusDe(id)} className="no-canto" />
    </span>
  );
}

/** O meu status, com o menu para trocar. */
export function SeletorStatus() {
  const chat = useChat();
  const [aberto, setAberto] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => {
      if (!caixa.current?.contains(e.target as Node)) setAberto(false);
    };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAberto(false); };
    document.addEventListener('pointerdown', fora);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', fora);
      document.removeEventListener('keydown', esc);
    };
  }, [aberto]);

  if (!chat?.ativo) return null;
  const atual = chat.meuStatus;
  const rotulo = STATUS_CHAT.find((s) => s.valor === atual)?.nome ?? 'Disponível';

  return (
    <div className="status-seletor" ref={caixa}>
      <button
        type="button"
        className={`status-botao${aberto ? ' aberto' : ''}`}
        onClick={() => setAberto((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={aberto}
        title="Trocar o seu status"
      >
        <PontoStatus status={atual} />
        <span>{rotulo}</span>
        <IconeBaixo size={14} />
      </button>
      {aberto && (
        <ul className="status-menu" role="menu" aria-label="Seu status">
          {STATUS_CHAT.map((s) => (
            <li key={s.valor} role="none">
              <button
                type="button"
                role="menuitemradio"
                aria-checked={s.valor === atual}
                className={`status-opcao${s.valor === atual ? ' atual' : ''}`}
                onClick={() => { chat.setMeuStatus(s.valor); setAberto(false); }}
              >
                <PontoStatus status={s.valor} />
                <span className="status-opcao-texto">
                  <span className="status-opcao-nome">{s.nome}</span>
                  <span className="status-opcao-desc">{s.descricao}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
