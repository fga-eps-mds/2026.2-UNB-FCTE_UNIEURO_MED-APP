import { render, screen, within } from '@testing-library/react-native';
import { ScrollView } from 'react-native';

import { MarcarPacienteDialog } from '@/features/home/marcar-paciente-dialog';

describe('MarcarPacienteDialog (#177)', () => {
  it('com o teclado aberto, a senha e os botões ficam no cartão que rola e aceita o toque', () => {
    render(
      <MarcarPacienteDialog
        visible
        pedido={{ acao: 'marcar' }}
        paciente="Paciente de teste"
        onConfirm={jest.fn()}
        onCancel={jest.fn()}
        onDesatualizado={jest.fn()}
        onDone={jest.fn()}
      />,
    );

    const rolagem = screen.UNSAFE_getByType(ScrollView);
    expect(rolagem.props.keyboardShouldPersistTaps).toBe('handled');
    expect(within(rolagem).getByLabelText('CONFIRME COM A SUA SENHA')).toBeOnTheScreen();
    expect(within(rolagem).getByRole('button', { name: 'Confirmar marcação' })).toBeOnTheScreen();
    expect(within(rolagem).getByRole('button', { name: 'Cancelar' })).toBeOnTheScreen();
  });
});
