# Testes de ponta a ponta no APK (#145)

Testes de interface com o [Maestro](https://docs.maestro.dev/). O Maestro roda no
computador e controla o aparelho pelo cabo USB, por cima do APK instalado.

> **Atenção: os testes apagam todos os dados do MED no aparelho.** Só rode em um
> aparelho que tenha apenas dados de teste. Nunca em um com atendimento real.

## 1. Situação em 29/11/2026

| Fluxo                    | Emulador de tablet (Android 14) | Moto X4 (Android 9), 28/11  | Tablet      |
| ------------------------ | ------------------------------- | --------------------------- | ----------- |
| Principal                | Passou                          | Parou na confirmação do CPF | A confirmar |
| Desistência e retomada   | Passou                          | Parou na confirmação do CPF | A confirmar |
| Recusa do termo          | Passou                          | Não rodado                  | A confirmar |
| Responsável legal assina | Passou                          | Não rodado                  | A confirmar |

No emulador (1280 x 800), os quatro fluxos passaram, incluindo a análise do modelo, o
resultado e a situação "Concluído"
([execução](https://github.com/fga-eps-mds/2026.2-UNB-FCTE_UNIEURO_MED-APP/actions/runs/46310589455)).

No primeiro teste em tablet, o cadastro parava no campo "Confirmar senha", porque
ele fica ao lado de "Senha" e o toque voltava ao primeiro campo. Foi corrigido em
29/11 e passou no emulador; falta repetir no tablet (`git pull` antes).

## 2. O que instalar no computador

Testado em macOS com Maestro 2.12.1. Não é preciso Android Studio nem compilar o
app.

| Programa                       | Para quê                    |
| ------------------------------ | --------------------------- |
| Java 17 ou mais novo           | O Maestro precisa dele      |
| Maestro                        | Executa os testes           |
| Android platform-tools (`adb`) | Conversa com o aparelho     |
| Git                            | Baixar os arquivos de teste |

No macOS, com o [Homebrew](https://brew.sh/):

```bash
brew install --cask temurin@17
```

```bash
brew install mobile-dev-inc/tap/maestro
```

```bash
brew install --cask android-platform-tools
```

No Linux ou no Windows, siga a [instalação oficial do Maestro](https://docs.maestro.dev/)
e baixe as [platform-tools](https://developer.android.com/tools/releases/platform-tools).
O script `rodar-partes.sh` precisa de um terminal `sh` (no Windows, o Git Bash).
Esses dois sistemas não foram testados.

Confira:

```bash
java -version
```

```bash
maestro --version
```

```bash
adb version
```

## 3. Baixar os arquivos

Os testes ficam na branch `test/145-e2e-maestro` do repositório do APP, em
`aplicativo/projeto-unieuro/.maestro/`.

```bash
git clone https://github.com/fga-eps-mds/2026.2-UNB-FCTE_UNIEURO_MED-APP.git
```

```bash
cd 2026.2-UNB-FCTE_UNIEURO_MED-APP && git switch test/145-e2e-maestro && cd aplicativo/projeto-unieuro
```

Todos os comandos daqui em diante são executados em `aplicativo/projeto-unieuro`.

## 4. Preparar o tablet

1. Em _Configurações → Sobre o tablet_, toque 7 vezes em "Número da versão".
2. Nas opções do desenvolvedor, ligue a "Depuração USB".
3. Conecte o cabo e aceite o aviso de autorização na tela.
4. Deixe a tela desbloqueada e aumente o tempo para ela apagar.
5. Não toque no tablet enquanto o teste roda.

```bash
adb devices
```

Deve aparecer uma linha terminando em `device`. Com `unauthorized`, falta aceitar o
aviso. Sem nenhuma linha, troque o cabo (alguns só carregam).

**Não mude a densidade da tela no tablet.** Isso foi usado só no celular.

## 5. Instalar o APK

1. No repositório do APP: _Actions → Export de métricas → Run workflow_.
2. Branch `develop`, campo `tag` vazio, `versao` maior que a instalada no aparelho
   (no teste do celular foi `2.1.28`).
3. Baixe o artefato `MED-teste-<versão>` no fim da execução e descompacte. Ele fica
   disponível por 7 dias.

```bash
adb install -r ~/Downloads/MED-teste-2.1.28.apk
```

Com o erro `INSTALL_FAILED_UPDATE_INCOMPATIBLE`, desinstale o MED antigo e instale
de novo. A desinstalação apaga os dados do app.

Esse disparo gera só um APK de teste: não cria release.

## 6. Conta e paciente de teste

O teste cria a conta sozinho. Os dados são fictícios e vêm de
[`scripts/dados.js`](scripts/dados.js).

**Profissional (a conta criada)**

| Campo                                   | Valor          |
| --------------------------------------- | -------------- |
| Nome completo                           | Medica Teste   |
| E-mail                                  | e2e@med.test   |
| CRM                                     | 12345/DF       |
| CPF                                     | 529.982.247-25 |
| Senha e confirmação                     | senha-e2e-123  |
| 4 primeiros dígitos do CPF (tela final) | 5299           |

**Paciente**

| Campo               | Valor          |
| ------------------- | -------------- |
| Nome completo       | Paciente Teste |
| CPF                 | 111.444.777-35 |
| Data de nascimento  | 01/01/1950     |
| Escolaridade (anos) | 5              |
| Sexo                | em branco      |

Para criar a conta à mão: na tela de login, toque em "CRIAR CONTA", preencha os
campos, toque no botão "CRIAR CONTA", espere voltar ao login e entre.

Os textos não têm acento porque o Maestro não digita acentos no Android.

Se o Android perguntar se deve salvar a senha, **recuse**. O teste já faz isso.

## 7. Como rodar

Os testes são divididos em partes. O script para na primeira que falhar.

Fluxo principal, desde o começo (**apaga os dados**):

```bash
sh .maestro/rodar-partes.sh principal
```

Desistência e retomada, usando a conta já criada:

```bash
sh .maestro/rodar-partes.sh desistencia entrar
```

Recusa do termo e responsável legal, usando a conta já criada:

```bash
sh .maestro/rodar-partes.sh recusa entrar
```

```bash
sh .maestro/rodar-partes.sh responsavel entrar
```

O fluxo do responsável legal para na instrução da tarefa 1. Para rodar outro depois
dele, use `entrar`.

### Retomar de onde falhou

Não repita o que já passou. Informe a parte em que quer recomeçar, por exemplo:

```bash
sh .maestro/rodar-partes.sh principal tarefa1
```

O aparelho precisa estar na tela em que aquela parte começa. Se o app foi fechado,
voltou ao login ou ficou preso em uma tela, use `entrar`: ele reabre o app, faz o
login e abre um exame novo, sem recadastrar.

```bash
sh .maestro/rodar-partes.sh principal entrar
```

Um exame interrompido porque o app fechou não pode ser continuado. Só a desistência
permite retomar.

| Parte                           | Começa em                      | O que faz                                      |
| ------------------------------- | ------------------------------ | ---------------------------------------------- |
| `cadastro`                      | qualquer tela                  | Apaga os dados, cria a conta e entra           |
| `entrar`                        | qualquer tela                  | Reabre o app, entra e segue desde `novo-exame` |
| `voltar-ao-inicio`              | tela do paciente ou lista      | Volta à lista de pacientes                     |
| `novo-exame`                    | lista de pacientes             | Preenche o paciente e abre o termo             |
| `termo`                         | termo                          | Autoriza, assina e inicia                      |
| `tarefa1`, `tarefa2`, `tarefa3` | instrução ou desenho da tarefa | Faz um traço e confirma                        |
| `desistir`                      | tarefa 2                       | Desiste, confere a tela e retoma               |
| `tela-final`                    | tela de agradecimento          | Confirma o CPF e espera o resultado            |
| `conferir`                      | resultado                      | Volta e confere "Concluído" no paciente        |
| `recusa`                        | termo                          | Recusa, confere que o exame foi cancelado      |
| `responsavel`                   | termo                          | Responsável legal assina, com o CPF conferido  |

Para rodar os quatro fluxos inteiros de uma vez, cada um apagando os dados:

```bash
MAESTRO_CLI_NO_ANALYTICS=1 maestro test .maestro
```

O script já desliga o envio de métricas do Maestro. Não use o Maestro Cloud. Para
gravar vídeo, use `maestro record --local`, que não envia o vídeo para fora.

### Quando falhar

O terminal mostra o passo que falhou. A captura de tela e os registros ficam em
`~/.maestro/tests/<data_hora>/`. Antes de mexer no teste, olhe a captura: parte das
falhas no celular era do próprio app.

## 8. Esteira no GitHub Actions

O workflow [`e2e.yml`](../../../.github/workflows/e2e.yml) compila um APK de teste e
roda os quatro fluxos em um emulador de tablet. Leva cerca de 40 minutos.

- Roda no PR para a `main` e à mão, em _Actions → Testes de ponta a ponta → Run
  workflow_ (o disparo manual aparece depois que o arquivo chegar à `develop`).
- Enquanto a branch `test/145-e2e-maestro` estiver em validação, roda também a cada
  push nela. Esse disparo sai antes do PR.
- As partes aprovadas e a falha aparecem como anotações na página da execução. As
  capturas ficam no artefato `maestro-resultados`.
- O APK da esteira é x86_64 e assinado com a chave de debug: **não é o APK de
  entrega** e não substitui o teste no tablet.

## 9. Problemas encontrados no app

### A. A confirmação do CPF falha na tela final em Android antigo

Depois dos 4 dígitos corretos, aparece "Não foi possível conferir os dígitos agora.
Tente novamente." e não há como sair da tela. Para sair, é preciso fechar o app. O
exame fica em "Processando" e a análise do modelo não roda.

- Visto no Moto X4 com Android 9. A equipe constatou que depende da versão do
  Android; no emulador com Android 14 a confirmação funciona.
- A correção está com o Henrique, na branch da sincronização.

### B. A tela de desenho não cabe em celular

Com 360 pontos de largura, o lembrete e os botões ocupam a tela e o quadro some,
sem rolagem. O paciente não tem onde desenhar. No celular, os testes só passaram
com `adb shell wm density 216` (desfeito com `adb shell wm density reset`).

### C. Cadastro e login lentos

Cerca de 55 s no cadastro (4 s são do aviso de sucesso) e 50 s no login, no Moto X4.
Causa provável, não isolada: PBKDF2 com 100 mil iterações em JavaScript
(`src/features/auth/password.ts`). Os fluxos esperam até 3 minutos.

### D. O Google oferece salvar a senha do profissional

A janela "Salvar senha em Google?" aparece depois do cadastro. Em um tablet com
conta Google, tocar em "Salvar" tira a credencial do aparelho.

## 10. O que anotar e devolver

```bash
adb shell getprop ro.product.model
```

```bash
adb shell getprop ro.build.version.release
```

```bash
adb shell wm size
```

```bash
adb shell wm density
```

- Versão do APK testado.
- Resultado de cada parte (passou ou falhou).
- Captura de tela de cada falha.
- Se a confirmação do CPF funcionou.
- Tempo aproximado do cadastro, do login e da análise do modelo.
