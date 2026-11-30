# 2026.2-UNB-FCTE_UNIEURO_MED-APP

Aplicativo Android do projeto MED, desenvolvido pela equipe de Engenharia de Produto de Software (EPS) em parceria com a **UNIEURO**. O app roda no tablet, 100% offline, e guarda os dados localmente em SQLite. Atualmente inclui o cadastro e o login do profissional e o menu principal.

## Tecnologias

- [Expo](https://docs.expo.dev/) SDK 57, com React Native 0.86 e React 19
- [Expo Router](https://docs.expo.dev/router/introduction/) para a navegação, baseada nos arquivos de `src/app/`
- [expo-sqlite](https://docs.expo.dev/versions/latest/sdk/sqlite/) para o banco local
- [EAS Build](https://docs.expo.dev/build/introduction/) para gerar o APK
- Jest com `jest-expo` e Testing Library para os testes

## Estrutura

``` text
aplicativo/projeto-unieuro/
  assets/                   Recursos visuais do aplicativo
  src/
    app/                    Rotas do Expo Router
      _layout.tsx           Layout raiz, fontes e splash screen
      index.tsx             Login
      register.tsx          Cadastro do profissional
      menu.tsx              Menu principal
    constants/              Constantes compartilhadas e tema
    db/                     Esquema, migrações e acesso ao banco SQLite
    features/auth/          Telas, validação e senha do cadastro e do login
    hooks/                  Hooks reutilizáveis
  app.json                  Configuração do Expo
  eas.json                  Perfis de build do EAS
  package.json              Scripts e dependências
```

## Rodando localmente

Requer Node.js 22, npm, Android SDK e JDK 17 (as versões de Node e Java usadas no CI). Os comandos abaixo são executados na pasta do aplicativo:

``` bash
cd aplicativo/projeto-unieuro
npm install
npm run android
```

O `npm run android` gera o projeto nativo, compila, instala e abre o aplicativo num emulador ativo ou aparelho conectado por USB. Na primeira compilação, o Gradle baixa as dependências nativas. Nas seguintes, ele reaproveita o cache.

### Abrindo no tablet ou celular

O banco usa SQLCipher, que não está incluído no Expo Go. É necessário instalar um build nativo do MED. Abrir este projeto no Expo Go apresenta uma mensagem de SQLCipher indisponível e bloqueia o acesso ao banco.

Para testar por USB, habilite a depuração USB do Android, conecte o aparelho e execute `npm run android`. Depois da primeira instalação, para trabalhar apenas no código JavaScript, basta iniciar o Metro:

``` bash
npm start
```

O aparelho precisa de conexão com o Metro só durante o desenvolvimento. O APK de entrega funciona sem internet. Mudanças em plugins ou dependências nativas exigem recompilar com `npm run android`.

O plugin `plugins/with-gradle-jdk.js` fixa o daemon do Gradle no JDK 17 a cada prebuild. Uma seleção local do JDK 25 em `gradle-daemon-jvm.properties` prevalece sobre `JAVA_HOME`; nesse ambiente, seus avisos de acesso nativo fizeram a etapa Prefab do SQLCipher/OpenSSL falhar. Instale o JDK 17; no Android Studio, selecione-o em *Settings → Build, Execution, Deployment → Build Tools → Gradle → Gradle JDK*.

Um `med.db` antigo, sem cifra, não é convertido automaticamente. Nesta versão, que contém apenas dados de teste, o app orienta reinstalar e avisa que os dados locais serão apagados. Se um banco cifrado perder sua chave, o app orienta procurar suporte e não gera uma chave substituta.

### Executar por plataforma

``` bash
npm run android
npm run ios
npm run web
```

- Android: compila e abre o app num emulador ativo ou num dispositivo conectado por USB.
- iOS: requer macOS com Xcode. O produto é entregue só para Android.
- Web: não suporta o banco cifrado desta versão; valide os fluxos num Android com build nativo.

## Gerando o APK

**Nas releases da `main`, o APK sai sozinho.** Todo push na `main` (em geral, o merge do PR da `develop`) gera a release estável, e o job `apk` do `release.yml` compila o APK com o perfil `preview` e o anexa à release como `MED-vX.Y.Z.apk`. Antes de anexar, o job confere que o APK não declara a permissão de internet. O APK é assinado com a chave de debug do projeto Android gerado pelo Expo, a mesma dos APKs anteriores, então instala por cima sem perder os dados.

Para anexar o APK a uma release já publicada, ou testar o job, rode o workflow **Export de métricas** à mão, em *Actions → Export de métricas → Run workflow*, informando a tag da release (por exemplo, `v1.2.6`).

Para gerar um APK fora do pipeline, use o EAS Build ou o mesmo caminho do pipeline (veja abaixo).

O APK é gerado com o EAS Build, usando o perfil `preview` do `eas.json`, que produz um `.apk` para instalar direto no tablet, sem loja de aplicativos.

``` bash
npm install -g eas-cli
eas login
eas build --platform android --profile preview
```

É preciso entrar com uma conta Expo que tenha acesso ao projeto configurado em `app.json` (`extra.eas.projectId`). Ao final do build, o EAS mostra o link para baixar o APK.

Perfis disponíveis:

| Perfil        | Uso                                                  |
| ------------- | ---------------------------------------------------- |
| `development` | Build de desenvolvimento com development client      |
| `preview`     | APK de distribuição interna, usado nas entregas      |
| `production`  | Build de produção, com incremento automático de versão |

### Permissões e backup do APK

O APK de entrega não acessa a internet. Nos perfis `preview` e `production`, o `app.config.js` bloqueia a permissão `INTERNET` e as permissões que o modelo do Expo acrescenta sem uso. O build de desenvolvimento continua com a internet, porque precisa dela para falar com o Metro.

Em todos os perfis, o backup automático do Android fica desligado (`android.allowBackup: false`), e o plugin `plugins/with-data-extraction-rules.js` impede a transferência dos dados para outro aparelho no Android 12 ou mais novo. Assim, os dados do aplicativo não saem do tablet.

Para gerar o APK de entrega localmente, como o pipeline faz (precisa do Android SDK e do Java 17):

``` bash
EAS_BUILD_PROFILE=preview npx expo prebuild --platform android --no-install
cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a
```

O APK fica em `android/app/build/outputs/apk/release/app-release.apk`.

### Modelo de IA no APK

O escore é calculado no tablet, sem internet, pelo modelo que vai dentro do APK. O arquivo `.onnx` tem cerca de 185 MB, acima do limite de arquivo do GitHub, então não fica neste repositório: ele é publicado como arquivo de uma release do repositório [IA](https://github.com/fga-eps-mds/2026.2-UNB-FCTE_UNIEURO_MED-IA/releases).

O manifesto `aplicativo/projeto-unieuro/modelo-ia.json` diz qual modelo vai no APK, com a versão, o endereço do arquivo, o SHA-256 e o tamanho em bytes. O job `apk` do `release.yml` baixa o arquivo desse endereço, guarda em cache pelo SHA-256 e para se o arquivo não bater com o manifesto ou se o APK sair sem o modelo. Para trocar o modelo, publique o novo `.onnx` numa release da IA e atualize os quatro campos do manifesto.

Para incluir o modelo no build local, baixe o arquivo do endereço do manifesto e informe o caminho em `MED_MODELO_ONNX` antes do prebuild:

``` bash
curl -fL -o ../modelo.onnx "$(node -p "require('./modelo-ia.json').url")"
MED_MODELO_ONNX=../modelo.onnx EAS_BUILD_PROFILE=preview npx expo prebuild --platform android --no-install
```

O plugin `plugins/with-modelo-ia.js` só copia o arquivo se o tamanho e o SHA-256 forem os do manifesto, para que o APK local e o do pipeline levem o mesmo modelo. Sem `MED_MODELO_ONNX`, o APK sai sem o modelo e a tela de análise avisa que ele não foi incluído. O EAS Build não recebe o modelo, então o APK gerado por ele também sai sem.

Para conferir o manifesto do APK de entrega sem passar pelo EAS:

``` bash
EAS_BUILD_PROFILE=preview npx expo prebuild --platform android --clean
```

O manifesto gerado fica em `android/app/src/main/AndroidManifest.xml`. A pasta `android/` não é versionada. O prebuild também troca os scripts `android` e `ios` do `package.json`; desfaça essa mudança antes de commitar.

## Verificação

Para verificar o código com o linter:

``` bash
npm run lint
```

Para executar os testes automatizados:

``` bash
npm test
```

Para gerar o relatório de cobertura em `coverage/lcov.info`, que é o arquivo lido pelo SonarCloud:

``` bash
npm run test:coverage
```

Se os testes falharem com `Cannot find module` vindo do Babel, verifique o caminho do repositório: a resolução de plugins do Babel não funciona quando algum diretório do caminho tem acento, como a pasta `Área de trabalho` do Linux em português. Clone em um caminho sem acento, por exemplo `~/dev`.

Se houver problemas relacionados ao cache do Expo, reinicie o servidor limpando-o:

``` bash
npx expo start --clear
```

### Testes de ponta a ponta no APK

Os fluxos principais também são testados sobre o APK instalado, com o [Maestro](https://docs.maestro.dev/), num tablet ou emulador. A instalação, o preparo do aparelho e a execução estão no [guia dos testes de ponta a ponta](aplicativo/projeto-unieuro/.maestro/README.md).

> **Atenção:** esses testes apagam todos os dados do MED no aparelho. Rode apenas onde houver somente dados de teste.

## Como contribuir

1. Crie uma branch a partir da `develop`.
2. Faça as alterações no aplicativo em `aplicativo/projeto-unieuro/`.
3. Execute `npm run lint` e `npm test` dentro dessa pasta.
4. Abra um Pull Request para a `develop`, seguindo o [Guia de Contribuição](CONTRIBUTING.md).

## Licença

Consulte o arquivo [LICENSE](LICENSE).
