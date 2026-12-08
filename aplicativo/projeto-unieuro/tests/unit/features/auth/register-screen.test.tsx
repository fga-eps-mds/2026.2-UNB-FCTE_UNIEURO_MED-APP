import { act, fireEvent, render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { BackHandler, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';

import type { ProfessionalRepository } from '@/features/auth/registration';
import { MAX_NAME_LENGTH } from '@/features/shared/name';
import RegisterScreen from '../../../../src/features/auth/register-screen';

jest.mock('@/features/auth/password', () => ({
  hashPassword: jest.fn(async () => 'hash-da-senha'),
}));

function criarRepositorio(
  sobrescritas: Partial<ProfessionalRepository> = {},
): ProfessionalRepository {
  return {
    emailExists: jest.fn(async () => false),
    crmExists: jest.fn(async () => false),
    cpfExists: jest.fn(async () => false),
    insert: jest.fn(async () => undefined),
    ...sobrescritas,
  };
}

/** Preenche todos os campos do formulário com dados válidos. */
async function preencherFormulario(
  user: ReturnType<typeof userEvent.setup>,
  senha = 'senha-forte',
  confirmacao = 'senha-forte',
) {
  await user.type(screen.getByLabelText('NOME COMPLETO'), 'Ana Carolina Souza');
  await user.type(screen.getByLabelText('E-MAIL'), 'ana.souza@unieuro.com.br');
  await user.type(screen.getByLabelText('CRM'), '12345/DF');
  await user.type(screen.getByLabelText('CPF'), '111.444.777-35');
  await user.type(screen.getByLabelText('SENHA'), senha);
  await user.type(screen.getByLabelText('CONFIRMAR SENHA'), confirmacao);
}

describe('RegisterScreen', () => {
  it('identifica os seis campos para leitores de tela', () => {
    render(<RegisterScreen />);

    for (const rotulo of ['NOME COMPLETO', 'E-MAIL', 'CRM', 'CPF', 'SENHA', 'CONFIRMAR SENHA']) {
      expect(screen.getByLabelText(rotulo)).toBeOnTheScreen();
    }
  });

  it('coloca os pontos e o traço no CPF enquanto o médico digita', async () => {
    const user = userEvent.setup();
    render(<RegisterScreen />);

    await user.type(screen.getByLabelText('CPF'), '11144477735');

    expect(screen.getByLabelText('CPF')).toHaveDisplayValue('111.444.777-35');
  });

  it('esconde o conteúdo dos dois campos de senha', () => {
    render(<RegisterScreen />);

    expect(screen.getByLabelText('SENHA')).toHaveProp('secureTextEntry', true);
    expect(screen.getByLabelText('CONFIRMAR SENHA')).toHaveProp('secureTextEntry', true);
  });

  it('apresenta o título como cabeçalho', () => {
    render(<RegisterScreen />);

    expect(screen.getByRole('header', { name: 'CRIAR CONTA' })).toBeOnTheScreen();
  });

  describe('validação', () => {
    it('recusa o envio com campos em branco', async () => {
      const user = userEvent.setup();
      render(<RegisterScreen />);

      await user.press(screen.getByRole('button', { name: 'CRIAR CONTA' }));

      for (const message of [
        'Preencha o nome.',
        'Preencha o e-mail.',
        'Preencha o CRM.',
        'Preencha o CPF.',
        'Preencha a senha.',
        'Preencha a confirmação de senha.',
      ]) {
        expect(screen.getByText(message)).toBeOnTheScreen();
      }
      expect(screen.getByLabelText('NOME COMPLETO')).toHaveProp(
        'accessibilityHint',
        'Preencha o nome.',
      );
    });

    it('recusa o envio quando falta apenas um campo', async () => {
      const user = userEvent.setup();
      render(<RegisterScreen />);

      await user.type(screen.getByLabelText('NOME COMPLETO'), 'Ana Carolina Souza');
      await user.type(screen.getByLabelText('E-MAIL'), 'ana.souza@unieuro.com.br');
      await user.type(screen.getByLabelText('CRM'), '12345/DF');
      await user.type(screen.getByLabelText('SENHA'), 'senha-forte');
      await user.type(screen.getByLabelText('CONFIRMAR SENHA'), 'senha-forte');
      await user.press(screen.getByRole('button', { name: 'CRIAR CONTA' }));

      expect(screen.getByText('Preencha o CPF.')).toBeOnTheScreen();
      expect(screen.queryByText('Preencha o nome.')).not.toBeOnTheScreen();
    });

    it('remove o erro do campo corrigido sem esconder os demais', async () => {
      const user = userEvent.setup();
      render(<RegisterScreen />);

      await user.press(screen.getByRole('button', { name: 'CRIAR CONTA' }));
      await user.type(screen.getByLabelText('NOME COMPLETO'), 'Ana Souza');

      expect(screen.queryByText('Preencha o nome.')).not.toBeOnTheScreen();
      expect(screen.getByText('Preencha o CPF.')).toBeOnTheScreen();
    });

    it('indica um CPF inválido no próprio campo', async () => {
      const user = userEvent.setup();
      render(<RegisterScreen />);

      await preencherFormulario(user);
      await user.clear(screen.getByLabelText('CPF'));
      await user.type(screen.getByLabelText('CPF'), '000.000.000-00');
      await user.press(screen.getByRole('button', { name: 'CRIAR CONTA' }));

      expect(screen.getByText('Informe um CPF válido.')).toBeOnTheScreen();
      expect(screen.getByLabelText('CPF')).toHaveProp(
        'accessibilityHint',
        'Informe um CPF válido.',
      );
    });

    it('trata campo só com espaços como campo em branco', async () => {
      const user = userEvent.setup();
      render(<RegisterScreen />);

      await preencherFormulario(user);
      await user.clear(screen.getByLabelText('CRM'));
      await user.type(screen.getByLabelText('CRM'), '   ');
      await user.press(screen.getByRole('button', { name: 'CRIAR CONTA' }));

      expect(screen.getByText('Preencha o CRM.')).toBeOnTheScreen();
    });

    it('recusa o envio quando a confirmação não bate com a senha', async () => {
      const user = userEvent.setup();
      render(<RegisterScreen />);

      await preencherFormulario(user, 'senha-forte', 'senha-errada');
      await user.press(screen.getByRole('button', { name: 'CRIAR CONTA' }));

      expect(screen.getByText('Confira a senha e a confirmação.')).toBeOnTheScreen();
      expect(screen.getByLabelText('CONFIRMAR SENHA')).toHaveProp(
        'accessibilityHint',
        'Confira a senha e a confirmação.',
      );
    });

    it('avisa que o banco ainda não está conectado quando a tela não recebe repositório', async () => {
      const user = userEvent.setup();
      render(<RegisterScreen />);

      await preencherFormulario(user);
      await user.press(screen.getByRole('button', { name: 'CRIAR CONTA' }));

      expect(screen.getByText('O cadastro ainda não está disponível.')).toBeOnTheScreen();
    });
  });

  describe('com o banco conectado', () => {
    it('salva o profissional e volta para a tela de acesso', async () => {
      const repositorio = criarRepositorio();
      const user = userEvent.setup();
      render(<RegisterScreen repository={repositorio} />);

      await preencherFormulario(user);
      jest.useFakeTimers();
      await act(async () => {
        fireEvent.press(screen.getByRole('button', { name: 'CRIAR CONTA' }));
      });

      expect(repositorio.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'ana.souza@unieuro.com.br',
          crmNumber: '12345',
          crmState: 'DF',
          cpf: '11144477735',
          passwordHash: 'hash-da-senha',
        }),
      );
      expect(
        screen.getByText('Conta criada. Entre com o e-mail e a senha cadastrados.'),
      ).toBeOnTheScreen();
      expect(
        screen.getByLabelText('Sucesso. Conta criada. Entre com o e-mail e a senha cadastrados.'),
      ).toBeOnTheScreen();
      expect(screen.getByTestId('success-toast')).toHaveStyle({ position: 'absolute', bottom: 24 });
      expect(
        screen.UNSAFE_getByType(ScrollView).findAllByProps({ testID: 'success-toast' }),
      ).toHaveLength(0);
      expect(useRouter().replace).not.toHaveBeenCalled();

      act(() => jest.advanceTimersByTime(4000));
      expect(screen.queryByTestId('success-toast')).not.toBeOnTheScreen();
      expect(useRouter().replace).toHaveBeenCalledWith('/');
      jest.useRealTimers();
    });

    it.each([
      [
        'o e-mail já está cadastrado',
        { emailExists: jest.fn(async () => true) },
        'Já existe um profissional cadastrado com este e-mail.',
        'E-MAIL',
      ],
      [
        'o CRM já está cadastrado',
        { crmExists: jest.fn(async () => true) },
        'Já existe um profissional cadastrado com este CRM.',
        'CRM',
      ],
      [
        'o CPF já está cadastrado',
        { cpfExists: jest.fn(async () => true) },
        'Já existe um profissional cadastrado com este CPF.',
        'CPF',
      ],
      [
        'o banco falha ao salvar',
        { insert: jest.fn(async () => Promise.reject(new Error('falha no banco'))) },
        'Não foi possível salvar o cadastro. Tente novamente.',
        null,
      ],
    ])(
      'mostra o motivo e continua no cadastro quando %s',
      async (_caso, sobrescritas, mensagem, campo) => {
        const user = userEvent.setup();
        render(<RegisterScreen repository={criarRepositorio(sobrescritas)} />);

        await preencherFormulario(user);
        await user.press(screen.getByRole('button', { name: 'CRIAR CONTA' }));

        expect(screen.getByText(mensagem)).toBeOnTheScreen();
        if (campo) {
          expect(screen.getByLabelText(campo)).toHaveProp('accessibilityHint', mensagem);
        } else {
          expect(screen.getByLabelText(`Erro. ${mensagem}`)).toBeOnTheScreen();
        }
        expect(useRouter().replace).not.toHaveBeenCalled();
      },
    );

    it('não envia de novo enquanto o cadastro está sendo salvo', async () => {
      const repositorio = criarRepositorio({
        emailExists: jest.fn(() => new Promise<boolean>(() => undefined)),
      });
      const user = userEvent.setup();
      render(<RegisterScreen repository={repositorio} />);

      await preencherFormulario(user);
      await user.press(screen.getByRole('button', { name: 'CRIAR CONTA' }));
      await user.press(screen.getByRole('button', { name: 'CRIAR CONTA' }));

      expect(repositorio.emailExists).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: 'CRIAR CONTA' })).toBeDisabled();
    });
  });

  it('volta para a tela de acesso ao tocar em "Já tenho conta"', async () => {
    const user = userEvent.setup();
    render(<RegisterScreen />);

    await user.press(screen.getByRole('button', { name: 'Já tenho conta? ENTRAR' }));

    expect(useRouter().replace).toHaveBeenCalledWith('/');
  });

  /** Mesma medição por `onLayout` da tela de acesso. */
  it('passa para a disposição de tablet quando a área medida é larga', () => {
    render(<RegisterScreen />);

    fireEvent(screen.UNSAFE_getByType(ScrollView), 'layout', {
      nativeEvent: { layout: { width: 800, height: 1280 } },
    });

    expect(screen.getByRole('header', { name: 'CRIAR CONTA' })).toHaveStyle({ fontSize: 32 });
  });

  it('não deixa digitar nem colar um nome acima do limite', () => {
    render(<RegisterScreen />);

    expect(screen.getByLabelText('NOME COMPLETO')).toHaveProp('maxLength', MAX_NAME_LENGTH);
  });

  it('Cenário da #166: enquanto a conta é gravada, não dá para sair do cadastro', async () => {
    const remover = jest.fn();
    const inscrever = jest
      .spyOn(BackHandler, 'addEventListener')
      .mockImplementation(() => ({ remove: remover }));
    let liberar = () => {};
    const repositorio = criarRepositorio({
      insert: jest.fn(() => new Promise<void>((resolve) => (liberar = resolve))),
    });
    const user = userEvent.setup();
    render(<RegisterScreen repository={repositorio} />);

    await preencherFormulario(user);
    await user.press(screen.getByRole('button', { name: 'CRIAR CONTA' }));
    await waitFor(() => expect(repositorio.insert).toHaveBeenCalled());

    const entrar = screen.getByRole('button', { name: 'Já tenho conta? ENTRAR' });
    expect(entrar).toBeDisabled();
    fireEvent.press(entrar);
    const [, aoVoltar] = inscrever.mock.calls[inscrever.mock.calls.length - 1];
    expect(aoVoltar({ type: 'hardwareBackPress', timeStamp: 0 })).toBe(true);
    expect(useRouter().replace).not.toHaveBeenCalled();

    await act(async () => liberar());
    expect(await screen.findByText(/Conta criada/)).toBeOnTheScreen();
    // Gravada a conta, o voltar do Android volta a funcionar.
    expect(remover).toHaveBeenCalled();
    inscrever.mockRestore();
  });
});
