# REIS GÁS PRO — Arquitetura (Firebase)

## Visão geral

Aplicação web (Next.js / React + TypeScript) para um depósito de GLP de unidade única — Vista Alegre Gás, Barra Mansa - RJ — com backend no Firebase (Auth + Firestore + Cloud Functions) e hospedagem no Firebase Hosting (Vercel como alternativa documentada).

O sistema é um ERP, não um protótipo visual: operações comerciais, financeiras, logísticas e (a partir da Fase 6) fiscais passam por transações no backend, com auditoria.

## Componentes

| Camada | Tecnologia | Responsabilidade |
| --- | --- | --- |
| Frontend | Next.js 14 (App Router), React 18, TypeScript | Telas, formulários, navegação, estados de carregamento/erro |
| Auth | Firebase Auth | Login e-mail/senha, recuperação de senha, sessão |
| Papéis | Firebase Custom Claims | `role`, `companyId`, `branchId` definidos só pelo backend (Admin SDK) |
| Banco | Cloud Firestore | 30 coleções, documentos com `companyId`/`branchId` obrigatórios |
| Segurança | Firestore Security Rules | Isolamento por empresa/unidade e por papel, em todas as coleções |
| Operações críticas | Cloud Functions (Admin SDK, 2ª geração) | Venda, pagamento, movimento de estoque e caixa em transação atômica do Firestore |
| Fiscal (Fase 6) | Cloud Functions + provedor fiscal | Emissão NF-e/NFC-e, XML/DANFE, eventos — camada desacoplada |
| Hospedagem | Firebase Hosting | Deploy do `apps/web` (build estático/SSR do Next.js) |

## Dinheiro e datas — decisão registrada

- **Dinheiro: inteiro em centavos.** Todo valor monetário no Firestore e nas Functions é um `number` inteiro em centavos de real: R$ 170,00 = `17000`; R$ 110,00 = `11000`. Nunca float solto para dinheiro (0,1 + 0,2 ≠ 0,3 em ponto flutuante). A conversão para exibição é feita só na borda, em `apps/web/src/lib/format.ts` (`formatBRL(cents)`), e a validação de inteiro está em `functions/src/lib.ts` (`assertCents`). Se um dia for preciso fração de centavo (ex.: custo unitário com 3 casas), a decisão será revisitada explicitamente — não misturada no mesmo campo.
- **Datas: `Timestamp` do Firestore.** Todos os carimbos de criação/atualização e eventos usam `FieldValue.serverTimestamp()` ou `Timestamp`. A exibição converte para `America/Sao_Paulo`, formato DD/MM/AAAA (`format.ts`).

## Modelo de dados (resumo)

Coleções (detalhe completo em `docs/FIRESTORE_SCHEMA.md`):

- **Organização:** `companies` (1 empresa) → `branches` (1 unidade inicial) → `profiles` (um documento por usuário do Auth, com `role` espelhado da Custom Claim para leitura nas regras).
- **Comercial:** `customers`, `customer_addresses`, `products`, `product_prices`, `sales` (pedidos), `sale_items`, `payments`, `marketing_leads`, `call_logs` (atendimento/BINA), `gas_vouchers` (Vale Gás).
- **Estoque:** `stock_balances` (saldo por produto/unidade — **sem escrita pelo cliente**), `stock_movements` (histórico auditável), `cylinder_assets` (vasilhames: cheio, vazio, danificado, em manutenção, com cliente, com fornecedor, próprio, de terceiro).
- **Compras:** `suppliers`, `purchases`, `purchase_items`. Pedido de compra **não** atualiza estoque; só o recebimento confirmado o faz.
- **Financeiro:** `cash_registers`, `cash_movements`, `expenses` (contas a pagar), `payments` (contas a receber vinculadas a vendas), `bank_accounts`, `bank_transactions` (conciliação bancária).
- **Logística:** `delivery_orders`, `delivery_events`. Entregador vê só as entregas atribuídas a ele.
- **Fiscal:** `fiscal_documents`, `fiscal_events`. Status: pendente, processando, autorizado, rejeitado, cancelado, em contingência. Sem simulação de autorização.
- **Auditoria:** `audit_logs` (quem, o quê, quando, antes/depois, motivo). Cliente não cria, altera ou apaga logs; só Cloud Functions (Admin SDK) escrevem.

Cada documento de negócio carrega `companyId` (obrigatório) e, quando aplicável, `branchId`. Consultas do frontend sempre filtram por `companyId` — as regras reforçam isso.

## Segurança e papéis

Papéis: `OWNER`, `MANAGER`, `CASHIER`, `STOCK`, `SALESPERSON`, `DRIVER`.

- A fonte do papel é a **Custom Claim** `role` no token do Firebase Auth, definida exclusivamente pelo backend (Cloud Function administrativa / Admin SDK). O documento `profiles/{uid}` espelha `role` e `companyId` para que as Security Rules possam lê-lo com `get()`.
- O cliente nunca define o próprio papel: não há escrita de `role`/`companyId` em `profiles` pelo usuário comum (regras negam; a criação/alteração de perfil é feita por `OWNER`/`MANAGER` via função administrativa, e a Claim só muda no backend).
- Regras (`firestore/firestore.rules`): funções `isSignedIn()`, `profile()`, `companyId()`, `role()`, `isOwnerOrManager()`, `sameCompany()`; cada coleção tem `allow read/write` explícito. `DRIVER` só lê `delivery_orders`/`delivery_events` com `driverId == request.auth.uid`.
- Chaves de Admin SDK / service account nunca entram no repositório, no frontend ou nas variáveis `NEXT_PUBLIC_*`. Operações privilegiadas acontecem nas Cloud Functions, com segredos no ambiente seguro do Firebase.

## Regras de integridade (aplicadas no backend)

1. Venda confirmada exige itens válidos.
2. Venda não retira estoque inexistente (cheque de saldo dentro da transação).
3. Pagamento não pode ser duplicado (cheque de idempotência por venda + método + valor em centavos + referência, dentro da transação).
4. Caixa fechado não recebe movimentações comuns.
5. Cancelamento exige justificativa e gera estorno auditável; a venda original nunca é apagada.
6. Estoque tem histórico: `stock_balances` só muda dentro de `applyStockMovement`, que grava `stock_movements` na mesma transação.
7. Entrega pertence a uma venda; entregador acessa só as suas.
8. Documentos fiscais vinculados às operações correspondentes.
9. Valores monetários em centavos (inteiro); datas em `Timestamp`.
10. Cada registro pertence à empresa/unidade autorizada.

Concorrência: operações críticas usam `db.runTransaction()` com leituras e escritas no mesmo lote, sem gravações independentes no frontend.

## Modelo de venda — sem PDV

Não há PDV de balcão. A venda é por atendimento e pedido:

- **Atendimento (BINA):** ao tocar o telefone, o cliente é identificado pelo número (`call_logs` registra a chamada e o cliente resolvido), com histórico de compras e pedido rápido. Atendimento por telefone e WhatsApp.
- **Pedidos:** do recebimento até a entrega, com status (aguardando, em separação, pronto, saiu para entrega, em rota, entregue, tentativa sem sucesso, cancelado), venda antecipada e agendamento de entrega (`sales.scheduledDeliveryAt`, `sales.isAdvanceSale`).
- **Vale Gás:** emissão, resgate e saldo por cliente (`gas_vouchers`).
- **BS Pedidos (Fase 4):** pedido self-service do cliente, que entra como pedido aguardando confirmação.
- **Mapa de calor (Fase 7):** vendas por bairro/região, a partir dos endereços dos pedidos.
- Pagamento dividido, cancelamento com justificativa e estorno — ver "Regras de integridade".

## Fluxos principais (como serão implementados)

- **Pedido (atendimento):** BINA identifica o cliente pelo telefone → histórico e pedido rápido → itens → validar estoque → pagamentos (múltiplos) → `createOrder` (Cloud Function) confirma em transação única (baixa de estoque, financeiro, entrega e agendamento se houver) → comprovante.
- **Compra:** pedido → recebimento confirmado → entrada de estoque + custo atualizado + obrigação financeira.
- **Entrega:** venda confirmada → pedido de entrega → atribuição → eventos (saiu, em rota, entregue/tentativa) com comprovante.
- **Caixa:** abertura → movimentações → fechamento com conferência e diferença registrada.
- **Fiscal (Fase 6):** venda → documento fiscal pendente → Cloud Function chama provedor (homologação primeiro) → XML/protocolo guardados de forma privada → status atualizado por evento.

## Modelo financeiro — custo, taxa do cartão e lucro

Exemplo do Diego (o cálculo certo):

| Item | Valor |
| --- | --- |
| Custo de entrada do gás | R$ 90,00 |
| Preço de venda | R$ 105,00 |
| **Lucro bruto** (105 − 90) | **R$ 15,00** |
| Taxa da maquininha/cartão | R$ 5,00 |
| **Lucro líquido** (15 − 5) | **R$ 10,00** |

A taxa do cartão **sempre subtrai** do lucro — nunca soma. (Somar daria R$ 19,00, que está errado.)

Fórmulas (todas em centavos, calculadas na Cloud Function `createOrder`, nunca no frontend):

- `custo` = soma de `quantidade × unitCostCents` (custo congelado no item da venda, lido do produto no momento da venda; o custo do produto é atualizado a cada recebimento de compra — `receivePurchase`, método: último custo de aquisição, com histórico em `product_prices`).
- `lucroBruto = (subtotal − desconto) − custo`
- `taxaCartão` = soma, por pagamento: `arredondamento(valor × percentual / 100) + valor fixo` — percentual e valor fixo configuráveis por forma de pagamento / bandeira / parcelamento na coleção `payment_fees`, em Configurações (só OWNER/MANAGER). **Padrão confirmado pelo Diego: R$ 5,00 fixos por pagamento no cartão (débito/crédito).** A alteração vale só para as vendas novas: a taxa aplicada é congelada em cada pagamento (`payments.feeCents`, `feePercent`, `feeFixedCents`, `feeSource`) no momento da venda, e vendas antigas nunca são recalculadas. Na venda no cartão, mostrar: valor da venda, taxa aplicada (R$ 5,00), valor líquido recebido e lucro líquido.
- `lucroLíquido = lucroBruto + taxaDeEntregaCobrada − taxaCartão`
- Cada pagamento guarda `amountCents`, `feePercent`, `feeFixedCents`, `feeCents` e `netAmountCents` (valor líquido recebido).

Despesas gerais (aluguel, energia, combustível, manutenção etc.) **não** entram na margem por venda. Entram no financeiro (`expenses`) e no resultado operacional:

- Receita bruta → − descontos → receita líquida → − custo dos produtos vendidos → − taxas de cartão → − despesas operacionais → **resultado operacional**.
- Faturamento **nunca** é chamado de lucro: o dashboard mostra faturamento **e** lucro líquido (depois de custo e taxas) lado a lado.

## Formatação e localização

- Idioma: pt-BR. Moeda: BRL, a partir de centavos.
- Datas: DD/MM/AAAA, fuso `America/Sao_Paulo` (ver `apps/web/src/lib/format.ts`).
- Nenhum dado fictício é apresentado como real. Demonstração é marcada **DEMO** e separada (`firestore/seed-demo.json`).

## Decisões adiadas (conscientes)

- Provedor fiscal: a escolher na Fase 6, com a contabilidade da empresa (CFOP, NCM, CST/CSOSN, ICMS).
- Emissão em produção: bloqueada até a configuração fiscal estar validada.
- Notificações em tempo real: listeners do Firestore, a partir da Fase 4.
