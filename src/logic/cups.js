// Patch gigante copas + Série C (aprovado por William em 31/12/2026):
// Copa do Brasil, Libertadores e Sul-Americana intercaladas com o
// Brasileirão na mesma temporada.
//
// Desenho fechado com ele:
// - Copa do Brasil com 64 clubes: os 60 de A+B+C + 4 convidados regionais
//   populares brasileiros sorteados do pool (tipo clube do Gauchão).
//   Nada de estrangeiro nela. Sorteio no início da temporada, chaveamento
//   desenhado fase a fase; os confrontos sem clube da Série A abrem a
//   copa e os da A entram na sequência do calendário (com 64 clubes e
//   20 da A, entrar uma fase inteira depois quebraria a chave: sobrariam
//   52 clubes para 32 vagas — por isso a entrada da A é escalonada no
//   calendário, não na fase). 1ª fase em jogo único, da 2ª fase em
//   diante ida e volta, empate no agregado vai para os pênaltis (sem gol
//   fora). Premiação em patrimônio por fase e o campeão garante vaga na
//   Libertadores do ano seguinte, empurrando a fila.
// - Libertadores e Sul-Americana só do segundo ano da carreira, para quem
//   se classificou na temporada anterior: G6 vai para a Libertadores,
//   7º–12º para a Sul-Americana (campeão da Copa do Brasil empurra a
//   fila). Estrangeiros entram por sorteio ponderado por força de uma
//   lista fixa de clubes grandes de cada país sul-americano, variando a
//   cada temporada — sem simular ligas estrangeiras. Formato enxuto:
//   24 clubes, 6 grupos de 4 em turno único, 1ºs, 2ºs e os 4 melhores
//   3ºs vão às oitavas; mata-mata ida e volta até a final única.
//   Premiação maior que a da Copa do Brasil, Libertadores pagando mais
//   que a Sul-Americana.
// - As fases caem entre rodadas do Brasileirão (afterRound = depois de
//   qual rodada da liga a fase é jogada). Jogo de copa cansa e lesiona
//   igual jogo de liga; suspensão por cartão vale dentro de cada
//   competição, sem vazar para as outras (quem orquestra isso é o App).
//
// Este módulo é a parte pura: sorteio, chaveamento, calendário, avanço de
// fase, pênaltis, premiação e classificação continental. A simulação das
// partidas em si usa o mesmo motor da liga (simulateMatch).

import { teamById, guestTeams, foreignTeams } from "../data/teams.js";
import { playerOverall } from "./lineup.js";

export const CUP_IDS = ["copaBrasil", "libertadores", "sulAmericana"];

export const CUP_NAMES = {
  copaBrasil: "Copa do Brasil",
  libertadores: "Libertadores",
  sulAmericana: "Sul-Americana",
};

// Calendário das copas entre as rodadas da liga. Nenhuma fase de copa
// cai no mesmo intervalo de outra (o jogador nunca tem dois jogos de
// copa pendentes ao mesmo tempo) e tudo termina antes da rodada 38,
// para o campeão entrar no histórico da temporada.
const COPA_SCHEDULE = [
  { phaseId: "fase1", label: "1ª fase", slotLabel: "1ª fase · abertura (sem Série A)", afterRound: 2, leg: 0, ties: 12 },
  { phaseId: "fase1", label: "1ª fase", slotLabel: "1ª fase · entrada da Série A", afterRound: 4, leg: 0, ties: 20 },
  { phaseId: "fase2", label: "2ª fase", slotLabel: "2ª fase · ida", afterRound: 7, leg: 1, ties: 16 },
  { phaseId: "fase2", label: "2ª fase", slotLabel: "2ª fase · volta", afterRound: 9, leg: 2, ties: 16 },
  { phaseId: "oitavas", label: "Oitavas de final", slotLabel: "Oitavas · ida", afterRound: 12, leg: 1, ties: 8 },
  { phaseId: "oitavas", label: "Oitavas de final", slotLabel: "Oitavas · volta", afterRound: 14, leg: 2, ties: 8 },
  { phaseId: "quartas", label: "Quartas de final", slotLabel: "Quartas · ida", afterRound: 18, leg: 1, ties: 4 },
  { phaseId: "quartas", label: "Quartas de final", slotLabel: "Quartas · volta", afterRound: 20, leg: 2, ties: 4 },
  { phaseId: "semi", label: "Semifinal", slotLabel: "Semifinal · ida", afterRound: 24, leg: 1, ties: 2 },
  { phaseId: "semi", label: "Semifinal", slotLabel: "Semifinal · volta", afterRound: 26, leg: 2, ties: 2 },
  { phaseId: "final", label: "Final", slotLabel: "Final · ida", afterRound: 31, leg: 1, ties: 1 },
  { phaseId: "final", label: "Final", slotLabel: "Final · volta", afterRound: 33, leg: 2, ties: 1 },
];

const CONTINENTAL_SCHEDULE = [
  { phaseId: "grupos", label: "Fase de grupos", slotLabel: "Grupos · rodada 1", afterRound: 5, leg: 0, groupRound: 1 },
  { phaseId: "grupos", label: "Fase de grupos", slotLabel: "Grupos · rodada 2", afterRound: 10, leg: 0, groupRound: 2 },
  { phaseId: "grupos", label: "Fase de grupos", slotLabel: "Grupos · rodada 3", afterRound: 15, leg: 0, groupRound: 3 },
  { phaseId: "oitavas", label: "Oitavas de final", slotLabel: "Oitavas · ida", afterRound: 19, leg: 1, ties: 8 },
  { phaseId: "oitavas", label: "Oitavas de final", slotLabel: "Oitavas · volta", afterRound: 21, leg: 2, ties: 8 },
  { phaseId: "quartas", label: "Quartas de final", slotLabel: "Quartas · ida", afterRound: 25, leg: 1, ties: 4 },
  { phaseId: "quartas", label: "Quartas de final", slotLabel: "Quartas · volta", afterRound: 27, leg: 2, ties: 4 },
  { phaseId: "semi", label: "Semifinal", slotLabel: "Semifinal · ida", afterRound: 30, leg: 1, ties: 2 },
  { phaseId: "semi", label: "Semifinal", slotLabel: "Semifinal · volta", afterRound: 32, leg: 2, ties: 2 },
  { phaseId: "final", label: "Final", slotLabel: "Final única", afterRound: 35, leg: 0, ties: 1 },
];

// Premiação em patrimônio (R$ mi) por avançar de fase, só para o clube do
// jogador. Continental paga mais que a Copa do Brasil e a Libertadores
// paga mais que a Sul-Americana, como aprovado.
const PRIZES = {
  copaBrasil: { fase1: 1.5, fase2: 2, oitavas: 3, quartas: 5, semi: 8, final: 15 },
  libertadores: { grupos: 4, oitavas: 6, quartas: 10, semi: 16, final: 40 },
  sulAmericana: { grupos: 2.5, oitavas: 3.5, quartas: 6, semi: 10, final: 24 },
};

// Cotas de estrangeiros por país em cada copa continental (18 vagas:
// 24 clubes − 6 brasileiros). Dentro do país, o sorteio é ponderado pela
// força — clube grande entra quase sempre, mas a lista varia por ano.
const FOREIGN_QUOTAS = {
  libertadores: { Argentina: 5, Uruguai: 3, Paraguai: 2, Chile: 2, Colômbia: 2, Equador: 2, Peru: 1, Bolívia: 1 },
  sulAmericana: { Argentina: 2, Uruguai: 1, Paraguai: 2, Chile: 2, Colômbia: 3, Equador: 2, Peru: 2, Bolívia: 2, Venezuela: 2 },
};

const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

// Sorteio ponderado sem reposição: peso cresce com a força, então o
// favorito aparece quase sempre e o azarão do pool tem sua chance.
function weightedDraw(pool, count, exclude = new Set()) {
  const candidates = pool.filter((c) => !exclude.has(c.id));
  const picked = [];
  while (picked.length < count && candidates.length) {
    const weights = candidates.map((c) => Math.exp((c.strength - 70) / 7));
    const total = weights.reduce((s, w) => s + w, 0);
    let roll = Math.random() * total;
    let idx = 0;
    while (idx < candidates.length - 1 && roll > weights[idx]) { roll -= weights[idx]; idx++; }
    picked.push(candidates.splice(idx, 1)[0]);
  }
  return picked;
}

const tieId = (cupId, phaseId, index) => `${cupId}-${phaseId}-${index}`;

// Confronto de mata-mata. leg1/leg2 guardam a partida enxuta (ou completa,
// se for do jogador); winner só fecha quando a fase decide.
function makeTie(cupId, phaseId, index, home, away) {
  return { id: tieId(cupId, phaseId, index), home, away, leg1: null, leg2: null, pens: null, winner: null };
}

// ===== Copa do Brasil =====

// Sorteio dirigido da 1ª fase: clubes da A encaram clubes da C/convidados
// (20 confrontos), a B pega os 4 restantes de C/convidados e se enfrenta
// nos outros 8. A ordem dos 32 confrontos já é a chave: vencedores de
// confrontos vizinhos se encontram na 2ª fase, e assim por diante.
function drawCopaBrasil(composition) {
  const guests = weightedDraw(guestTeams, 4).map((c) => c.id);
  const potA = shuffle(composition.A);
  const potB = shuffle(composition.B);
  const potC = shuffle([...composition.C, ...guests]);
  const tiesA = potA.map((a, i) => [a, potC[i]]);
  const restC = potC.slice(20);
  const tiesB = [
    ...restC.map((c, i) => [potB[i], c]),
    ...Array.from({ length: 8 }, (_, i) => [potB[4 + i * 2], potB[5 + i * 2]]),
  ];
  // Mando sorteado em jogo único.
  const orient = ([x, y]) => (Math.random() < 0.5 ? [x, y] : [y, x]);
  const opening = shuffle(tiesB).map(orient); // 12 sem Série A
  const withA = shuffle(tiesA).map(orient); // 20 com Série A
  // Intercala na chave para o caminho do mata-mata ficar desenhado:
  // abertura e entrada da A se alternam nos pares da 2ª fase.
  const bracket = [];
  let oi = 0, ai = 0;
  while (oi < opening.length || ai < withA.length) {
    if (ai < withA.length) bracket.push({ pair: withA[ai++], slot: 1 });
    if (oi < opening.length) bracket.push({ pair: opening[oi++], slot: 0 });
    if (ai < withA.length) bracket.push({ pair: withA[ai++], slot: 1 });
  }
  return { guests, bracket };
}

function buildCopaBrasil(composition) {
  const { guests, bracket } = drawCopaBrasil(composition);
  const stages = COPA_SCHEDULE.map((def, i) => ({
    ...def,
    id: `copaBrasil-${i}`,
    ties: [],
    done: false,
  }));
  bracket.forEach(({ pair, slot }, index) => {
    stages[slot].ties.push({ ...makeTie("copaBrasil", "fase1", index, pair[0], pair[1]), bracketIndex: index });
  });
  return {
    id: "copaBrasil",
    name: CUP_NAMES.copaBrasil,
    participants: [...composition.A, ...composition.B, ...composition.C, ...guests],
    guests,
    stages,
    champion: null,
  };
}

// ===== Continentais =====

function drawForeigners(cupId, exclude) {
  const quotas = FOREIGN_QUOTAS[cupId];
  const picked = [];
  for (const [country, count] of Object.entries(quotas)) {
    const pool = foreignTeams.filter((c) => c.country === country);
    picked.push(...weightedDraw(pool, count, exclude));
  }
  return picked.map((c) => c.id);
}

// Grupos de 4 com potes por força (serpente), tentando não repetir país
// no mesmo grupo. Brasileiros classificados entram como cabeças naturais
// pela força, sem pote artificial.
function drawGroups(participants) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const sorted = [...participants].sort((a, b) => teamById[b].strength - teamById[a].strength);
    const pots = [0, 1, 2, 3].map((p) => shuffle(sorted.slice(p * 6, p * 6 + 6)));
    const groups = Array.from({ length: 6 }, () => []);
    pots.forEach((pot, p) => {
      pot.forEach((id, i) => groups[p % 2 === 0 ? i : 5 - i].push(id));
    });
    const clash = groups.some((g) => {
      const countries = g.map((id) => teamById[id].country ?? "Brasil");
      return new Set(countries).size < countries.length;
    });
    if (!clash || attempt === 59) return groups;
  }
  return [];
}

// Turno único de grupo de 4: 3 rodadas, 2 jogos por rodada.
const GROUP_FIXTURES = [
  [[0, 3], [1, 2]],
  [[0, 2], [3, 1]],
  [[0, 1], [2, 3]],
];

function buildContinental(cupId, brazilians, excludeForeign) {
  const foreigners = drawForeigners(cupId, excludeForeign);
  const participants = [...brazilians, ...foreigners];
  const groups = drawGroups(participants);
  const stages = CONTINENTAL_SCHEDULE.map((def, i) => ({
    ...def,
    id: `${cupId}-${i}`,
    ties: [],
    done: false,
  }));
  groups.forEach((group, gi) => {
    GROUP_FIXTURES.forEach((roundFixtures, ri) => {
      roundFixtures.forEach(([h, a], mi) => {
        stages[ri].ties.push({
          ...makeTie(cupId, `grupo${gi}`, ri * 2 + mi, group[h], group[a]),
          group: gi,
        });
      });
    });
  });
  return {
    id: cupId,
    name: CUP_NAMES[cupId],
    participants,
    brazilians,
    foreigners,
    groups,
    stages,
    champion: null,
  };
}

// Cria o estado das três copas da temporada. Continental só existe com
// classificados da temporada anterior (segundo ano da carreira em
// diante); na primeira temporada, só a Copa do Brasil.
export function createCups({ composition, qualifiers = null }) {
  const cups = { copaBrasil: buildCopaBrasil(composition) };
  if (qualifiers?.libertadores?.length === 6 && qualifiers?.sulAmericana?.length === 6) {
    const lib = buildContinental("libertadores", qualifiers.libertadores, new Set());
    cups.libertadores = lib;
    cups.sulAmericana = buildContinental(
      "sulAmericana", qualifiers.sulAmericana, new Set(lib.foreigners));
  }
  return cups;
}

// Classificação continental a partir da tabela final da Série A e do
// campeão da Copa do Brasil: G6 Libertadores, 7º–12º Sul-Americana, com
// o campeão da copa garantindo vaga e empurrando a fila.
export function continentalQualifiers(tableAIdsInOrder, copaChampionId = null) {
  const queue = [];
  if (copaChampionId) queue.push(copaChampionId);
  for (const id of tableAIdsInOrder) if (!queue.includes(id)) queue.push(id);
  return {
    libertadores: queue.slice(0, 6),
    sulAmericana: queue.slice(6, 12),
  };
}

// ===== Calendário e avanço =====

export function stageComplete(stage) {
  return stage.done;
}

// Próxima fase de copa que o jogador precisa jogar antes da próxima
// rodada da liga (null se nenhuma). Fase vencida na agenda sem o jogador
// é simulada automaticamente pelo App ao avançar a liga.
export function pendingPlayerCupStage(cups, leagueRound, clubId) {
  if (!cups) return null;
  let best = null;
  for (const cupId of CUP_IDS) {
    const cup = cups[cupId];
    if (!cup) continue;
    for (const stage of cup.stages) {
      if (stage.done || stage.afterRound > leagueRound) continue;
      const tie = stage.ties.find((t) => t.home === clubId || t.away === clubId);
      if (!tie) continue;
      if (!best || stage.afterRound < best.stage.afterRound) best = { cup, stage, tie };
    }
  }
  return best;
}

// Fases já vencidas na agenda que não envolvem o jogador (ou todas, com
// force, no fechamento da temporada): o App simula em sequência.
export function dueAutoStages(cups, leagueRound, clubId, force = false) {
  if (!cups) return [];
  const due = [];
  for (const cupId of CUP_IDS) {
    const cup = cups[cupId];
    if (!cup) continue;
    for (const stage of cup.stages) {
      if (stage.done) continue;
      if (!force && stage.afterRound > leagueRound) continue;
      if (!force && stage.ties.some((t) => t.home === clubId || t.away === clubId)) continue;
      // Fase sem confrontos ainda (aguardando a anterior) não simula.
      if (!stage.ties.length) continue;
      due.push({ cup, stage });
    }
  }
  return due.sort((a, b) => a.stage.afterRound - b.stage.afterRound);
}

// Pênaltis: disputa cobrança a cobrança, do jeito que William pediu
// para ver na tela (31/12/2026 — antes o vencedor era sorteado em
// silêncio e "não aconteceu nada"). Série de 5 cobranças alternadas,
// encerrando antes se a conta fechar (regra real), e morte súbita em
// pares se empatar nas 5. Cada cobrança registra batedor, goleiro
// adversário, desfecho (gol/defesa/fora) e placar parcial — é essa
// lista que a tela apresenta com as bolinhas verde/vermelha, e o
// vencedor dela é quem avança no chaveamento (uma fonte só).
// Conversão realista: base de 73% com o overall do batedor contra o do
// goleiro pesando um pouco (0,4 ponto percentual por ponto de overall,
// teto/piso para nunca virar certeza nem loteria).
function penaltyTakers(club) {
  const rank = (p) => (p.pos === "GOL" ? 2 : p.bench ? 1 : 0);
  return [...club.players].sort((a, b) =>
    rank(a) - rank(b) || b.weight - a.weight);
}

function penaltyKeeper(club) {
  return club.players.find((p) => p.pos === "GOL" && !p.bench)
    ?? club.players.find((p) => p.pos === "GOL")
    ?? club.players[0];
}

export function shootout(homeId, awayId) {
  const clubs = { home: teamById[homeId], away: teamById[awayId] };
  const takers = { home: penaltyTakers(clubs.home), away: penaltyTakers(clubs.away) };
  const keepers = { home: penaltyKeeper(clubs.home), away: penaltyKeeper(clubs.away) };
  const taken = { home: 0, away: 0 };
  const score = { home: 0, away: 0 };
  const kicks = [];

  const takeKick = (side) => {
    const other = side === "home" ? "away" : "home";
    const taker = takers[side][taken[side] % takers[side].length];
    const keeper = keepers[other];
    const edge = (playerOverall(clubs[side], taker)
      - playerOverall(clubs[other], keeper)) * 0.004;
    const chance = Math.max(0.58, Math.min(0.88, 0.73 + edge));
    const scored = Math.random() < chance;
    taken[side]++;
    if (scored) score[side]++;
    kicks.push({
      side,
      player: taker.name,
      keeper: keeper.name,
      scored,
      // Erro vira defesa do goleiro na maioria das vezes; o resto é
      // cobrança pra fora/na trave.
      detail: scored ? "gol" : Math.random() < 0.65 ? "defesa" : "fora",
      homeScore: score.home,
      awayScore: score.away,
    });
  };

  // Série de 5: para assim que o time atrás não alcança mais.
  let decided = false;
  for (let round = 0; round < 5 && !decided; round++) {
    for (const side of ["home", "away"]) {
      takeKick(side);
      const other = side === "home" ? "away" : "home";
      if (score[side] > score[other] + (5 - taken[other])) { decided = true; break; }
      if (score[other] > score[side] + (5 - taken[side])) { decided = true; break; }
    }
  }
  // Morte súbita: pares de cobranças até um converter e o outro não.
  while (score.home === score.away) {
    takeKick("home");
    takeKick("away");
  }
  return {
    home: score.home,
    away: score.away,
    winner: score.home > score.away ? homeId : awayId,
    kicks,
  };
}

// Tabela de um grupo continental a partir dos jogos já disputados.
export function groupTable(cup, groupIndex) {
  const rows = new Map(cup.groups[groupIndex].map((id) => [id, {
    id, points: 0, wins: 0, draws: 0, losses: 0, gf: 0, ga: 0,
  }]));
  for (const stage of cup.stages) {
    if (stage.phaseId !== "grupos") continue;
    for (const tie of stage.ties) {
      if (tie.group !== groupIndex || !tie.leg1) continue;
      const m = tie.leg1;
      const home = rows.get(tie.home), away = rows.get(tie.away);
      home.gf += m.homeGoals; home.ga += m.awayGoals;
      away.gf += m.awayGoals; away.ga += m.homeGoals;
      if (m.homeGoals > m.awayGoals) { home.points += 3; home.wins++; away.losses++; }
      else if (m.homeGoals < m.awayGoals) { away.points += 3; away.wins++; home.losses++; }
      else { home.points++; away.points++; home.draws++; away.draws++; }
    }
  }
  return [...rows.values()].sort((a, b) =>
    b.points - a.points || b.wins - a.wins ||
    (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf ||
    teamById[b.id].strength - teamById[a.id].strength);
}

// Classificados dos grupos: 1ºs, 2ºs e os 4 melhores 3ºs, já ordenados
// para o chaveamento das oitavas.
function groupQualifiers(cup) {
  const tables = cup.groups.map((_, gi) => groupTable(cup, gi));
  const byRank = (rank) => tables.map((t) => t[rank]).sort((a, b) =>
    b.points - a.points || b.wins - a.wins ||
    (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf);
  return { winners: byRank(0), runners: byRank(1), thirds: byRank(2).slice(0, 4) };
}

function nextStageOf(cup, stage) {
  const idx = cup.stages.findIndex((s) => s.id === stage.id);
  return cup.stages[idx + 1] ?? null;
}

// Monta os confrontos da próxima fase quando uma fase fecha. Ida e volta
// são estágios separados com o mesmo confronto (mandos invertidos na
// volta, leg1 carregado para o agregado).
function buildNextStageTies(cup, stage) {
  const next = nextStageOf(cup, stage);
  if (!next || next.ties.length) return;
  if (stage.phaseId === "grupos") {
    if (stage.groupRound < 3) return;
    const { winners, runners, thirds } = groupQualifiers(cup);
    const seeds = [
      [winners[0], thirds[3]], [winners[1], thirds[2]],
      [winners[2], thirds[1]], [winners[3], thirds[0]],
      [winners[4], runners[5]], [winners[5], runners[4]],
      [runners[0], runners[3]], [runners[1], runners[2]],
    ];
    next.ties = seeds.map(([h, a], i) =>
      makeTie(cup.id, next.phaseId, i, h.id, a.id));
    return;
  }
  // Copa do Brasil: as duas metades da 1ª fase alimentam a 2ª juntas.
  if (cup.id === "copaBrasil" && stage.phaseId === "fase1") {
    const opening = cup.stages[0], withA = cup.stages[1];
    if (!opening.done || !withA.done) return;
    const winners = [...opening.ties, ...withA.ties]
      .sort((a, b) => a.bracketIndex - b.bracketIndex)
      .map((t) => t.winner);
    next.ties = Array.from({ length: 16 }, (_, i) =>
      makeTie(cup.id, next.phaseId, i, winners[i * 2], winners[i * 2 + 1]));
    return;
  }
  if (stage.leg === 1) {
    // Volta: mesmos confrontos, mandos invertidos, ida carregada.
    next.ties = stage.ties.map((t, i) => ({
      ...makeTie(cup.id, next.phaseId, i, t.away, t.home),
      leg1: t.leg1,
      firstLegHome: t.home,
    }));
    return;
  }
  // Fase decidida (jogo único ou volta): vencedores vizinhos se cruzam.
  const winners = stage.ties.map((t) => t.winner);
  if (winners.length < 2) return;
  next.ties = Array.from({ length: winners.length / 2 }, (_, i) =>
    makeTie(cup.id, next.phaseId, i, winners[i * 2], winners[i * 2 + 1]));
}

// Fecha uma fase depois que o App simulou as partidas dela (matches por
// tieId). Decide vencedores (agregado/pênaltis), monta a próxima fase,
// coroa campeão e calcula a premiação do jogador. Muta uma cópia rasa do
// estado das copas e devolve { cups, prize, advanced, eliminated,
// champion } — prize em R$ mi de patrimônio para o clube do jogador.
export function completeCupStage(cups, cupId, stageId, matchesByTieId, clubId) {
  const cup = JSON.parse(JSON.stringify(cups[cupId]));
  const stage = cup.stages.find((s) => s.id === stageId);
  let prize = 0;
  let advanced = false;
  let eliminated = false;

  for (const tie of stage.ties) {
    const match = matchesByTieId[tie.id];
    if (!match) continue;
    if (stage.phaseId === "grupos") {
      tie.leg1 = match;
      continue;
    }
    if (stage.leg === 2) {
      tie.leg2 = match;
      // Agregado: leg1 foi na casa de firstLegHome; leg2 na casa do outro.
      const firstHome = tie.firstLegHome;
      const goalsFirst = tie.leg1.homeGoals + tie.leg2.awayGoals;
      const goalsSecond = tie.leg1.awayGoals + tie.leg2.homeGoals;
      if (goalsFirst > goalsSecond) tie.winner = firstHome;
      else if (goalsSecond > goalsFirst) tie.winner = tie.home;
      else {
        const pens = shootout(tie.home, tie.away);
        // Cobranças guardadas só no confronto do jogador (é a disputa
        // que ele assiste); entre clubes da IA fica o placar, que o
        // chaveamento mostra como "pênaltis X x Y".
        tie.pens = {
          home: pens.home, away: pens.away,
          ...(tie.home === clubId || tie.away === clubId ? { kicks: pens.kicks } : {}),
        };
        tie.winner = pens.winner;
      }
    } else if (stage.leg === 1) {
      // Ida não decide nada: só registra o placar para o agregado da
      // volta (antes, empate na ida disparava uma disputa escondida).
      tie.leg1 = match;
    } else {
      tie.leg1 = match;
      if (match.homeGoals > match.awayGoals) tie.winner = tie.home;
      else if (match.awayGoals > match.homeGoals) tie.winner = tie.away;
      else {
        const pens = shootout(tie.home, tie.away);
        // Cobranças guardadas só no confronto do jogador (é a disputa
        // que ele assiste); entre clubes da IA fica o placar, que o
        // chaveamento mostra como "pênaltis X x Y".
        tie.pens = {
          home: pens.home, away: pens.away,
          ...(tie.home === clubId || tie.away === clubId ? { kicks: pens.kicks } : {}),
        };
        tie.winner = pens.winner;
      }
    }
  }
  stage.done = true;

  // Premiação e destino do jogador nesta fase.
  const playerTie = stage.ties.find((t) => t.home === clubId || t.away === clubId);
  if (stage.phaseId === "grupos" && stage.groupRound === 3) {
    const { winners, runners, thirds } = groupQualifiers(cup);
    const qualified = [...winners, ...runners, ...thirds].some((r) => r.id === clubId);
    if (cup.participants.includes(clubId)) {
      if (qualified) { prize = PRIZES[cupId].grupos; advanced = true; }
      else eliminated = true;
    }
  } else if (playerTie && stage.leg !== 1) {
    if (playerTie.winner === clubId) {
      prize = PRIZES[cupId][stage.phaseId] ?? 0;
      advanced = true;
    } else {
      eliminated = true;
    }
  }

  const isFinal = stage.phaseId === "final" && stage.leg !== 1;
  if (isFinal) cup.champion = stage.ties[0]?.winner ?? null;
  else buildNextStageTies(cup, stage);

  return {
    cups: { ...cups, [cupId]: cup },
    prize,
    advanced,
    eliminated,
    champion: cup.champion,
    stageLabel: stage.slotLabel,
    phaseLabel: stage.label,
  };
}

// Fase mais longe que o clube alcançou na copa (para histórico e tela de
// copas). "Campeão" se levantou a taça.
export function cupPhaseReached(cup, clubId) {
  if (!cup || !cup.participants.includes(clubId)) return null;
  if (cup.champion === clubId) return "Campeão";
  let reached = null;
  for (const stage of cup.stages) {
    if (stage.ties.some((t) => t.home === clubId || t.away === clubId)) {
      reached = stage.label;
    }
  }
  return reached;
}

// Resumo das copas para o histórico da temporada.
export function cupsSummary(cups, clubId) {
  if (!cups) return null;
  const summary = {};
  for (const cupId of CUP_IDS) {
    const cup = cups[cupId];
    if (!cup) continue;
    summary[cupId] = {
      champion: cup.champion,
      phase: cupPhaseReached(cup, clubId),
    };
  }
  return summary;
}

// Partidas de uma copa já disputadas, agrupadas por estágio — é daí que
// sai a disciplina (suspensão) dentro da competição.
export function cupMatchesByStage(cup) {
  if (!cup) return [];
  return cup.stages
    .filter((s) => s.done)
    .map((s) => s.ties.map((t) => (s.leg === 2 ? t.leg2 : t.leg1)).filter(Boolean));
}
