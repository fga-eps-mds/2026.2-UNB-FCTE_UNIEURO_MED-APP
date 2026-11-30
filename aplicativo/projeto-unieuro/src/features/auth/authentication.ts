import { DUMMY_PASSWORD_HASH, verifyPassword } from '@/features/auth/password';
import { toSessionProfessional, type SessionProfessional } from '@/features/auth/session';

export type Credentials = {
  email: string;
  password: string;
};

/** O que o login lê do banco: os dados da sessão e o hash para conferir a senha. */
export type StoredCredentials = SessionProfessional & {
  passwordHash: string;
  active: boolean;
  /** Senha provisória do administrador (#122): precisa ser trocada antes de entrar. */
  provisionalPassword?: boolean;
};

export type CredentialsRepository = {
  findByEmail(email: string): Promise<StoredCredentials | null>;
  /**
   * Se o tablet já teve um superusuário. Sem nenhum, o login oferece configurar o administrador
   * (#122). Opcional para as telas que só autenticam.
   */
  hasSuperuser?(): Promise<boolean>;
};

// O profissional sai daqui só com os campos da sessão: o hash da senha e o CPF
// ficam na camada de dados.
// `mustChangePassword` leva a pessoa à troca da senha provisória antes da tela inicial (#122).
export type AuthenticationResult =
  | { success: true; professional: SessionProfessional; mustChangePassword: boolean }
  | { success: false; reason: 'missing-fields' | 'invalid-credentials'; message: string };

const MISSING_FIELDS_MESSAGE = 'Preencha e-mail e senha para continuar.';
const INVALID_CREDENTIALS_MESSAGE = 'E-mail ou senha inválidos.';

export async function authenticate(
  { email, password }: Credentials,
  repository: CredentialsRepository,
): Promise<AuthenticationResult> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || password.length === 0) {
    return { success: false, reason: 'missing-fields', message: MISSING_FIELDS_MESSAGE };
  }

  const professional = await repository.findByEmail(normalizedEmail);
  const matches = await verifyPassword(password, professional?.passwordHash ?? DUMMY_PASSWORD_HASH);

  // Conta desativada recebe a mesma mensagem, depois da mesma verificação de
  // senha, para o login não revelar quais contas existem.
  if (!professional || !matches || !professional.active) {
    return { success: false, reason: 'invalid-credentials', message: INVALID_CREDENTIALS_MESSAGE };
  }

  return {
    success: true,
    professional: toSessionProfessional(professional),
    mustChangePassword: professional.provisionalPassword === true,
  };
}
