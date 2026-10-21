# VQC — Cliente Web S1 isolado (staging, somente leitura)

**Objetivo:** testar autenticação REAL e decisões de leitura das regras no projeto
`analise-de-videos-vqc-staging` (número `86434161634`), sem usar produção,
GCS, Vertex, Cloud Run ou dados esportivos reais. **Não é uma implantação do VQC.**

## Segurança por construção

- Site próprio (`tools/staging-s1`), **separado** do SPA principal VQC;
  build próprio e sem importação das configurações da aplicação de produção.
- Identidade Firebase imutável: projeto, Auth Domain e Web App ID staging.
  A chave pública Web API deve ser informada no navegador pelo operador;
  não inserir senha, conta de serviço ou token no Git.
- Bloqueio de origem: somente `http://localhost:4177` ou
  `http://127.0.0.1:4177`; servidor Node apenas em loopback.
- Firebase Authentication usa `inMemoryPersistence`. Nunca grava sessão
  localStorage, sessionStorage ou cookies persistentes de autenticação.
- Checks de `aud` e `iss` do token antes de ler o Firestore.
- `getDocFromServer` força verificação remota das regras: nenhum sucesso
  é inferido de documentos em cache; falhas de rede são INCONCLUSIVAS.
- **Sem setDoc, updateDoc, deleteDoc ou admin SDK**. Não cria documentos.
  As tentativas de gravação negada já foram testadas nos emuladores
  e no simulador de regras; não são repetidas contra dados reais.
- UIDs são mantidos somente em memória enquanto a aba estiver aberta.
  Senhas são removidas dos inputs após login. O relatório exportado contém
  somente rótulos PASS/FAIL/PENDING/INCONCLUSIVE, sem e-mails/UIDs/tokens.
- Não há login Google, cadastro de usuário, upload, mídia nem Vertex.

## Executar SEM sincronizar o Antigravity

Quando o workflow CI tiver concluído com sucesso:

1. Abra GitHub → Actions → **VQC Branch Verification** na execução
   correspondente ao commit publicado.
2. Em **Artifacts**, baixe `vqc-s1-staging-client-<SHA>`.
3. Descompacte em pasta temporária **fora do diretório do repositório local**
   (por exemplo, Downloads). Não execute códigos a partir de sites alheios.
4. No PowerShell, dentro da pasta onde aparecem `index.html`, `serve.mjs`
   e `assets/`, execute `node serve.mjs`.
5. Acesse **http://127.0.0.1:4177/** no navegador do MESMO computador.

O pacote foi gerado pelo npm/Vite em CI e traz o JavaScript compilado;
não exige `npm install` no computador, apenas Node.js compatível
(preferencialmente Node 22). Não abra como `file://`.

Alternativa posterior, após sincronizar Antigravity: da raiz do repo
`npm ci` e `npm run s1:client:dev`. O build isolado é
`npm run s1:client:build`.

## Procedimento manual de homologação REAL S1-C

1. Em **Firebase Staging → Configurações do projeto → Geral → App Web**,
   copie a **Chave da API Web** (pública) e cole no formulário de conexão.
   **Não** use senhas/tokens nem Service Account JSON nesse campo.
2. Escolha Treinador A, informe o e-mail e a senha da conta **já criada
   no Auth de staging**. Clique em **Entrar no staging**. O cliente exibe
   UID A, mas não o inclui no relatório.
3. Clique em **Testar leitura própria e cruzada**. A leitura de
   `users/<UID A>` deve ser **PASS**, mesmo se o documento não existir.
   A leitura cruzada ficará **PENDING** enquanto UID B for desconhecido.
4. Clique em **Sair**. Entre como Treinador B, depois teste leitura:
   `users/<UID B>` deve ser permitida e
   `users/<UID A>` deve ser recusada (`permission-denied`).
5. Com sessão B ativa, clique **Sair e testar acesso anônimo**: a leitura
   sem autenticação deve ser negada. Opcionalmente, faça login como A e
   valide a leitura cruzada contra UID B.
6. Desconectado, informe o e-mail de teste e use
   **Testar senha incorreta (1 tentativa)**. Evite repetição para não
   provocar bloqueios de autenticação; senha artificial gerada pelo
   próprio cliente, nunca uma senha real.
7. Clique em **Copiar relatório sem dados pessoais** e cole somente
   os resultados PASS/FAIL/PENDING/INCONCLUSIVE aqui no chat.
   Feche a página para descartar a sessão e a lista de UIDs.

**Interpretação importante:** a leitura própria é autorizada pelas
regras mesmo quando ainda não existe `users/<UID>`. Isso comprova
acesso permitido à consulta, mas **não valida a existência do perfil**
nem operações backend (Admin SDK/IAM), revogação de sessões em Cloud Run
ou isolamento de todos os recursos de domínio. Esses são gates separados.

## Critério de aceite

- Cliente empacotado e compilado pelo workflow aprovado no HEAD exato.
- Login das duas contas do Auth staging: PASS.
- Tokens com `aud` e `iss` específicos de staging: PASS.
- Leitura do próprio `users/<uid>`: PASS para A/B.
- Leitura cruzada A→B e B→A: PASS quando negada.
- Acesso sem autenticação: PASS quando negado.
- Login com senha artificial incorreta: PASS quando rejeitado.
- Nenhum dado persistente gerado e nenhum acesso à produção.

**As regras S1 foram publicadas no staging pelo operador**; o CI executa
o conjunto do repositório em emuladores. Não há credenciais reais no CI.
O projeto continua no Spark. Operações GCS/Cloud Run requerem revisão de
custo e autorização em etapa posterior.

## Evidência da execução S1-C no Firebase real — 2026-10-21 (operador)

**Resultado: PASS no escopo de autenticação e leituras avaliadas.** Dois relatórios
gerados pelo cliente Web isolado foram enviados pelo operador, sem e-mails,
senhas, tokens ou UIDs. Projeto declarado: `analise-de-videos-vqc-staging`.

| Verificação | Resultado informado | Evidência resumida |
| --- | --- | --- |
| Cliente com projeto, domínio e App ID fixos em staging | PASS | Conexão configurada exclusivamente para staging |
| Login real e-mail/senha — treinador A | PASS | Firebase Auth staging |
| Login real e-mail/senha — treinador B | PASS | Firebase Auth staging |
| `aud` e `iss` dos tokens de A e B | PASS | Token Firebase staging; validação repetida durante leituras |
| Leitura própria — A | PASS | `getDocFromServer` autorizado; documento inexistente |
| Leitura própria — B | PASS | `getDocFromServer` autorizado; documento inexistente |
| Leitura cruzada B → A | PASS | `permission-denied`, primeiro relatório |
| Leitura cruzada A → B | PASS | `permission-denied`, segundo relatório |
| Logout | PASS | `inMemoryPersistence`; saída bem-sucedida |
| Leitura sem login | PASS | `permission-denied`, segundo relatório |
| Senha artificial incorreta | PASS | Firebase rejeitou a credencial |
| Escrita real em Firestore | NÃO EXECUTADO | Restringida por desenho do cliente |
| IAM, Firebase Admin, Cloud Run, GCS | NÃO EXECUTADO | Fora do escopo S1-C |

### Interpretação e rastreabilidade

- Este é um **atestado manual do operador com relatório textual do cliente**;
  não se trata de atestado independente da API administrativa de Firebase,
  captura de log do servidor, ou leitura de dado pessoal.
- O primeiro relatório incluiu B → A e o segundo incluiu A → B. O `PENDING`
  original significava que o cliente ainda não conhecia o outro UID; ambas
  as direções foram depois verificadas no conjunto dos dois relatórios.
- **Leitura própria autorizada não comprova leitura de documento existente**:
  os perfis `users/<UID>` ainda não existem. O resultado valida a aplicação
  das regras à requisição real e à identidade autenticada.
- `permission-denied` em leituras cruzadas e sem login é evidência direta
  da aplicação das regras do cliente no Firestore real do projeto de staging.
- Os relatórios não mostram execução de gravações, consulta de coleções de
  domínio, autorização das rotas do backend, IAM, revogação administrativa de
  tokens, GCS, Cloud Run ou regras em produção. **Não marcar esses gates
  como homologados**.
- O projeto continua no plano Spark; nenhum teste remunerado foi autorizado.

### Próximas decisões

Prosseguir para verificação de dados sintéticos **com autorização, delimitação
de coleções/IDs, rollback e identidade administrativa de staging estrita**,
antes de testar persistência e fluxos de backend. GCS e Cloud Run exigem um
plano separado de faturamento e permissões. A sincronização do workspace
Antigravity pode ocorrer após o fechamento dos próximos gates; nenhum comando
de limpeza deve tocar `docs/superpowers/`.
