import { render, screen } from '@testing-library/react-native';
import { KeyboardAvoidingView, Platform, StyleSheet, Text } from 'react-native';

import { AreaDoTeclado } from '@/features/shared/area-do-teclado';

function areaRenderizada() {
  return screen.UNSAFE_getByType(KeyboardAvoidingView);
}

describe('AreaDoTeclado (#177)', () => {
  it('afasta o conteúdo do teclado com padding no Android, onde o sistema não encolhe a tela', () => {
    expect(Platform.OS).toBe('android');
    render(
      <AreaDoTeclado>
        <Text>Campo</Text>
      </AreaDoTeclado>,
    );

    expect(areaRenderizada().props.behavior).toBe('padding');
    expect(screen.getByText('Campo')).toBeOnTheScreen();
  });

  it('ocupa a tela inteira e aceita estilo extra', () => {
    render(
      <AreaDoTeclado style={{ backgroundColor: '#FFFFFF' }}>
        <Text>Campo</Text>
      </AreaDoTeclado>,
    );

    expect(StyleSheet.flatten(areaRenderizada().props.style)).toEqual({
      flex: 1,
      backgroundColor: '#FFFFFF',
    });
  });
});
