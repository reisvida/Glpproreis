# Troca de backend: Supabase → Firebase

**Data:** 09/12/2026. **Decisão:** Diego.

## O que aconteceu

A Fase 1 começou com Supabase (PostgreSQL + Auth + RLS, hospedagem Vercel). Antes de qualquer deploy ou conexão, Diego decidiu usar **Firebase, do Google**, em vez de Supabase. A Fase 1 foi refeita do zero com Firebase. Nenhum dado real, credencial ou conta foi criado em nenhum dos dois backends.

## O que foi removido

- `supabase/migrations/*.sql` — todo o esquema SQL (tabelas, RLS, triggers, funções) foi removido do repositório.
- Referências a Supabase no `README.md`, em `docs/ARCHITECTURE.md` e em `docs/PHASES.md`.

## O que substitui cada peça

| Supabase | Firebase (agora) |
| --- | --- |
| PostgreSQL, 25 tabelas | Cloud Firestore, 30 coleções (`docs/FIRESTORE_SCHEMA.md`) |
| Supabase Auth | Firebase Auth (e-mail/senha, recuperação de senha) |
| Row Level Security (RLS) | Firestore Security Rules (`firestore/firestore.rules`) |
| Papel em `profiles.role`, com trigger anti-escalação | Papel em Custom Claims (Admin SDK) + espelho em `profiles/{uid}` |
| Funções PostgreSQL `SECURITY DEFINER` | Cloud Functions (Admin SDK) com transações do Firestore (`functions/src/`) |
| Dinheiro `NUMERIC(12,2)` | Dinheiro inteiro em centavos (`number`) |
| Datas `timestamptz` | Datas `Timestamp` do Firestore |
| Hospedagem Vercel (padrão) | Firebase Hosting (padrão); Vercel como alternativa documentada |
| Seed SQL DEMO | `firestore/seed-demo.json` (DEMO) |

## O que NÃO mudou

- Nome, unidade inicial (Vista Alegre Gás), modelo de unidade única, mercado e idioma.
- Identidade visual, paleta, sidebar com 17 módulos, dashboard só com dados reais.
- Regras de integridade: venda atômica com baixa de estoque, pagamento dividido sem duplicata, cancelamento com justificativa e estorno, caixa fechado sem movimentação, estoque só via movimentação auditável, auditoria imutável para o usuário.
- Integração fiscal continua sendo a Fase 6, desacoplada, sem simulação de autorização e sem emissão em produção antes da validação.
- Nada de credenciais, CNPJ, dados fiscais ou projetos inventados.
