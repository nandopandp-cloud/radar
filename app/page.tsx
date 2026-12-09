import { redirect } from 'next/navigation';
import { App } from '@/components/App';
import { sessaoAtual } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { chatLiberadoPara } from '@/lib/chat-servidor';

export const dynamic = 'force-dynamic';

export default async function Pagina() {
  const sessao = await sessaoAtual();
  if (!sessao) redirect('/login');

  /*
   * O avatar vem do banco, não do JWT: uma imagem base64 estouraria o limite
   * de tamanho do cookie, e a foto ficaria congelada até o próximo login.
   */
  const usuario = await prisma.usuario.findUnique({
    where: { id: sessao.sub },
    select: {
      avatar: true,
      ativo: true,
      recursosExperimentais: true,
      gestorDocumentos: true,
      gestorVpn: true,
      _count: { select: { compartilhamentos: true } },
    },
  });
  const documentos = usuario?.gestorDocumentos || usuario?.recursosExperimentais
    ? 'completo'
    : usuario?._count.compartilhamentos ? 'compartilhado' : null;

  return (
    <App
      sessao={{
        id: sessao.sub,
        nome: sessao.nome,
        email: sessao.email,
        perfil: sessao.perfil,
        avatar: usuario?.avatar ?? null,
        recursosExperimentais: usuario?.recursosExperimentais ?? false,
        documentos,
        personificadoPor: sessao.personificadoPor ?? null,
        // As conversas são particulares: ficam fechadas para quem entrou por link de acesso.
        chat: Boolean(usuario?.ativo && !sessao.personificadoPor && chatLiberadoPara(usuario)),
        // Radar VPN: só quem cuida do módulo (o André) e a conta de teste; nunca por link de acesso.
        vpn: Boolean(usuario?.ativo && !sessao.personificadoPor && (usuario?.gestorVpn || usuario?.recursosExperimentais)),
      }}
    />
  );
}
