import { render, screen, userEvent, within } from '@testing-library/react-native';
import { ScrollView } from 'react-native';

import { DIGITOS_VAZIOS } from '@/features/avaliacao/confirmacao-profissional';
import {
  CPF_NAO_CONFERE_PACIENTE_MARCAR,
  type ResultadoMarcacao,
  type TipoMarcacao,
} from '@/features/avaliacao/marcacao';
import {
  MarcarPacienteDialog,
  type MarcacaoPacientePedida,
} from '@/features/home/marcar-paciente-dialog';

type Confirmar = jest.Mock<Promise<ResultadoMarcacao>, [TipoMarcacao | null, string]>;
const ROTULO_CPF = 'QUATRO PRIMEIROS DÍGITOS DO SEU CPF';
const confirmar = (impl: () => Promise<ResultadoMarcacao>): Confirmar =>
  jest.fn<Promise<ResultadoMarcacao>, [TipoMarcacao | null, string]>(impl);

function renderDialog(
  pedido: MarcacaoPacientePedida = { acao: 'marcar' },
  onConfirm: Confirmar = confirmar(async () => ({ feito: true as const })),
) {
  const onDone = jest.fn();
  render(
    <MarcarPacienteDialog
      visible
      pedido={pedido}
      paciente="Paciente de teste"
      onConfirm={onConfirm}
      onCancel={jest.fn()}
      onDesatualizado={jest.fn()}
      onDone={onDone}
    />,
  );
  return { onConfirm, onDone };
}

describe('MarcarPacienteDialog (#47)', () => {
  it('com o teclado aberto, os dígitos do CPF e os botões ficam no cartão que rola e aceita o toque (#177)', () => {
    renderDialog();

    const rolagem = screen.UNSAFE_getByType(ScrollView);
    expect(rolagem.props.keyboardShouldPersistTaps).toBe('handled');
    expect(within(rolagem).getByLabelText(ROTULO_CPF)).toBeOnTheScreen();
    expect(within(rolagem).getByRole('button', { name: 'Confirmar marcação' })).toBeOnTheScreen();
    expect(within(rolagem).getByRole('button', { name: 'Cancelar' })).toBeOnTheScreen();
  });

  it('Cenário: marcar um paciente: confirma o tipo com os dígitos do CPF', async () => {
    const user = userEvent.setup();
    const { onConfirm, onDone } = renderDialog();

    await user.press(screen.getByRole('radio', { name: 'Material de ensino' }));
    const campo = screen.getByLabelText(ROTULO_CPF);
    expect(campo).toHaveProp('keyboardType', 'number-pad');
    expect(campo).toHaveProp('maxLength', 4);
    expect(campo).toHaveProp('secureTextEntry', true);
    await user.type(campo, '1114');
    await user.press(screen.getByRole('button', { name: 'Confirmar marcação' }));

    expect(onConfirm).toHaveBeenCalledWith('ensino', '1114');
    expect(onDone).toHaveBeenCalled();
  });

  it('guarda só os números digitados, até quatro', async () => {
    const user = userEvent.setup();
    const { onConfirm } = renderDialog({ acao: 'desmarcar', marcacoes: ['teste'] });

    await user.type(screen.getByLabelText(ROTULO_CPF), '1a1.1-4');
    await user.press(screen.getByRole('button', { name: 'Desfazer marcação' }));

    expect(onConfirm).toHaveBeenCalledWith(null, '1114');
  });

  it('sem os dígitos, pede o CPF e não grava', async () => {
    const user = userEvent.setup();
    const { onConfirm } = renderDialog();

    await user.press(screen.getByRole('radio', { name: 'Teste' }));
    await user.press(screen.getByRole('button', { name: 'Confirmar marcação' }));

    expect(screen.getByText(DIGITOS_VAZIOS)).toBeOnTheScreen();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('Cenário: dígitos incorretos: avisa e limpa o aviso quando o campo muda', async () => {
    const user = userEvent.setup();
    const onConfirm: Confirmar = confirmar(async () => ({
      feito: false as const,
      mensagem: CPF_NAO_CONFERE_PACIENTE_MARCAR,
    }));
    const { onDone } = renderDialog({ acao: 'marcar' }, onConfirm);

    await user.press(screen.getByRole('radio', { name: 'Teste' }));
    const campo = screen.getByLabelText(ROTULO_CPF);
    await user.type(campo, '9999');
    await user.press(screen.getByRole('button', { name: 'Confirmar marcação' }));
    expect(screen.getByText(CPF_NAO_CONFERE_PACIENTE_MARCAR)).toBeOnTheScreen();
    expect(onDone).not.toHaveBeenCalled();

    await user.clear(campo);
    expect(screen.queryByText(CPF_NAO_CONFERE_PACIENTE_MARCAR)).toBeNull();
  });
});
