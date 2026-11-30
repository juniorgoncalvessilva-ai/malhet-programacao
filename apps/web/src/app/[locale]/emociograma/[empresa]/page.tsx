'use client';

import { useParams } from 'next/navigation';
import { PortalLider } from '@/components/PortalLider/PortalLider';

/** Spec 158: `/emociograma/<empresa>` — só entram matrículas das obras da empresa. */
export default function EmociogramaDaEmpresaPage() {
  const { empresa } = useParams<{ empresa: string }>();
  return <PortalLider perfil="colaborador" rota={{ empresa }} />;
}
