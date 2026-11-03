# VQC — Gate S1: autenticação e Firestore Security Rules

**Estado:** testes locais/emuladores preparados. A homologação remota dos serviços reais de staging é uma etapa distinta.

Ambiente-alvo aprovado pelo proprietário:
- Firebase/GCP staging: `analise-de-videos-vqc-staging`, número `86434161634`, Spark.
- Firestore `(default)` em `us-central1`.
- Firebase Authentication E-mail/senha habilitado; duas contas criadas pelo operador.
- Produção protegida: `analise-de-videos-vqc`, número `706973594445`.
- Nenhuma senha, token, UID real ou configuração privada é necessária no Git.

## Primeiro teste S1: segurança efetiva das regras do repositório

`tests/vqc-s1-auth-rules-emulator.test.ts` e `.github/workflows/vqc-staging-s1.yml` carregam **o arquivo real `firestore.rules`** no Firestore Emulator e criam dois usuários **exclusivamente sintéticos** no Auth Emulator. Os testes verificam:
- cadastro, login por e-mail/senha, senha incorreta, `verifyIdToken` e token inválido;
- leitura permitida de registros do proprietário nos 15 domínios de coleção do VQC;
- negação de leitura cruzada, leitura anônima e mutações diretas para coleções gerenciadas pelo servidor;
- consultas Firestore com filtro `ownerId`; rejeição de consultas que poderiam revelar dados alheios;
- `/users/{uid}` permite **somente leitura** do próprio usuário; toda escrita (inclusive `role`, `accessLevel` e `permissions`) é bloqueada para SDK cliente e reservada ao backend;
- `/engineConfigs/{uid}` permite leitura do próprio usuário, bloqueia alterações cliente e acesso de outro usuário;
- acesso a coleções desconhecidas negado e dados originais intactos depois de operações proibidas.

Esses casos medem **regras de clientes Firebase**, não IAM Admin. O SDK Admin ignora as Firestore Security Rules por desenho; a autorização de rotas do backend continua exigindo análise própria.

## Bloqueios antes da validação real do Spark

O projeto de staging foi configurado inicialmente pelo console em **modo de produção**. Não é possível concluir daqui se as regras ativas continuam sendo `allow read, write: if false` ou se foram atualizadas.

**Passo de conferência sem mudanças:** acessar [Firestore Rules do staging](https://console.firebase.google.com/project/analise-de-videos-vqc-staging/firestore/rules) e comparar com `firestore.rules` na branch. Não utilizar o link da produção.

Se ainda estiverem como `allow read, write: if false`, o comportamento esperado é bloqueio total para SDKs clientes: isso é **seguro como padrão**, mas não corresponde às permissões seletivas testadas no emulador. Não publicar novas regras sem revisão da diferença e autorização específica.

A aplicação de produção não deve ser usada para login das duas contas de staging. Não enviar e-mails privados de teste, senhas nem Firebase ID tokens ao chat/repositório. O frontend staging necessita um processo próprio, com configurações S0 e `VITE_VQC_ENVIRONMENT=staging`.

## Critério de aceite de S1 remoto (ainda pendente)

1. Evidência de regras realmente publicadas no staging (console, sem dados privados).
2. Dois logins de teste realizados na aplicação isolada ou em cliente SDK isolado, sem credenciais entregues ao assistente.
3. Negativas de acesso comprovadas entre usuários, sem leitura/escrita de dados reais de produção.
4. Backend com verificação de token e propriedade de recursos, mais tratamento de sessão/revogação, testado no staging autorizado.
5. Sem custo Vertex/GCS/Cloud Run e sem deploy até autorização explícita.

No Spark, o Auth e Firestore reais podem ser usados dentro das quotas, mas qualquer escrita de dados sintéticos no staging deve ter escopo e limpeza controlados. O teste CI emulado aqui **não gera essas escritas**.

## Ajuste de privilégio mínimo — profiles (S1)

A revisão detectou que as regras originais no repositório permitiam escrita irrestrita em `/users/{uid}` pelo próprio usuário. Essa capacidade não deve ser publicada em staging sem saber se um campo controlará permissões futuras. A regra foi endurecida para permitir **somente leitura do próprio perfil**, com criação/edição/exclusão sempre negadas ao SDK cliente. O teste de emulador agora tenta promover `role: 'coach'` para `'admin'`, modificar campos comuns e excluir o próprio perfil; todos devem ser negados e o valor do servidor mantido. Qualquer futura edição de perfil deve ter rota autenticada e autorizada no backend.

**Importante:** essas regras endurecidas estão versionadas, **não publicadas no Firebase real**. A configuração real que o usuário verificou permanece `allow read, write: if false;`; não publicar sem aprovação e verificação do ambiente de staging.
