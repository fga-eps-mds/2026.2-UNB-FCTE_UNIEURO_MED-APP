#!/bin/sh
# Roda os fluxos no emulador da esteira (.github/workflows/e2e.yml). Os resultados viram
# anotações, que aparecem na página da execução sem precisar abrir o log.
#
#   sh .maestro/ci.sh caminho/do/app.apk
log="${RUNNER_TEMP:-/tmp}/e2e.log"

# anotar <tipo> <título>: transforma o que chega na entrada em uma anotação.
anotar() {
  corpo=$(sed 's/%/%25/g' | awk '{printf "%s%%0A", $0}')
  echo "::$1 title=$2::$corpo"
}

# O emulador recém-ligado às vezes trava o launcher, e o aviso "Pixel Launcher isn't
# responding" fica por cima do app: o fluxo não acha nada na tela. Os avisos de travamento
# ficam escondidos antes de mudar a tela, e o que já estiver aberto é fechado.
adb shell settings put global hide_error_dialogs 1
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1

# Medidas em pontos de um tablet deitado (1280 x 800), com menos pixels para o emulador.
adb shell wm size 1280x800
adb shell wm density 160
adb install -r "$1" || exit 1

rodar_fluxo() {
  if sh .maestro/rodar-partes.sh "$@" >"$log" 2>&1; then resultado=0; else resultado=1; fi
  cat "$log"
  grep -E '^(PASSOU|FALHOU)' "$log" | anotar notice "Partes do fluxo $1"
  [ "$resultado" -eq 0 ] && return 0

  grep -E -A6 'FAILED|Exception|rror:' "$log" | head -40 | anotar error "Falha no fluxo $1"
  adb shell uiautomator dump /sdcard/tela.xml >/dev/null 2>&1
  adb shell cat /sdcard/tela.xml | grep -oE '(text|content-desc)="[^"]+"' | head -60 |
    anotar error "Textos na tela quando o fluxo $1 falhou"
  mkdir -p "$HOME/.maestro/tests"
  adb exec-out screencap -p >"$HOME/.maestro/tests/tela-no-fim.png"
  return 1
}

# Os demais usam a conta que o fluxo principal criou, então só a falha dele encerra a
# execução. Os seguintes entram de novo no app, para a falha de um fluxo não esconder o
# resultado dos outros. A conta reabre o app sozinha e termina com a senha de sempre.
# O administrador vem por último porque apaga os dados e desativa a médica.
rodar_fluxo principal || exit 1
falhas=0
rodar_fluxo desistencia || falhas=1
rodar_fluxo recusa entrar || falhas=1
rodar_fluxo responsavel entrar || falhas=1
rodar_fluxo validacoes entrar || falhas=1
rodar_fluxo marcacao entrar || falhas=1
rodar_fluxo conta || falhas=1
rodar_fluxo administrador || falhas=1
exit "$falhas"
