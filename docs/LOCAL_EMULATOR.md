# Rodar o VQC localmente com os emuladores Firebase (sem nuvem, sem custo)

Para testar o app em outra máquina ou com outra IA. Usa o Firestore e o Auth Emulator com dados sintéticos; nenhuma credencial real e nenhum serviço pago.

## 1. Ajuste local do cliente de autenticação (não vai para a produção)
O arquivo `src/auth/firebaseClient.ts` do repositório **não** conecta ao emulador de Auth. Aplique o patch local só na sua cópia de desenvolvimento:

```powershell
git apply docs/local-emulator.patch
```

O patch só age com `import.meta.env.DEV` e com `VITE_FIREBASE_AUTH_EMULATOR_HOST` definido; builds de produção nunca conectam. **Não faça commit desse ajuste.** Para desfazer: `git checkout -- src/auth/firebaseClient.ts`.

## 2. Emuladores
Requer Node 22+ e o Firebase CLI. Sem `GOOGLE_APPLICATION_CREDENTIALS` no ambiente:

```powershell
$env:FIREBASE_CLI_DISABLE_UPDATE_CHECK='true'
firebase emulators:start --only firestore,auth --project demo-vqc-offline-runner
```

## 3. Servidor de desenvolvimento
Em outro terminal, na raiz do repositório (valores sintéticos, só para o emulador):

```powershell
npm ci
$env:NODE_ENV='development'; $env:PORT='3100'
$env:GCP_PROJECT_ID='demo-vqc-offline-runner'; $env:GOOGLE_CLOUD_PROJECT='demo-vqc-offline-runner'
$env:FIRESTORE_EMULATOR_HOST='127.0.0.1:8080'; $env:FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9099'
$env:VITE_FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9099'
$env:VITE_FIREBASE_PROJECT_ID='demo-vqc-offline-runner'; $env:VITE_FIREBASE_API_KEY='synthetic-emulator-only'
$env:VITE_FIREBASE_AUTH_DOMAIN='demo-vqc-offline-runner.firebaseapp.com'
$env:VITE_FIREBASE_APP_ID='1:1:web:1'; $env:VITE_FIREBASE_MESSAGING_SENDER_ID='1'
npx tsx server.ts
```

Abra http://localhost:3100 e crie um usuário de teste pelo próprio app (ele fala só com o emulador local). Os dados ficam vazios até você importar jogos e snaps de desenvolvimento autorizados.

## 4. Verificação
```powershell
npm run lint
npm test
npm run build
```

## Limites
- Sem vídeo real, o app abre com telas vazias; a análise por Gemini exige credenciais e autorização de custo e **não** roda nesse modo.
- Nunca coloque filmes privados, quadros reais, rótulos de treinador, tokens ou credenciais no Git (ver AGENTS.md).
