import { fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import { useRouter } from 'expo-router';

import { verifyPassword } from '@/features/auth/password';
import { TABLET_JA_CONFIGURADO } from '@/features/superusuario/configurar-administrador';
import ConfigurarAdministradorScreen, {
  FALHA_AO_CONFIGURAR,
} from '@/features/superusuario/configurar-administrador-screen';
import type { AdministradorRepository } from '@/features/superusuario/configurar-administrador';

import {
  abrirTablet,
  abrirTabletComSuperusuario,
  type TabletDeTeste,
} from '../../../test-support/tablet';

jest.mock('@/db/cpf-runtime', () => ({ cpfProtector: {} }));

// Tela da configuração do administrador (#122), com o SQLite de verdade.

let tablet: TabletDeTeste;

beforeEach(async () => {
  jest.mocked(useRouter().replace).mockClear();
  tablet = await abrirTablet();
});

afterEach(async () => {
  await tablet.fechar();
});

const abrir = (repository: AdministradorRepository = tablet.repository) =>
  render(<ConfigurarAdministradorScreen repository={repository} />);

function preencher(dados: Partial<Record<string, string>> = {}) {
  const campos = {
    'NOME COMPLETO': 'Coordenador da Pesquisa',
    'E-MAIL': 'coordenacao@unieuro.com.br',
    CRM: '12771/DF',
    CPF: '39053344705',
    ...dados,
  };
  for (const [rotulo, valor] of Object.entries(campos)) {
    fireEvent.changeText(screen.getByLabelText(rotulo), valor);
  }
}

const criar = () =>
  userEvent.setup().press(screen.getByRole('button', { name: 'Criar administrador' }));

describe('Cenário: configurar o administrador num tablet novo', () => {
  it('mostra o formulário com os dados do cadastro, sem campo de senha', async () => {
    abrir();

    expect(await screen.findByLabelText('NOME COMPLETO')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Configurar administrador' })).toBeOnTheScreen();
    expect(screen.getByLabelText('CPF')).toBeOnTheScreen();
    expect(screen.queryByLabelText('SENHA')).toBeNull();
  });

  it('cria o administrador e mostra a senha provisória uma vez', async () => {
    abrir();
    await screen.findByLabelText('NOME COMPLETO');
    preencher();

    await criar();

    expect(await screen.findByRole('header', { name: 'Administrador criado' })).toBeOnTheScreen();
    const senha = screen.getByLabelText(/^Senha provisória:/);
    const texto = String(senha.props.children);
    expect(texto).toMatch(/^[A-Za-z2-9]{10}$/);
    const conta = await tablet.repository.findByEmail('coordenacao@unieuro.com.br');
    expect(conta).toMatchObject({ superuser: true, provisionalPassword: true });
    await expect(verifyPassword(texto, conta!.passwordHash)).resolves.toBe(true);
    expect(screen.queryByLabelText('NOME COMPLETO')).toBeNull();
  });

  it('formata o CPF enquanto digita', async () => {
    abrir();

    fireEvent.changeText(await screen.findByLabelText('CPF'), '39053344705');

    expect(screen.getByLabelText('CPF')).toHaveDisplayValue('390.533.447-05');
  });

  it('mostra o erro embaixo de cada campo e some quando o campo muda', async () => {
    abrir();
    await screen.findByLabelText('NOME COMPLETO');

    await criar();

    expect(await screen.findByText('Preencha o nome.')).toBeOnTheScreen();
    fireEvent.changeText(screen.getByLabelText('NOME COMPLETO'), 'Coordenador');
    expect(screen.queryByText('Preencha o nome.')).toBeNull();
  });

  it('volta ao login depois de anotar a senha', async () => {
    abrir();
    await screen.findByLabelText('NOME COMPLETO');
    preencher();
    await criar();

    await userEvent.setup().press(await screen.findByRole('button', { name: 'Ir para o login' }));

    expect(useRouter().replace).toHaveBeenCalledWith('/');
  });

  it('avisa quando o banco falha', async () => {
    const quebrado: AdministradorRepository = {
      hasSuperuser: jest.fn(async () => false),
      emailExists: jest.fn().mockRejectedValue(new Error('banco indisponível')),
      crmExists: jest.fn(),
      cpfExists: jest.fn(),
      insertAdministrator: jest.fn(),
    };
    abrir(quebrado);
    await screen.findByLabelText('NOME COMPLETO');
    preencher();

    await criar();

    expect(await screen.findByText(FALHA_AO_CONFIGURAR)).toBeOnTheScreen();
  });
});

describe('Cenário: tablet que já tem superusuário', () => {
  it('não mostra o formulário e leva de volta ao login', async () => {
    const comSuperusuario = await abrirTabletComSuperusuario();
    try {
      abrir(comSuperusuario.repository);

      expect(await screen.findByText(TABLET_JA_CONFIGURADO)).toBeOnTheScreen();
      expect(screen.queryByLabelText('NOME COMPLETO')).toBeNull();
      await userEvent.setup().press(screen.getByRole('button', { name: 'Ir para o login' }));
      expect(useRouter().replace).toHaveBeenCalledWith('/');
    } finally {
      await comSuperusuario.fechar();
    }
  });

  it('mostra o formulário mesmo se a checagem do banco falhar, e a regra decide', async () => {
    const instavel: AdministradorRepository = {
      ...tablet.repository,
      hasSuperuser: jest.fn().mockRejectedValueOnce(new Error('ocupado')).mockResolvedValue(false),
    };
    abrir(instavel);

    expect(await screen.findByLabelText('NOME COMPLETO')).toBeOnTheScreen();
  });

  it('o botão de voltar leva ao login', async () => {
    abrir();

    await userEvent.setup().press(screen.getByRole('button', { name: 'Voltar ao login' }));

    expect(useRouter().replace).toHaveBeenCalledWith('/');
  });
});
