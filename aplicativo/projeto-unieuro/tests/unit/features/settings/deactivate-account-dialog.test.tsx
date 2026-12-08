import {
  act,
  fireEvent,
  render,
  screen,
  userEvent,
  waitFor,
  within,
} from '@testing-library/react-native';
import { Modal, ScrollView } from 'react-native';

import type { AccountRepository } from '@/features/auth/account';
import { DeactivateAccountDialog } from '@/features/settings/deactivate-account-dialog';
import {
  SENHA_DE_TESTE,
  abrirTabletComAnaEBruno,
  type TabletComAnaEBruno,
} from '../../../test-support/tablet';

jest.mock('@/db/cpf-runtime', () => ({ cpfProtector: {} }));

let tablet: TabletComAnaEBruno;

beforeEach(async () => {
  tablet = await abrirTabletComAnaEBruno();
});

afterEach(async () => {
  await tablet.fechar();
});

function renderDialogo(repository: AccountRepository = tablet.repository) {
  const onCancel = jest.fn();
  const onDeactivated = jest.fn();
  render(
    <DeactivateAccountDialog
      visible
      professionalId={tablet.anaId}
      repository={repository}
      onCancel={onCancel}
      onDeactivated={onDeactivated}
    />,
  );
  return { onCancel, onDeactivated };
}

describe('DeactivateAccountDialog', () => {
  it('com o teclado aberto, a senha e os botões ficam no cartão que rola e aceita o toque (#177)', () => {
    renderDialogo();

    const rolagem = screen.UNSAFE_getByType(ScrollView);
    expect(rolagem.props.keyboardShouldPersistTaps).toBe('handled');
    expect(within(rolagem).getByLabelText('CONFIRME COM A SUA SENHA')).toBeOnTheScreen();
    expect(within(rolagem).getByRole('button', { name: 'Desativar conta' })).toBeOnTheScreen();
    expect(within(rolagem).getByRole('button', { name: 'Cancelar' })).toBeOnTheScreen();
  });

  it('antes de confirmar, Cancelar fecha o diálogo sem desativar a conta', async () => {
    const user = userEvent.setup();
    const { onCancel, onDeactivated } = renderDialogo();

    await user.type(screen.getByLabelText('CONFIRME COM A SUA SENHA'), SENHA_DE_TESTE);
    await user.press(screen.getByRole('button', { name: 'Cancelar' }));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onDeactivated).not.toHaveBeenCalled();
    expect((await tablet.repository.findById(tablet.anaId))!.active).toBe(true);
  });

  it('Cenário da #166: Cancelar e o voltar ficam travados durante a desativação', async () => {
    let liberar = async () => {};
    const lento: AccountRepository = {
      ...tablet.repository,
      deactivate: jest.fn(
        (id: number, quando: string) =>
          new Promise<void>((resolve) => {
            liberar = () => tablet.repository.deactivate(id, quando).then(resolve);
          }),
      ),
    };
    const user = userEvent.setup();
    const { onCancel, onDeactivated } = renderDialogo(lento);

    await user.type(screen.getByLabelText('CONFIRME COM A SUA SENHA'), SENHA_DE_TESTE);
    await user.press(screen.getByRole('button', { name: 'Desativar conta' }));
    await waitFor(() => expect(lento.deactivate).toHaveBeenCalled());

    const cancelar = screen.getByRole('button', { name: 'Cancelar' });
    expect(cancelar).toBeDisabled();
    fireEvent.press(cancelar);
    // O voltar do Android, num Modal, chega como onRequestClose.
    fireEvent(screen.UNSAFE_getByType(Modal), 'requestClose');
    expect(onCancel).not.toHaveBeenCalled();

    await act(() => liberar());
    await waitFor(() => expect(onDeactivated).toHaveBeenCalledTimes(1));
    expect(onCancel).not.toHaveBeenCalled();
    expect((await tablet.repository.findById(tablet.anaId))!.active).toBe(false);
  });
});
