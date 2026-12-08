'use client';

import { useEffect, useState } from 'react';
import {
  contaDoMeetLembrada, criarSalaComToken, lembrarContaDoMeet, meetConfigurado, urlDeAutorizacaoDoMeet,
} from '@/lib/google-meet';

/**
 * Abre numa aba nova ao clicar na câmera da conversa e faz tudo sozinha:
 * pede o acesso ao Google indo e voltando nesta aba (quem já autorizou antes
 * passa direto, sem ver tela nenhuma), cria a sala no Meet, manda o convite
 * para a conversa e entra no Meet.
 */

const CHAVE = 'radar:meet-pedido';
type Pedido = { estado: string; conversa: string; tentativa: number };

export default function NovaChamada() {
  const [erro, setErro] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [etapa, setEtapa] = useState('Preparando a chamada de vídeo…');

  useEffect(() => {
    const retorno = `${window.location.origin}/chamada/nova`;
    const conta = contaDoMeetLembrada();
    const ir = (pedido: Pedido, silencioso: boolean) => {
      try { sessionStorage.setItem(CHAVE, JSON.stringify(pedido)); } catch { /* segue sem guardar */ }
      window.location.replace(urlDeAutorizacaoDoMeet(retorno, pedido.estado, { silencioso, conta }));
    };

    if (!meetConfigurado) { setErro('O login com o Google ainda não foi configurado no Radar.'); return; }
    const volta = new URLSearchParams(window.location.hash.slice(1));

    // Ida: guarda o pedido e vai ao Google sem mostrar nada (prompt=none).
    if (!volta.has('access_token') && !volta.has('error')) {
      const conversa = new URLSearchParams(window.location.search).get('conversa') ?? '';
      if (!/^[\w-]{10,40}$/.test(conversa)) { setErro('Conversa não informada.'); return; }
      ir({ estado: crypto.randomUUID(), conversa, tentativa: 0 }, true);
      return;
    }

    // Volta do Google.
    let pedido: Pedido | null = null;
    try { pedido = JSON.parse(sessionStorage.getItem(CHAVE) ?? 'null'); } catch { /* sem pedido */ }
    history.replaceState(null, '', '/chamada/nova'); // o token não fica no endereço
    if (!pedido || pedido.estado !== volta.get('state')) { setErro('Pedido de chamada inválido. Feche esta aba e tente de novo pela conversa.'); return; }
    const falha = volta.get('error');
    if (falha) {
      // Não deu em silêncio (primeira vez, ou o Google quer confirmar a conta):
      // tenta uma vez deixando o Google mostrar só o mínimo necessário.
      if (pedido.tentativa === 0 && /interaction_required|consent_required|login_required|account_selection_required/.test(falha)) {
        ir({ ...pedido, estado: crypto.randomUUID(), tentativa: 1 }, false);
        return;
      }
      setErro(falha === 'access_denied'
        ? 'A criação de chamadas no Google Meet não foi autorizada.'
        : 'Não foi possível entrar no Google. Feche esta aba e tente de novo.');
      return;
    }

    const acesso = volta.get('access_token')!;
    (async () => {
      try {
        setEtapa('Criando a sala no Google Meet…');
        // Lembra a conta (em paralelo): da próxima vez o Google passa direto, sem perguntar.
        const lembrar = lembrarContaDoMeet(acesso).catch(() => {});
        const url = await criarSalaComToken(acesso);
        await lembrar;
        setEtapa('Avisando a conversa…');
        const res = await fetch(`/api/chat/conversas/${pedido!.conversa}/mensagens`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ chamada: { url } }),
        }).catch(() => null);
        try { sessionStorage.removeItem(CHAVE); } catch { /* nada */ }
        if (!res?.ok) {
          setLink(url);
          setErro('A sala foi criada, mas o convite não chegou à conversa. Entre e mande o link para a equipe.');
          return;
        }
        setEtapa('Entrando no Meet…');
        window.location.replace(url);
      } catch (e) {
        setErro((e as Error).message);
      }
    })();
  }, []);

  return (
    <main className="chamada-nova">
      <div className="chamada-nova-cartao">
        {erro ? (
          <>
            <p className="chamada-nova-titulo">Não deu para abrir a chamada</p>
            <p className="chamada-nova-texto">{erro}</p>
            <div className="chamada-nova-botoes">
              {link && <a className="btn btn-primario" href={link}>Entrar no Meet</a>}
              <button className="btn btn-secundario" onClick={() => window.close()}>Fechar esta aba</button>
            </div>
          </>
        ) : (
          <>
            <span className="chamada-nova-girando" aria-hidden />
            <p className="chamada-nova-titulo">{etapa}</p>
            <p className="chamada-nova-texto">Esta aba vai direto para o Google Meet.</p>
          </>
        )}
      </div>
    </main>
  );
}
