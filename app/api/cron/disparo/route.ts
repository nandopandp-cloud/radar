import { NextResponse } from 'next/server';
import { dispararAlertas } from '@/lib/disparo';
import { gerarRecorrentes } from '@/lib/gerar-recorrentes';
import { limparOrfaos } from '@/lib/anexos-servidor';
import { limparOrfaosDocumentos } from '@/lib/documentos-servidor';
import { limparOrfaosChat } from '@/lib/chat-servidor';

export const dynamic = 'force-dynamic';
// A apuração percorre todos os analistas e envia um e-mail por pessoa;
// o padrão de 10s do plano Hobby pode não bastar conforme o time cresce.
export const maxDuration = 60;

/**
 * Disparo automático diário, chamado pelo Vercel Cron (ver vercel.json).
 *
 * O Vercel Cron sempre usa GET e envia o header
 * `Authorization: Bearer $CRON_SECRET` automaticamente quando a variável
 * existe no projeto — por isso esta rota é separada de /api/disparo, que
 * atende a interface (POST autenticado por sessão).
 */
export async function GET(req: Request) {
  const segredo = process.env.CRON_SECRET?.trim();

  // Sem segredo configurado a rota fica fechada: melhor não enviar do que
  // deixar qualquer um na internet disparar e-mails para o time inteiro.
  if (!segredo) {
    return NextResponse.json(
      { erro: 'CRON_SECRET não configurado — disparo automático desativado.' },
      { status: 503 },
    );
  }

  const enviado =
    req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ??
    req.headers.get('x-cron-secret');

  if (enviado !== segredo) {
    return NextResponse.json({ erro: 'Não autorizado.' }, { status: 401 });
  }

  /*
   * Parâmetros de teste, para validar o agendamento sem acionar o time todo.
   * O Vercel Cron nunca os envia — ele chama a rota limpa, disparando para
   * todos os analistas, que é o comportamento de produção.
   */
  const { searchParams } = new URL(req.url);
  const apenasUsuarioId = searchParams.get('apenasUsuarioId') || undefined;
  const dia = searchParams.get('dia');
  const diaReferencia = dia && /^\d{4}-\d{2}-\d{2}$/.test(dia) ? dia : undefined;

  /*
   * As demandas recorrentes nascem antes do disparo: assim uma que vence hoje
   * já entra na apuração do alerta deste mesmo dia.
   */
  const recorrentes = await gerarRecorrentes(diaReferencia);
  if (recorrentes.demandasCriadas > 0 || recorrentes.regrasEncerradas > 0) {
    console.log(
      `[cron] recorrências: ${recorrentes.demandasCriadas} demanda(s) criada(s), ` +
        `${recorrentes.regrasEncerradas} regra(s) encerrada(s) de ${recorrentes.regrasVistas}`,
    );
  }

  const resultado = await dispararAlertas({
    apenasUsuarioId,
    diaReferencia,
    forcar: searchParams.get('forcar') === 'true',
  });

  console.log(
    `[cron] ${resultado.diaReferencia} · modo ${resultado.modo} · ` +
      `${resultado.enviados} enviado(s), ${resultado.erros} erro(s), ` +
      `${resultado.ignorados} ignorado(s)`,
  );

  const anexosOrfaos = await limparOrfaos().catch((e) => {
    console.error('[cron] limpeza de anexos no R2 falhou:', e);
    return 0;
  });
  if (anexosOrfaos > 0) console.log(`[cron] ${anexosOrfaos} arquivo(s) órfão(s) removido(s) do R2`);

  const documentosOrfaos = await limparOrfaosDocumentos().catch((e) => {
    console.error('[cron] limpeza de documentos no R2 falhou:', e);
    return 0;
  });
  if (documentosOrfaos > 0) {
    console.log(`[cron] ${documentosOrfaos} documento(s) órfão(s) removido(s) do R2`);
  }

  const chatOrfaos = await limparOrfaosChat().catch((e) => {
    console.error('[cron] limpeza do chat no R2 falhou:', e);
    return 0;
  });
  if (chatOrfaos > 0) console.log(`[cron] ${chatOrfaos} arquivo(s) do chat órfão(s) removido(s) do R2`);

  return NextResponse.json({ ...resultado, recorrentes, anexosOrfaos, documentosOrfaos, chatOrfaos });
}
