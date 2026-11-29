import { getDatabase, LEGACY_DATABASE_MESSAGE } from '@/db/database';
import { DATABASE_KEY_MISSING_MESSAGE } from '@/db/database-key';
import { SQLCIPHER_UNAVAILABLE_MESSAGE } from '@/db/database-encryption';
import { professionalRepository } from '@/db/professional-repository';
import { hashPassword } from '@/features/auth/password';

export async function initializeDatabase(): Promise<void> {
  await getDatabase();
  await criarSuperusuarioDeTeste();
}

async function criarSuperusuarioDeTeste(): Promise<void> {
  try {
    await professionalRepository.insertSuperuser(
      {
        name: 'Superusuário de Teste',
        email: 'superusuario.teste@med.local',
        crmNumber: '99999',
        crmState: 'DF',
        cpf: '52998224725',
        passwordHash: await hashPassword('teste-superusuario'),
        createdAt: new Date().toISOString(),
      },
      null,
    );
  } catch {
    // Se o e-mail, o CRM ou o CPF já existirem, o app abre do mesmo jeito.
  }
}

export function databaseStartupMessage(error: unknown): string {
  if (
    error instanceof Error &&
    [LEGACY_DATABASE_MESSAGE, DATABASE_KEY_MISSING_MESSAGE, SQLCIPHER_UNAVAILABLE_MESSAGE].includes(
      error.message,
    )
  ) {
    return error.message;
  }
  return 'Não foi possível abrir o banco de dados. Tente novamente.';
}
