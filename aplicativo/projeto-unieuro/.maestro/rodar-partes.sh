#!/bin/sh
# Roda os testes de ponta a ponta parte por parte e para na primeira que falhar.
# Depois do ajuste, retome a partir dela, sem repetir o que já passou.
#
#   sh .maestro/rodar-partes.sh principal             tudo, desde o cadastro
#   sh .maestro/rodar-partes.sh principal tarefa1     a partir da tarefa 1
#   sh .maestro/rodar-partes.sh desistencia           depois do principal
#   sh .maestro/rodar-partes.sh recusa entrar         recusa do termo
#   sh .maestro/rodar-partes.sh responsavel entrar    responsável legal assina
#
# ATENÇÃO: a parte "cadastro" apaga todos os dados do app no aparelho.
export MAESTRO_CLI_NO_ANALYTICS=1
cd "$(dirname "$0")" || exit 1

case "$1" in
  principal) partes="cadastro novo-exame termo tarefa1 tarefa2 tarefa3 tela-final conferir" ;;
  desistencia) partes="voltar-ao-inicio novo-exame termo tarefa1 desistir tarefa2 tarefa3 tela-final conferir" ;;
  recusa) partes="voltar-ao-inicio novo-exame recusa" ;;
  responsavel) partes="voltar-ao-inicio novo-exame responsavel" ;;
  *) echo "uso: sh .maestro/rodar-partes.sh principal|desistencia|recusa|responsavel [a-partir-da-parte]"; exit 2 ;;
esac
inicio="$2"

if [ -n "$inicio" ] && [ "$inicio" != "entrar" ]; then
  case " $partes " in
    *" $inicio "*) ;;
    *) echo "parte desconhecida: $inicio. Partes: entrar $partes"; exit 2 ;;
  esac
fi

rodar() {
  echo "=== $1"
  case "$1" in
    cadastro) maestro test subflows/cadastro-e-login.yaml ;;
    tarefa[123]) maestro test -e TAREFA="${1#tarefa}" subflows/desenhar-tarefa.yaml ;;
    desistir) maestro test subflows/desistir-e-retomar.yaml ;;
    tela-final) maestro test subflows/sair-da-tela-final.yaml ;;
    conferir) maestro test subflows/conferir-exame-concluido.yaml ;;
    *) maestro test "subflows/$1.yaml" ;;
  esac || { echo "FALHOU na parte: $1"; exit 1; }
  echo "PASSOU: $1"
}

# "entrar" reabre o app, faz o login e segue desde o novo exame, sem recadastrar.
if [ "$inicio" = "entrar" ]; then
  rodar reabrir
  rodar entrar
  inicio="novo-exame"
fi

for parte in $partes; do
  [ -n "$inicio" ] && [ "$parte" != "$inicio" ] && continue
  inicio=""
  rodar "$parte"
done
echo "Todas as partes passaram."
