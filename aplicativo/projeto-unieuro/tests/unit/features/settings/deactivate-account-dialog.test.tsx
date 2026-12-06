import { render, screen, within } from '@testing-library/react-native';
import { ScrollView } from 'react-native';

import type { AccountRepository } from '@/features/auth/account';
import { DeactivateAccountDialog } from '@/features/settings/deactivate-account-dialog';

describe('DeactivateAccountDialog (#177)', () => {
  it('com o teclado aberto, a senha e os botões ficam no cartão que rola e aceita o toque', () => {
    render(
      <DeactivateAccountDialog
        visible
        professionalId={7}
        repository={{} as AccountRepository}
        onCancel={jest.fn()}
        onDeactivated={jest.fn()}
      />,
    );

    const rolagem = screen.UNSAFE_getByType(ScrollView);
    expect(rolagem.props.keyboardShouldPersistTaps).toBe('handled');
    expect(within(rolagem).getByLabelText('CONFIRME COM A SUA SENHA')).toBeOnTheScreen();
    expect(within(rolagem).getByRole('button', { name: 'Desativar conta' })).toBeOnTheScreen();
    expect(within(rolagem).getByRole('button', { name: 'Cancelar' })).toBeOnTheScreen();
  });
});
