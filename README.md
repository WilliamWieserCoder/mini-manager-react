# Mini Manager Brasileirão (fatia em React)

Recriação em React do núcleo de um jogo de manager que concebi e testei
iterativamente: temporada de 38 rodadas, 20 clubes da Série A, tabela ao
vivo, simulação de rodadas com zebras ocasionais e salvamento automático.

Nesta versão eu reconstruí pessoalmente a tabela, a simulação e a
persistência, para praticar componentes, estado e efeitos em React.

## O que pratiquei

- Componentes e props (`StandingsTable`, `TeamRow`)
- Estado com `useState` e atualização imutável ao simular rodadas
- `useEffect` + `localStorage` para salvar e restaurar a temporada
- Ordenação da tabela pelos critérios do Brasileirão
  (pontos, vitórias, saldo de gols e gols pró)

## Como rodar

    npm install
    npm run dev

Depois abra http://localhost:5173 no navegador.
## Versão atual publicada

O jogo evoluiu a partir dessa fatia inicial e hoje roda em
https://williamwiesercoder.github.io/mini-manager-react/ com:

- Séries A, B e C em paralelo (60 clubes, 38 rodadas por divisão),
  acesso, playoff de acesso da B e rebaixamento entre as três divisões;
- Copa do Brasil com 64 clubes (os 60 das divisões + 4 convidados
  regionais sorteados), sorteio e chaveamento fase a fase;
- Libertadores e Sul-Americana do segundo ano da carreira para quem se
  classificou (G6 e 7º–12º da Série A, campeão da Copa do Brasil
  empurrando a fila), com estrangeiros sorteados por força;
- overall individual por jogador (o do time é a média dos 11 em campo),
  formações, lesões, desgaste, suspensão por competição e patrimônio;
- salvamento automático no navegador, histórico de temporadas e
  assinatura "Criado por WilliamWieserCoder".
