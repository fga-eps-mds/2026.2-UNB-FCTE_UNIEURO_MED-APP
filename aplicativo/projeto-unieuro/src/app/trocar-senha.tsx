import { accountRepository } from '@/features/auth/composition';
import TrocarSenhaProvisoriaScreen from '@/features/auth/trocar-senha-provisoria-screen';

export default function TrocarSenhaRoute() {
  return <TrocarSenhaProvisoriaScreen repository={accountRepository} />;
}
