# REIS GÁS PRO — Roteiro de fases (Firebase)

Cada fase só começa depois da anterior testada. Uma tela pronta não é um módulo concluído.

Backend padrão: **Firebase** — Auth, Firestore, Cloud Functions, Hosting. A troca a partir do Supabase está registrada em `docs/MIGRATION_SUPABASE_TO_FIREBASE.md`.

## Fase 1 — Fundação (esta entrega) ✅

- Estrutura do projeto, layout, autenticação, perfis e banco de dados.
- Entregas: `README.md`, `apps/web` (login, recuperação de senha, proteção de rotas, sidebar com 17 módulos, dashboard com dados reais e estados vazios), `firestore/firestore.rules` (30 coleções), `firestore/firestore.indexes.json`, `firestore/seed-demo.json` (DEMO), `functions/` (esqueleto transacional: venda, estoque, caixa), `docs/`.
- Critério de aceite: build/typecheck passam; regras aplicadas num projeto Firebase vazio sem erro; login funciona com usuário criado no Auth + perfil em `profiles` + Custom Claim definida pelo backend.

## Fase 2 — Produtos, estoque e vasilhames

- Cadastro de produtos (GLP P13, P20, P45, reguladores, mangueiras, kits, acessórios), SKU, código de barras, custo de aquisição (atualizado a cada recebimento de compra), preço (em centavos), estoque mínimo, produto controlado por vasilhame.
- Entrada/saída/devolução/ajuste/inventário com histórico; controle de botijões cheios, vazios, danificados, em manutenção, com clientes, com fornecedores, próprios e de terceiros; comodato.
- Relatório de divergências de inventário.
- Testes: movimentação, saldo, inventário, guarda contra edição direta de saldo.

## Fase 3 — Atendimento, pedidos, pagamentos e caixa

- Atendimento com BINA (cliente identificado pelo telefone, com histórico), pedido rápido por telefone e WhatsApp, consumidor final e pessoa jurídica, desconto autorizado, taxa de entrega.
- Pedidos do recebimento à entrega, com venda antecipada e agendamento de entrega.
- Vale Gás: emissão, resgate e saldo por cliente.
- Pagamentos múltiplos na mesma venda (ex.: R$ 110,00 cartão + R$ 60,00 dinheiro = R$ 170,00), somados em centavos; taxa de cartão configurável por forma de pagamento / bandeira / parcelamento, sempre subtraída do lucro (ex.: custo R$ 90,00, venda R$ 105,00, taxa R$ 5,00 → lucro líquido R$ 10,00).
- Comprovante em PDF e compartilhamento; cancelamento só com permissão e justificativa, com estorno auditável de estoque e financeiro.
- Caixa: abertura, entradas/saídas, sangria, reforço, fechamento com conferência e diferença.
- Testes: venda, pagamento dividido, baixa de estoque, cancelamento/estorno, abertura e fechamento de caixa.

## Fase 4 — CRM, clientes e entregas

- Cadastro PF/PJ, classificação residencial/comercial, histórico, frequência, última compra, ticket médio, clientes ativos/inativos, origem e campanha.
- Lembretes de recompra configuráveis, sem intervalo universal assumido.
- Central de despacho, painel do entregador (só as entregas dele), aplicativo web responsivo com mapa, navegação, iniciar/concluir entrega, ocorrência e comprovante (foto, confirmação, coordenadas só com permissão, durante a operação autorizada).
- BS Pedidos: pedido self-service do cliente, que entra como pedido aguardando confirmação.
- Testes: distribuição de entregas, conclusão, isolamento do entregador.

## Fase 5 — Compras, fornecedores e financeiro

- Cadastro de fornecedores, pedido de compra, recebimento (só ele atualiza estoque e custo), documento fiscal de entrada.
- Contas a pagar (fornecedores, aluguel, energia, água, combustível, manutenção), contas a receber, fluxo de caixa, acerto de contas, controle bancário com conciliação, resultado operacional (receita bruta − descontos = receita líquida; − custo dos produtos vendidos − taxas de cartão − despesas operacionais = resultado).
- Relatórios: vencidas, a vencer, taxas de cartão, recebimentos por forma de pagamento.

## Fase 6 — Integração fiscal real (desacoplada)

- Camada fiscal separada: Cloud Functions, segredos no ambiente seguro, certificado digital, credenciais do provedor, homologação antes de produção.
- NF-e modelo 55, NFC-e modelo 65 quando aplicável, documentos de entrada, XML, DANFE, protocolo, cancelamento, eventos, inutilização, rejeições, contingência, consulta de status.
- **Não simular autorização fiscal. Não apresentar documento fictício como autorizado.**
- Antes de habilitar emissão: coletar CNPJ, inscrição estadual, regime tributário, CNAE, endereço fiscal, UF, certificado digital e credenciais do provedor; regras tributárias (CFOP, NCM, CST/CSOSN, ICMS) validadas por profissional contábil e pelo provedor.
- **Não permitir emissão em produção enquanto a configuração fiscal não estiver validada.**
- Testes: emissão em homologação, rejeição, cancelamento, contingência.

## Fase 7 — Marketing, relatórios e auditoria

- Painel comercial: novos clientes, residencial/comercial, origem, campanhas, conversão, pedidos por bairro, receita por origem.
- Rastreamento de Google Ads, Meta Ads, links de WhatsApp e QR Codes — sem afirmar identificação individual de quem só visualizou anúncios; respeito a consentimento e LGPD.
- Relatórios gerenciais (mais de 70: vendas por período/produto/funcionário/bairro, estoque, vasilhames, compras, despesas, fluxo de caixa, resultado, entregas, clientes novos/inativos) com exportação PDF/CSV/XLSX.
- Mapa de calor de vendas por bairro/região.
- Auditoria completa e consultável (quem, o quê, quando, antes/depois, motivo).

## Fase 8 — Testes, segurança, otimização e publicação

- Testes automatizados de login, permissões, isolamento das regras do Firestore, vendas, pagamentos, estoque, cancelamento, caixa, entregas, fiscal em homologação e auditoria.
- Revisão de segurança (regras, Claims, segredos, certificados), otimização e publicação no Firebase Hosting.
- Dados de demonstração identificados como DEMO, separados dos dados reais.
