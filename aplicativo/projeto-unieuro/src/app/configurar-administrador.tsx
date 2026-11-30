import { administradorRepository } from '@/features/superusuario/composition';
import ConfigurarAdministradorScreen from '@/features/superusuario/configurar-administrador-screen';

export default function ConfigurarAdministradorRoute() {
  return <ConfigurarAdministradorScreen repository={administradorRepository} />;
}
