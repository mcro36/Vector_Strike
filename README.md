# Vector Strike

Jogo de turnos com tema militar em que a física decide as ações. O jogador ganha diamantes e XP, sobe de patente e disputa o ranking global. Feito com React, Vite, three.js, Zustand, Tailwind e Supabase.

## Rodar localmente

1. `npm ci`
2. Copie `.env.example` para `.env.local` e preencha com a URL e a chave pública do projeto Supabase.
3. `npm run dev`

## Batalha da ponte

Protótipo do combate por turnos, em `/#/battle`. Roda sem conta e sem banco. As regras ficam em `src/battle/engine.js`, separadas da tela. O cenário 3D, feito com three.js e modelos gerados por código, fica em `src/battle/scene`.

## Comandos

`npm test` testa as regras da batalha, `npm run lint` verifica o código e `npm run build` gera a versão de produção em `dist`. O build falha se as variáveis do Supabase não estiverem definidas.

## Banco de dados

O login, a campanha antiga e o ranking esperam uma tabela `profiles` com nome, diamantes, XP e missão atual. O projeto Supabase `Vector_Strike` tem outra estrutura, ligada ao Supabase Auth, e as telas ainda não foram adaptadas a ela. A batalha da ponte não depende do banco.

## Publicar

A publicação é manual, pelo GitHub Actions: **Actions > Deploy > Run workflow**, na branch `main`. O workflow envia o build para a branch `gh-pages`, servida pelo GitHub Pages.

Antes da primeira execução, crie em **Settings > Secrets and variables > Actions > Variables**:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY` (somente a chave pública)
