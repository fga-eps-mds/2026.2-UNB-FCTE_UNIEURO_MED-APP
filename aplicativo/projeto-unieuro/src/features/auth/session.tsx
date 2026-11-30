import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

/**
 * Profissional autenticado, como as telas o enxergam.
 *
 * Guarda só o que as telas mostram ou usam para filtrar dados: id, nome,
 * e-mail, CRM e se a conta é de superusuário (#49). O CPF e o hash da senha ficam fora, para não circularem pela
 * interface. A sessão vive apenas na memória: ao fechar o aplicativo, o
 * profissional entra de novo.
 */
export type SessionProfessional = {
  id: number;
  name: string;
  email: string;
  crmNumber: string;
  crmState: string;
  /**
   * Responsável pela pesquisa: vê os atendimentos de todos os profissionais.
   * Ausente vale como médico comum, que vê só os próprios.
   */
  superuser?: boolean;
};

type SignInOptions = {
  /** Entrou com a senha provisória do administrador (#122) e ainda precisa trocá-la. */
  mustChangePassword?: boolean;
};

type SessionContextValue = {
  /**
   * Quem está autenticado. Enquanto a senha provisória não é trocada, é `null`: para as telas do
   * aplicativo, ninguém entrou, e elas voltam ao login por qualquer caminho, até por um link.
   */
  professional: SessionProfessional | null;
  /** Quem entrou com a senha provisória e ainda não criou a dele. Só a tela da troca usa. */
  pendingPasswordChange: SessionProfessional | null;
  signIn: (professional: SessionProfessional, options?: SignInOptions) => void;
  /** Depois da troca da senha provisória, libera a sessão para as outras telas. */
  completePasswordChange: () => void;
  signOut: () => void;
};

const SessionContext = createContext<SessionContextValue | null>(null);

type SessionProviderProps = {
  children: ReactNode;
  /** Profissional já autenticado ao montar. Serve aos testes das telas. */
  initialProfessional?: SessionProfessional | null;
  /** Com `initialProfessional`, monta com a troca da senha provisória pendente. Para os testes. */
  initialMustChangePassword?: boolean;
};

type SessionState = { professional: SessionProfessional | null; mustChangePassword: boolean };

export function SessionProvider({
  children,
  initialProfessional = null,
  initialMustChangePassword = false,
}: SessionProviderProps) {
  const [state, setState] = useState<SessionState>({
    professional: initialProfessional && toSessionProfessional(initialProfessional),
    mustChangePassword: initialProfessional !== null && initialMustChangePassword,
  });

  const value = useMemo<SessionContextValue>(
    () => ({
      professional: state.mustChangePassword ? null : state.professional,
      pendingPasswordChange: state.mustChangePassword ? state.professional : null,
      signIn: (next, options) =>
        setState({
          professional: toSessionProfessional(next),
          mustChangePassword: options?.mustChangePassword === true,
        }),
      completePasswordChange: () => setState((atual) => ({ ...atual, mustChangePassword: false })),
      signOut: () => setState({ professional: null, mustChangePassword: false }),
    }),
    [state],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (!value) {
    throw new Error('useSession precisa ser usado dentro de SessionProvider.');
  }
  return value;
}

/**
 * Copia só os campos da sessão. O login entrega o registro inteiro do banco,
 * com CPF e hash da senha, e é aqui que eles ficam para trás.
 */
export function toSessionProfessional(source: SessionProfessional): SessionProfessional {
  return {
    id: source.id,
    name: source.name,
    email: source.email,
    crmNumber: source.crmNumber,
    crmState: source.crmState,
    superuser: source.superuser === true,
  };
}

/** O que `returnToLogin` usa do roteador do Expo Router. */
type LoginNavigator = {
  canDismiss: () => boolean;
  dismissAll: () => void;
  replace: (href: '/') => void;
};

/**
 * Volta para o login sem deixar telas da sessão encerrada na pilha.
 *
 * Ao sair pelas configurações, a tela inicial continua montada embaixo. Só o
 * `replace` trocaria a tela do topo, e o botão voltar do Android levaria a uma
 * tela inicial vazia. Fechar a pilha antes evita isso.
 */
export function returnToLogin(router: LoginNavigator): void {
  if (router.canDismiss()) router.dismissAll();
  router.replace('/');
}

/** CRM no formato das telas, por exemplo "12345/DF". */
export function formatCrm({
  crmNumber,
  crmState,
}: Pick<SessionProfessional, 'crmNumber' | 'crmState'>): string {
  return `${crmNumber}/${crmState}`;
}
