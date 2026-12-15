function randomGoals(strength, opponentStrength) {
  const expected = 1.25 + (strength - opponentStrength) / 25;
  const chance = Math.max(0.25, Math.min(3.2, expected));

  let goals = 0;
  let roll = Math.random() * 4;
  while (roll < chance && goals < 6) {
    goals += 1;
    roll = Math.random() * 4;
  }
  return goals;
}

export function simulateRound(teams) {
  const shuffled = [...teams].sort(() => Math.random() - 0.5);
  const updated = new Map(teams.map((team) => [team.id, { ...team }]));
  const results = [];

  for (let i = 0; i < shuffled.length; i += 2) {
    const home = updated.get(shuffled[i].id);
    const away = updated.get(shuffled[i + 1].id);

    const homeGoals = randomGoals(home.strength + 4, away.strength);
    const awayGoals = randomGoals(away.strength, home.strength);

    home.gf += homeGoals;
    home.ga += awayGoals;
    away.gf += awayGoals;
    away.ga += homeGoals;

    if (homeGoals > awayGoals) {
      home.points += 3;
      home.wins += 1;
      away.losses += 1;
    } else if (homeGoals < awayGoals) {
      away.points += 3;
      away.wins += 1;
      home.losses += 1;
    } else {
      home.points += 1;
      away.points += 1;
      home.draws += 1;
      away.draws += 1;
    }

    results.push({
      home: home.name,
      away: away.name,
      homeGoals,
      awayGoals,
    });
  }

  return { teams: [...updated.values()], results };
}