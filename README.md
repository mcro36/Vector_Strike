# Vector Strike

Jogo educativo de física com tema militar: o jogador resolve missões, ganha diamantes e XP, sobe de patente e disputa o ranking global. Feito com React, Vite, Zustand, Tailwind e Supabase.

## Rodar localmente

1. `npm ci`
2. Copie `.env.example` para `.env.local` e preencha com a URL e a chave pública do projeto Supabase.
3. `npm run dev`

`npm run lint` verifica o código e `npm run build` gera a versão de produção em `dist`. O build falha se as variáveis do Supabase não estiverem definidas.

## Banco de dados

O esquema fica em `supabase/migrations`. Para aplicá-lo com a CLI do Supabase:

```sh
supabase link --project-ref <ref-do-projeto>
supabase db push
```

O jogo não tem autenticação: o jogador é identificado apenas pelo nome. Por isso, qualquer pessoa com a chave pública pode alterar o progresso de qualquer perfil. Não guarde dados pessoais nessa tabela.

## Publicar

A publicação é manual, pelo GitHub Actions: **Actions > Deploy > Run workflow**, na branch `main`. O workflow envia o build para a branch `gh-pages`, servida pelo GitHub Pages.

Antes da primeira execução, crie em **Settings > Secrets and variables > Actions > Variables**:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY` (somente a chave pública)
