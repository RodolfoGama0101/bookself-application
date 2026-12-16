# @bookself/mobile

Aplicação Mobile do Bookself em **React Native (Expo + Expo Router)** com **NativeWind**, **Firebase Auth** e sincronização offline-first com a API Go.

## Autenticação e Persistência de Sessão

- **Fluxo completo em `/auth` e aba `Conta` (`/(tabs)/account`)**: login com e-mail/senha, Google OAuth (`expo-auth-session`), criação de conta, recuperação de senha, confirmação acessível de saída e tratamento de erros de credenciais, rede, expiração de sessão e indisponibilidade.
- **Persistência nativa**: no Android, o Firebase Auth é inicializado com `getReactNativePersistence(AsyncStorage)` (`apps/mobile/src/lib/firebase.ts`), mantendo a sessão autenticada ao reabrir o app. Na Web (Expo Web), usa persistência local do navegador.
- **Isolamento de dados por conta**:
  - Cada conta Firebase (`firebase:<uid>`) possui chaves isoladas no `AsyncStorage` (`libraryKey` e `queueKey`), carregando apenas os dados reais da API sem semear itens de exemplo.
  - Ao sair da conta, `signOut` encerra a sessão Firebase e limpa os dados e a fila offline daquele usuário no dispositivo.
- **Smoke test nativo (Android)**: os fluxos Maestro em `scripts/mobile-smoke/` validam cadastro, criação de livro, avanço de páginas com persistência após reiniciar o app, plano bíblico, catálogo ao vivo e isolamento ao trocar de conta no workflow `.github/workflows/android-smoke.yml`.

## Variáveis de Ambiente

Copie `.env.example` para `.env` e configure:

- `EXPO_PUBLIC_API_URL`: URL base da API Go (ex.: `http://localhost:8080`).
- `EXPO_PUBLIC_USE_FIREBASE_EMULATORS`: `true` para usar o Firebase Auth Emulator local (`EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL`, padrão `http://127.0.0.1:9099`).
- `EXPO_PUBLIC_FIREBASE_API_KEY`, `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN`, `EXPO_PUBLIC_FIREBASE_PROJECT_ID` (e opcionais `STORAGE_BUCKET`, `MESSAGING_SENDER_ID`, `APP_ID`): credenciais do projeto Firebase compartilhado com o app Web (`apps/web`).
- `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`: IDs OAuth opcionais para habilitar o login com Google em builds nativos.
