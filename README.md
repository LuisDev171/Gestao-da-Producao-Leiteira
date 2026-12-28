# Gestão da Produção Leiteira

Controle de ordenha por vaca, entregas ao laticínio e despesas do sítio. Mostra quanto a propriedade produziu hoje, avisa quando uma vaca cai de produção e calcula o custo por litro e o resultado do mês. Funciona sem internet e sincroniza entre aparelhos.

![Hoje](prints/1-hoje.jpg)

## O que faz
- **Cadastro de vacas** com brinco, nome, raça e data do último parto. Os dias em lactação são calculados.
- **Ordenha por turno** (manhã e tarde), por vaca ou pelo **total do tanque**. Depois de salvar, o formulário já vai para a próxima vaca em lactação.
- **Entregas ao laticínio** (litros e valor recebido) e **despesas** por categoria (ração e silagem, mão de obra, energia, sanidade, e outras).
- **Tela Hoje:** litros de hoje e de ontem, média por vaca nos últimos 7 dias, gráfico de 14 dias e alertas.
- **Alertas:** produção em queda (média dos últimos 3 dias abaixo de 80% da semana anterior), vaca sem ordenha registrada há 3 dias ou mais, e vaca com mais de 305 dias em lactação (avaliar a secagem).
- **Ficha da vaca:** média de 7 e 30 dias, gráfico, registrar parto, secar, reativar, dar baixa.
- **Mês:** recebido pelo leite, despesas, resultado, litros produzidos × entregues, preço médio, **custo por litro** e despesas por categoria.
- **Perfis:** `dono` e `gerente` fazem tudo. `campo` (ordenhador) só **lança ordenha** e vê as vacas. Não vê entregas, despesas nem o mês.
- **Planilhas CSV** das vacas e de todos os lançamentos, cópia de segurança em JSON.
- **Offline primeiro**, com sincronização por Supabase (opcional).

## Como os números são calculados
Médias, quedas, totais do mês e custo por litro **não ficam gravados**: são calculados a partir das vacas e dos lançamentos. Corrigir ou excluir um lançamento errado refaz tudo, e dois aparelhos nunca brigam por um total. O dia de hoje é parcial e fica de fora das médias e do alerta de queda.

## Usar só neste aparelho
Abra `index.html` por um servidor estático (por exemplo `python3 -m http.server`) ou publique no GitHub Pages. Sem configurar a nuvem, o app roda no modo local e guarda os dados no navegador. Em **Ajustes > Carregar exemplos** (ou na tela Vacas, vazia) você vê o app preenchido.

## Ligar a nuvem (Supabase)
1. Crie um projeto gratuito em supabase.com.
2. Em **SQL Editor**, cole `supabase/schema.sql` e execute.
3. Em **Authentication > Providers > Email**, desligue o cadastro aberto se quiser que só o dono convide pessoas.
4. Em **Project Settings > API**, copie a *Project URL* e a chave *anon* para `js/config.js`:
   ```js
   window.AGRO_CONFIG = { url: "https://SEU-PROJETO.supabase.co", anon: "SUA_CHAVE_ANON" };
   ```
5. No app, **Primeira vez? Criar conta**. A primeira conta vira **dono**.
6. Para convidar alguém, crie o usuário em **Authentication > Users** com este *user metadata*:
   ```json
   { "propriedade_id": "ID-DA-PROPRIEDADE", "role": "campo", "nome": "Marcos" }
   ```
   O convidado nunca vira dono. O ID da propriedade está na tabela `propriedades`.

A chave `anon` pode ficar no código. A proteção está nas regras de linha (RLS) do `schema.sql`: cada propriedade só vê os próprios dados, e o perfil campo só consegue inserir ordenha, sem valor. Não cria vaca, entrega nem despesa e não edita nada.

## Sincronização
Cada registro tem um `id` único. Alterações vão para uma fila e são enviadas em lotes, depois o app baixa o que mudou. Se duas pessoas editarem o mesmo registro, vale a última edição que chegar ao servidor. Exclusões são lógicas (`deleted = true`).

## Testes
`tests/test_leite.py` roda 40 verificações no Chromium (Playwright): validação de brinco, parto e litros, ordenha repetida no mesmo turno, vaca seca fora da lista, registrar parto, valores do exemplo (queda de 37%, sem ordenha, secagem), resultado do mês, custo por litro, CSV, XSS, login, perfis, offline, sessão expirada e bloqueio de despesa para o perfil campo no servidor. A parte de nuvem usa `tests/mock_supabase.py`, que imita o Supabase com as mesmas regras.

```
pip install playwright && playwright install chromium
python3 tests/test_leite.py
```

O `schema.sql` e as regras por perfil também foram testados em um Postgres 16 local.

## Limites (leia antes de usar)
- **Não foi testado em um Supabase de verdade.** Os testes usaram servidor simulado e Postgres local. Na primeira configuração, confira login, uma ordenha e a sincronização com dois aparelhos.
- **Não lance a mesma ordenha duas vezes.** Se você lançar o total do tanque e também cada vaca no mesmo turno, o leite é contado em dobro na produção. Escolha um jeito por turno. O app só barra lançamento repetido da mesma vaca (ou do tanque) no mesmo turno.
- **A média por vaca depende de lançar todas as ordenhas.** Ordenha não lançada baixa a média e pode disparar alerta de queda.
- **O resultado é do que foi lançado no mês** (por data do lançamento, mês corrente até hoje). Não é contabilidade nem regime de caixa fiscal.
- O perfil campo não vê entregas e despesas na tela, mas o servidor ainda entregaria os valores a quem pedisse direto na API. Esconder de verdade exige separar os valores em outra tabela.
- Última edição vence em conflito de edição; não há fusão campo a campo.
- Os limites dos alertas (80%, 3 dias, 305 dias) são regras simples. Não substituem a avaliação do veterinário nem exigências sanitárias ou do laticínio.

## Estrutura
```
index.html  css/  js/ (config.js, data.js, app.js)  sw.js  manifest.webmanifest  icons/
supabase/schema.sql   tests/   prints/
```
