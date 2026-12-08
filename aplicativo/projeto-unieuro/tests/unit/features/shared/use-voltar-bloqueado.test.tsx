import { renderHook } from '@testing-library/react-native';
import { BackHandler } from 'react-native';

import { useVoltarBloqueado } from '@/features/shared/use-voltar-bloqueado';

function espiarVoltar() {
  const remover = jest.fn();
  const inscrever = jest
    .spyOn(BackHandler, 'addEventListener')
    .mockImplementation(() => ({ remove: remover }));
  return { inscrever, remover };
}

describe('useVoltarBloqueado (#166)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('sem salvamento em andamento, deixa o voltar do Android como está', () => {
    const { inscrever } = espiarVoltar();

    renderHook(() => useVoltarBloqueado(false));

    expect(inscrever).not.toHaveBeenCalled();
  });

  it('durante o salvamento, consome o voltar do Android, que não faz nada', () => {
    const { inscrever } = espiarVoltar();

    renderHook(() => useVoltarBloqueado(true));

    expect(inscrever).toHaveBeenCalledWith('hardwareBackPress', expect.any(Function));
    const [, aoVoltar] = inscrever.mock.calls[0];
    expect(aoVoltar({ type: 'hardwareBackPress', timeStamp: 0 })).toBe(true);
  });

  it('devolve o voltar quando o salvamento acaba', () => {
    const { remover } = espiarVoltar();
    const { rerender } = renderHook(
      ({ bloqueado }: { bloqueado: boolean }) => useVoltarBloqueado(bloqueado),
      { initialProps: { bloqueado: true } },
    );
    expect(remover).not.toHaveBeenCalled();

    rerender({ bloqueado: false });

    expect(remover).toHaveBeenCalledTimes(1);
  });
});
