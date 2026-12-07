import { act, fireEvent, render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { useRouter } from 'expo-router';
import { BackHandler, Text } from 'react-native';

import type { AccountRepository } from '@/features/auth/account';
import { verifyPassword } from '@/features/auth/password';
import { MAX_NAME_LENGTH } from '@/features/shared/name';
import { SessionProvider, useSession, type SessionProfessional } from '@/features/auth/session';
import EditAccountScreen, {
  PASSWORD_CHANGED,
  PROFILE_SAVED,
  SAVE_FAILED,
} from '@/features/settings/edit-account-screen';
import {
  ANA,
  SENHA_DE_TESTE,
  abrirTabletComAnaEBruno,
  type TabletComAnaEBruno,
} from '../../../test-support/tablet';

jest.mock('@/db/cpf-runtime', () => ({ cpfProtector: {} }));

// A tela grava e lê de um SQLite de verdade: o teste vai da tela ao banco.

let tablet: TabletComAnaEBruno;

beforeEach(async () => {
  tablet = await abrirTabletComAnaEBruno();
});

afterEach(async () => {
  await tablet.fechar();
});

function SessaoAtual() {
  const { professional } = useSession();
  return (
    <>
      <Text>{professional ? `Sessão: ${professional.name}` : 'Sem sessão'}</Text>
      {professional?.superuser ? <Text>Perfil: superusuário</Text> : null}
    </>
  );
}

function renderTela(
  sessao: SessionProfessional | null = { id: tablet.anaId, ...ANA },
  repository: AccountRepository = tablet.repository,
) {
  return render(
    <SessionProvider initialProfessional={sessao}>
      <EditAccountScreen repository={repository} />
      <SessaoAtual />
    </SessionProvider>,
  );
}

async function substituir(user: ReturnType<typeof userEvent.setup>, rotulo: string, texto: string) {
  const campo = screen.getByLabelText(rotulo);
  await user.clear(campo);
  if (texto) await user.type(campo, texto);
}

const contaDaAna = () => tablet.repository.findById(tablet.anaId);

describe('EditAccountScreen', () => {
  it('abre com os dados atuais e o CPF bloqueado, sem mostrar o número', () => {
    renderTela();

    expect(screen.getByRole('header', { name: 'Editar meus dados' })).toBeOnTheScreen();
    expect(screen.getByLabelText('NOME COMPLETO')).toHaveDisplayValue('Ana Carolina Souza');
    expect(screen.getByLabelText('E-MAIL')).toHaveDisplayValue('ana.souza@unieuro.com.br');
    expect(screen.getByLabelText('CRM')).toHaveDisplayValue('12345');
    expect(screen.getByLabelText('UF DO CRM')).toHaveDisplayValue('DF');
    expect(screen.getByLabelText('CPF não pode ser alterado')).toBeOnTheScreen();
    expect(screen.queryByText(/111\.?444\.?777/)).toBeNull();
  });

  it('dados atualizados: grava no banco, atualiza a sessão e confirma na tela', async () => {
    const user = userEvent.setup();
    renderTela();

    await substituir(user, 'NOME COMPLETO', 'Ana Souza');
    await substituir(user, 'CRM', '67890');
    await substituir(user, 'UF DO CRM', 'SP');
    await user.type(screen.getByLabelText('CONFIRME COM A SUA SENHA ATUAL'), SENHA_DE_TESTE);
    await user.press(screen.getByRole('button', { name: 'Salvar' }));

    await expect(contaDaAna()).resolves.toMatchObject({
      name: 'Ana Souza',
      crmNumber: '67890',
      crmState: 'SP',
    });
    expect(screen.getByText('Sessão: Ana Souza')).toBeOnTheScreen();
    expect(screen.getByText(PROFILE_SAVED)).toBeOnTheScreen();
    expect(screen.getByLabelText('CONFIRME COM A SUA SENHA ATUAL')).toHaveDisplayValue('');
  });

  it('salvar os dados não tira o perfil de superusuário da sessão (#49)', async () => {
    const user = userEvent.setup();
    renderTela({ id: tablet.anaId, ...ANA, superuser: true });

    await substituir(user, 'NOME COMPLETO', 'Ana Souza');
    await user.type(screen.getByLabelText('CONFIRME COM A SUA SENHA ATUAL'), SENHA_DE_TESTE);
    await user.press(screen.getByRole('button', { name: 'Salvar' }));

    expect(await screen.findByText('Sessão: Ana Souza')).toBeOnTheScreen();
    expect(screen.getByText('Perfil: superusuário')).toBeOnTheScreen();
  });

  it('dado já usado por outra conta: avisa no campo e não altera o cadastro', async () => {
    const user = userEvent.setup();
    renderTela();

    await substituir(user, 'E-MAIL', 'bruno.lima@unieuro.com.br');
    await user.type(screen.getByLabelText('CONFIRME COM A SUA SENHA ATUAL'), SENHA_DE_TESTE);
    await user.press(screen.getByRole('button', { name: 'Salvar' }));

    expect(screen.getByText('Este e-mail já está em uso por outra conta.')).toBeOnTheScreen();
    await expect(contaDaAna()).resolves.toMatchObject({ email: ANA.email });
    expect(useRouter().back).not.toHaveBeenCalled();
  });

  it('campo inválido na edição: indica cada campo a corrigir e não altera o cadastro', async () => {
    const user = userEvent.setup();
    renderTela();

    await substituir(user, 'NOME COMPLETO', '');
    await substituir(user, 'E-MAIL', 'ana@');
    await substituir(user, 'CRM', '12A45');
    await user.type(screen.getByLabelText('CONFIRME COM A SUA SENHA ATUAL'), SENHA_DE_TESTE);
    await user.press(screen.getByRole('button', { name: 'Salvar' }));

    expect(screen.getByText('Preencha o nome.')).toBeOnTheScreen();
    expect(screen.getByLabelText('Erro. Preencha o nome.')).toBeOnTheScreen();
    expect(screen.getByText('Informe um e-mail válido.')).toBeOnTheScreen();
    expect(screen.getByText('O CRM tem só números.')).toBeOnTheScreen();
    await expect(contaDaAna()).resolves.toMatchObject(ANA);
  });

  it('senha atual incorreta: não altera os dados', async () => {
    const user = userEvent.setup();
    renderTela();

    await substituir(user, 'NOME COMPLETO', 'Outro Nome');
    await user.type(screen.getByLabelText('CONFIRME COM A SUA SENHA ATUAL'), 'senha-errada');
    await user.press(screen.getByRole('button', { name: 'Salvar' }));

    expect(screen.getByText('A senha atual não confere.')).toBeOnTheScreen();
    await expect(contaDaAna()).resolves.toMatchObject({ name: ANA.name });
  });

  it('troca de senha: passa a valer a nova senha e limpa os campos', async () => {
    const user = userEvent.setup();
    renderTela();

    await user.type(screen.getByLabelText('SENHA ATUAL'), SENHA_DE_TESTE);
    await user.type(screen.getByLabelText('NOVA SENHA'), 'nova-senha-123');
    await user.type(screen.getByLabelText('CONFIRMAR NOVA SENHA'), 'nova-senha-123');
    await user.press(screen.getByRole('button', { name: 'Trocar senha' }));

    expect(screen.getByText(PASSWORD_CHANGED)).toBeOnTheScreen();
    expect(screen.getByLabelText('NOVA SENHA')).toHaveDisplayValue('');
    const conta = await contaDaAna();
    await expect(verifyPassword('nova-senha-123', conta!.passwordHash)).resolves.toBe(true);
    await expect(verifyPassword(SENHA_DE_TESTE, conta!.passwordHash)).resolves.toBe(false);
  });

  it('senha atual incorreta: não troca a senha', async () => {
    const user = userEvent.setup();
    renderTela();

    await user.type(screen.getByLabelText('SENHA ATUAL'), 'senha-errada');
    await user.type(screen.getByLabelText('NOVA SENHA'), 'nova-senha-123');
    await user.type(screen.getByLabelText('CONFIRMAR NOVA SENHA'), 'nova-senha-123');
    await user.press(screen.getByRole('button', { name: 'Trocar senha' }));

    expect(screen.getByText('A senha atual não confere.')).toBeOnTheScreen();
    const conta = await contaDaAna();
    await expect(verifyPassword(SENHA_DE_TESTE, conta!.passwordHash)).resolves.toBe(true);
  });

  it('cancela a edição e volta para as configurações', async () => {
    const user = userEvent.setup();
    renderTela();

    await user.press(screen.getByRole('button', { name: 'Cancelar' }));

    expect(useRouter().back).toHaveBeenCalled();
  });

  it('volta para as configurações pela barra do topo', async () => {
    const user = userEvent.setup();
    renderTela();

    await user.press(screen.getByRole('button', { name: 'Voltar para as configurações' }));

    expect(useRouter().back).toHaveBeenCalled();
  });

  it('volta para o login quando ninguém entrou', () => {
    renderTela(null);

    expect(useRouter().replace).toHaveBeenCalledWith('/');
    expect(screen.queryByRole('header', { name: 'Editar meus dados' })).toBeNull();
  });

  describe('quando o banco falha', () => {
    const quebrado = () =>
      ({
        findById: jest.fn().mockRejectedValue(new Error('banco indisponível')),
      }) as unknown as AccountRepository;

    it('avisa ao salvar os dados', async () => {
      const user = userEvent.setup();
      renderTela({ id: tablet.anaId, ...ANA }, quebrado());

      await user.type(screen.getByLabelText('CONFIRME COM A SUA SENHA ATUAL'), SENHA_DE_TESTE);
      await user.press(screen.getByRole('button', { name: 'Salvar' }));

      expect(screen.getByText(SAVE_FAILED)).toBeOnTheScreen();
      expect(screen.queryByText(PROFILE_SAVED)).toBeNull();
    });

    it('avisa ao trocar a senha', async () => {
      const user = userEvent.setup();
      renderTela({ id: tablet.anaId, ...ANA }, quebrado());

      await user.type(screen.getByLabelText('SENHA ATUAL'), SENHA_DE_TESTE);
      await user.type(screen.getByLabelText('NOVA SENHA'), 'nova-senha-123');
      await user.type(screen.getByLabelText('CONFIRMAR NOVA SENHA'), 'nova-senha-123');
      await user.press(screen.getByRole('button', { name: 'Trocar senha' }));

      expect(screen.getByText(SAVE_FAILED)).toBeOnTheScreen();
      expect(screen.queryByText(PASSWORD_CHANGED)).toBeNull();
    });
  });

  it('não deixa digitar nem colar um nome acima do limite', () => {
    renderTela();

    expect(screen.getByLabelText('NOME COMPLETO')).toHaveProp('maxLength', MAX_NAME_LENGTH);
  });

  it('corta em uma linha o nome do profissional no topo', () => {
    renderTela();

    expect(screen.getByText('Ana Carolina Souza')).toHaveProp('numberOfLines', 1);
  });

  describe('Cenário da #166: sair durante o salvamento', () => {
    /** Repositório que segura a gravação até o teste liberar. */
    function lento(metodo: 'updateProfile' | 'updatePasswordHash') {
      const gravar = tablet.repository[metodo] as (...args: unknown[]) => Promise<void>;
      let liberar = async () => {};
      const segurar = jest.fn(
        (...args: unknown[]) =>
          new Promise<void>((resolve) => {
            liberar = () => gravar(...args).then(resolve);
          }),
      );
      const repository = { ...tablet.repository, [metodo]: segurar } as AccountRepository;
      return { repository, liberar: () => liberar() };
    }

    function espiarVoltar() {
      return jest
        .spyOn(BackHandler, 'addEventListener')
        .mockImplementation(() => ({ remove: jest.fn() }));
    }

    function confereSaidaTravada(inscrever: ReturnType<typeof espiarVoltar>) {
      const voltar = screen.getByRole('button', { name: 'Voltar para as configurações' });
      const cancelar = screen.getByRole('button', { name: 'Cancelar' });
      expect(voltar).toBeDisabled();
      expect(cancelar).toBeDisabled();
      fireEvent.press(voltar);
      fireEvent.press(cancelar);
      const [, aoVoltar] = inscrever.mock.calls[inscrever.mock.calls.length - 1];
      expect(aoVoltar({ type: 'hardwareBackPress', timeStamp: 0 })).toBe(true);
      expect(useRouter().back).not.toHaveBeenCalled();
    }

    it('com os dados sendo salvos, voltar e cancelar ficam travados até o fim', async () => {
      const inscrever = espiarVoltar();
      const { repository, liberar } = lento('updateProfile');
      const user = userEvent.setup();
      renderTela({ id: tablet.anaId, ...ANA }, repository);

      await substituir(user, 'NOME COMPLETO', 'Ana Carolina Souza Lima');
      await user.type(screen.getByLabelText('CONFIRME COM A SUA SENHA ATUAL'), SENHA_DE_TESTE);
      await user.press(screen.getByRole('button', { name: 'Salvar' }));
      await waitFor(() => expect(repository.updateProfile).toHaveBeenCalled());

      confereSaidaTravada(inscrever);

      await act(liberar);
      expect(await screen.findByText(PROFILE_SAVED)).toBeOnTheScreen();
      expect((await contaDaAna())!.name).toBe('Ana Carolina Souza Lima');
      await user.press(screen.getByRole('button', { name: 'Cancelar' }));
      expect(useRouter().back).toHaveBeenCalledTimes(1);
      inscrever.mockRestore();
    });

    it('com a senha sendo trocada, voltar e cancelar ficam travados até o fim', async () => {
      const inscrever = espiarVoltar();
      const { repository, liberar } = lento('updatePasswordHash');
      const user = userEvent.setup();
      renderTela({ id: tablet.anaId, ...ANA }, repository);

      await user.type(screen.getByLabelText('SENHA ATUAL'), SENHA_DE_TESTE);
      await user.type(screen.getByLabelText('NOVA SENHA'), 'nova-senha-123');
      await user.type(screen.getByLabelText('CONFIRMAR NOVA SENHA'), 'nova-senha-123');
      await user.press(screen.getByRole('button', { name: 'Trocar senha' }));
      await waitFor(() => expect(repository.updatePasswordHash).toHaveBeenCalled());

      confereSaidaTravada(inscrever);

      await act(liberar);
      expect(await screen.findByText(PASSWORD_CHANGED)).toBeOnTheScreen();
      await user.press(screen.getByRole('button', { name: 'Voltar para as configurações' }));
      expect(useRouter().back).toHaveBeenCalledTimes(1);
      inscrever.mockRestore();
    });
  });
});
