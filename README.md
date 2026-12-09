# REIS GÁS PRO

ERP profissional para gestão de depósitos de GLP — unidade inicial **Vista Alegre Gás**, Barra Mansa - RJ.

> Estado: **Fase 1 — Fundação concluída (Firebase).** Estrutura, layout, autenticação, perfis e banco de dados. Nenhum módulo operacional completo ainda; as telas das Fases 2–8 existem como estrutura navegável com estados vazios, sem dados fictícios apresentados como reais.
>
> Não há deploy nem projeto Firebase conectado neste repositório. Nada aqui emite documento fiscal, autoriza NF-e/NFC-e ou movimenta dinheiro real.
>
> **Troca de backend (09/12/2026):** o projeto começou com Supabase/PostgreSQL e foi refeito com Firebase (Auth, Firestore, Cloud Functions, Hosting), por decisão de Diego. Os arquivos SQL do Supabase foram removidos; o motivo e o mapa de equivalência estão em `docs/MIGRATION_SUPABASE_TO_FIREBASE.md`.

## Arquitetura

```
Usuário (navegador, pt-BR, America/Sao_Paulo)
  → Next.js / React + TypeScript (apps/web), hospedado no Firebase Hosting
    (Vercel documentada como alternativa)
  → Firebase Auth (e-mail/senha) + Custom Claims (papéis)
  → Cloud Firestore (coleções por empresa/unidade)
      → Firestore Security Rules em todas as coleções
      → Cloud Functions (Admin SDK) para operações críticas, em
        transações atômicas do Firestore — nunca várias gravações
        independentes no frontend
  → (Fase 6) Cloud Functions + provedor fiscal, com segredos no
      ambiente seguro e certificado digital — camada desacoplada,
      sem simulação de autorização
```

Princípios:

- **Fonte única de verdade:** Cloud Firestore. Nada de `localStorage` como banco de dados.
- **Dinheiro em centavos (inteiro), nunca float.** Todos os valores monetários são `number` inteiros em centavos de real (ex.: R$ 170,00 = `17000`). Datas são `Timestamp` do Firestore; a exibição usa `America/Sao_Paulo` e DD/MM/AAAA.
- **Permissão no backend, não só na tela.** Firestore Security Rules por empresa/unidade e por perfil (`OWNER`, `MANAGER`, `CASHIER`, `STOCK`, `SALESPERSON`, `DRIVER`). Os papéis vivem em Custom Claims definidas **somente** pelo backend (Cloud Functions / Admin SDK); o usuário nunca define o próprio papel, e metadados editáveis pelo cliente nunca autorizam nada.
- **Nada some:** cancelamentos geram estorno auditável; vendas, registros financeiros e logs de auditoria não são apagados.
- **Estoque só se move com movimentação:** o cliente não escreve em `stock_balances` (regras negam); toda alteração passa por `stock_movements`, via Cloud Function transacional.
- **Fiscal desacoplado:** as coleções `fiscal_documents` / `fiscal_events` existem desde a Fase 1, mas a emissão real só chega na Fase 6, com provedor, certificado e configuração validados. Nenhum documento fictício é apresentado como autorizado.

## Modelo de venda — sem PDV

Não há PDV de balcão: isso é coisa de sistema de mercado, não de revenda de GLP. A venda aqui é por **atendimento e pedido**, como na BS Gestão:

- **Atendimento:** identificação de chamadas (BINA) — ao tocar o telefone, o cliente é aberto pelo número, com histórico e pedido rápido; atendimento por telefone e WhatsApp.
- **Pedidos:** do recebimento até a entrega, com status (aguardando, em separação, pronto, saiu para entrega, em rota, entregue, tentativa sem sucesso, cancelado), venda antecipada e agendamento de entrega.
- **Vale Gás:** emissão, resgate e saldo.
- **BS Pedidos:** pedido self-service do cliente (Fase 4).
- Pagamento dividido na mesma venda (ex.: R$ 110,00 cartão + R$ 60,00 dinheiro = R$ 170,00). Venda nunca é apagada — cancelamento só com permissão e justificativa, com estorno auditável.

## Estrutura de pastas

```
reis-gas-pro/
├── README.md
├── .env.example                  # só chaves públicas do Firebase (placeholders)
├── .gitignore
├── firebase.json                 # Hosting (apps/web) + Firestore + Functions
├── firestore/
│   ├── firestore.rules           # Security Rules de todas as coleções
│   ├── firestore.indexes.json    # índices compostos usados nas consultas
│   └── seed-demo.json            # DEMO — dados de demonstração, separados
├── functions/                    # Cloud Functions (TypeScript, Admin SDK)
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── index.ts              # exporta as funções
│       ├── lib.ts                # Admin SDK, papéis, dinheiro em centavos
│       ├── orders.ts             # createOrder, cancelOrder (transacional)
│       ├── stock.ts              # applyStockMovement (transacional)
│       └── cash.ts               # openCashRegister, closeCashRegister
├── apps/
│   └── web/                      # Next.js (App Router) + React + TypeScript
│       ├── package.json
│       ├── tsconfig.json
│       ├── next.config.mjs
│       ├── .env.example
│       └── src/
│           ├── app/
│           │   ├── layout.tsx             # layout raiz, pt-BR
│           │   ├── globals.css            # paleta REIS GÁS PRO
│           │   ├── page.tsx               # redireciona p/ login ou dashboard
│           │   ├── login/page.tsx
│           │   ├── recuperar-senha/page.tsx
│           │   ├── dashboard/page.tsx     # lê dados reais; vazio quando não há
│           │   ├── atendimento|pedidos|entregas|clientes|produtos|estoque|
│           │       compras|fornecedores|financeiro|caixa|fiscal|
│           │       marketing|relatorios|funcionarios|auditoria|
│           │       configuracoes/page.tsx   # estrutura da Fase 1
│           ├── components/
│           │   ├── AppShell.tsx           # sidebar + topbar + proteção de rota
│           │   └── ModulePage.tsx         # página-padrão de módulo (Fase 1)
│           └── lib/
│               ├── firebaseClient.ts      # app/Auth/Firestore (chaves públicas)
│               ├── auth.tsx               # contexto de autenticação
│               ├── format.ts              # BRL (centavos), datas DD/MM/AAAA
│               └── types.ts               # Perfil, papéis, tipos de domínio
└── docs/
    ├── ARCHITECTURE.md
    ├── PHASES.md                          # Fases 1–8
    ├── FIRESTORE_SCHEMA.md                # coleções, campos, regras de integridade
    └── MIGRATION_SUPABASE_TO_FIREBASE.md  # por que e o que mudou
```

## Como rodar localmente

Pré-requisitos: Node.js 20+, npm, um projeto Firebase (ver "Pendências").

```bash
# 1. Frontend
cd apps/web
cp .env.example .env.local
# preencha as chaves públicas do Firebase (NEXT_PUBLIC_FIREBASE_*)
npm install
npm run dev        # http://localhost:3000
npm run build      # build de produção
npm run typecheck  # tsc --noEmit
npm test           # testes (Vitest) — Fase 1: papéis, centavos e formatação

# 2. Regras e índices (com a Firebase CLI)
firebase login
firebase use --add        # selecione o projeto Firebase criado
firebase deploy --only firestore:rules,firestore:indexes

# 3. Cloud Functions
cd functions
npm install
npm run build
firebase deploy --only functions
```

Emuladores (desenvolvimento sem projeto na nuvem):

```bash
firebase emulators:start   # Auth + Firestore + Functions locais
```

Sem as variáveis do Firebase, a aplicação abre a tela de login e informa que a conexão não está configurada; nenhuma operação é simulada.

## Como publicar (Firebase Hosting — padrão)

```bash
cd apps/web
npm run build
firebase deploy --only hosting
```

Alternativa documentada: Vercel, apontando para `apps/web` com as mesmas variáveis `NEXT_PUBLIC_FIREBASE_*`. Nenhuma chave de Admin SDK ou service account vai para o frontend, para o repositório ou para as variáveis públicas.

## O que está pronto (Fase 1)

- Layout empresarial: sidebar com os 17 módulos, topbar com usuário e notificações, paleta oficial, responsivo.
- Login com e-mail/senha (Firebase Auth), recuperação de senha, logout, proteção de rotas.
- Perfis e papéis: `OWNER`, `MANAGER`, `CASHIER`, `STOCK`, `SALESPERSON`, `DRIVER`, via Custom Claims definidas no backend.
- Esquema do Firestore: 30 coleções, documentadas em `docs/FIRESTORE_SCHEMA.md`, com Security Rules em `firestore/firestore.rules`.
- Cloud Functions (esqueleto transacional): criar/cancelar venda, movimentar estoque, abrir/fechar caixa — com auditoria e dinheiro em centavos.
- Dashboard que calcula indicadores **apenas** a partir de registros reais; sem dados, mostra estado vazio — nunca totais inventados.
- Documentação de arquitetura e do roteiro das Fases 1–8.

## Pendências — precisam de Diego

| Item | Para quê | Status |
| --- | --- | --- |
| Projeto Firebase (criar em console.firebase.google.com) + chaves públicas | Auth, Firestore, Functions, Hosting | **Pendente** |
| E-mail do primeiro usuário OWNER | Criar o acesso administrativo inicial e definir a Custom Claim `OWNER` via Admin SDK | **Pendente** |
| Dados fiscais da empresa (CNPJ, IE, regime, CNAE, endereço fiscal, UF) | Somente Fase 6, integração fiscal | **Pendente — só na Fase 6** |
| Certificado digital + credenciais do provedor fiscal | Somente Fase 6 | **Pendente — só na Fase 6** |

Sem o projeto Firebase, não é possível testar login, regras ou qualquer operação com dados reais — e este repositório não inventa credenciais nem contas para preencher essa lacuna.

## Regras que valem para todo o projeto

- Não inventar CNPJ, dados empresariais, documentos fiscais ou integrações.
- Não expor chaves de Admin SDK nem service accounts.
- Não usar `localStorage` como banco de dados principal.
- Não deixar botões sem funcionalidade.
- Não considerar uma tela pronta como módulo concluído.
- Não classificar faturamento como lucro: receita bruta, descontos, receita líquida, custo, despesas e resultado operacional são coisas diferentes. Por venda: lucro bruto = venda − custo de entrada; lucro líquido = lucro bruto − taxa do cartão − outras despesas da venda. Exemplo: gás de R$ 90,00 vendido por R$ 105,00, taxa de R$ 5,00 → lucro líquido de R$ 10,00 (a taxa sempre subtrai, nunca soma). Taxa padrão do cartão: R$ 5,00 fixos por pagamento, editável em Configurações (só OWNER/MANAGER); a mudança vale só para vendas novas.
- Dados de demonstração sempre marcados **DEMO** e separados dos dados reais.

---
**REIS GÁS PRO — Desenvolvido por REISVIDA / NovaForge Studio.**
