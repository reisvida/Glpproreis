# REIS GÁS PRO — Esquema do Firestore

Banco: Cloud Firestore. Cada documento de negócio carrega `companyId` (obrigatório) e, quando aplicável, `branchId`. Consultas do frontend sempre filtram por `companyId`. São 30 coleções: as 25 do núcleo mais `call_logs` (atendimento/BINA), `gas_vouchers` (Vale Gás), `bank_accounts` e `bank_transactions` (conciliação bancária) e `payment_fees` (configuração de taxas de cartão).

## Convenções

- **IDs:** gerados pelo Firestore (`doc()` sem argumento) ou o `uid` do Auth em `profiles/{uid}`.
- **Dinheiro:** inteiro em centavos (`number`, sem casas decimais). Ex.: `17000` = R$ 170,00. Nunca float.
- **Datas:** `Timestamp` do Firestore. Campos de auditoria: `createdAt`, `updatedAt` com `serverTimestamp()`.
- **Quantidades de estoque:** `number` (pode ter fração, ex.: 0,5 — não é dinheiro, então número decimal é aceitável; valores monetários associados usam centavos).
- **Status:** strings dos enums listados abaixo, validadas nas regras e nas Functions.

## Coleções

### companies
| Campo | Tipo | Notas |
| --- | --- | --- |
| name | string | obrigatório |
| tradeName | string | |
| cnpj | string \| null | só com dado real, 14 dígitos; Fase 6 |
| stateRegistration, taxRegime, cnae, fiscalAddress, state | string \| null | fiscais; Fase 6 |
| timezone | string | `America/Sao_Paulo` |
| currency | string | `BRL` |
| createdAt, updatedAt | Timestamp | |

### branches
`companyId`, `name`, `address`, `neighborhood`, `city`, `state`, `zipCode`, `phone`, `isHeadquarters` (boolean), `createdAt`, `updatedAt`.

### profiles — `profiles/{uid}`
| Campo | Tipo | Notas |
| --- | --- | --- |
| companyId | string | obrigatório |
| branchId | string \| null | |
| fullName | string | |
| role | `OWNER` \| `MANAGER` \| `CASHIER` \| `STOCK` \| `SALESPERSON` \| `DRIVER` | espelho da Custom Claim; cliente não escreve |
| active | boolean | desativar, não excluir |
| lastActivityAt | Timestamp \| null | |
| createdAt, updatedAt | Timestamp | |

### customers
`companyId`, `branchId?`, `personType` (`PF`|`PJ`), `kind` (`RESIDENTIAL`|`COMMERCIAL`), `name`, `tradeName?`, `cpf?` (11 dígitos), `cnpj?` (14 dígitos), `stateRegistration?`, `phone?`, `email?`, `birthDate?` (Timestamp), `notes?`, `origin?`, `acquisitionCampaign?`, `active`, `createdAt`, `updatedAt`.

### customer_addresses
`customerId`, `companyId`, `label?`, `street`, `number?`, `complement?`, `neighborhood?`, `city?`, `state?`, `zipCode?`, `isDefault`, `createdAt`, `updatedAt`.

### products
`companyId`, `name`, `sku` (único por empresa — verificado na Function de cadastro), `barcode?`, `category`, `unit` (padrão `un`), `costPriceCents` (int ≥ 0), `salePriceCents` (int ≥ 0), `minStock` (number ≥ 0), `cylinderControlled` (boolean), `active`, `createdAt`, `updatedAt`.

### product_prices
Histórico de preços: `productId`, `companyId`, `costPriceCents`, `salePriceCents`, `effectiveFrom` (Timestamp), `createdBy`, `createdAt`. O preço vigente é o registro mais recente. Sem atualização nem exclusão pelo cliente.

### stock_balances — `stock_balances/{companyId}_{branchId}_{productId}`
`companyId`, `branchId`, `productId`, `fullQty`, `emptyQty`, `damagedQty`, `maintenanceQty`, `withCustomersQty`, `withSuppliersQty`, `ownQty`, `thirdPartyQty` (todos number ≥ 0), `updatedAt`.
**Escrita pelo cliente: negada nas regras.** Só Cloud Functions (Admin SDK) escrevem, sempre junto com um `stock_movements`.

### stock_movements
`companyId`, `branchId`, `productId`, `movementType` (`PURCHASE_IN`, `SALE_OUT`, `RETURN_IN`, `RETURN_OUT`, `ADJUSTMENT_IN`, `ADJUSTMENT_OUT`, `TRANSFER_IN`, `TRANSFER_OUT`, `DAMAGE`, `MAINTENANCE_IN`, `MAINTENANCE_OUT`, `INVENTORY`), `quantity` (number > 0), `balanceField` (qual coluna de saldo), `direction` (`IN`|`OUT`), `origin?`, `destination?`, `justification?`, `referenceType?`, `referenceId?`, `userId`, `createdAt`. Sem atualização nem exclusão.

### cylinder_assets
`companyId`, `branchId?`, `productId`, `serialNumber?` (único por empresa), `status` (`FULL`, `EMPTY`, `DAMAGED`, `MAINTENANCE`, `WITH_CUSTOMER`, `WITH_SUPPLIER`, `OWN`, `THIRD_PARTY`), `ownerType` (`OWN`|`THIRD_PARTY`), `currentCustomerId?`, `currentLocation?`, `notes?`, `createdAt`, `updatedAt`.

### suppliers
`companyId`, `name`, `cnpj?`, `phone?`, `email?`, `address?`, `contactName?`, `active`, `createdAt`, `updatedAt`.

### purchases
`companyId`, `branchId`, `supplierId`, `status` (`DRAFT`, `ORDERED`, `RECEIVED`, `CANCELLED`), `totalCents` (int ≥ 0), `entryInvoiceNumber?`, `receivedAt?`, `createdBy`, `createdAt`, `updatedAt`. Pedido não atualiza estoque.

### purchase_items
`purchaseId`, `productId`, `quantity` (> 0), `unitCostCents` (int ≥ 0), `totalCents` (int ≥ 0), `createdAt`.

### sales
`companyId`, `branchId`, `saleNumber` (único por empresa), `customerId?`, `salespersonId?`, `channel` (`IN_STORE`, `DELIVERY`, `WHATSAPP`), `status` (`DRAFT`, `CONFIRMED`, `CANCELLED`, `REFUNDED`), `subtotalCents`, `discountCents`, `deliveryFeeCents`, `totalCents`, `costCents` (custo total dos produtos vendidos), `grossProfitCents` (lucro bruto), `cardFeesCents` (taxas de cartão da venda), `netProfitCents` (lucro líquido) — todos int ≥ 0, exceto lucros, que podem ser negativos — `isAdvanceSale` (boolean, venda antecipada), `scheduledDeliveryAt?` (Timestamp, agendamento de entrega), `cancellationReason?` (obrigatório se `CANCELLED`), `cancelledBy?`, `cancelledAt?`, `createdAt`, `updatedAt`. Sem exclusão. Pedido, não PDV: a venda nasce do atendimento ou do pedido do cliente.
Fórmulas (em centavos, calculadas na Function `createOrder`): `grossProfitCents = (subtotalCents − discountCents) − costCents`; `netProfitCents = grossProfitCents + deliveryFeeCents − cardFeesCents`. Exemplo: custo 9000, venda 10500, taxa 500 → bruto 1500, líquido 1000. A taxa sempre subtrai, nunca soma.

### sale_items
`saleId`, `productId`, `quantity` (> 0), `unitPriceCents`, `unitCostCents` (custo de entrada congelado no momento da venda), `discountCents`, `totalCents`, `createdAt`.

### payment_fees (configuração de taxas de cartão/maquininha)
`companyId`, `method` (`CASH`, `PIX`, `DEBIT`, `CREDIT`, `TRANSFER`, `OTHER`), `brand?` (bandeira), `installments?` (parcelamento; nulo = à vista), `feePercent` (number 0–100), `feeFixedCents` (int ≥ 0), `active`, `createdAt`, `updatedAt`. Valores configuráveis pela empresa em Configurações (só OWNER/MANAGER); nunca fixos no código. **Padrão confirmado: R$ 5,00 fixos (500 centavos) por pagamento no cartão (débito/crédito), `feePercent` 0.** A alteração vale só para as vendas novas: a taxa aplicada é congelada em cada pagamento e vendas antigas nunca são recalculadas.

### payments
`saleId`, `companyId`, `method` (`CASH`, `PIX`, `DEBIT`, `CREDIT`, `TRANSFER`, `OTHER`), `amountCents` (int > 0), `feePercent` (0–100), `feeFixedCents`, `feeCents` (taxa aplicada, sempre subtraída), `feeSource` (`CONFIG` = configuração vigente, `OVERRIDE` = taxa informada na venda, `DEFAULT` = padrão R$ 5,00, `NONE` = sem taxa), `netAmountCents` (valor líquido recebido = `amountCents − feeCents`), `brand?`, `installments` (padrão 1), `reference?`, `receivedAt`, `createdBy`, `createdAt`. Sem atualização nem exclusão; duplicata (mesma venda + método + valor + referência) é rejeitada na Function. O relatório usa `feeCents`/`netAmountCents` guardados aqui, para bater com o que a máquina realmente descontou.

### cash_registers
`companyId`, `branchId`, `openedBy`, `closedBy?`, `status` (`OPEN`, `CLOSED`), `openingBalanceCents`, `closingBalanceCents?`, `expectedBalanceCents?`, `differenceCents?`, `openedAt`, `closedAt?`, `createdAt`, `updatedAt`.

### cash_movements
`cashRegisterId`, `companyId`, `kind` (`IN`, `OUT`, `WITHDRAWAL`, `REINFORCEMENT`), `amountCents` (int > 0), `description?`, `saleId?`, `createdBy`, `createdAt`. Sem atualização nem exclusão.

### expenses
`companyId`, `branchId?`, `supplierId?`, `description`, `category`, `amountCents` (int > 0), `dueDate?` (Timestamp), `paidAt?`, `status` (`PENDING`, `PAID`, `OVERDUE`, `CANCELLED`), `createdBy`, `createdAt`, `updatedAt`.

### delivery_orders
`saleId`, `companyId`, `branchId?`, `driverId?`, `status` (`WAITING`, `PICKING`, `READY`, `OUT_FOR_DELIVERY`, `EN_ROUTE`, `DELIVERED`, `FAILED_ATTEMPT`, `CANCELLED`), `customerName`, `customerPhone?`, `address`, `neighborhood?`, `city?`, `latitude?`, `longitude?`, `notes?`, `createdAt`, `updatedAt`. Entregador só lê as suas.

### delivery_events
`deliveryOrderId`, `companyId`, `eventType`, `note?`, `proofPhotoPath?`, `latitude?`, `longitude?`, `createdBy`, `createdAt`. Coordenadas só com permissão, durante a operação autorizada.

### fiscal_documents
`companyId`, `branchId`, `saleId?`, `purchaseId?` (um dos dois obrigatório), `model` (`55`|`65`), `status` (`PENDING`, `PROCESSING`, `AUTHORIZED`, `REJECTED`, `CANCELLED`, `CONTINGENCY`), `number?`, `series?`, `accessKey?` (única), `protocol?`, `xmlPath?`, `danfePath?`, `environment` (`homologation`|`production`), `rejectionReason?`, `issuedAt?`, `createdAt`, `updatedAt`. Sem exclusão. Emissão real só na Fase 6.

### fiscal_events
`fiscalDocumentId`, `companyId`, `eventType`, `payload?` (map), `createdAt`.

### marketing_leads
`companyId`, `customerId?`, `source`, `campaign?`, `medium?`, `converted`, `convertedAt?`, `notes?`, `createdAt`.

### call_logs (atendimento / BINA)
`companyId`, `phoneNumber`, `customerId?` (cliente identificado pelo número; nulo quando é número novo), `direction` (`INBOUND`|`OUTBOUND`), `channel` (`PHONE`|`WHATSAPP`), `attendantId?`, `notes?`, `createdAt`. O registro da chamada nunca altera o cadastro do cliente sozinho.

### gas_vouchers (Vale Gás)
`companyId`, `customerId`, `code` (único por empresa), `productId`, `quantity`, `status` (`ISSUED`, `REDEEMED`, `CANCELLED`, `EXPIRED`), `issuedAt`, `redeemedAt?`, `redeemedSaleId?`, `expiresAt?`, `createdBy`, `createdAt`, `updatedAt`. Resgate só via Cloud Function, que baixa o saldo e vincula a venda.

### bank_accounts
`companyId`, `bankName`, `accountLabel`, `agency?`, `accountNumber?`, `openingBalanceCents`, `active`, `createdAt`, `updatedAt`.

### bank_transactions (conciliação bancária)
`bankAccountId`, `companyId`, `description`, `amountCents` (int, positivo = entrada), `transactionDate` (Timestamp), `reconciled` (boolean), `reconciledWithId?` (referência a `payments`, `cash_movements` ou `expenses`), `createdAt`. Conciliar é marcar a correspondência, nunca reescrever o lançamento de origem.

### audit_logs
`companyId?`, `userId?`, `operation` (`INSERT`, `UPDATE`, `DELETE`), `tableName` (nome da coleção), `recordId?`, `oldData?` (map), `newData?` (map), `reason?`, `createdAt`. Cliente não cria, altera ou apaga; só Cloud Functions (Admin SDK) escrevem.

## Índices

Ver `firestore/firestore.indexes.json`: consultas por empresa + data, por cliente, por entregador + status, por venda, por documento fiscal.

## Regras de integridade (onde são aplicadas)

| Regra | Onde |
| --- | --- |
| Venda com itens válidos; sem retirada de estoque inexistente | `functions/src/orders.ts` (transação) |
| Pagamento sem duplicata | `functions/src/orders.ts` (cheque de idempotência) |
| Caixa fechado sem movimentação comum | `functions/src/cash.ts` |
| Cancelamento com justificativa + estorno | `functions/src/orders.ts` |
| Saldo só via movimentação | regras negam escrita em `stock_balances` + `functions/src/stock.ts` |
| Entregador só vê as suas entregas | `firestore.rules` |
| Fiscal vinculado à operação | `fiscal_documents` exige `saleId` ou `purchaseId` |
| Auditoria imutável para o cliente | `firestore.rules` (sem create/update/delete) |
