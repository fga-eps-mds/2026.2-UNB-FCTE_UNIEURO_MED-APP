import { useEffect } from 'react';
import { BackHandler } from 'react-native';

/**
 * Enquanto `bloqueado` for verdadeiro, o voltar do Android não faz nada (#166).
 *
 * Serve às telas que gravam algo: durante o salvamento, sair da tela não cancela a
 * gravação, que termina do mesmo jeito. Travar o voltar evita que a pessoa ache que
 * desistiu. Quando o salvamento acaba, o voltar volta a funcionar.
 */
export function useVoltarBloqueado(bloqueado: boolean) {
  useEffect(() => {
    if (!bloqueado) return;
    const inscricao = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => inscricao.remove();
  }, [bloqueado]);
}
