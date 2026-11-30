'use client';

import { useParams } from 'next/navigation';
import { PortalLider } from '@/components/PortalLider/PortalLider';

/** Spec 158: `/emociograma/<empresa>/<obra>` — o link que o SSMA manda para todo o efetivo da obra. */
export default function EmociogramaDaObraPage() {
  const { empresa, obra } = useParams<{ empresa: string; obra: string }>();
  return <PortalLider perfil="colaborador" rota={{ empresa, obra }} />;
}
