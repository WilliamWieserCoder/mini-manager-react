import { teams as CLUBS, teamById } from "../data/teams.js";

export const TACTICS = [
  { id: "pressao", name: "Pressão total", desc: "Ataca mais e cria mais chances, mas cansa o elenco e se expõe atrás.", attack: 0.32, defense: -0.16, fitness: -7, morale: 2, cost: 0.4 },
  { id: "equilibrio", name: "Equilíbrio", desc: "Postura segura, sem exageros: o time joga o seu futebol.", attack: 0, defense: 0, fitness: -4, morale: 0, cost: 0 },
  { id: "retranca", name: "Retranca", desc: "Fecha a casinha: sofre menos, mas cria pouco e a torcida cobra.", attack: -0.28, defense: 0.3, fitness: -3, morale: -1, cost: 0 },
  // Base: os titulares descansam enquanto a molecada joga, então o fôlego
  // sobe de verdade (+5 da tática +5 de recuperação da rodada = +10 líquido,
  // respeitando o teto de 100). A contrapartida é esportiva: time reserva,
  // mais fraco dos dois lados do campo — usar sempre custa pontos.
  { id: "base", name: "Base e ousadia", desc: "Molecada da base em campo e titulares descansando: fôlego +10 e economia de patrimônio, mas o time reserva é mais fraco e pode sofrer.", attack: -0.14, defense: -0.18, fitness: 5, morale: 2, cost: -0.6 },
];

export const DECISIONS = {
  10: { title: "Janela de transferências", text: "A diretoria pergunta como usar o patrimônio na janela.", options: [
    { label: "Contratar um reforço de peso", desc: "−R$ 18 mi de patrimônio, força do elenco +3, moral +6.", apply: (s) => ({ ...s, patrimonio: s.patrimonio - 18, bonus: s.bonus + 3, morale: clamp(s.morale + 6) }) },
    { label: "Segurar o patrimônio", desc: "+R$ 6 mi de economia, moral −3.", apply: (s) => ({ ...s, patrimonio: s.patrimonio + 6, morale: clamp(s.morale - 3) }) },
    { label: "Apostar na base", desc: "Moral +8, fôlego +8, força +1.", apply: (s) => ({ ...s, morale: clamp(s.morale + 8), fitness: clamp(s.fitness + 8), bonus: s.bonus + 1 }) },
  ]},
  20: { title: "Virada do returno", text: "Começa o returno. Qual é o plano para a segunda metade?", options: [
    { label: "Semana de treino intensivo", desc: "Fôlego −10, força +2, moral +4.", apply: (s) => ({ ...s, fitness: clamp(s.fitness - 10), bonus: s.bonus + 2, morale: clamp(s.morale + 4) }) },
    { label: "Descanso e recuperação", desc: "Fôlego +14, moral +2.", apply: (s) => ({ ...s, fitness: clamp(s.fitness + 14), morale: clamp(s.morale + 2) }) },
    { label: "Bicho dobrado", desc: "−R$ 5 mi de patrimônio, moral +10.", apply: (s) => ({ ...s, patrimonio: s.patrimonio - 5, morale: clamp(s.morale + 10) }) },
  ]},
  29: { title: "Reta final", text: "Dez rodadas para o fim. Como encarar a reta final?", options: [
    { label: "Tudo ou nada", desc: "Força +3, fôlego −12, moral +6.", apply: (s) => ({ ...s, bonus: s.bonus + 3, fitness: clamp(s.fitness - 12), morale: clamp(s.morale + 6) }) },
    { label: "Gestão de elenco", desc: "Fôlego +12, moral +3.", apply: (s) => ({ ...s, fitness: clamp(s.fitness + 12), morale: clamp(s.morale + 3) }) },
    { label: "Vender um titular", desc: "+R$ 22 mi de patrimônio, força −2, moral −6.", apply: (s) => ({ ...s, patrimonio: s.patrimonio + 22, bonus: s.bonus - 2, morale: clamp(s.morale - 6) }) },
  ]},
};

export const clamp = (v, min = 0, max = 100) => Math.max(min, Math.min(max, Math.round(v)));
const rand = (min, max) => min + Math.random() * (max - min);
const ri = (min, max) => Math.floor(rand(min, max + 1));

export function emptyTable() {
  return CLUBS.map((c) => ({ id: c.id, points: 0, wins: 0, draws: 0, losses: 0, gf: 0, ga: 0 }));
}

export function sortTable(table) {
  return [...table].sort((a, b) =>
    b.points - a.points || b.wins - a.wins ||
    (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf ||
    teamById[a.id].name.localeCompare(teamById[b.id].name));
}

// Tabela de 38 rodadas (ida e volta) pelo método do círculo. Os clubes são
// embaralhados antes, então cada temporada nova sorteia confrontos e ordem
// diferentes — nada de Grêmio x Fluminense toda estreia. O embaralhamento
// não quebra as garantias do método: todos contra todos ida e volta (190
// confrontos únicos), 10 jogos por rodada, cada clube uma vez por rodada,
// returno espelhado com mandos invertidos e equilíbrio de mandos (19 em
// casa para cada um, no máximo 2 seguidos do mesmo lado).
// shuffle=false reproduz a tabela fixa antiga, para temporadas salvas antes
// do sorteio continuarem exatamente como estavam.
export function buildFixtures(shuffle = true) {
  const ids = CLUBS.map((c) => c.id);
  if (shuffle) {
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
  }
  const rounds = [];
  let ring = [...ids];
  for (let r = 0; r < 19; r++) {
    const matches = [];
    for (let i = 0; i < 10; i++) {
      const a = ring[i], b = ring[19 - i];
      matches.push(r % 2 === 0 ? { home: a, away: b } : { home: b, away: a });
    }
    rounds.push(matches);
    ring = [ring[0], ring[19], ...ring.slice(1, 19)];
  }
  const second = rounds.map((ms) => ms.map((m) => ({ home: m.away, away: m.home })));
  return [...rounds, ...second];
}

function poisson(lambda) {
  let goals = 0, p = Math.exp(-lambda), acc = p, u = Math.random();
  while (u > acc && goals < 7) { goals++; p *= lambda / goals; acc += p; }
  return goals;
}

function pickWeighted(players, exclude) {
  const pool = players.filter((p) => p.name !== exclude);
  const total = pool.reduce((s, p) => s + p.weight, 0);
  let roll = Math.random() * total;
  for (const p of pool) { roll -= p.weight; if (roll <= 0) return p; }
  return pool[pool.length - 1];
}

function matchEvents(club, goals) {
  const events = [];
  const minutes = new Set();
  for (let i = 0; i < goals; i++) {
    let minute = ri(2, 90);
    while (minutes.has(minute)) minute = ri(2, 90);
    minutes.add(minute);
    const scorer = pickWeighted(club.players);
    const assist = Math.random() < 0.72 ? pickWeighted(club.players, scorer.name).name : null;
    events.push({ minute, scorer: scorer.name, assist, teamId: club.id });
  }
  return events.sort((a, b) => a.minute - b.minute);
}

// Líder de assistências da partida, derivado dos eventos de gol. Retorna
// { leaders: [{ name, teamId }], assists } com todos os empatados no topo,
// ou null quando não houve nenhuma assistência (0 a 0, gols sem assistência).
// Exportado para o App derivar o mesmo dado de saves antigos, que só têm
// os eventos guardados.
export function assistLeader(events) {
  const tally = new Map();
  for (const e of events ?? []) {
    if (!e.assist) continue;
    const key = `${e.teamId}:${e.assist}`;
    const row = tally.get(key) ?? { name: e.assist, teamId: e.teamId, assists: 0 };
    row.assists++;
    tally.set(key, row);
  }
  if (!tally.size) return null;
  const rows = [...tally.values()].sort((a, b) => b.assists - a.assists);
  const top = rows[0].assists;
  return {
    leaders: rows.filter((r) => r.assists === top).map(({ name, teamId }) => ({ name, teamId })),
    assists: top,
  };
}

// Escolhe o jogador da partida pela atuação no jogo, não por sorteio do
// elenco. Gols e assistências — principalmente os decisivos — pesam muito;
// goleiro com defesas e jogo sem sofrer gol é candidato forte; defensor de
// time vazado é penalizado e só aparece em atuação defensiva excepcional.
// O resultado também importa: quem vence parte na frente, e um jogador do
// time perdedor só leva quando a atuação individual é claramente superior
// (por exemplo, dois/três gols numa derrota apertada ou um goleiro que
// evitou uma goleada). A nota sai dessa mesma pontuação, então defensor
// vazado sem participação em gol não recebe nota de craque.
function chooseBestPlayer(home, away, homeGoals, awayGoals, events, cards, hs, as) {
  const sides = [
    { club: home, goals: homeGoals, conceded: awayGoals, stats: hs, oppStats: as },
    { club: away, goals: awayGoals, conceded: homeGoals, stats: as, oppStats: hs },
  ];
  const contributions = new Map();
  const keyOf = (teamId, name) => `${teamId}:${name}`;
  const rowOf = (teamId, name) => {
    const key = keyOf(teamId, name);
    if (!contributions.has(key)) {
      contributions.set(key, { goals: 0, assists: 0, decisiveGoals: 0, decisiveAssists: 0, lateImpact: 0, comeback: 0 });
    }
    return contributions.get(key);
  };

  // Reconstrói o placar lance a lance para saber quais gols realmente
  // decidiram: o gol da vitória, o empate final e impactos tardios valem
  // mais que um gol qualquer num placar já resolvido.
  const running = { [home.id]: 0, [away.id]: 0 };
  const finalGoals = { [home.id]: homeGoals, [away.id]: awayGoals };
  for (const event of events) {
    const otherId = event.teamId === home.id ? away.id : home.id;
    const beforeFor = running[event.teamId];
    const beforeAgainst = running[otherId];
    running[event.teamId]++;

    const scorer = rowOf(event.teamId, event.scorer);
    scorer.goals++;
    const assist = event.assist ? rowOf(event.teamId, event.assist) : null;
    if (assist) assist.assists++;

    const isWinningGoal = finalGoals[event.teamId] > finalGoals[otherId]
      && running[event.teamId] === finalGoals[otherId] + 1;
    const isFinalEqualizer = homeGoals === awayGoals
      && running[event.teamId] === running[otherId]
      && running[event.teamId] === finalGoals[event.teamId];
    const isEqualizer = beforeFor < beforeAgainst && running[event.teamId] === running[otherId];
    const isGoAhead = beforeFor === beforeAgainst && running[event.teamId] > running[otherId];
    const decisive = isWinningGoal || isFinalEqualizer;
    if (decisive) {
      scorer.decisiveGoals++;
      if (assist) assist.decisiveAssists++;
    }
    if (event.minute >= 80 && (isEqualizer || isGoAhead)) {
      scorer.lateImpact++;
      if (assist) assist.lateImpact += 0.5;
    }
    if (beforeAgainst - beforeFor >= 2 && finalGoals[event.teamId] >= finalGoals[otherId]) {
      scorer.comeback++;
      if (assist) assist.comeback += 0.5;
    }
  }

  const cardPenalty = new Map();
  for (const card of cards) {
    const key = keyOf(card.teamId, card.player);
    cardPenalty.set(key, (cardPenalty.get(key) ?? 0) + (card.type === "vermelho" ? 1.15 : 0.24));
  }

  let best = null;
  for (const side of sides) {
    const won = side.goals > side.conceded;
    const drew = side.goals === side.conceded;
    const margin = side.goals - side.conceded;
    const defensiveActions = side.stats.tackles + side.stats.interceptions + side.stats.clearances;

    for (const player of side.club.players) {
      const c = contributions.get(keyOf(side.club.id, player.name))
        ?? { goals: 0, assists: 0, decisiveGoals: 0, decisiveAssists: 0, lateImpact: 0, comeback: 0 };
      const involved = c.goals + c.assists > 0;

      // Forma do dia e qualidade têm peso pequeno: servem para desempatar
      // atuações parecidas, nunca para apagar o que aconteceu em campo.
      const form = ((rand(-1, 1) + rand(-1, 1)) / 2) * 0.38;
      const quality = player.pos === "DEF" ? (player.weight - 2.5) * 0.04
        : player.pos === "MEI" ? (player.weight - 6) * 0.025
        : player.pos === "ATA" ? (player.weight - 8.5) * 0.025
        : 0;
      let score = 6.48 + form + Math.max(-0.12, Math.min(0.14, quality));

      // Resultado: vantagem natural para o vencedor.
      score += won ? 0.34 : drew ? 0.06 : -0.3;
      if (margin >= 2) score += 0.06;
      if (margin <= -2) score -= 0.06;

      // Participação direta nos gols é o que mais decide o prêmio.
      score += c.goals * 0.95 + Math.max(0, c.goals - 1) * 0.2 + Math.max(0, c.goals - 2) * 0.3;
      score += c.assists * 0.6 + Math.max(0, c.assists - 1) * 0.15;
      score += c.decisiveGoals * 0.44 + c.decisiveAssists * 0.22;
      score += c.lateImpact * 0.18 + c.comeback * 0.12;

      if (player.pos === "GOL") {
        const saves = side.stats.saves;
        score += Math.min(saves, 5) * 0.14 + Math.max(0, saves - 5) * 0.24;
        if (side.conceded === 0) {
          // Não sofrer gol vale mais quando o adversário realmente ameaçou.
          score += 0.3 + Math.min(0.28, saves * 0.06 + side.oppStats.xg * 0.07);
        } else {
          score -= side.conceded * 0.2;
          // Goleiro que mantém o time vivo numa derrota apertada, mesmo
          // vazado, pode ser o melhor em campo — mas precisa agarrar muito.
          if (!won && margin === -1 && saves >= 5) score += (saves - 4) * 0.38;
          if (side.conceded === 1 && saves >= 6) score += 0.45;
        }
      } else if (player.pos === "DEF") {
        // Trabalho defensivo do time, com uma parcela individual. Sem
        // sofrer gol isso pode render o prêmio; vazado, o bônus é contido
        // e a penalidade por gol sofrido pesa.
        const work = Math.max(-0.1, Math.min(0.42, (defensiveActions - 45) / 55)) * rand(0.45, 1.3);
        if (side.conceded === 0) {
          score += 0.6 + work;
          if (side.oppStats.onTarget >= 5) score += 0.12;
        } else {
          score -= side.conceded * 0.3;
          score += Math.min(work, 0.16);
          // Exceção bem justificada: pressão enorme do adversário, só um
          // gol sofrido e volume defensivo altíssimo. Mesmo assim, sem
          // participação em gol, a nota fica abaixo da faixa de craque.
          const heroic = side.conceded === 1 && side.oppStats.onTarget >= 7 && defensiveActions >= 62;
          if (heroic) score += 0.42;
          if (!involved) score = Math.min(score, heroic ? 7.85 : 7.45);
        }
      } else if (player.pos === "MEI") {
        score += side.conceded === 0 ? 0.28 : -side.conceded * 0.08;
        score += Math.max(-0.16, Math.min(0.24, (side.stats.possession - 50) / 95));
        score += Math.max(-0.08, Math.min(0.16, (side.stats.passAcc - 82) / 75));
        if (!involved && side.goals === 0) score -= 0.08;
      } else {
        score += side.conceded === 0 ? 0.05 : -side.conceded * 0.02;
        score += Math.max(-0.1, Math.min(0.16, (side.stats.onTarget - 4) / 28));
        if (!involved) score -= side.goals === 0 ? 0.18 : 0.08;
      }

      score -= cardPenalty.get(keyOf(side.club.id, player.name)) ?? 0;
      // Teto suave na nota: atuações enormes continuam excepcionais sem
      // transformar todo jogo de dois gols em nota 10.
      const softScore = score > 8.8 ? 8.8 + (score - 8.8) * 0.45 : score;
      const rating = Number(Math.max(5.7, Math.min(10, softScore)).toFixed(1));
      if (!best || rating > best.rating || (rating === best.rating && score > best.score)) {
        best = { name: player.name, teamId: side.club.id, rating, score };
      }
    }
  }

  return { name: best.name, teamId: best.teamId, rating: best.rating };
}

// Simula um jogo. Zebras frequentes: a diferença de força pesa pouco no xG,
// cada time tem "forma do dia" e o xG tem piso e teto — favorito segue
// favorito, mas o menor vence com regularidade.
export function simulateMatch(homeId, awayId, userCtx) {
  const home = teamById[homeId], away = teamById[awayId];
  const tacticOf = (id) => (userCtx && id === userCtx.clubId ? userCtx.tactic : TACTICS[ri(0, 3)]);
  const ht = tacticOf(homeId), at = tacticOf(awayId);
  const bonusOf = (id) => (userCtx && id === userCtx.clubId ? userCtx.bonus + (userCtx.morale - 60) / 12 + (userCtx.fitness - 70) / 15 : 0);
  const hStr = home.strength + bonusOf(homeId) + rand(-7, 7);
  const aStr = away.strength + bonusOf(awayId) + rand(-7, 7);
  const homeXg = Math.max(0.35, Math.min(3.4, 1.38 + (hStr - aStr) * 0.036 + ht.attack - at.defense));
  const awayXg = Math.max(0.3, Math.min(3.2, 1.12 + (aStr - hStr) * 0.036 + at.attack - ht.defense));
  const homeGoals = poisson(homeXg), awayGoals = poisson(awayXg);

  const statsFor = (xg, goals) => {
    const shots = Math.max(goals + ri(2, 6), Math.round(xg * rand(4.2, 6.4)));
    const onTarget = Math.max(goals, Math.min(shots, Math.round(shots * rand(0.3, 0.48))));
    const passes = ri(300, 620);
    return {
      shots, onTarget, xg: Number(xg.toFixed(2)),
      bigChances: Math.max(goals, Math.round(xg * rand(0.8, 1.5))),
      corners: ri(1, 11), offsides: ri(0, 5), passes,
      passAcc: ri(72, 91), finalThird: Math.round(passes * rand(0.18, 0.34)),
      duels: ri(38, 68), saves: 0,
      tackles: ri(10, 26), interceptions: ri(6, 18), clearances: ri(12, 34),
      fouls: ri(8, 20), yellows: ri(0, 5), reds: Math.random() < 0.08 ? 1 : 0,
      touchesBox: Math.round(shots * rand(1.4, 2.6)),
    };
  };
  const hs = statsFor(homeXg, homeGoals);
  const as = statsFor(awayXg, awayGoals);
  // Defesas coerentes com o jogo: tudo que foi no alvo e não entrou, o
  // goleiro agarrou. É daqui que sai o "goleiro que mais agarrou".
  hs.saves = Math.max(0, as.onTarget - awayGoals);
  as.saves = Math.max(0, hs.onTarget - homeGoals);
  const possessionHome = clamp(50 + (hStr - aStr) * 0.7 + rand(-9, 9), 28, 72);
  hs.possession = possessionHome; as.possession = 100 - possessionHome;

  const events = [...matchEvents(home, homeGoals), ...matchEvents(away, awayGoals)]
    .sort((a, b) => a.minute - b.minute);
  const cards = [];
  for (const [club, st] of [[home, hs], [away, as]]) {
    for (let i = 0; i < st.yellows; i++) cards.push({ minute: ri(5, 90), player: pickWeighted(club.players).name, teamId: club.id, type: "amarelo" });
    if (st.reds) cards.push({ minute: ri(30, 90), player: pickWeighted(club.players).name, teamId: club.id, type: "vermelho" });
  }
  cards.sort((a, b) => a.minute - b.minute);
  const subs = [home, away].flatMap((club) =>
    [ri(55, 70), ri(70, 85)].map((minute) => ({ minute, player: pickWeighted(club.players).name, teamId: club.id })));
  const bestPlayer = chooseBestPlayer(home, away, homeGoals, awayGoals, events, cards, hs, as);

  // Goleiro que mais agarrou na partida (nome real do elenco, posição GOL).
  const keeperOf = (club) => club.players.find((p) => p.pos === "GOL")?.name ?? `Goleiro do ${club.name}`;
  const keepers = [
    { name: keeperOf(home), teamId: home.id, saves: hs.saves },
    { name: keeperOf(away), teamId: away.id, saves: as.saves },
  ].sort((a, b) => b.saves - a.saves);
  const goalkeeper = { ...keepers[0], otherSaves: keepers[1].saves, tied: keepers[0].saves === keepers[1].saves };

  return {
    home: homeId, away: awayId, homeGoals, awayGoals, events, cards, subs,
    stats: { home: hs, away: as },
    bestPlayer,
    goalkeeper,
    assistLeader: assistLeader(events),
  };
}

export function applyResult(table, match) {
  const next = table.map((row) => ({ ...row }));
  const h = next.find((r) => r.id === match.home);
  const a = next.find((r) => r.id === match.away);
  h.gf += match.homeGoals; h.ga += match.awayGoals;
  a.gf += match.awayGoals; a.ga += match.homeGoals;
  if (match.homeGoals > match.awayGoals) { h.points += 3; h.wins++; a.losses++; }
  else if (match.homeGoals < match.awayGoals) { a.points += 3; a.wins++; h.losses++; }
  else { h.points++; a.points++; h.draws++; a.draws++; }
  return next;
}

export function playerStats(results) {
  const map = new Map();
  const bump = (name, teamId, key) => {
    const id = `${teamId}:${name}`;
    if (!map.has(id)) map.set(id, { name, teamId, goals: 0, assists: 0 });
    map.get(id)[key]++;
  };
  for (const round of results) for (const m of round) for (const e of m.events) {
    bump(e.scorer, e.teamId, "goals");
    if (e.assist) bump(e.assist, e.teamId, "assists");
  }
  const all = [...map.values()];
  return {
    scorers: all.filter((p) => p.goals > 0).sort((a, b) => b.goals - a.goals || b.assists - a.assists).slice(0, 15),
    assists: all.filter((p) => p.assists > 0).sort((a, b) => b.assists - a.assists || b.goals - a.goals).slice(0, 15),
  };
}

export const money = (v) => `R$ ${v.toFixed(1).replace(".", ",")} mi`;
export const initialPatrimonio = (club) => Math.round((club.strength - 58) * 4.5);
