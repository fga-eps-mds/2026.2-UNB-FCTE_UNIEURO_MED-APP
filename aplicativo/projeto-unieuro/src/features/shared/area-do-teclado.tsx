import type { ReactNode } from 'react';
import { KeyboardAvoidingView, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

type AreaDoTecladoProps = {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
};

/**
 * Afasta o conteúdo do teclado em todas as plataformas (#177). No Android em tela cheia
 * (edge-to-edge, o padrão do Expo atual), o sistema não encolhe mais a janela quando o
 * teclado abre: sem esta área, o teclado cobre os campos de baixo.
 *
 * Envolve a tela inteira, por fora do `ScrollView`, para que o campo possa ser rolado
 * até a parte visível. Num `Modal`, fica dentro dele, porque o modal abre outra janela.
 *
 * Não passe `paddingBottom` no `style`: o `KeyboardAvoidingView` o substitui pela altura
 * do teclado (zero com o teclado fechado). Envolva a área que tem o espaçamento.
 */
export function AreaDoTeclado({ children, style }: AreaDoTecladoProps) {
  return (
    <KeyboardAvoidingView style={[estilos.area, style]} behavior="padding">
      {children}
    </KeyboardAvoidingView>
  );
}

const estilos = StyleSheet.create({
  area: { flex: 1 },
});
