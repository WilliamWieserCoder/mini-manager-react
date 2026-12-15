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