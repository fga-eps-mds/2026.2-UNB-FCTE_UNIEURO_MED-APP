import { fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Text } from 'react-native';

import { SAME_AS_PROVISIONAL_MESSAGE, WRONG_PASSWORD_MESSAGE } from '@/features/auth/account';
import type { AccountRepository } from '@/features/auth/account';
import { authenticate } from '@/features/auth/authentication';
import { SessionProvider, useSession, type SessionProfessional } from '@/features/auth/session';
import TrocarSenhaProvisoriaScreen, {
  FALHA_AO_TROCAR,
} from '@/features/auth/trocar-senha-provisoria-screen';
import { configurarAdministrador } from '@/features/superusuario/configurar-administrador';

import { abrirTablet, type TabletDeTeste } from '../../../test-support/tablet';

jest.mock('@/db/cpf-runtime', () => ({ cpfProtector: {} }));

// Primeiro acesso do administrador (#122): a troca obrigatória da senha provisória, com o SQLite
// de verdade.

const SENHA_PROVISORIA = 'Provisoria7';
const SENHA_NOVA = 'senha-do-coordenador';
const EMAIL = 'coordenacao@unieuro.com.br';

let tablet: TabletDeTeste;
let administrador: SessionProfessional;

beforeEach(async () => {
  jest.mocked(useRouter().replace).mockClear();
  tablet = await abrirTablet();
  await configurarAdministrador(
    { name: 'Coordenador da Pesquisa', email: EMAIL, crm: '12771/DF', cpf: '39053344705' },
    tablet.repository,
    async () => SENHA_PROVISORIA,
  );
  const conta = (await tablet.repository.findByEmail(EMAIL))!;
  administrador = { ...conta, superuser: true };
});

afterEach(async () => {
  await tablet.fechar();
});

function QuemEstaNaSessao() {
  const { professional } = useSession();
  return <Text>{professional ? `na sessão: ${professional.email}` : 'sem sessão'}</Text>;
}

function abrir(
  profissional: SessionProfessional | null = administrador,
  repository: AccountRepository = tablet.repository,
  extra?: ReactNode,
) {
  render(
    <SessionProvider initialProfessional={profissional}>
      <TrocarSenhaProvisoriaScreen repository={repository} />
      {extra}
    </SessionProvider>,
  );
}

function preencher(provisoria = SENHA_PROVISORIA, nova = SENHA_NOVA, confirmacao = nova) {
  fireEvent.changeText(screen.getByLabelText('SENHA PROVISÓRIA'), provisoria);
  fireEvent.changeText(screen.getByLabelText('NOVA SENHA'), nova);
  fireEvent.changeText(screen.getByLabelText('CONFIRMAR NOVA SENHA'), confirmacao);
}

const salvar = () =>
  userEvent.setup().press(screen.getByRole('button', { name: 'Salvar e continuar' }));

describe('Cenário: primeiro acesso com a senha provisória', () => {
  it('pede a senha provisória e a senha nova', () => {
    abrir();

    expect(screen.getByRole('header', { name: 'Crie a sua senha' })).toBeOnTheScreen();
    expect(screen.getByLabelText('SENHA PROVISÓRIA')).toHaveProp('secureTextEntry', true);
    expect(screen.getByText('Administrador')).toBeOnTheScreen();
  });

  it('troca a senha e abre a tela inicial', async () => {
    abrir();
    preencher();

    await salvar();

    expect(useRouter().replace).toHaveBeenCalledWith('/menu');
    await expect(
      authenticate({ email: EMAIL, password: SENHA_NOVA }, tablet.repository),
    ).resolves.toMatchObject({ success: true, mustChangePassword: false });
  });

  it('não aceita repetir a senha provisória', async () => {
    abrir();
    preencher(SENHA_PROVISORIA, SENHA_PROVISORIA);

    await salvar();

    expect(await screen.findByText(SAME_AS_PROVISIONAL_MESSAGE)).toBeOnTheScreen();
    expect(useRouter().replace).not.toHaveBeenCalled();
  });

  it('avisa quando a senha provisória não confere', async () => {
    abrir();
    preencher('outra-senha');

    await salvar();

    expect(await screen.findByText(WRONG_PASSWORD_MESSAGE)).toBeOnTheScreen();
    expect(useRouter().replace).not.toHaveBeenCalled();
  });

  it('avisa quando a confirmação não confere, e o erro some ao corrigir', async () => {
    abrir();
    preencher(SENHA_PROVISORIA, SENHA_NOVA, 'diferente-da-nova');

    await salvar();

    expect(await screen.findByText('Confira a nova senha e a confirmação.')).toBeOnTheScreen();
    fireEvent.changeText(screen.getByLabelText('CONFIRMAR NOVA SENHA'), SENHA_NOVA);
    expect(screen.queryByText('Confira a nova senha e a confirmação.')).toBeNull();
  });

  it('avisa quando o banco falha', async () => {
    const quebrado = {
      ...tablet.repository,
      findById: jest.fn().mockRejectedValue(new Error('banco indisponível')),
    } as AccountRepository;
    abrir(administrador, quebrado);
    preencher();

    await salvar();

    expect(await screen.findByText(FALHA_AO_TROCAR)).toBeOnTheScreen();
  });

  it('sair encerra a sessão e volta ao login', async () => {
    abrir(administrador, tablet.repository, <QuemEstaNaSessao />);

    await userEvent.setup().press(screen.getByRole('button', { name: 'Sair' }));

    expect(screen.getByText('sem sessão')).toBeOnTheScreen();
    expect(useRouter().replace).toHaveBeenCalledWith('/');
  });

  it('sem sessão, volta ao login', () => {
    abrir(null);

    expect(screen.queryByRole('header', { name: 'Crie a sua senha' })).toBeNull();
    expect(useRouter().replace).toHaveBeenCalledWith('/');
  });
});
