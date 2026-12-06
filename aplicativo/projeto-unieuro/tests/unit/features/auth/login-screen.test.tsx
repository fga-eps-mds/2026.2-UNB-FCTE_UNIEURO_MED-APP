import {
  fireEvent,
  render as renderBase,
  screen,
  userEvent,
  waitFor,
  within,
} from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { ScrollView, Text } from 'react-native';
import { useRouter } from 'expo-router';
import LoginScreen from '@/features/auth/login-screen';
import { SessionProvider, useSession } from '@/features/auth/session';
import { AreaDoTeclado } from '@/features/shared/area-do-teclado';

// A tela guarda o profissional na sessão; cada teste renderiza com uma sessão nova.
const render = (ui: ReactElement) => renderBase(ui, { wrapper: SessionProvider });

jest.mock('@/features/auth/password', () => ({
  DUMMY_PASSWORD_HASH: 'dummy-hash',
  verifyPassword: jest
    .fn()
    .mockImplementation(async (senha, hash) => hash !== 'dummy-hash' && senha !== 'senhaerrada'),
}));

describe('LoginScreen', () => {
  it('apresenta o nome do produto como cabeçalho', () => {
    render(<LoginScreen />);

    expect(screen.getByRole('header', { name: 'MNEMA' })).toBeOnTheScreen();
  });

  it('identifica os campos para leitores de tela', () => {
    render(<LoginScreen />);

    expect(screen.getByLabelText('E-MAIL')).toBeOnTheScreen();
    expect(screen.getByLabelText('SENHA')).toBeOnTheScreen();
  });

  it('mantém os campos dentro da área que se afasta do teclado (#177)', () => {
    render(<LoginScreen />);

    const area = within(screen.UNSAFE_getByType(AreaDoTeclado));
    expect(area.getByLabelText('E-MAIL')).toBeOnTheScreen();
    expect(area.getByLabelText('SENHA')).toBeOnTheScreen();
  });

  it('associa cada campo ao seu rótulo visível', () => {
    render(<LoginScreen />);

    expect(screen.getByLabelText('E-MAIL')).toHaveProp('accessibilityLabelledBy', 'email-label');
    expect(screen.getByLabelText('SENHA')).toHaveProp('accessibilityLabelledBy', 'password-label');
  });

  it('esconde o conteúdo do campo de senha', () => {
    render(<LoginScreen />);

    expect(screen.getByLabelText('SENHA')).toHaveProp('secureTextEntry', true);
  });

  it('expõe as três ações como botões', () => {
    render(<LoginScreen />);

    expect(screen.getByRole('button', { name: 'ENTRAR' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'ESQUECI MINHA SENHA' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'CRIAR CONTA' })).toBeOnTheScreen();
  });

  it('guarda o que é digitado nos campos', async () => {
    const user = userEvent.setup();
    render(<LoginScreen />);

    await user.type(screen.getByLabelText('E-MAIL'), 'ana.souza@unieuro.com.br');

    expect(screen.getByLabelText('E-MAIL')).toHaveProp('value', 'ana.souza@unieuro.com.br');
  });

  it('leva para o cadastro ao tocar em "CRIAR CONTA"', async () => {
    const user = userEvent.setup();
    render(<LoginScreen />);

    await user.press(screen.getByRole('button', { name: 'CRIAR CONTA' }));

    expect(useRouter().push).toHaveBeenCalledWith('/register');
  });

  it('avisa que o acesso ainda não está conectado', async () => {
    const user = userEvent.setup();
    render(<LoginScreen />);

    await user.press(screen.getByRole('button', { name: 'ENTRAR' }));

    expect(screen.getByText('O acesso ainda não está disponível.')).toBeOnTheScreen();
    expect(useRouter().push).not.toHaveBeenCalled();
  });

  it('abre a recuperação de senha', async () => {
    const user = userEvent.setup();
    render(<LoginScreen />);

    await user.press(screen.getByRole('button', { name: 'ESQUECI MINHA SENHA' }));

    expect(useRouter().push).toHaveBeenCalledWith('/recover-password');
  });

  describe('medição da área disponível', () => {
    function dispararLayout(width: number, height: number) {
      fireEvent(screen.UNSAFE_getByType(ScrollView), 'layout', {
        nativeEvent: { layout: { width, height } },
      });
    }

    it('passa para a disposição de tablet quando a área medida é larga', () => {
      render(<LoginScreen />);

      dispararLayout(800, 1280);

      expect(screen.getByRole('header', { name: 'MNEMA' })).toHaveStyle({ fontSize: 42 });
    });

    it('volta para a disposição de telefone quando a área medida é estreita', () => {
      render(<LoginScreen />);

      dispararLayout(800, 1280);
      dispararLayout(390, 844);

      expect(screen.getByRole('header', { name: 'MNEMA' })).toHaveStyle({ fontSize: 36 });
    });

    it('mantém a disposição quando a mesma medida chega de novo', () => {
      render(<LoginScreen />);

      dispararLayout(800, 1280);
      dispararLayout(800, 1280);

      expect(screen.getByRole('header', { name: 'MNEMA' })).toHaveStyle({ fontSize: 42 });
    });
  });

  describe('fluxo de autenticação real', () => {
    it('indica os campos vazios sem consultar o banco', async () => {
      const user = userEvent.setup();
      const repository = { findByEmail: jest.fn() };
      render(<LoginScreen repository={repository as any} />);

      await user.press(screen.getByRole('button', { name: 'ENTRAR' }));
      expect(screen.getByText('Preencha o e-mail.')).toBeOnTheScreen();
      expect(screen.getByText('Preencha a senha.')).toBeOnTheScreen();
      expect(screen.getByLabelText('E-MAIL')).toHaveProp('accessibilityHint', 'Preencha o e-mail.');
      expect(repository.findByEmail).not.toHaveBeenCalled();
    });

    it('realiza o login com sucesso quando o repositório encontra o profissional', async () => {
      const mockRepository = {
        findByEmail: jest.fn().mockResolvedValue({
          id: '1',
          name: 'Doutor Teste',
          email: 'teste@unieuro.com.br',
          crm: '12345/DF',
          passwordHash: 'hash_valido',
          active: true,
        }),
      };

      const user = userEvent.setup();
      render(<LoginScreen repository={mockRepository as any} />);

      await user.type(screen.getByLabelText('E-MAIL'), 'teste@unieuro.com.br');
      await user.type(screen.getByLabelText('SENHA'), 'senha1234');
      await user.press(screen.getByRole('button', { name: 'ENTRAR' }));

      expect(mockRepository.findByEmail).toHaveBeenCalledWith('teste@unieuro.com.br');
    });

    it('mostra mensagem genérica quando o e-mail não é encontrado no repositório', async () => {
      // A mensagem é a mesma de senha incorreta, de propósito: evita que a tela
      // revele quais e-mails estão cadastrados (enumeração de e-mail).
      const mockRepository = {
        findByEmail: jest.fn().mockResolvedValue(null),
      };

      const user = userEvent.setup();
      render(<LoginScreen repository={mockRepository as any} />);

      await user.type(screen.getByLabelText('E-MAIL'), 'naoexiste@unieuro.com.br');
      await user.type(screen.getByLabelText('SENHA'), 'senha1234');
      await user.press(screen.getByRole('button', { name: 'ENTRAR' }));

      expect(screen.getByText('E-mail ou senha inválidos.')).toBeOnTheScreen();
      expect(screen.getByLabelText('Erro. E-mail ou senha inválidos.')).toBeOnTheScreen();
    });

    it('mostra a mesma mensagem quando a senha está incorreta', async () => {
      const mockRepository = {
        findByEmail: jest.fn().mockResolvedValue({
          id: '1',
          name: 'Doutor Teste',
          email: 'teste@unieuro.com.br',
          crm: '12345/DF',
          passwordHash: 'hash_valido',
          active: true,
        }),
      };

      const user = userEvent.setup();
      render(<LoginScreen repository={mockRepository as any} />);

      await user.type(screen.getByLabelText('E-MAIL'), 'teste@unieuro.com.br');
      await user.type(screen.getByLabelText('SENHA'), 'senhaerrada');
      await user.press(screen.getByRole('button', { name: 'ENTRAR' }));

      expect(screen.getByText('E-mail ou senha inválidos.')).toBeOnTheScreen();
    });

    it('realiza o login com sucesso e navega para o menu principal', async () => {
      const mockRepository = {
        findByEmail: jest.fn().mockResolvedValue({
          id: '1',
          name: 'Doutor Teste',
          email: 'teste@unieuro.com.br',
          crm: '12345/DF',
          passwordHash: 'hash_valido',
          active: true,
        }),
      };

      const user = userEvent.setup();
      render(<LoginScreen repository={mockRepository as any} />);

      await user.type(screen.getByLabelText('E-MAIL'), 'teste@unieuro.com.br');
      await user.type(screen.getByLabelText('SENHA'), 'senha_correta');
      await user.press(screen.getByRole('button', { name: 'ENTRAR' }));

      expect(useRouter().replace).toHaveBeenCalledWith('/menu');
    });

    it('guarda na sessão o profissional que entrou', async () => {
      function SessaoAtual() {
        const { professional } = useSession();
        return <Text>{professional ? `Sessão de ${professional.name}` : 'Sem sessão'}</Text>;
      }
      const mockRepository = {
        findByEmail: jest.fn().mockResolvedValue({
          id: 1,
          name: 'Doutor Teste',
          email: 'teste@unieuro.com.br',
          crmNumber: '12345',
          crmState: 'DF',
          cpf: '12345678901',
          passwordHash: 'hash_valido',
          active: true,
        }),
      };

      const user = userEvent.setup();
      render(
        <>
          <LoginScreen repository={mockRepository as any} />
          <SessaoAtual />
        </>,
      );
      expect(screen.getByText('Sem sessão')).toBeOnTheScreen();

      await user.type(screen.getByLabelText('E-MAIL'), 'teste@unieuro.com.br');
      await user.type(screen.getByLabelText('SENHA'), 'senha_correta');
      await user.press(screen.getByRole('button', { name: 'ENTRAR' }));

      expect(screen.getByText('Sessão de Doutor Teste')).toBeOnTheScreen();
    });

    it('entrar com conta desativada: não deixa entrar e mostra a mensagem genérica', async () => {
      const mockRepository = {
        findByEmail: jest.fn().mockResolvedValue({
          id: 1,
          name: 'Doutor Teste',
          email: 'teste@unieuro.com.br',
          crmNumber: '12345',
          crmState: 'DF',
          passwordHash: 'hash_valido',
          active: false,
        }),
      };

      const user = userEvent.setup();
      render(<LoginScreen repository={mockRepository as any} />);

      await user.type(screen.getByLabelText('E-MAIL'), 'teste@unieuro.com.br');
      await user.type(screen.getByLabelText('SENHA'), 'senha_correta');
      await user.press(screen.getByRole('button', { name: 'ENTRAR' }));

      expect(screen.getByText('E-mail ou senha inválidos.')).toBeOnTheScreen();
      expect(useRouter().replace).not.toHaveBeenCalled();
    });

    it('mostra uma faixa se ocorrer um erro inesperado no repositório', async () => {
      const mockRepository = {
        findByEmail: jest.fn().mockRejectedValue(new Error('Erro de base de dados')),
      };

      const user = userEvent.setup();
      render(<LoginScreen repository={mockRepository as any} />);

      await user.type(screen.getByLabelText('E-MAIL'), 'teste@unieuro.com.br');
      await user.type(screen.getByLabelText('SENHA'), 'senha1234');
      await user.press(screen.getByRole('button', { name: 'ENTRAR' }));

      expect(screen.getByText('Não foi possível entrar. Tente novamente.')).toBeOnTheScreen();
    });

    it('impede cliques repetidos enquanto o carregamento está ativo', async () => {
      const mockRepository = {
        findByEmail: jest.fn().mockReturnValue(new Promise(() => {})),
      };

      const user = userEvent.setup();
      render(<LoginScreen repository={mockRepository as any} />);

      await user.type(screen.getByLabelText('E-MAIL'), 'teste@unieuro.com.br');
      await user.type(screen.getByLabelText('SENHA'), 'senha1234');

      const botao = screen.getByRole('button', { name: 'ENTRAR' });
      await user.press(botao);
      await user.press(botao);

      expect(mockRepository.findByEmail).toHaveBeenCalledTimes(1);
    });
    it('limpa o erro do campo quando a pessoa começa a corrigi-lo', async () => {
      const mockRepository = {
        findByEmail: jest.fn(),
      };

      const user = userEvent.setup();
      render(<LoginScreen repository={mockRepository as any} />);

      await user.press(screen.getByRole('button', { name: 'ENTRAR' }));
      await user.type(screen.getByLabelText('E-MAIL'), 'ana@unieuro.com.br');

      expect(screen.queryByText('Preencha o e-mail.')).not.toBeOnTheScreen();
      expect(screen.getByText('Preencha a senha.')).toBeOnTheScreen();
      expect(mockRepository.findByEmail).not.toHaveBeenCalled();
    });
  });
});

// Primeiro superusuário do tablet (#122): a configuração do administrador e o primeiro acesso.
describe('LoginScreen: administrador do tablet', () => {
  const conta = (extra: object = {}) => ({
    id: 3,
    name: 'Coordenador da Pesquisa',
    email: 'coordenacao@unieuro.com.br',
    crmNumber: '12771',
    crmState: 'DF',
    passwordHash: 'hash_valido',
    active: true,
    superuser: true,
    ...extra,
  });

  beforeEach(() => {
    jest.mocked(useRouter().replace).mockClear();
    jest.mocked(useRouter().push).mockClear();
  });

  it('oferece configurar o administrador enquanto o tablet não tem superusuário', async () => {
    const repository = { findByEmail: jest.fn(), hasSuperuser: jest.fn(async () => false) };
    render(<LoginScreen repository={repository} />);

    const configurar = await screen.findByRole('button', { name: 'CONFIGURAR ADMINISTRADOR' });
    await userEvent.setup().press(configurar);

    expect(useRouter().push).toHaveBeenCalledWith('/configurar-administrador');
  });

  it('não oferece a configuração num tablet que já tem superusuário', async () => {
    const repository = { findByEmail: jest.fn(), hasSuperuser: jest.fn(async () => true) };
    render(<LoginScreen repository={repository} />);

    await waitFor(() => expect(repository.hasSuperuser).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'CONFIGURAR ADMINISTRADOR' })).toBeNull();
  });

  it('não oferece a configuração se a checagem do banco falhar', async () => {
    const repository = {
      findByEmail: jest.fn(),
      hasSuperuser: jest.fn().mockRejectedValue(new Error('ocupado')),
    };
    render(<LoginScreen repository={repository} />);

    await waitFor(() => expect(repository.hasSuperuser).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'CONFIGURAR ADMINISTRADOR' })).toBeNull();
  });

  it('com a senha provisória, leva à troca da senha em vez da tela inicial', async () => {
    const repository = {
      findByEmail: jest.fn().mockResolvedValue(conta({ provisionalPassword: true })),
      hasSuperuser: jest.fn(async () => true),
    };
    const user = userEvent.setup();
    render(<LoginScreen repository={repository} />);

    await user.type(screen.getByLabelText('E-MAIL'), 'coordenacao@unieuro.com.br');
    await user.type(screen.getByLabelText('SENHA'), 'Provisoria7');
    await user.press(screen.getByRole('button', { name: 'ENTRAR' }));

    expect(useRouter().replace).toHaveBeenCalledWith('/trocar-senha');
    expect(useRouter().replace).not.toHaveBeenCalledWith('/menu');
  });

  it('com a senha provisória, as outras telas não enxergam a sessão, nem chegando por um link', async () => {
    // O que a tela inicial e as demais leem da sessão: sem profissional, voltam ao login.
    function OutraTela() {
      const { professional, pendingPasswordChange } = useSession();
      return (
        <Text>
          {professional ? 'liberada' : 'sem sessão'}
          {pendingPasswordChange ? ' · troca pendente' : ''}
        </Text>
      );
    }
    const repository = {
      findByEmail: jest.fn().mockResolvedValue(conta({ provisionalPassword: true })),
      hasSuperuser: jest.fn(async () => true),
    };
    const user = userEvent.setup();
    render(
      <>
        <LoginScreen repository={repository} />
        <OutraTela />
      </>,
    );

    await user.type(screen.getByLabelText('E-MAIL'), 'coordenacao@unieuro.com.br');
    await user.type(screen.getByLabelText('SENHA'), 'Provisoria7');
    await user.press(screen.getByRole('button', { name: 'ENTRAR' }));

    expect(screen.getByText('sem sessão · troca pendente')).toBeOnTheScreen();
  });

  it('sem a senha provisória, a sessão vale para todas as telas', async () => {
    function OutraTela() {
      const { professional } = useSession();
      return <Text>{professional ? 'liberada' : 'sem sessão'}</Text>;
    }
    const repository = {
      findByEmail: jest.fn().mockResolvedValue(conta({ provisionalPassword: false })),
      hasSuperuser: jest.fn(async () => true),
    };
    const user = userEvent.setup();
    render(
      <>
        <LoginScreen repository={repository} />
        <OutraTela />
      </>,
    );

    await user.type(screen.getByLabelText('E-MAIL'), 'coordenacao@unieuro.com.br');
    await user.type(screen.getByLabelText('SENHA'), 'senha-do-coordenador');
    await user.press(screen.getByRole('button', { name: 'ENTRAR' }));

    expect(screen.getByText('liberada')).toBeOnTheScreen();
    expect(useRouter().replace).toHaveBeenCalledWith('/menu');
  });
});
