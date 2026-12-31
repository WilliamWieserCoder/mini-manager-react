import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { teams as CLUBS_A, serieBTeams as CLUBS_B, serieCTeams as CLUBS_C, teamById } from "./data/teams.js";
import { StandingsTable } from "./components/StandingsTable";
import { ZoneLegend } from "./components/ZoneLegend";
import { Crest } from "./components/Crest";
import { LiveMatch } from "./components/LiveMatch";
import { PenaltyShootout } from "./components/PenaltyShootout";
import {
  TACTICS, DECISIONS, DECISIONS_ENABLED, buildFixtures, emptyTable, simulateMatch,
  applyResult, sortTable, playerStats, money, initialPatrimonio, clamp, assistLeader,
  disciplineForNextRound, disciplineStateForNextRound,
  medicalStateForNextRound, updateHealth, wearOf, wearLabel, averageWear, pressureEfficiency,
} from "./logic/simulate.js";
import { matchNarrative } from "./logic/narrative.js";
import { FORMATIONS, buildLineup, defaultFormationFor, aiFormationFor, formationById, swapOptions, restSwapCandidate, exactPositionOfSlot, REST_WEAR_THRESHOLD, SECTOR_LABELS, playerOverall, lineupOverall, referenceOverall } from "./logic/lineup.js";
import { preMatchInfo } from "./logic/pregame.js";
import {
  CUP_IDS, CUP_NAMES, createCups, pendingPlayerCupStage, dueAutoStages, completeCupStage,
  continentalQualifiers, cupMatchesByStage, cupsSummary, cupPhaseReached, groupTable,
} from "./logic/cups.js";

const SAVE_KEY = "mini-manager-brasileirao-save-v2";
const HISTORY_KEY = "mini-manager-brasileirao-historico-v2";
// Tabela fixa das temporadas salvas antes do sorteio de confrontos: quem já
// está no meio de uma carreira continua com a tabela que começou. Temporada
// nova sorteia a sua em freshSeason e guarda no save.
const LEGACY_FIXTURES = buildFixtures(CLUBS_A.map((c) => c.id), false);

// 0.5 — Série B e rebaixamento; patch gigante (31/12/2026) — Série C e
// copas. O universo jogável tem 60 clubes: a composição inicial é a Série
// A de hoje + a Série B 2026 + a Série C 2026; a cada fim de temporada o
// sobe/desce redesenha as três divisões. A temporada guarda a divisão do
// jogador nos campos de sempre (table/results/fixtures) e as outras duas
// em `others`, enxutas (placar, eventos, cartões e lesões — o bastante
// para tabela, artilharia, disciplina e departamento médico delas). As
// copas vivem em `cups` (null na temporada migrada de save antigo: elas
// começam na temporada seguinte, sem perder histórico nem patrimônio).
const INITIAL_COMPOSITION = {
  A: CLUBS_A.map((c) => c.id),
  B: CLUBS_B.map((c) => c.id),
  C: CLUBS_C.map((c) => c.id),
};
const DIVISIONS = ["A", "B", "C"];
const ACCESS_BONUS = 10; // bônus de patrimônio ao subir para a Série A
const ACCESS_BONUS_B = 4; // bônus ao subir da Série C para a B

const slimMatch = (m) => ({
  home: m.home, away: m.away, homeGoals: m.homeGoals, awayGoals: m.awayGoals,
  events: m.events, cards: m.cards, injuries: m.injuries ?? [],
});

// Estado de uma divisão da temporada (a do jogador ou uma das outras).
function divisionState(season, div) {
  if (!season) return null;
  return div === season.division
    ? { table: season.table, results: season.results, fixtures: season.fixtures }
    : season.others?.[div] ?? null;
}

// Lesões de copa ficam num registro próprio (injuryLog) porque a volta é
// contada em rodadas da liga: lesionado na copa perde as próximas rodadas
// da liga E os jogos de copa até voltar. O estado médico da liga continua
// derivado dos resultados dela; aqui os dois se juntam.
function mergedMedical(season) {
  const base = medicalStateForNextRound(season?.results ?? []);
  const round = season?.round ?? 0;
  const injured = {};
  const returning = {};
  const seen = new Map();
  const add = (clubId, entry, bucket) => {
    const key = `${clubId}:${entry.name}`;
    const prev = seen.get(key);
    if (prev && prev.returnRound >= entry.returnRound) return;
    seen.set(key, entry);
    for (const b of [injured, returning]) {
      if (b[clubId]) b[clubId] = b[clubId].filter((e) => e.name !== entry.name);
    }
    (bucket[clubId] ??= []).push(entry);
  };
  for (const [clubId, list] of Object.entries(base.injured)) {
    for (const e of list) add(clubId, e, injured);
  }
  for (const [clubId, list] of Object.entries(base.returning)) {
    for (const e of list) add(clubId, e, returning);
  }
  for (const inj of season?.injuryLog ?? []) {
    const entry = {
      name: inj.name, severity: inj.severity, roundsOut: inj.roundsOut,
      remaining: Math.max(0, inj.returnRound - (round + 1)),
      returnRound: inj.returnRound,
    };
    if (inj.returnRound > round + 1) add(inj.teamId, entry, injured);
    else if (inj.returnRound === round + 1 && round < 38) add(inj.teamId, entry, returning);
  }
  return { injured, returning };
}

// Lesionados ativos de todos os clubes (liga das três divisões + copas),
// para indisponibilidade e teto de lesionados em qualquer partida.
function activeInjuredByClub(season) {
  const byClub = {};
  const addList = (clubId, list) => {
    const names = new Set(byClub[clubId] ?? []);
    for (const e of list ?? []) names.add(e.name);
    byClub[clubId] = [...names];
  };
  for (const div of DIVISIONS) {
    const state = divisionState(season, div);
    if (!state) continue;
    const medical = medicalStateForNextRound(state.results);
    for (const [clubId, list] of Object.entries(medical.injured)) addList(clubId, list);
  }
  const round = season?.round ?? 0;
  for (const inj of season?.injuryLog ?? []) {
    if (inj.returnRound > round + 1) addList(inj.teamId, [{ name: inj.name }]);
  }
  return byClub;
}

function unavailableMap(results, extraInjured = {}) {
  const discipline = disciplineForNextRound(results);
  const medical = medicalStateForNextRound(results);
  const unavailable = {};
  for (const [clubId, list] of Object.entries(discipline)) {
    unavailable[clubId] = list.map((d) => d.name);
  }
  for (const [clubId, list] of Object.entries(medical.injured)) {
    unavailable[clubId] = [...new Set([...(unavailable[clubId] ?? []), ...list.map((d) => d.name)])];
  }
  for (const [clubId, names] of Object.entries(extraInjured)) {
    unavailable[clubId] = [...new Set([...(unavailable[clubId] ?? []), ...names])];
  }
  const injuredCount = {};
  for (const clubId of new Set([...Object.keys(medical.injured), ...Object.keys(extraInjured)])) {
    injuredCount[clubId] = new Set([
      ...(medical.injured[clubId] ?? []).map((d) => d.name),
      ...(extraInjured[clubId] ?? []),
    ]).size;
  }
  return { unavailable, injuredCount };
}

// Simula uma rodada inteira de uma divisão (10 jogos) com disciplina,
// lesões e desgaste derivados dos resultados dela. Devolve os jogos e o
// desgaste atualizado; quem chama decide o que guardar (a divisão do
// jogador guarda tudo, as outras guardam a versão enxuta).
function simulateDivisionRound(fixturesRound, resultsSoFar, health, userCtx = null, formationSeed = null, extraInjured = {}) {
  const { unavailable, injuredCount } = unavailableMap(resultsSoFar, extraInjured);
  const ctx = { ...(userCtx ?? {}), unavailable, injuredCount, health, formationSeed };
  const matches = fixturesRound.map((m) => simulateMatch(m.home, m.away, ctx));
  const nextHealth = updateHealth(health, matches,
    userCtx ? { clubId: userCtx.clubId, tacticId: userCtx.tactic?.id } : null);
  for (const m of matches) { delete m.starters; delete m.tactics; }
  return { matches, health: nextHealth };
}

// Playoff de acesso da Série B (formato real desde 2026): 3º×6º e 4º×5º,
// ida e volta, mando da volta e vantagem do empate no agregado para o
// melhor colocado. Sem o jogador, os dois confrontos são simulados de uma
// vez; com o jogador, ele joga as duas pernas (rodadas 39 e 40).
function playoffTies(sortedB) {
  return [
    { better: sortedB[2].id, worse: sortedB[5].id, leg1: null, leg2: null, winner: null },
    { better: sortedB[3].id, worse: sortedB[4].id, leg1: null, leg2: null, winner: null },
  ];
}
function tieWinner(tie) {
  const goals = (id) => [tie.leg1, tie.leg2].reduce((sum, leg) => sum
    + (leg.home === id ? leg.homeGoals : leg.awayGoals), 0);
  return goals(tie.worse) > goals(tie.better) ? tie.worse : tie.better;
}
function simulatePlayoff(sortedB, resultsB, health, formationSeed = null, extraInjured = {}) {
  const ties = playoffTies(sortedB);
  let results = resultsB;
  let currentHealth = health;
  for (const leg of [1, 2]) {
    const fixturesRound = ties.map((t) => leg === 1
      ? { home: t.worse, away: t.better }
      : { home: t.better, away: t.worse });
    const sim = simulateDivisionRound(fixturesRound, results, currentHealth, null,
      formationSeed == null ? null : `${formationSeed}:playoff${leg}`, extraInjured);
    currentHealth = sim.health;
    sim.matches.forEach((m, i) => { ties[i][leg === 1 ? "leg1" : "leg2"] = slimMatch(m); });
    results = [...results, sim.matches.map(slimMatch)];
  }
  for (const tie of ties) tie.winner = tieWinner(tie);
  return { ties, health: currentHealth };
}

// Sobe/desce do fim da temporada e a composição das divisões do ano
// seguinte: 4 caem da A; 1º e 2º da B sobem direto + os 2 vencedores do
// playoff; 4 últimos da B caem para a C; 4 primeiros da C sobem para a
// B; o Z4 da C fica na C (sem Série D). Também sai daqui a classificação
// continental do ano seguinte (G6 Libertadores, 7º–12º Sul-Americana,
// campeão da Copa do Brasil empurrando a fila).
export function computeSobeDesce(tableA, tableB, tableC, playoff, copaChampionId = null) {
  const sortedA = sortTable(tableA);
  const sortedB = sortTable(tableB);
  const sortedC = sortTable(tableC);
  const relegatedA = sortedA.slice(16).map((r) => r.id);
  const direct = sortedB.slice(0, 2).map((r) => r.id);
  const viaPlayoff = playoff.ties.map((t) => t.winner);
  const promotedToA = [...direct, ...viaPlayoff];
  const relegatedB = sortedB.slice(16).map((r) => r.id);
  const promotedToB = sortedC.slice(0, 4).map((r) => r.id);
  return {
    relegated: relegatedA, promoted: promotedToA,
    relegatedA, direct, viaPlayoff, promotedToA, relegatedB, promotedToB,
    championA: sortedA[0].id, championB: sortedB[0].id, championC: sortedC[0].id,
    playoff,
    qualifiers: continentalQualifiers(sortedA.map((r) => r.id), copaChampionId),
    nextComposition: {
      A: [...sortedA.slice(0, 16).map((r) => r.id), ...promotedToA],
      B: [...sortedB.map((r) => r.id).filter((id) => !promotedToA.includes(id) && !relegatedB.includes(id)),
        ...relegatedA, ...promotedToB],
      C: [...sortedC.map((r) => r.id).filter((id) => !promotedToB.includes(id)), ...relegatedB],
    },
  };
}

// Simula uma fase inteira de copa (todos os confrontos) com o mesmo motor
// da liga: suspensão só da competição, lesão e desgaste valendo igual.
// O jogo do jogador volta completo; os demais, enxutos.
function simulateCupStage(season, cup, stage, health, userCtx = null) {
  const discipline = disciplineForNextRound(cupMatchesByStage(cup));
  const injuredByClub = activeInjuredByClub(season);
  const unavailable = {};
  for (const clubId of new Set([...Object.keys(discipline), ...Object.keys(injuredByClub)])) {
    unavailable[clubId] = [...new Set([
      ...(discipline[clubId] ?? []).map((d) => d.name),
      ...(injuredByClub[clubId] ?? []),
    ])];
  }
  const injuredCount = Object.fromEntries(
    Object.entries(injuredByClub).map(([clubId, names]) => [clubId, names.length]));
  const matchesByTieId = {};
  const fullMatches = [];
  let playerMatch = null;
  for (const tie of stage.ties) {
    const isPlayerTie = userCtx && (tie.home === userCtx.clubId || tie.away === userCtx.clubId);
    const ctx = {
      ...(isPlayerTie ? userCtx : {}),
      unavailable, injuredCount, health,
      formationSeed: `${season.seasonSeed ?? "legado"}:cup:${stage.id}:${tie.id}`,
    };
    const match = simulateMatch(tie.home, tie.away, ctx);
    fullMatches.push(match);
    if (isPlayerTie) playerMatch = match;
    matchesByTieId[tie.id] = isPlayerTie ? match : slimMatch(match);
  }
  const nextHealth = updateHealth(health, fullMatches,
    userCtx ? { clubId: userCtx.clubId, tacticId: userCtx.tactic?.id } : null);
  for (const m of fullMatches) { delete m.starters; delete m.tactics; }
  const newInjuries = fullMatches.flatMap((m) => (m.injuries ?? []).map((inj) => ({
    teamId: inj.teamId, name: inj.player, severity: inj.severity,
    roundsOut: inj.roundsOut, returnRound: stage.afterRound + 1 + inj.roundsOut,
    competition: cup.id,
  })));
  return { matchesByTieId, health: nextHealth, newInjuries, playerMatch };
}

// Fases de copa vencidas na agenda sem o jogador: simuladas em sequência
// ao avançar a liga, para chaveamento, campeões e desgaste da IA andarem
// junto com o calendário.
function processAutoCups(season, cups, health, injuryLog, leagueRound) {
  let currentCups = cups;
  let currentHealth = health;
  let currentLog = injuryLog;
  let guard = 0;
  while (currentCups && guard++ < 40) {
    const due = dueAutoStages(currentCups, leagueRound, season.clubId);
    if (!due.length) break;
    const { cup, stage } = due[0];
    const sim = simulateCupStage({ ...season, injuryLog: currentLog }, cup, stage, currentHealth, null);
    currentHealth = sim.health;
    currentLog = [...currentLog, ...sim.newInjuries];
    currentCups = completeCupStage(currentCups, cup.id, stage.id, sim.matchesByTieId, season.clubId).cups;
  }
  return { cups: currentCups, health: currentHealth, injuryLog: currentLog };
}

function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}

export function freshSeason(clubId, composition = INITIAL_COMPOSITION, carry = {}) {
  const club = teamById[clubId];
  const division = DIVISIONS.find((d) => composition[d]?.includes(clubId)) ?? "A";
  const others = {};
  for (const div of DIVISIONS) {
    if (div === division) continue;
    others[div] = {
      table: emptyTable(composition[div]), results: [],
      fixtures: buildFixtures(composition[div]),
    };
  }
  return {
    clubId, division, divisionClubs: composition,
    round: 0, table: emptyTable(composition[division]), results: [],
    fixtures: buildFixtures(composition[division]),
    others,
    // Copas da temporada: Copa do Brasil sempre (sorteio na criação);
    // continentais só com classificados do ano anterior (2º ano da
    // carreira em diante). carry.noCups = temporada migrada de save
    // antigo, copas começam na seguinte.
    cups: carry.noCups ? null : createCups({ composition, qualifiers: carry.qualifiers ?? null }),
    careerYear: carry.careerYear ?? 1,
    injuryLog: [],
    lastPlayed: null,
    playoff: null, sobeDesce: null,
    patrimonio: carry.patrimonio ?? initialPatrimonio(club),
    morale: carry.morale ?? 65, bonus: 0,
    tacticId: carry.tacticId ?? "equilibrio", phase: "preview", decisionDone: [], archived: false,
    formationId: carry.formationId ?? defaultFormationFor(clubId), lineupOverrides: {},
    // Semente da temporada: torna a escolha situacional de formação da
    // IA determinística por partida (pré-jogo = jogo) e diferente a
    // cada temporada. Save antigo sem o campo usa a semente legada.
    seasonSeed: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    health: {},
    lastDecision: null,
  };
}

// Simula uma divisão inteira até a rodada dada (migração de save antigo:
// a divisão nova nasce coerente com o calendário, sem rejogar nada).
function simulateDivisionToRound(clubIds, rounds, health, seedPrefix) {
  const fixtures = buildFixtures(clubIds);
  let table = emptyTable(clubIds);
  const results = [];
  let currentHealth = health;
  for (let r = 0; r < Math.min(rounds, 38); r++) {
    const sim = simulateDivisionRound(fixtures[r], results, currentHealth, null, `${seedPrefix}:${r}`);
    currentHealth = sim.health;
    for (const m of sim.matches) table = applyResult(table, m);
    results.push(sim.matches.map(slimMatch));
  }
  return { state: { table, results, fixtures }, health: currentHealth };
}

// Migração de saves antigos, sem perder histórico, patrimônio, formação,
// trocas ou saúde:
// - 0.4 (só Série A): B e C simuladas até a rodada atual.
// - 0.5 (A+B): C simulada até a rodada atual; a outra divisão vira
//   `others` e o sobe/desce final é recalculado com as três divisões.
// Nos dois casos as copas começam na temporada seguinte (a atual já está
// em andamento) e a classificação continental sai da tabela final dela.
export function migrateSeason(saved) {
  if (!saved || typeof saved !== "object") return saved;
  if (saved.others && saved.divisionClubs?.C) return saved;
  const round = saved.round ?? 0;
  let health = saved.health ?? {};
  let composition;
  let others = {};
  let division = saved.division ?? "A";
  let fixtures = saved.fixtures ?? LEGACY_FIXTURES;
  if (!saved.divisionClubs) {
    composition = INITIAL_COMPOSITION;
    division = "A";
    for (const div of ["B", "C"]) {
      const sim = simulateDivisionToRound(composition[div], round, health, `migracao-${div}`);
      health = sim.health;
      others[div] = sim.state;
    }
  } else {
    composition = { ...saved.divisionClubs, C: INITIAL_COMPOSITION.C };
    const otherDivision = division === "A" ? "B" : "A";
    if (saved.other) others[otherDivision] = saved.other;
    else {
      const sim = simulateDivisionToRound(composition[otherDivision], round, health, `migracao-${otherDivision}`);
      health = sim.health;
      others[otherDivision] = sim.state;
    }
    const simC = simulateDivisionToRound(composition.C, round, health, "migracao-C");
    health = simC.health;
    others.C = simC.state;
  }
  let sobeDesce = null;
  let playoff = saved.playoff ?? null;
  if (round >= 38 && !(division === "B" && round < 40 && playoff && !saved.sobeDesce)) {
    const tableOf = (div) => (div === division ? saved.table : others[div].table);
    const resultsB = division === "B" ? saved.results : others.B.results;
    if (!playoff?.ties?.every((t) => t.winner)) {
      const sim = simulatePlayoff(sortTable(tableOf("B")), resultsB, health, "migracao");
      health = sim.health;
      playoff = { ties: sim.ties };
    }
    sobeDesce = computeSobeDesce(tableOf("A"), tableOf("B"), tableOf("C"), playoff, null);
  }
  const { other: _other, ...rest } = saved;
  return {
    ...rest, division, divisionClubs: composition, fixtures, health,
    others, playoff, sobeDesce,
    cups: saved.cups ?? null,
    careerYear: saved.careerYear ?? 2,
    injuryLog: saved.injuryLog ?? [],
    lastPlayed: saved.lastPlayed ?? null,
  };
}

const difficulty = (s, division = "A") => division === "C"
  ? (s >= 56 ? "Favorito ao acesso" : s >= 53 ? "Briga pelo G4" : s >= 50 ? "Meio de tabela da C" : "Fugir da lanterna")
  : division === "B"
  ? (s >= 72 ? "Favorito ao acesso" : s >= 68 ? "Briga pelo playoff" : s >= 64 ? "Meio de tabela da B" : "Fugir do rebaixamento")
  : (s >= 85 ? "Favorito ao título" : s >= 80 ? "Briga por Libertadores" : s >= 75 ? "Meio de tabela" : s >= 70 ? "Fugir do rebaixamento" : "Missão quase impossível");

// Tema neutro (verde/amarelo/azul) da tela de escolha; com clube escolhido —
// ou pré-visualizado ao passar o mouse/tocar num card — o fundo e os destaques
// assumem as cores do clube. Deriva do clube salvo, então persiste ao recarregar
// e volta ao neutro ao apagar a temporada/trocar de clube.
const NEUTRAL_THEME = { color: "#14532d", color2: "#1d4ed8", accent: "#16a34a", accentInk: "#ffffff" };

function applyTheme(club) {
  const t = club ?? NEUTRAL_THEME;
  const root = document.documentElement.style;
  root.setProperty("--theme-1", t.color);
  root.setProperty("--theme-2", t.color2);
  root.setProperty("--theme-accent", t.accent);
  root.setProperty("--theme-accent-ink", t.accentInk);
  document.querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", club ? t.color2 : "#0f172a");
}

export default function App() {
  const [season, setSeason] = useState(() => {
    const saved = load(SAVE_KEY, null);
    // Save antigo trazia um campo de condição do elenco já removido:
    // descarta na leitura para ele não voltar ao save nem à interface.
    if (saved && typeof saved === "object") {
      delete saved.fitness;
      // Save parado numa decisão das pausas (desligadas por enquanto):
      // segue direto para a próxima rodada, sem travar.
      if (!DECISIONS_ENABLED && saved.phase === "decision") saved.phase = "preview";
    }
    // 0.5: save anterior ganha a Série B simulada até a rodada atual.
    return migrateSeason(saved);
  });
  const [history, setHistory] = useState(() => load(HISTORY_KEY, []));
  const [tab, setTab] = useState("jogo");
  const [copied, setCopied] = useState(false);
  const [confirmErase, setConfirmErase] = useState(false);
  const [previewId, setPreviewId] = useState(null);
  const [selectedSlot, setSelectedSlot] = useState(null);
  // 0.5: alternadores de divisão (escolha de clube, tabela e artilharia).
  // null = divisão do jogador; resetam ao trocar de clube/temporada.
  const [chooseDivision, setChooseDivision] = useState("A");
  const [tableDivision, setTableDivision] = useState(null);
  // Artilharia: divisão (A/B/C) ou copa (copaBrasil/libertadores/
  // sulAmericana); null = divisão do jogador.
  const [statsDivision, setStatsDivision] = useState(null);
  // Filtro da aba Copas: uma competição por vez, direto no chaveamento
  // dela. Começa na Copa do Brasil, que existe toda temporada.
  const [cupFilter, setCupFilter] = useState("copaBrasil");
  const tabsRef = useRef(null);

  useEffect(() => {
    if (season) localStorage.setItem(SAVE_KEY, JSON.stringify(season));
  }, [season]);
  useEffect(() => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  }, [history]);

  const club = season ? teamById[season.clubId] : null;
  // Clube da temporada manda no tema; na escolha, o card sob o mouse/foco pré-visualiza.
  const themeClub = club ?? (previewId ? teamById[previewId] : null);
  useLayoutEffect(() => { applyTheme(themeClub); }, [themeClub]);
  const sorted = useMemo(() => (season ? sortTable(season.table) : []), [season]);
  const myPosition = season ? sorted.findIndex((r) => r.id === season.clubId) + 1 : 0;
  const myRow = season ? season.table.find((r) => r.id === season.clubId) : null;
  const stats = useMemo(() => playerStats((season?.results ?? []).slice(0, 38)), [season]);
  const statsByDivision = useMemo(() => {
    if (!season) return {};
    const out = {};
    for (const div of DIVISIONS) {
      out[div] = div === season.division
        ? stats
        : playerStats((season.others?.[div]?.results ?? []).slice(0, 38));
    }
    return out;
  }, [season, stats]);
  // Artilharia das copas: os gols/assistências já ficam guardados nos
  // eventos de cada confronto (leg1/leg2), então a lista sai derivada do
  // estado da copa — sem campo novo no save e contando também as fases
  // já jogadas em carreira em andamento. cupMatchesByStage evita contar
  // a ida duas vezes (a volta carrega o leg1 para o agregado).
  const statsByCup = useMemo(() => {
    const out = {};
    for (const cupId of CUP_IDS) {
      const cup = season?.cups?.[cupId];
      out[cupId] = cup ? playerStats(cupMatchesByStage(cup)) : null;
    }
    return out;
  }, [season]);
  const division = season?.division ?? "A";
  const fixtures = season?.fixtures ?? LEGACY_FIXTURES;
  const finished = !!season && season.round >= 38 && !!season.sobeDesce;
  const inPlayoff = !!season?.playoff && !season.sobeDesce && season.round >= 38;
  const nextFixture = season && !finished && fixtures[season.round]
    ? fixtures[season.round].find((m) => m.home === season.clubId || m.away === season.clubId)
    : null;
  // Copa pendente: fase já vencida no calendário que o jogador precisa
  // jogar antes da próxima rodada da liga.
  const pendingCup = season && !finished && season.phase === "preview"
    ? pendingPlayerCupStage(season.cups, season.round, season.clubId)
    : null;
  const lastMatch = season?.lastPlayed?.match ?? (season?.results.length
    ? season.results[season.results.length - 1].find((m) => m.home === season.clubId || m.away === season.clubId)
    : null);
  // Pausa de bastidores aguardando: a rodada já foi jogada e o resultado
  // aparece primeiro; a decisão só entra quando ele continua do relatório.
  const pendingDecision = DECISIONS_ENABLED && season && !finished && DECISIONS[season.round]
    && !(season.decisionDone ?? []).includes(season.round)
    ? DECISIONS[season.round] : null;
  // 0.2 — escalação e formação. Save antigo (sem os campos) entra com a
  // formação padrão do clube e o 11 automático, sem perder nada.
  const formationId = season ? season.formationId ?? defaultFormationFor(season.clubId) : null;
  const lineupOverrides = season?.lineupOverrides ?? {};
  const disciplineNow = season ? disciplineForNextRound(season.results) : {};
  // Suspensão de copa é da competição: no jogo de copa, vale a disciplina
  // daquela copa (cartão da liga não suspende na copa, e vice-versa).
  const cupDisciplineNow = pendingCup
    ? disciplineForNextRound(cupMatchesByStage(pendingCup.cup))
    : {};
  const activeDiscipline = pendingCup ? cupDisciplineNow : disciplineNow;
  // 0.3: lesionado sai do 11 igual ao suspenso; o estado médico junta as
  // lesões da liga com as das copas (lesão vale em tudo).
  const medicalNow = season ? mergedMedical(season) : { injured: {}, returning: {} };
  const myUnavailable = season
    ? [...(activeDiscipline[season.clubId] ?? []).map((d) => d.name),
       ...(medicalNow.injured[season.clubId] ?? []).map((d) => d.name)]
    : [];
  const myLineup = season && club
    ? buildLineup(club, formationId, myUnavailable, lineupOverrides)
    : null;
  // Pressão total × desgaste: rendimento atual da pressão com o 11
  // escalado, para o botão da tática mostrar a regra antes do clique.
  const myAvgWear = myLineup && club
    ? averageWear(season.health ?? {}, club.id, myLineup.starters.map(({ player }) => player))
    : 0;
  const myPressureYield = Math.round(pressureEfficiency(myAvgWear) * 100);
  // 0.4: overall em campo dos dois lados do próximo jogo, para o pré-jogo.
  // A queda por desfalque compara o 11 automático com e sem os
  // indisponíveis (troca manual do jogador não conta como desfalque).
  const currentFixture = pendingCup ? pendingCup.tie : nextFixture;
  const overallInfo = (() => {
    if (!season || !club || !currentFixture) return {};
    const injuredByClub = activeInjuredByClub(season);
    const unavailableFor = (clubId) => [...new Set([
      ...(activeDiscipline[clubId] ?? []).map((d) => d.name),
      ...(injuredByClub[clubId] ?? []),
    ])];
    const infoFor = (sideClub, sideFormationId, sideLineup) => ({
      inField: lineupOverall(sideClub, sideLineup),
      drop: referenceOverall(sideClub, sideFormationId)
        - lineupOverall(sideClub, buildLineup(sideClub, sideFormationId, unavailableFor(sideClub.id), {})),
    });
    const oppId = currentFixture.home === season.clubId ? currentFixture.away : currentFixture.home;
    const oppClub = teamById[oppId];
    // Formação situacional da IA nesta partida (retranca sobretudo
    // contra superior), com a mesma semente que playRound/playCup usam —
    // o pré-jogo mostra exatamente a formação que entra em campo.
    const oppFormationId = aiFormationFor(oppId, season.clubId, {
      seed: pendingCup
        ? `${season.seasonSeed ?? "legado"}:cup:${pendingCup.stage.id}:${pendingCup.tie.id}`
        : `${season.seasonSeed ?? "legado"}:${season.round}`,
      isHome: currentFixture.home === oppId,
    });
    return {
      [season.clubId]: infoFor(club, formationId, myLineup),
      [oppId]: {
        ...infoFor(oppClub, oppFormationId,
          buildLineup(oppClub, oppFormationId, unavailableFor(oppId), {})),
        formationId: oppFormationId,
      },
    };
  })();

  // No mobile, cada troca de tela volta ao topo sozinha, como se a página
  // atualizasse: escolher clube, confirmar a rodada e ver o relatório,
  // decisão de bastidores, continuar, tela final e nova temporada/trocar
  // de clube. A chave é a identidade da tela (clube + rodada + fase), então
  // selecionar tática ou qualquer outra renderização não rola a página.
  // No desktop (>900px) nada muda.
  const screenKey = season ? `${season.clubId}:${season.round}:${season.phase}` : "escolha";
  const prevScreenKey = useRef(screenKey);
  useEffect(() => {
    if (prevScreenKey.current === screenKey) return;
    prevScreenKey.current = screenKey;
    if (window.matchMedia("(max-width: 900px)").matches) {
      window.scrollTo(0, 0);
    }
  }, [screenKey]);

  // Menu de abas fica no topo (logo abaixo do cabeçalho/indicadores). No
  // mobile ele acompanha a rolagem e, ao clicar, a página volta até ele para
  // o conteúdo da aba escolhida aparecer logo abaixo, sem rolagem longa.
  function selectTab(id) {
    setTab(id);
    if (window.matchMedia("(max-width: 900px)").matches) {
      requestAnimationFrame(() => {
        const nav = tabsRef.current;
        if (!nav) return;
        // offsetTop é a posição natural do menu (o sticky pode estar grudado
        // no topo); rolar até ela deixa menu + início do conteúdo visíveis.
        let top = 0;
        for (let el = nav; el; el = el.offsetParent) top += el.offsetTop;
        window.scrollTo({ top: Math.max(top - 8, 0), behavior: "smooth" });
      });
    }
  }

  function chooseClub(clubId) {
    setPreviewId(null);
    setSelectedSlot(null);
    setTableDivision(null);
    setStatsDivision(null);
    setCupFilter("copaBrasil");
    setSeason(freshSeason(clubId));
    setTab("jogo");
  }

  // Temporada seguinte com o mesmo clube, na divisão que ele conquistou em
  // campo (subiu, caiu ou ficou), com a composição redesenhada pelo
  // sobe/desce e o patrimônio carregado da carreira.
  function nextSeason() {
    if (!season?.sobeDesce) return;
    setSelectedSlot(null);
    setTableDivision(null);
    setStatsDivision(null);
    setCupFilter("copaBrasil");
    setSeason(freshSeason(season.clubId, season.sobeDesce.nextComposition, {
      patrimonio: season.patrimonio,
      formationId,
      tacticId: season.tacticId,
      careerYear: (season.careerYear ?? 1) + 1,
      qualifiers: season.sobeDesce.qualifiers ?? null,
    }));
    setTab("jogo");
  }

  // Histórico do clube do jogador (resultados anteriores, em ordem), para a
// crônica reconhecer sequências: jejum, embalo, invencibilidade e crise.
function clubHistory(results, clubId) {
  return results.map((matches) => {
    const m = matches.find((x) => x.home === clubId || x.away === clubId);
    if (!m) return null;
    const gf = m.home === clubId ? m.homeGoals : m.awayGoals;
    const ga = m.home === clubId ? m.awayGoals : m.homeGoals;
    return { result: gf > ga ? "W" : gf < ga ? "L" : "D", gf, ga };
  }).filter(Boolean);
}

function playRound() {
    if (!season || finished || pendingDecision || pendingCup) return;
    const tactic = TACTICS.find((t) => t.id === season.tacticId);
    const isPlayoffRound = season.round >= 38; // pernas do playoff (B, 3º–6º)
    const ctx = {
      clubId: season.clubId, tactic, bonus: season.bonus, morale: season.morale,
      formationId, lineupOverrides,
    };
    const extraInjured = activeInjuredByClub(season);
    // Divisão do jogador: rodada completa com tudo guardado.
    const formationSeed = `${season.seasonSeed ?? "legado"}:${season.round}`;
    const simMine = simulateDivisionRound(fixtures[season.round], season.results, season.health ?? {}, ctx, formationSeed, extraInjured);
    const matches = simMine.matches;
    let health = simMine.health;
    let table = season.table;
    if (!isPlayoffRound) for (const m of matches) table = applyResult(table, m);
    // Outras divisões em paralelo, no mesmo clique (versão enxuta).
    let others = season.others ?? {};
    if (!isPlayoffRound) {
      const nextOthers = { ...others };
      for (const div of DIVISIONS) {
        if (div === division || !nextOthers[div]) continue;
        const other = nextOthers[div];
        const simOther = simulateDivisionRound(other.fixtures[season.round], other.results, health, null, formationSeed, extraInjured);
        health = simOther.health;
        let otherTable = other.table;
        for (const m of simOther.matches) otherTable = applyResult(otherTable, m);
        nextOthers[div] = { ...other, table: otherTable, results: [...other.results, simOther.matches.map(slimMatch)] };
      }
      others = nextOthers;
    }
    const mine = matches.find((m) => m.home === season.clubId || m.away === season.clubId);
    const myGoals = mine.home === season.clubId ? mine.homeGoals : mine.awayGoals;
    const oppGoals = mine.home === season.clubId ? mine.awayGoals : mine.homeGoals;
    const result = myGoals > oppGoals ? "win" : myGoals < oppGoals ? "loss" : "draw";
    const sortedAfter = sortTable(table);
    mine.narrative = matchNarrative(mine, {
      clubId: season.clubId, round: season.round + 1, division,
      position: sortedAfter.findIndex((r) => r.id === season.clubId) + 1,
      points: table.find((r) => r.id === season.clubId).points,
      history: clubHistory(season.results, season.clubId),
    });
    const atHome = mine.home === season.clubId;
    // Receita por divisão: B ~55% da A, C ~30%; custo fixo cai junto.
    // Sem confisco na queda: o castigo é o ano de receita menor.
    const revenueFactor = division === "B" ? 0.55 : division === "C" ? 0.3 : 1;
    const fixedCost = division === "B" ? 1.1 : division === "C" ? 0.7 : 1.6;
    const revenue = ((atHome ? 2.4 : 1.1) + (result === "win" ? 1.2 : result === "draw" ? 0.5 : 0)) * revenueFactor - tactic.cost;
    const round = season.round + 1;
    const results = [...season.results, matches];
    let patrimonio = Math.max(0, Number((season.patrimonio + revenue - fixedCost).toFixed(1)));
    let nextFixtures = fixtures;
    let playoff = season.playoff ?? null;
    let sobeDesce = null;
    let finalize = false;

    // Fases de copa sem o jogador vencidas no calendário andam junto.
    const auto = processAutoCups(
      { ...season, table, others, results, round },
      season.cups ?? null, health, season.injuryLog ?? [], round);
    const cups = auto.cups;
    health = auto.health;
    const injuryLog = auto.injuryLog;
    const copaChampion = cups?.copaBrasil?.champion ?? null;
    const tableOf = (div) => (div === division ? table : others[div].table);

    if (round === 38) {
      const myPos = sortedAfter.findIndex((r) => r.id === season.clubId) + 1;
      if (division === "B" && myPos >= 3 && myPos <= 6) {
        // Player no playoff: ele joga ida e volta (rodadas 39 e 40).
        playoff = { ties: playoffTies(sortedAfter) };
        nextFixtures = [...fixtures,
          playoff.ties.map((t) => ({ home: t.worse, away: t.better })),
          playoff.ties.map((t) => ({ home: t.better, away: t.worse }))];
      } else {
        const resultsB = division === "B" ? results : others.B.results;
        const sim = simulatePlayoff(sortTable(tableOf("B")), resultsB, health,
          season.seasonSeed ?? "legado", activeInjuredByClub({ ...season, injuryLog, round }));
        health = sim.health;
        playoff = { ties: sim.ties };
        sobeDesce = computeSobeDesce(tableOf("A"), tableOf("B"), tableOf("C"), playoff, copaChampion);
        finalize = true;
      }
    } else if (isPlayoffRound && playoff) {
      const leg = round === 39 ? "leg1" : "leg2";
      const ties = playoff.ties.map((tie, i) => ({ ...tie, [leg]: slimMatch(matches[i]) }));
      playoff = { ties };
      if (round === 40) {
        for (const tie of playoff.ties) tie.winner = tieWinner(tie);
        sobeDesce = computeSobeDesce(tableOf("A"), tableOf("B"), tableOf("C"), playoff, copaChampion);
        finalize = true;
      }
    }
    if (finalize && sobeDesce.promotedToA.includes(season.clubId)) {
      patrimonio = Number((patrimonio + ACCESS_BONUS).toFixed(1));
    }
    if (finalize && sobeDesce.promotedToB.includes(season.clubId)) {
      patrimonio = Number((patrimonio + ACCESS_BONUS_B).toFixed(1));
    }
    const next = {
      ...season, health, table, others, results, round,
      fixtures: nextFixtures, playoff, sobeDesce, cups, injuryLog,
      patrimonio,
      morale: clamp(season.morale + tactic.morale + (result === "win" ? 7 : result === "draw" ? 1 : -7)),
      // Primeiro o resultado acontecendo no timer da partida (com sons);
      // depois o relatório completo e a consequência (sobe/desce).
      phase: "live",
      lastDecision: null,
      lastPlayed: {
        match: mine,
        label: round === 39 ? "Playoff de acesso · ida"
          : round === 40 ? "Playoff de acesso · volta"
          : `Série ${division} · Rodada ${round}`,
        note: null,
      },
    };
    setSeason(next);
    setTab("jogo");
    if (finalize && !season.archived) archive(next);
  }

  // Jogo de copa do jogador: mesma escalação, tática, timer e crônica da
  // liga. A fase inteira é simulada (os outros confrontos, enxutos), a
  // premiação por avançar entra no patrimônio e lesão/desgaste valem
  // igual — rodar o elenco entre liga e copa vira decisão.
  function playCup() {
    if (!season || !pendingCup) return;
    const { cup, stage, tie } = pendingCup;
    const tactic = TACTICS.find((t) => t.id === season.tacticId);
    const ctx = {
      clubId: season.clubId, tactic, bonus: season.bonus, morale: season.morale,
      formationId, lineupOverrides,
    };
    const sim = simulateCupStage(season, cup, stage, season.health ?? {}, ctx);
    const completed = completeCupStage(season.cups, cup.id, stage.id, sim.matchesByTieId, season.clubId);
    const mine = sim.playerMatch;
    const myGoals = mine.home === season.clubId ? mine.homeGoals : mine.awayGoals;
    const oppGoals = mine.home === season.clubId ? mine.awayGoals : mine.homeGoals;
    const result = myGoals > oppGoals ? "win" : myGoals < oppGoals ? "loss" : "draw";
    mine.narrative = matchNarrative(mine, {
      clubId: season.clubId, round: season.round, division,
      position: myPosition, points: myRow?.points ?? 0,
      history: clubHistory(season.results, season.clubId),
    });
    const decidedTie = completed.cups[cup.id].stages
      .find((s) => s.id === stage.id).ties.find((t) => t.id === tie.id);
    const notes = [];
    if (decidedTie?.pens) {
      notes.push(`Decisão nos pênaltis: ${teamById[decidedTie.home].name} ${decidedTie.pens.home} x ${decidedTie.pens.away} ${teamById[decidedTie.away].name}.`);
    }
    if (stage.leg === 2 && decidedTie?.leg1) {
      notes.push(`Agregado: ${teamById[decidedTie.firstLegHome].name} ${decidedTie.leg1.homeGoals + decidedTie.leg2.awayGoals} x ${decidedTie.leg1.awayGoals + decidedTie.leg2.homeGoals} ${teamById[decidedTie.home].name}.`);
    }
    if (completed.champion === season.clubId) notes.push(`🏆 CAMPEÃO DA ${cup.name.toUpperCase()}!`);
    else if (completed.advanced) notes.push(`Classificado na ${cup.name}!`);
    else if (completed.eliminated) notes.push(`Eliminado na ${cup.name} (${stage.label.toLowerCase()}).`);
    if (completed.prize > 0) notes.push(`Premiação da fase: +${money(completed.prize)} de patrimônio.`);
    // Fases automáticas de outras copas vencidas no calendário andam junto.
    const auto = processAutoCups(season, completed.cups, sim.health,
      [...(season.injuryLog ?? []), ...sim.newInjuries], season.round);
    setSeason({
      ...season,
      cups: auto.cups, health: auto.health, injuryLog: auto.injuryLog,
      patrimonio: Number((season.patrimonio + completed.prize).toFixed(1)),
      morale: clamp(season.morale + tactic.morale + (result === "win" ? 7 : result === "draw" ? 1 : -7)),
      phase: "live",
      lastPlayed: {
        match: mine,
        label: `${cup.name} · ${stage.slotLabel}`,
        note: notes.join(" ") || null,
        // Disputa de pênaltis do confronto do jogador: depois do timer,
        // ela é apresentada cobrança a cobrança (bolinhas verde/
        // vermelha) antes do relatório — nada de decidir em silêncio.
        pens: decidedTie?.pens?.kicks
          ? { homeId: decidedTie.home, awayId: decidedTie.away, ...decidedTie.pens }
          : null,
      },
    });
    setTab("jogo");
  }

  function archive(finalSeason) {
    const table = sortTable(finalSeason.table);
    const pos = table.findIndex((r) => r.id === finalSeason.clubId) + 1;
    const row = finalSeason.table.find((r) => r.id === finalSeason.clubId);
    const sd = finalSeason.sobeDesce;
    const div = finalSeason.division ?? "A";
    const outcome = div === "A"
      ? (pos === 1 ? "campeao" : sd?.relegatedA.includes(finalSeason.clubId) ? "rebaixado" : "ficou")
      : div === "B"
      ? (pos === 1 ? "campeao-b" : sd?.promotedToA.includes(finalSeason.clubId) ? "acesso"
        : sd?.relegatedB.includes(finalSeason.clubId) ? "rebaixado-b" : "ficou")
      : (pos === 1 ? "campeao-c" : sd?.promotedToB.includes(finalSeason.clubId) ? "acesso-b" : "ficou");
    const entry = {
      id: `${Date.now()}`, date: new Date().toISOString(), clubId: finalSeason.clubId,
      division: div, outcome,
      position: pos, points: row.points, wins: row.wins, draws: row.draws, losses: row.losses,
      gf: row.gf, ga: row.ga, championId: table[0].id,
      promoted: sd?.promotedToA ?? [], relegated: sd?.relegatedA ?? [],
      promotedToB: sd?.promotedToB ?? [], relegatedB: sd?.relegatedB ?? [],
      cups: cupsSummary(finalSeason.cups, finalSeason.clubId),
      patrimonio: finalSeason.patrimonio, summary: buildSummary(finalSeason),
    };
    setHistory((h) => [entry, ...h]);
    setSeason((s) => (s ? { ...s, archived: true } : s));
  }

  function decide(option) {
    const round = season.round;
    setSeason({ ...option.apply(season), phase: "preview", decisionDone: [...(season.decisionDone ?? []), round], lastDecision: option.label });
    setTab("jogo");
  }

  function restart() {
    localStorage.removeItem(SAVE_KEY);
    setSeason(null);
    setPreviewId(null);
    setTab("jogo");
    setConfirmErase(false);
  }

  function buildSummary(s = season) {
    const table = sortTable(s.table);
    const pos = table.findIndex((r) => r.id === s.clubId) + 1;
    const row = s.table.find((r) => r.id === s.clubId);
    const st = playerStats(s.results.slice(0, 38));
    const div = s.division ?? "A";
    const sd = s.sobeDesce;
    const namesOf = (ids) => (ids ?? []).map((id) => teamById[id].name).join(", ");
    const verdict = div === "C"
      ? (pos === 1 ? "CAMPEÃO DA SÉRIE C — acesso garantido! 🏆"
        : sd?.promotedToB.includes(s.clubId) ? "ACESSO! Rumo à Série B! 🎉"
        : pos >= 17 ? "Z4 da Série C. Ano para esquecer — mas o clube fica na C."
        : "Temporada de meio de tabela na Série C.")
      : div === "B"
      ? (pos === 1 ? "CAMPEÃO DA SÉRIE B — acesso garantido! 🏆"
        : sd?.promotedToA.includes(s.clubId) ? "ACESSO! De volta à Série A! 🎉"
        : sd?.relegatedB.includes(s.clubId) ? "Rebaixado para a Série C. Que temporada dura."
        : pos >= 3 && pos <= 6 ? "Caiu no playoff de acesso. Que temporada dura."
        : "Temporada de meio de tabela na Série B.")
      : (pos === 1 ? "CAMPEÃO BRASILEIRO! 🏆" : pos <= 6 ? "Vaga na Libertadores!" : pos <= 12 ? "Sul-Americana garantida." : pos >= 17 ? "Rebaixado para a Série B. Que temporada dura." : "Temporada de meio de tabela.");
    const cupLines = CUP_IDS.flatMap((cupId) => {
      const cup = s.cups?.[cupId];
      if (!cup?.champion) return [];
      const phase = cupPhaseReached(cup, s.clubId);
      return [`${cup.name}: campeão ${teamById[cup.champion].name}${phase ? ` · ${teamById[s.clubId].name} parou em: ${phase}` : ""}.`];
    });
    return [
      `⚽ Mini Manager Brasileirão — resumo da temporada (Série ${div})`,
      `${teamById[s.clubId].name}: ${pos}º lugar, ${row.points} pontos (${row.wins}V ${row.draws}E ${row.losses}D, ${row.gf} gols pró, ${row.ga} contra).`,
      verdict,
      `Campeão da Série ${div}: ${teamById[table[0].id].name} (${table[0].points} pts).`,
      ...cupLines,
      sd?.qualifiers ? `Libertadores do ano que vem: ${namesOf(sd.qualifiers.libertadores)}.` : "",
      sd?.qualifiers ? `Sul-Americana do ano que vem: ${namesOf(sd.qualifiers.sulAmericana)}.` : "",
      sd ? `Subiram para a Série A: ${namesOf(sd.promotedToA)}.` : "",
      sd ? `Caíram para a Série B: ${namesOf(sd.relegatedA)}.` : "",
      sd ? `Subiram para a Série B: ${namesOf(sd.promotedToB)}.` : "",
      sd ? `Caíram para a Série C: ${namesOf(sd.relegatedB)}.` : "",
      st.scorers[0] ? `Artilheiro da Série ${div}: ${st.scorers[0].name} (${teamById[st.scorers[0].teamId].name}), ${st.scorers[0].goals} gols.` : "",
      st.assists[0] ? `Líder de assistências da Série ${div}: ${st.assists[0].name} (${teamById[st.assists[0].teamId].name}), ${st.assists[0].assists}.` : "",
      `Patrimônio final: ${money(s.patrimonio)}.`,
      `Criado por WilliamWieserCoder`,
    ].filter(Boolean).join("\n");
  }

  async function shareSummary() {
    const text = buildSummary();
    try {
      if (navigator.share) { await navigator.share({ title: "Mini Manager Brasileirão", text }); return; }
      throw new Error("sem compartilhamento nativo");
    } catch {
      try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { /* clipboard indisponível */ }
    }
  }

  if (!season) {
    return (
      <main className="choose-main">
        <div className="faixa faixa-neutra" aria-hidden="true"><span /><span /><span /></div>
        <header className="hero">
          <p className="eyebrow">Séries A, B e C · Copa do Brasil · Libertadores · Sul-Americana</p>
          <h1>Mini Manager <span className="title-club">Brasileirão</span></h1>
          <p className="hero-subtitle m-only">Escolha seu clube e comande a temporada inteira.</p>
          <div className="intro">
            <p>Você é o treinador de um dos <strong>60 clubes</strong> das Séries A, B e C. São <strong>38 rodadas</strong> por divisão, ida e volta — e as três divisões rodam em paralelo, com <strong>acesso e rebaixamento de verdade</strong>: caiu, você joga a divisão de baixo na temporada seguinte; subiu, volta para a elite. No meio do caminho, as <strong>copas</strong> intercaladas: Copa do Brasil toda temporada e, do segundo ano em diante, Libertadores ou Sul-Americana para quem se classificou.</p>
            <ol>
              <li><strong>Escolha seu clube</strong> e, a cada partida, defina a tática (pressão total, equilíbrio, retranca ou base e ousadia), a <strong>formação</strong> (4-3-3, 4-4-2, 4-2-3-1, 3-5-2 ou 5-3-2) e ajuste os titulares trocando por reservas do mesmo setor. Cada jogador tem seu <strong>overall</strong> — e o do time é a média dos 11 em campo, então desfalque e troca pesam no número.</li>
              <li><strong>Cuide do patrimônio e da moral</strong> do elenco: quem joga sempre acumula <strong>desgaste</strong> e pode se <strong>lesionar</strong> (no máximo 8 rodadas fora) — e jogo de copa cansa igual jogo de liga, então rodízio importa.</li>
              <li><strong>Some pontos e suba na tabela:</strong> na Série A, o 1º é campeão, o <strong>G6 vai à Libertadores</strong>, do 7º ao 12º à Sul-Americana e os quatro últimos caem para a B. Na Série B, 1º e 2º sobem direto, do 3º ao 6º disputam o <strong>playoff de acesso</strong> e os quatro últimos caem para a C. Na Série C, os quatro primeiros sobem. Dá para começar direto na B ou na C e construir a subida.</li>
              <li><strong>Dispute as copas:</strong> a <strong>Copa do Brasil</strong> junta os 60 clubes mais 4 convidados regionais sorteados, com chaveamento sorteado no início da temporada — e o campeão garante vaga na Libertadores. Do segundo ano, quem se classificou joga <strong>Libertadores ou Sul-Americana</strong> contra os grandes da América do Sul, com grupos e mata-mata até a final única.</li>
            </ol>
            <p className="hint">Você pode trocar de clube (inclusive de divisão) até jogar a 1ª rodada. A carreira salva automaticamente neste aparelho, temporada após temporada.</p>
          </div>
        </header>
        <div className="division-toggle" role="group" aria-label="Escolha a divisão">
          {[["A", "Série A"], ["B", "Série B"], ["C", "Série C"]].map(([id, label]) => (
            <button key={id} className={chooseDivision === id ? "active" : ""} aria-pressed={chooseDivision === id}
              onClick={() => { setChooseDivision(id); setPreviewId(null); }}>{label}</button>
          ))}
        </div>
        <section className="club-grid" aria-label="Escolha seu clube" onMouseLeave={() => setPreviewId(null)}>
          {(chooseDivision === "A" ? CLUBS_A : chooseDivision === "B" ? CLUBS_B : CLUBS_C).map((c) => (
            <button key={c.id} className="club-card" onClick={() => chooseClub(c.id)} style={{ "--club": c.color }}
              onMouseEnter={() => setPreviewId(c.id)} onFocus={() => setPreviewId(c.id)} onBlur={() => setPreviewId(null)}>
              <Crest club={c} size={64} />
              <strong>{c.name}</strong>
              <span className="club-meta">{c.city} · Overall do elenco {c.strength}</span>
              <span className="club-difficulty">{difficulty(c.strength, chooseDivision)}</span>
              <span className="club-meta">Patrimônio inicial: {money(initialPatrimonio(c))}</span>
            </button>
          ))}
        </section>
        {history.length > 0 && <HistoryList history={history} setHistory={setHistory} />}
        <Footer />
      </main>
    );
  }

  return (
    <main className="app-main">
      <div className="faixa" aria-hidden="true"><span /><span /><span /></div>
      {/* Menu de abas no topo: só ele em cima, conteúdo logo abaixo.
          Título e indicadores da temporada moram no rodapé. As abas ficam
          clicáveis em qualquer fase (inclusive no fim de jogo/relatório),
          para consultar a tabela antes de confirmar. */}
      <nav className="tabs" ref={tabsRef} aria-label="Seções do jogo">
        {[["jogo", "Meu jogo"], ["tabela", "Tabela"], ["copas", "Copas"], ["artilharia", "Artilharia"], ["elenco", "Elenco"], ["calendario", "Calendário"], ["historico", `Histórico${history.length ? ` (${history.length})` : ""}`]].map(([id, label]) => (
          <button key={id} className={tab === id ? "active" : ""} aria-pressed={tab === id} onClick={() => selectTab(id)}>{label}</button>
        ))}
      </nav>

      {/* Depois de ver o resultado e continuar do relatório, a decisão de
          bastidores mora no topo, com destaque: logo abaixo do
          cabeçalho/indicadores e antes do menu de abas, no mobile e no PC. */}
      {DECISIONS_ENABLED && (season.phase === "decision" || (season.phase === "preview" && pendingDecision)) && DECISIONS[season.round] && (
        <section className="panel decision" style={{ "--club": club.color }} aria-label={`Decisão de bastidores: ${DECISIONS[season.round].title}`}>
          <p className="decision-eyebrow">⏸️ Pausa no campeonato · decisão pendente</p>
          <h2>🗞️ Bastidores: {DECISIONS[season.round].title}</h2>
          <p>{DECISIONS[season.round].text}</p>
          <div className="tactics decision-options">
            {DECISIONS[season.round].options.map((o) => {
              const semCaixa = (o.cost ?? 0) > season.patrimonio;
              return (
                <button key={o.label} className="tactic" disabled={semCaixa} onClick={() => decide(o)}>
                  <strong>{o.label}</strong>
                  <span>{o.desc}{semCaixa ? ` Sem patrimônio suficiente (você tem ${money(season.patrimonio)}).` : ""}</span>
                </button>
              );
            })}
          </div>
          {lastMatch && <p className="hint">Rodada {season.round} encerrada: <ScoreLine match={lastMatch} compact /></p>}
          <p className="hint">Escolha um caminho para seguir o campeonato — não dá para jogar a próxima rodada sem decidir.</p>
        </section>
      )}

      {season.phase === "live" && lastMatch && (
        <div className="live-wrap" hidden={tab !== "jogo"}>
          <LiveMatch match={lastMatch} round={season.round} clubId={season.clubId}
            label={season.lastPlayed?.label ?? `Série ${division} · Rodada ${season.round}`}
            onFinish={() => setSeason({ ...season, phase: season.lastPlayed?.pens ? "pens" : "report" })} />
        </div>
      )}

      {season.phase === "pens" && season.lastPlayed?.pens && (
        <div className="live-wrap" hidden={tab !== "jogo"}>
          <PenaltyShootout pens={season.lastPlayed.pens}
            homeId={season.lastPlayed.pens.homeId} awayId={season.lastPlayed.pens.awayId}
            clubId={season.clubId} label={season.lastPlayed.label}
            onFinish={() => setSeason({ ...season, phase: "report" })} />
        </div>
      )}

      {tab === "jogo" && (
        <>
          {season.phase === "preview" && (nextFixture || pendingCup) && (
            <section className="panel">
              <h2>{pendingCup ? `🏆 ${pendingCup.cup.name} · ${pendingCup.stage.slotLabel}` : season.round === 38 ? "Playoff de acesso — jogo de ida" : season.round === 39 ? "Playoff de acesso — jogo de volta" : `Série ${division} · Rodada ${season.round + 1}: próximo jogo`}</h2>
              {pendingCup && (
                <p className="hint">Jogo de copa entre rodadas do Brasileirão: desgaste e lesão valem igual, e a suspensão por cartão é só desta competição. {pendingCup.stage.leg === 1 ? "É o jogo de ida — a volta decide, com pênaltis se o agregado empatar." : pendingCup.stage.leg === 2 ? "É o jogo de volta: quem passar no agregado avança; empate vai para os pênaltis." : pendingCup.stage.phaseId === "grupos" ? "Fase de grupos: os dois primeiros de cada grupo e os quatro melhores terceiros avançam às oitavas." : "Mata-mata em jogo único: empate vai para os pênaltis."}</p>
              )}
              {inPlayoff && season.playoff && (
                <div className="playoff-box">
                  <h3>🎟️ Playoff de acesso à Série A</h3>
                  {season.playoff.ties.map((tie) => (
                    <p key={`${tie.better}-${tie.worse}`} className="hint">
                      {teamById[tie.worse].name} x {teamById[tie.better].name}
                      {tie.leg1 ? ` — ida: ${teamById[tie.leg1.home].short} ${tie.leg1.homeGoals} x ${tie.leg1.awayGoals} ${teamById[tie.leg1.away].short}` : ""}
                      {tie.leg1 ? ". Empate no agregado classifica o melhor colocado." : " (ida e volta; empate no agregado classifica o melhor colocado)."}
                    </p>
                  ))}
                </div>
              )}
              {season.lastDecision && <p className="hint">Decisão de bastidores: {season.lastDecision}.</p>}
              {pendingCup ? (
                <CupPreMatch cup={pendingCup.cup} stage={pendingCup.stage} tie={pendingCup.tie}
                  clubId={season.clubId} discipline={cupDisciplineNow} medical={medicalNow}
                  overallInfo={overallInfo}
                  formations={{
                    [season.clubId]: formationId,
                    [pendingCup.tie.home === season.clubId ? pendingCup.tie.away : pendingCup.tie.home]:
                      overallInfo[pendingCup.tie.home === season.clubId ? pendingCup.tie.away : pendingCup.tie.home]?.formationId
                        ?? defaultFormationFor(pendingCup.tie.home === season.clubId ? pendingCup.tie.away : pendingCup.tie.home),
                  }} />
              ) : (
                <PreMatchPanel fixture={nextFixture} table={season.table} results={season.results} round={season.round + 1} division={division} discipline={disciplineNow} medical={medicalNow} overallInfo={overallInfo}
                  formations={{
                    [season.clubId]: formationId,
                    [nextFixture.home === season.clubId ? nextFixture.away : nextFixture.home]:
                      overallInfo[nextFixture.home === season.clubId ? nextFixture.away : nextFixture.home]?.formationId
                        ?? defaultFormationFor(nextFixture.home === season.clubId ? nextFixture.away : nextFixture.home),
                  }} />
              )}
              <LineupPanel
                club={club} lineup={myLineup} formationId={formationId}
                suspended={activeDiscipline[season.clubId] ?? []}
                injured={medicalNow.injured[season.clubId] ?? []}
                health={season.health ?? {}}
                selectedSlot={selectedSlot} setSelectedSlot={setSelectedSlot}
                hasOverrides={Object.keys(lineupOverrides).length > 0}
                onFormation={(id) => { setSelectedSlot(null); setSeason({ ...season, formationId: id, lineupOverrides: {} }); }}
                onSwap={(slotKey, name, outName) => { setSelectedSlot(null); setSeason({ ...season, formationId, lineupOverrides: { ...lineupOverrides, [slotKey]: { in: name, out: outName } } }); }}
                onSwapStarters={(slotA, playerA, slotB, playerB) => {
                  setSelectedSlot(null);
                  // Troca de posição entre dois titulares: cada um ocupa a
                  // vaga do outro, formação intacta. Quem já tinha saído
                  // numa troca com o banco continua no banco (benchOut).
                  const benchOut = [lineupOverrides[slotA]?.out, lineupOverrides[slotB]?.out,
                    ...(lineupOverrides[slotA]?.benchOut ?? []), ...(lineupOverrides[slotB]?.benchOut ?? [])]
                    .filter((name) => name && name !== playerA && name !== playerB);
                  setSeason({ ...season, formationId, lineupOverrides: {
                    ...lineupOverrides,
                    [slotA]: { in: playerB, out: playerA, swap: true, benchOut },
                    [slotB]: { in: playerA, out: playerB, swap: true, benchOut },
                  } });
                }}
                onReset={() => { setSelectedSlot(null); setSeason({ ...season, formationId, lineupOverrides: {} }); }}
              />
              <h3>Escolha a tática</h3>
              <div className="tactics">
                {TACTICS.map((t) => (
                  <button key={t.id} className={season.tacticId === t.id ? "tactic active" : "tactic"}
                    onClick={() => setSeason({ ...season, tacticId: t.id })}>
                    <strong>{t.name}</strong><span>{t.desc}</span>
                    {t.id === "pressao" && (
                      <span className={myPressureYield < 70 ? "tactic-wear warn" : "tactic-wear"}>
                        🔋 Com o desgaste médio atual dos 11 ({Math.round(myAvgWear)}%), a pressão rende {myPressureYield}%.
                        {myPressureYield < 70
                          ? " Time cansado pressiona mal e se expõe — rodízio/descanso recupera a força dela."
                          : " Time com perna para pressionar."}
                      </span>
                    )}
                  </button>
                ))}
              </div>
              <button className="primary big" onClick={pendingCup ? playCup : playRound}>{pendingCup ? `Jogar a ${pendingCup.cup.name}` : season.round === 38 ? "Jogar a ida do playoff" : season.round === 39 ? "Jogar a volta do playoff" : `Jogar a rodada ${season.round + 1}`}</button>
              {season.round === 0 && (
                <button className="ghost" onClick={restart}>Trocar de clube</button>
              )}
            </section>
          )}

          {DECISIONS_ENABLED && season.phase === "decision" && lastMatch && (
            <MatchReport match={lastMatch} clubId={season.clubId} round={season.round} position={myPosition} points={myRow.points} history={clubHistory(season.results.slice(0, -1), season.clubId)}
              continueLabel={null} onContinue={null} />
          )}

          {season.phase === "report" && lastMatch && (
            <MatchReport match={lastMatch} clubId={season.clubId} round={season.round} position={myPosition} points={myRow.points} division={division} history={clubHistory(season.results.slice(0, -1), season.clubId)}
              title={season.lastPlayed?.label ?? null}
              note={season.lastPlayed?.note ?? (season.lastDecision ? `Decisão de bastidores: ${season.lastDecision}.` : null)}
              continueLabel={pendingDecision ? "⏸️ Continuar para a decisão" : finished ? "Ver o sobe e desce da temporada" : season.round === 38 ? "Continuar para o playoff de acesso" : season.round === 39 ? "Continuar para a volta do playoff" : `Continuar para a rodada ${season.round + 1}`}
              onContinue={() => setSeason({ ...season, phase: pendingDecision ? "decision" : finished ? "final" : "preview" })} />
          )}

          {season.phase === "final" && season.sobeDesce && (() => {
            const sd = season.sobeDesce;
            const promotedA = sd.promotedToA.includes(season.clubId);
            const promotedB = sd.promotedToB.includes(season.clubId);
            const relegatedA = sd.relegatedA.includes(season.clubId);
            const relegatedB = sd.relegatedB.includes(season.clubId);
            const nextDiv = DIVISIONS.find((d) => sd.nextComposition[d].includes(season.clubId)) ?? division;
            const cupTitles = CUP_IDS.filter((id) => season.cups?.[id]?.champion === season.clubId);
            const headline = cupTitles.length
              ? `🏆 Campeão da ${season.cups[cupTitles[0]].name}!`
              : division === "A" && myPosition === 1 ? "🏆 Campeão brasileiro!"
              : division === "B" && myPosition === 1 ? "🏆 Campeão da Série B!"
              : division === "C" && myPosition === 1 ? "🏆 Campeão da Série C!"
              : promotedA ? "🎉 Acesso! De volta à Série A!"
              : promotedB ? "🎉 Acesso! Rumo à Série B!"
              : relegatedA ? "⬇️ Rebaixado para a Série B"
              : relegatedB ? "⬇️ Rebaixado para a Série C"
              : "Fim da temporada";
            const consequence = promotedA
              ? `O ${club.name} subiu para a Série A${sd.viaPlayoff.includes(season.clubId) ? " pelo playoff" : ""} e ainda embolsou o bônus de acesso de ${money(ACCESS_BONUS)} de patrimônio.`
              : promotedB
              ? `O ${club.name} subiu para a Série B e embolsou o bônus de acesso de ${money(ACCESS_BONUS_B)} de patrimônio.`
              : relegatedA
              ? `O ${club.name} caiu para a Série B. Na próxima temporada, a missão é subir — 38 rodadas, receita menor e o playoff como rede de proteção.`
              : relegatedB
              ? `O ${club.name} caiu para a Série C. Na próxima temporada, a missão é voltar — os quatro primeiros sobem para a B.`
              : division === "C" && myPosition >= 17
              ? `O ${club.name} terminou no Z4 da Série C, mas fica na C: a próxima temporada é para sair do fundo e brigar pelo acesso.`
              : division !== "A"
              ? `O ${club.name} segue na Série ${division}. Na próxima temporada, o acesso é a missão.`
              : `O ${club.name} segue na Série A para a próxima temporada.`;
            const listOf = (ids, noteOf = () => "") => (
              <ul>
                {ids.map((id) => (
                  <li key={id}><Crest club={teamById[id]} size={26} /> {teamById[id].name}{noteOf(id) ? <small> ({noteOf(id)})</small> : ""}</li>
                ))}
              </ul>
            );
            return (
            <section className="panel final">
              <h2>{headline}</h2>
              <p className="final-line">
                O {club.name} terminou a Série {division} em <strong>{myPosition}º lugar</strong>, com {myRow.points} pontos
                ({myRow.wins}V {myRow.draws}E {myRow.losses}D). Campeão da Série {division}: <strong>{teamById[sorted[0].id].name}</strong>.
              </p>
              <p className="final-line">{consequence}</p>
              {season.cups && (
                <div className="playoff-box">
                  <h3>🏆 Copas da temporada</h3>
                  {CUP_IDS.filter((id) => season.cups[id]).map((id) => {
                    const cup = season.cups[id];
                    const phase = cupPhaseReached(cup, season.clubId);
                    return (
                      <p key={id} className="hint">
                        {cup.name}: campeão <strong>{cup.champion ? teamById[cup.champion].name : "—"}</strong>
                        {phase ? ` · o ${club.name} parou em: ${phase}` : ""}
                      </p>
                    );
                  })}
                  {sd.qualifiers && (
                    <p className="hint">
                      Libertadores do ano que vem: {sd.qualifiers.libertadores.map((id) => teamById[id].name).join(", ")}.
                      {" "}Sul-Americana: {sd.qualifiers.sulAmericana.map((id) => teamById[id].name).join(", ")}.
                    </p>
                  )}
                </div>
              )}
              <div className="final-stats m-only">
                <span>Divisão<strong>Série {division}</strong></span>
                <span>Posição<strong>{myPosition}º</strong></span>
                <span>Pontos<strong>{myRow.points}</strong></span>
                <span>Campanha<strong>{myRow.wins}V {myRow.draws}E {myRow.losses}D</strong></span>
                <span>Gols<strong>{myRow.gf} pró · {myRow.ga} contra</strong></span>
                <span>Patrimônio<strong>{money(season.patrimonio)}</strong></span>
              </div>
              <div className="sobe-desce">
                <div>
                  <h3>⬆️ Subiram para a Série A</h3>
                  {listOf(sd.promotedToA, (id) => sd.viaPlayoff.includes(id) ? "playoff" : "acesso direto")}
                </div>
                <div>
                  <h3>⬇️ Caíram para a Série B</h3>
                  {listOf(sd.relegatedA)}
                </div>
                <div>
                  <h3>⬆️ Subiram para a Série B</h3>
                  {listOf(sd.promotedToB)}
                </div>
                <div>
                  <h3>⬇️ Caíram para a Série C</h3>
                  {listOf(sd.relegatedB)}
                </div>
              </div>
              {sd.playoff && (
                <div className="playoff-box">
                  <h3>🎟️ Playoff de acesso — resultados</h3>
                  {sd.playoff.ties.map((tie) => (
                    <p key={`${tie.better}-${tie.worse}`} className="hint">
                      Ida: {teamById[tie.worse].name} {tie.leg1.homeGoals} x {tie.leg1.awayGoals} {teamById[tie.better].name} · Volta: {teamById[tie.better].name} {tie.leg2.homeGoals} x {tie.leg2.awayGoals} {teamById[tie.worse].name} — subiu o <strong>{teamById[tie.winner].name}</strong>.
                    </p>
                  ))}
                </div>
              )}
              <pre className="summary">{buildSummary()}</pre>
              <div className="actions">
                <button className="primary" onClick={nextSeason}>Começar a próxima temporada na Série {nextDiv}</button>
                <button className="ghost" onClick={shareSummary}>{copied ? "Resumo copiado!" : "Compartilhar / copiar resumo"}</button>
                <button className="ghost" onClick={restart}>Trocar de clube</button>
              </div>
              <StandingsTable teams={season.table} highlightId={season.clubId} division={division} />
            </section>
            );
          })()}

          {!finished && lastMatch && season.phase === "preview" && (
            <section className="panel my-game">
              <h2>Meu último jogo ({season.lastPlayed?.label ?? (season.round > 38 ? "playoff de acesso" : `rodada ${season.round}`)})</h2>
              <ScoreLine match={lastMatch} />
              <p>{club.name} em {myPosition}º na Série {division}, com {myRow.points} pontos na campanha.</p>
            </section>
          )}
        </>
      )}

      {tab === "tabela" && (() => {
        const shown = tableDivision ?? division;
        return (
        <section className="panel">
          <h2>Tabela da Série {shown}</h2>
          <div className="division-toggle" role="group" aria-label="Divisão da tabela">
            {[["A", "Série A"], ["B", "Série B"], ["C", "Série C"]].map(([id, label]) => (
              <button key={id} className={shown === id ? "active" : ""} aria-pressed={shown === id}
                onClick={() => setTableDivision(id)}>{label}{id === division ? " (seu clube)" : ""}</button>
            ))}
          </div>
          <StandingsTable teams={divisionState(season, shown)?.table ?? []}
            highlightId={season.clubId} division={shown} />
        </section>
        );
      })()}

      {tab === "copas" && (
        <CupsPanel season={season} club={club} selected={cupFilter} onSelect={setCupFilter} />
      )}

      {tab === "artilharia" && (() => {
        const shown = statsDivision ?? division;
        const isCup = CUP_IDS.includes(shown);
        const shownStats = isCup ? statsByCup[shown] : statsByDivision[shown];
        const competitionLabel = isCup ? `da ${CUP_NAMES[shown]}` : `da Série ${shown}`;
        return (
        <section className="panel">
          <div className="division-toggle competition-toggle" role="group" aria-label="Competição da artilharia">
            {[["A", "Série A"], ["B", "Série B"], ["C", "Série C"],
              ...CUP_IDS.map((id) => [id, CUP_NAMES[id]])].map(([id, label]) => {
              const mine = id === division
                || season.cups?.[id]?.participants.includes(season.clubId);
              return (
              <button key={id} className={shown === id ? "active" : ""} aria-pressed={shown === id}
                onClick={() => setStatsDivision(id)}>{label}{mine ? " (seu clube)" : ""}</button>
              );
            })}
          </div>
          {isCup && !shownStats ? (
            <p className="hint">
              {season.cups
                ? `A ${CUP_NAMES[shown]} começa no segundo ano da carreira, para quem se classificou na temporada anterior: o G6 da Série A vai para a Libertadores e do 7º ao 12º para a Sul-Americana, com o campeão da Copa do Brasil empurrando a fila. Nesta temporada, a artilharia continental ainda não existe.`
                : "Esta temporada começou antes das copas entrarem no jogo, então a artilharia das copas estreia na próxima temporada."}
            </p>
          ) : (
          <div className="two-col">
            <PlayerList title={`⚽ Artilharia ${competitionLabel}`} rows={shownStats?.scorers ?? []} field="goals" suffix="gols"
              emptyText={isCup ? "Ainda sem gols nesta copa — os artilheiros aparecem aqui conforme as fases forem jogadas." : undefined} />
            <PlayerList title={`🎯 Assistências ${competitionLabel}`} rows={shownStats?.assists ?? []} field="assists" suffix="assist."
              emptyText={isCup ? "Ainda sem assistências nesta copa — elas aparecem aqui conforme as fases forem jogadas." : undefined} />
          </div>
          )}
        </section>
        );
      })()}

      {tab === "elenco" && (
        <section className="panel">
          <h2>Elenco do {club.name}</h2>
          <SquadList club={club} results={season.results} finished={finished}
            medical={medicalNow} health={season.health ?? {}} round={season.round}
            starters={new Set(myLineup?.starters.map(({ player }) => player.name) ?? [])}
            formationLabel={formationById(formationId).label} />
        </section>
      )}

      {tab === "calendario" && (
        <section className="panel">
          <h2>Calendário da Série {division} — jogos do {club.name}</h2>
          <ol className="calendar">
            {fixtures.map((matches, i) => {
              const fixture = matches.find((m) => m.home === season.clubId || m.away === season.clubId);
              const played = season.results[i]?.find((m) => m.home === season.clubId || m.away === season.clubId);
              const oppId = fixture.home === season.clubId ? fixture.away : fixture.home;
              const myGoals = played ? (played.home === season.clubId ? played.homeGoals : played.awayGoals) : null;
              const oppGoals = played ? (played.home === season.clubId ? played.awayGoals : played.homeGoals) : null;
              const resultLetter = played ? (myGoals > oppGoals ? "V" : myGoals < oppGoals ? "D" : "E") : null;
              return (
                <li key={i} className={played ? "played" : i === season.round ? "next" : ""}>
                  <span className="cal-round">{i === 38 ? "Ida" : i === 39 ? "Volta" : `R${i + 1}`}</span>
                  <span className="cal-mobile m-only">
                    {resultLetter
                      ? <i className={`form-${resultLetter.toLowerCase()}`}>{resultLetter}</i>
                      : <i className="form-pending">·</i>}
                    <Crest club={teamById[oppId]} size={26} />
                    <span className="cal-opp">{teamById[oppId].name}<small>{fixture.home === season.clubId ? "em casa" : "fora"}</small></span>
                    <strong className="cal-score">{played ? `${myGoals} x ${oppGoals}` : "—"}</strong>
                  </span>
                  <span className="cal-desktop">
                    {played ? <ScoreLine match={played} compact /> : <span>{teamById[fixture.home].name} x {teamById[fixture.away].name}</span>}
                  </span>
                </li>
              );
            })}
          </ol>
          {season.cups && (
            <>
              <h3>🏆 Jogos de copa do {club.name}</h3>
              <ol className="calendar">
                {CUP_IDS.flatMap((cupId) => {
                  const cup = season.cups[cupId];
                  if (!cup) return [];
                  return cup.stages.flatMap((stage) => stage.ties
                    .filter((t) => t.home === season.clubId || t.away === season.clubId)
                    .map((tie) => {
                      const played = stage.leg === 2 ? tie.leg2 : tie.leg1;
                      const oppId = tie.home === season.clubId ? tie.away : tie.home;
                      return (
                        <li key={`${stage.id}-${tie.id}`} className={played ? "played" : ""}>
                          <span className="cal-round">Copa</span>
                          <span className="cal-mobile m-only">
                            <Crest club={teamById[oppId]} size={26} />
                            <span className="cal-opp">{teamById[oppId].name}<small>{cup.name} · {stage.slotLabel} · depois da rodada {stage.afterRound}</small></span>
                            <strong className="cal-score">{played ? `${played.home === season.clubId ? played.homeGoals : played.awayGoals} x ${played.home === season.clubId ? played.awayGoals : played.homeGoals}` : "—"}</strong>
                          </span>
                          <span className="cal-desktop">
                            {played ? <ScoreLine match={played} compact /> : <span>{teamById[tie.home].name} x {teamById[tie.away].name}</span>}
                            <small> {cup.name} · {stage.slotLabel} · depois da rodada {stage.afterRound}</small>
                          </span>
                        </li>
                      );
                    }));
                })}
              </ol>
            </>
          )}
        </section>
      )}

      {tab === "historico" && <HistoryList history={history} setHistory={setHistory} />}

      <div className="danger-zone">
        {confirmErase ? (
          <>
            <span>Apagar a temporada atual e voltar à escolha de clube? O histórico é preservado.</span>
            <button className="ghost danger" onClick={restart}>Sim, apagar temporada</button>
            <button className="ghost" onClick={() => setConfirmErase(false)}>Cancelar</button>
          </>
        ) : (
          <button className="ghost" onClick={() => setConfirmErase(true)}>Apagar temporada atual</button>
        )}
        <span className="saved-note">Temporada salva automaticamente neste aparelho.</span>
      </div>
      <Footer division={division} info={`${club.name} · Série ${division} · ${season.phase === "final" ? "Temporada encerrada" : season.round >= 38 ? "Playoff de acesso" : `Rodada ${season.round + (season.phase === "preview" ? 1 : 0)} de 38`} · ${myPosition}º lugar · ${myRow.points} pts · Patrimônio ${money(season.patrimonio)} · Moral ${season.morale} · Overall base do elenco ${club.strength + season.bonus}`} />
    </main>
  );
}


// Pré-jogo de copa: confronto, overall em campo, formação e desfalques da
// competição (suspensão da copa + lesão, que vale em tudo).
function CupPreMatch({ cup, stage, tie, clubId, discipline = {}, medical = { injured: {} }, overallInfo = {}, formations = {} }) {
  const side = (id, label) => {
    const club = teamById[id];
    const info = overallInfo[id] ?? {};
    return (
      <div className="prematch-side">
        <Crest club={club} size={72} />
        <strong>{club.name}</strong>
        <span className="prematch-label">{label} · {club.city}</span>
        <span>
          Overall em campo {Math.round(info.inField ?? club.strength)}
          {Math.round(info.drop ?? 0) >= 1 ? ` (base ${club.strength}, −${Math.round(info.drop)} por desfalques)` : ""}
        </span>
        {formations[id] && <span>Formação {formationById(formations[id]).label}</span>}
        {id === clubId && <span className="prematch-label">Seu clube</span>}
      </div>
    );
  };
  const firstLeg = stage.leg === 2 ? tie.leg1 : null;
  return (
    <div className="prematch">
      <div className="matchup prematch-matchup">
        {side(tie.home, "Mandante")}
        <span className="versus">x</span>
        {side(tie.away, "Visitante")}
      </div>
      {firstLeg && (
        <p className="prematch-favorite">
          Jogo de ida: {teamById[firstLeg.home].name} {firstLeg.homeGoals} x {firstLeg.awayGoals} {teamById[firstLeg.away].name}.
          Empate no agregado vai para os pênaltis.
        </p>
      )}
      {[tie.home, tie.away].some((id) => discipline[id]?.length > 0) && (
        <p className="prematch-stakes">
          🟥 Desfalques por suspensão nesta copa:{" "}
          {[tie.home, tie.away]
            .flatMap((id) => (discipline[id] ?? []).map((d) => `${d.name} (${teamById[id].short}, ${d.reason})`))
            .join("; ")}
        </p>
      )}
      {[tie.home, tie.away].some((id) => medical.injured[id]?.length > 0) && (
        <p className="prematch-stakes">
          🚑 Desfalques por lesão:{" "}
          {[tie.home, tie.away]
            .flatMap((id) => (medical.injured[id] ?? []).map((d) => `${d.name} (${teamById[id].short}, lesão ${d.severity}, volta na rodada ${d.returnRound})`))
            .join("; ")}
        </p>
      )}
      <p className="prematch-stakes">🎯 {cup.name} · {stage.slotLabel} — premiação em patrimônio para quem avançar.</p>
    </div>
  );
}

// Aba Copas: filtro por competição (mesmo padrão dos alternadores de
// divisão) e o chaveamento desenhado fase a fase da copa escolhida,
// com grupos continentais, convidados sorteados e campeão. Copa que
// ainda não existe na temporada (continental na primeira temporada da
// carreira, ou temporada migrada de save antigo) mostra a explicação
// em vez de chaveamento vazio.
function CupsPanel({ season, club, selected, onSelect }) {
  const toggle = (
    <div className="division-toggle competition-toggle" role="group" aria-label="Competição das copas">
      {CUP_IDS.map((id) => {
        const mine = season.cups?.[id]?.participants.includes(season.clubId);
        return (
          <button key={id} className={selected === id ? "active" : ""} aria-pressed={selected === id}
            onClick={() => onSelect(id)}>{CUP_NAMES[id]}{mine ? " (seu clube)" : ""}</button>
        );
      })}
    </div>
  );
  if (!season.cups) {
    return (
      <section className="panel">
        <h2>🏆 Copas</h2>
        {toggle}
        <p className="hint">
          Esta temporada começou antes das copas entrarem no jogo, então elas estreiam na próxima:
          Copa do Brasil com os 60 clubes das Séries A, B e C mais 4 convidados regionais sorteados,
          e Libertadores/Sul-Americana para quem se classificar nesta temporada (G6 e 7º–12º da Série A,
          com o campeão da Copa do Brasil empurrando a fila).
        </p>
      </section>
    );
  }
  const selectedCup = season.cups[selected] ?? null;
  const tieLine = (cup, stage, tie) => {
    const played = stage.leg === 2 ? tie.leg2 : tie.leg1;
    const mine = tie.home === season.clubId || tie.away === season.clubId;
    const score = played ? `${played.homeGoals} x ${played.awayGoals}` : "x";
    const pens = tie.pens && stage.leg !== 1
      ? ` · pênaltis ${tie.pens.home} x ${tie.pens.away}` : "";
    const winner = tie.winner && stage.leg !== 1 ? ` → ${teamById[tie.winner].name}` : "";
    return (
      <li key={`${stage.id}-${tie.id}`} className={mine ? "cup-tie mine" : "cup-tie"}>
        <span className="cup-tie-clubs">
          <Crest club={teamById[tie.home]} size={22} /> {teamById[tie.home].name}
          <strong> {score} </strong>
          {teamById[tie.away].name} <Crest club={teamById[tie.away]} size={22} />
        </span>
        <small>{pens}{winner}</small>
      </li>
    );
  };
  const cup = selectedCup;
  const phase = cup ? cupPhaseReached(cup, season.clubId) : null;
  return (
    <section className="panel">
      <h2>🏆 Copas da temporada</h2>
      {toggle}
      <p className="hint">
        Fases intercaladas entre as rodadas do Brasileirão. Jogo de copa cansa e lesiona igual jogo de
        liga; suspensão por cartão vale dentro de cada competição. Premiação em patrimônio por fase —
        continental paga mais que a Copa do Brasil.
      </p>
      {!cup ? (
        <p className="hint">
          A {CUP_NAMES[selected]} começa no segundo ano da carreira, para quem se classificou na
          temporada anterior: o G6 da Série A vai para a Libertadores e do 7º ao 12º para a
          Sul-Americana, com o campeão da Copa do Brasil empurrando a fila. Nesta temporada, só a
          Copa do Brasil está em jogo — termine bem o Brasileirão para garantir a vaga continental.
        </p>
      ) : (
        <div className="cup-box">
          <h3>{cup.name}{cup.champion ? ` — campeão: ${teamById[cup.champion].name} 🏆` : ""}</h3>
          {selected === "copaBrasil" && cup.guests && (
            <p className="hint">64 clubes: os 60 de A+B+C e os convidados regionais sorteados: {cup.guests.map((id) => teamById[id].name).join(", ")}.</p>
          )}
          {cup.brazilians && (
            <p className="hint">Brasileiros classificados: {cup.brazilians.map((id) => teamById[id].name).join(", ")}. Estrangeiros sorteados por força entre os grandes de cada país.</p>
          )}
          {phase
            ? <p className="hint">O {club.name} {cup.champion === season.clubId ? "levantou a taça!" : `está em: ${phase}`}</p>
            : <p className="hint">O {club.name} não disputa esta copa nesta temporada.</p>}
          {cup.groups && (
            <div className="cup-groups">
              {cup.groups.map((_, gi) => (
                <div key={gi} className="cup-group">
                  <h4>Grupo {String.fromCharCode(65 + gi)}</h4>
                  <ol>
                    {groupTable(cup, gi).map((row, i) => (
                      <li key={row.id} className={row.id === season.clubId ? "mine" : ""}>
                        <span>{i + 1}. <Crest club={teamById[row.id]} size={20} /> {teamById[row.id].name}</span>
                        <strong>{row.points} pts</strong>
                        <small>{row.wins}V {row.draws}E {row.losses}D · {row.gf}:{row.ga}</small>
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>
          )}
          {cup.stages.map((stage) => (
            <div key={stage.id} className="cup-stage">
              <h4>{stage.slotLabel} <small>· depois da rodada {stage.afterRound}{stage.done ? " · encerrada" : ""}</small></h4>
              {stage.ties.length ? (
                <ul className="cup-ties">{stage.ties.map((tie) => tieLine(cup, stage, tie))}</ul>
              ) : (
                <p className="hint">Confrontos definidos quando a fase anterior fechar.</p>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// Painel da atualização 0.2: escolha da formação + campo com os 11
// titulares. O jogo monta o 11 automático (suspenso fora, reserva entra);
// tocar num titular abre as opções de troca por reserva do mesmo setor.
// A escolha fica salva na temporada e persiste entre rodadas.
function LineupPanel({ club, lineup, formationId, selectedSlot, setSelectedSlot, hasOverrides, onFormation, onSwap, onSwapStarters, onReset, suspended = [], injured = [], health = {} }) {
  if (!lineup) return null;
  const formation = formationById(formationId);
  const bySlot = new Map(lineup.starters.map(({ slot, player }) => [slot.key, player]));
  const selected = lineup.starters.find(({ slot }) => slot.key === selectedSlot) ?? null;
  const options = selected ? swapOptions(club, lineup, selected.slot.key) : [];
  const teamOverall = lineupOverall(club, lineup);
  // Facilitador de descanso (pedido do William): titulares cansados
  // (desgaste 55%+, mesmo limiar do aviso no campo) com o reserva
  // descansado DA POSIÇÃO EXATA da vaga que entraria num clique só —
  // nome, posição, overall e desgaste de quem entra aparecem no botão,
  // antes de clicar. Sem reserva descansado da posição, a linha explica
  // e não troca ninguém (nada de improvisar lateral de zagueiro).
  const wearByName = health?.[club.id] ?? {};
  const wornStarters = lineup.starters
    .map(({ slot, player }) => ({
      slot, player,
      wear: wearOf(health, club.id, player.name),
      candidate: restSwapCandidate(club, lineup, slot.key, wearByName),
    }))
    .filter(({ wear }) => wear >= REST_WEAR_THRESHOLD)
    .sort((a, b) => b.wear - a.wear);
  return (
    <div className="lineup-panel">
      <h3>Escalação e formação <span className="version-badge">atualização 0.4</span></h3>
      <p className="hint">
        O jogo monta os 11 melhores disponíveis no {formation.label}. Toque num titular para trocar
        por um reserva do mesmo setor, ou toque em outro titular para os dois trocarem de posição
        (ex.: meia ↔ volante). Suspenso e lesionado saem do time automaticamente — e quem
        joga toda rodada acumula desgaste e corre mais risco de lesão: rodízio é estratégia.
      </p>
      <p className="lineup-overall">
        Overall do time em campo: <strong>{teamOverall.toFixed(1).replace(".", ",")}</strong>
        <span> média dos 11 titulares · overall base do elenco {club.strength}</span>
      </p>
      <div className="formation-picker" role="group" aria-label="Escolha a formação">
        {FORMATIONS.map((f) => (
          <button key={f.id} className={f.id === formationId ? "formation-btn active" : "formation-btn"}
            aria-pressed={f.id === formationId} onClick={() => onFormation(f.id)}>
            <strong>{f.label}</strong>
          </button>
        ))}
      </div>
      <div className="lineup-layout">
        <div className="pitch" aria-label={`Time titular do ${club.name} no ${formation.label}`}>
          {formation.lines.map((line, i) => (
            <div className="pitch-line" key={i}>
              {line.map((slot) => {
                const player = bySlot.get(slot.key);
                if (!player) return null;
                return (
                  <button key={slot.key}
                    className={selectedSlot === slot.key ? "pitch-player selected" : selected ? "pitch-player swap-target" : "pitch-player"}
                    aria-pressed={selectedSlot === slot.key}
                    aria-label={selected && selectedSlot !== slot.key
                      ? `${slot.pos}: ${player.name}, overall ${playerOverall(club, player)}. Toque para trocar de posição com ${selected.player.name}.`
                      : `${slot.pos}: ${player.name}, overall ${playerOverall(club, player)}. Toque para trocar por um reserva do mesmo setor ou por outro titular.`}
                    onClick={() => {
                      if (selected && selectedSlot !== slot.key) {
                        onSwapStarters(selected.slot.key, selected.player.name, slot.key, player.name);
                      } else {
                        setSelectedSlot(selectedSlot === slot.key ? null : slot.key);
                      }
                    }}>
                    <span className="pitch-pos">{slot.pos} · {playerOverall(club, player)}</span>
                    <span className="pitch-name">{player.name}</span>
                    {wearOf(health, club.id, player.name) >= 55 && (
                      <span className="pitch-wear">🔋 desgaste {wearOf(health, club.id, player.name)}%</span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="lineup-side">
          {suspended.length > 0 && (
            <p className="lineup-suspended">
              🟥 Fora por suspensão: {suspended.map((d) => d.name).join(", ")} — o reserva do setor entrou automaticamente.
            </p>
          )}
          {injured.length > 0 && (
            <p className="lineup-injured">
              🚑 No departamento médico: {injured.map((d) => `${d.name} (lesão ${d.severity}, volta na rodada ${d.returnRound})`).join(", ")} — o reserva do setor entrou automaticamente.
            </p>
          )}
          {wornStarters.length > 0 && (
            <div className="rest-box">
              <h4>🔋 Descanso rápido</h4>
              <p className="hint">Titular cansado descansa com um clique e entra o reserva mais descansado da mesma posição:</p>
              <div className="rest-options">
                {wornStarters.map(({ slot, player, wear, candidate }) => candidate ? (
                  <button key={slot.key} className="rest-option"
                    aria-label={`Descansar ${player.name} (${slot.pos}), desgaste ${wear}%. Entra ${candidate.name} (${candidate.pos}), overall ${playerOverall(club, candidate)}, desgaste ${wearOf(health, club.id, candidate.name)}%.`}
                    onClick={() => onSwap(slot.key, candidate.name, player.name)}>
                    <span>⇄ Descansar <strong>{player.name}</strong> ({slot.pos} · {wear}%)</span>
                    <span className="rest-in">entra {candidate.name} ({candidate.pos}) · overall {playerOverall(club, candidate)} · desgaste {wearOf(health, club.id, candidate.name)}%</span>
                  </button>
                ) : (
                  <p key={slot.key} className="rest-none">
                    {player.name} ({slot.pos} · {wear}%) — sem reserva descansado da posição {exactPositionOfSlot(slot)} para descansar agora. Troca manual continua livre, tocando no titular no campo.
                  </p>
                ))}
              </div>
            </div>
          )}
          {selected ? (
            <div className="swap-box">
              <h4>Trocar {selected.player.name} ({selected.slot.pos} · overall {playerOverall(club, selected.player)})</h4>
              <p className="hint">Toque em outro titular no campo para os dois trocarem de posição, ou escolha um reserva do setor {SECTOR_LABELS[selected.slot.sector].toLowerCase()}:</p>
              {options.length === 0 ? (
                <p className="hint">Nenhum reserva disponível neste setor.</p>
              ) : (
                <div className="swap-options">
                  {options.map((p) => (
                    <button key={p.name} className="swap-option" onClick={() => onSwap(selected.slot.key, p.name, selected.player.name)}>
                      <span className="squad-pos">{p.pos}</span>
                      <span>{p.name}</span>
                      <span className="swap-overall">overall {playerOverall(club, p)}</span>
                      <span className="swap-wear">desgaste {wearOf(health, club.id, p.name)}%</span>
                    </button>
                  ))}
                </div>
              )}
              <button className="ghost small" onClick={() => setSelectedSlot(null)}>Cancelar</button>
            </div>
          ) : (
            <p className="hint">Toque num titular no campo para ver quem pode entrar no lugar dele. Quem está no banco só entra como substituto no segundo tempo; gol, assistência e cartão são de quem começa jogando. Titular desgastado rende um pouquinho menos e tem mais risco de lesão — descansar uma rodada recupera.</p>
          )}
          {hasOverrides && (
            <button className="ghost small" onClick={onReset}>Restaurar o 11 automático</button>
          )}
          <p className="hint">Banco: {lineup.bench.map((p) => p.name).join(", ") || "—"}</p>
        </div>
      </div>
    </div>
  );
}

function Footer({ info, division = "A" }) {
  return (
    <footer>
      <ZoneLegend className="footer-legend" division={division} />
      {info && <p className="footer-info">{info}</p>}
      <p>Mini Manager Brasileirão — jogo de fã, sem afiliação com clubes ou federações. Escudos e nomes pertencem aos seus donos.</p>
      <p className="signature">Criado por <strong>WilliamWieserCoder</strong></p>
      <p className="signature-links">
        <a href="https://www.linkedin.com/in/william-kurrle-de-freitas-wieser-65ba2b244/" target="_blank" rel="noreferrer">LinkedIn</a>
        <span aria-hidden="true">·</span>
        <a href="https://github.com/WilliamWieserCoder" target="_blank" rel="noreferrer">GitHub</a>
      </p>
    </footer>
  );
}

function PreMatchPanel({ fixture, table, results, round, discipline = {}, formations = {}, medical = { injured: {}, returning: {} }, overallInfo = {}, division = "A" }) {
  const info = preMatchInfo({ fixture, table, results, round, overallInfo, division });
  const side = ({ club, position, row, form, zone, overall, overallDrop }, label) => (
    <div className="prematch-side">
      <Crest club={club} size={72} />
      <strong>{club.name}</strong>
      <span className="prematch-label">{label} · {club.city}</span>
      <span>{info.played === 0 ? "Estreia no campeonato" : `${position}º lugar · ${row.points} pts · ${zone}`}</span>
      <span>
        Overall em campo {Math.round(overall)}
        {Math.round(overallDrop) >= 1 ? ` (base ${club.strength}, −${Math.round(overallDrop)} por desfalques)` : ""}
        {info.played > 0 ? ` · ${row.gf} gols pró, ${row.ga} contra` : ""}
      </span>
      {formations[club.id] && <span>Formação {formationById(formations[club.id]).label}</span>}
      {form.length > 0 && (
        <span className="form-badges" aria-label={`Últimos resultados do ${club.name}: ${form.join(", ")}`}>
          {form.map((r, i) => <i key={i} className={`form-${r.toLowerCase()}`}>{r}</i>)}
        </span>
      )}
    </div>
  );
  return (
    <div className="prematch">
      {info.classic && <p className="prematch-classic">🔥 É dia de {info.classic}!</p>}
      <div className="matchup prematch-matchup">
        {side(info.home, "Mandante")}
        <span className="versus">x</span>
        {side(info.away, "Visitante")}
      </div>
      <p className="prematch-favorite">{info.favoriteText}</p>
      {info.curiosities.length > 0 && (
        <ul className="prematch-curiosities">
          {info.curiosities.map((c, i) => <li key={i}>💡 {c}</li>)}
        </ul>
      )}
      {[info.home.club, info.away.club].some((c) => discipline[c.id]?.length > 0) && (
        <p className="prematch-stakes">
          🟥 Desfalques por suspensão:{" "}
          {[info.home.club, info.away.club]
            .flatMap((c) => (discipline[c.id] ?? []).map((d) => `${d.name} (${c.short}, ${d.reason})`))
            .join("; ")}
        </p>
      )}
      {[info.home.club, info.away.club].some((c) => medical.injured[c.id]?.length > 0) && (
        <p className="prematch-stakes">
          🚑 Desfalques por lesão:{" "}
          {[info.home.club, info.away.club]
            .flatMap((c) => (medical.injured[c.id] ?? []).map((d) => `${d.name} (${c.short}, lesão ${d.severity}, volta na rodada ${d.returnRound})`))
            .join("; ")}
        </p>
      )}
      {[info.home.club, info.away.club].some((c) => medical.returning[c.id]?.length > 0) && (
        <p className="prematch-stakes">
          ✅ Voltando de lesão nesta rodada:{" "}
          {[info.home.club, info.away.club]
            .flatMap((c) => (medical.returning[c.id] ?? []).map((d) => `${d.name} (${c.short})`))
            .join("; ")}
        </p>
      )}
      <p className="prematch-stakes">🎯 {info.stakes}</p>
    </div>
  );
}

function ScoreLine({ match, compact }) {
  const home = teamById[match.home], away = teamById[match.away];
  return (
    <span className={compact ? "score compact" : "score"}>
      <Crest club={home} size={compact ? 20 : 28} /> {home.name} <strong>{match.homeGoals} x {match.awayGoals}</strong> {away.name} <Crest club={away} size={compact ? 20 : 28} />
    </span>
  );
}

// Estatísticas da partida agrupadas por tema. A posse de bola NÃO entra
// nesta lista: ela já é a apresentação de destaque (percentuais + barra
// nas cores dos clubes) no topo do cartão de estatísticas — uma vez só.
const STAT_GROUPS = [
  ["Ataque", [
    ["shots", "Finalizações"], ["onTarget", "No alvo"],
    ["xg", "Gols esperados (xG)"], ["bigChances", "Grandes chances"],
    ["touchesBox", "Toques na área"], ["corners", "Escanteios"],
    ["offsides", "Impedimentos"],
  ]],
  ["Passe e duelos", [
    ["passes", "Passes"], ["passAcc", "Precisão de passe"],
    ["finalThird", "Passes no terço final"], ["duels", "Duelos vencidos"],
  ]],
  ["Defesa", [
    ["saves", "Defesas do goleiro"], ["tackles", "Desarmes"],
    ["interceptions", "Interceptações"], ["clearances", "Cortes"],
    ["fouls", "Faltas"],
  ]],
];

// Nesses itens, número menor é melhor (o destaque vai para quem fez menos).
const STAT_LOWER_BETTER = new Set(["offsides", "fouls"]);

const formatStat = (key, value) => {
  if (value == null) return "—";
  if (key === "xg") return Number(value).toFixed(2).replace(".", ",");
  if (key === "passAcc") return `${value}%`;
  return value;
};

function MatchReport({ match, clubId, round, position, points, history, continueLabel, onContinue, note, division = "A", title = null }) {
  const home = teamById[match.home], away = teamById[match.away];
  const mineHome = match.home === clubId;
  const myGoals = mineHome ? match.homeGoals : match.awayGoals;
  const oppGoals = mineHome ? match.awayGoals : match.homeGoals;
  const opp = mineHome ? away : home;
  const myOverall = match.overalls?.[mineHome ? "home" : "away"] ?? teamById[clubId].strength;
  const oppOverall = match.overalls?.[mineHome ? "away" : "home"] ?? opp.strength;
  const headline = myGoals > oppGoals
    ? (myOverall + 8 < oppOverall ? "Zebra! O gigante caiu." : "Vitória!")
    : myGoals < oppGoals
      ? (myOverall > oppOverall + 8 ? "Tropeço inesperado." : "Derrota.")
      : "Empate.";
  // Goleiro que mais agarrou: vem da simulação; em saves antigos (sem o
  // campo), deriva das defesas nas estatísticas + goleiro titular do elenco.
  const goalkeeper = match.goalkeeper ?? (() => {
    const keeperOf = (club) => club.players.find((p) => p.pos === "GOL")?.name ?? `Goleiro do ${club.name}`;
    const list = [
      { name: keeperOf(home), teamId: home.id, saves: match.stats?.home?.saves ?? 0 },
      { name: keeperOf(away), teamId: away.id, saves: match.stats?.away?.saves ?? 0 },
    ].sort((a, b) => b.saves - a.saves);
    return { ...list[0], otherSaves: list[1].saves, tied: list[0].saves === list[1].saves };
  })();
  // Líder de assistências da partida: vem da simulação; em saves antigos
  // (sem o campo), deriva dos eventos de gol guardados. Null = sem
  // assistências no jogo (0 a 0 ou gols sem assistência).
  const assists = match.assistLeader !== undefined ? match.assistLeader : assistLeader(match.events);
  // Expulsos de cada clube, para constar junto aos gols ao lado do placar
  // (como nas súmulas). Deriva dos cartões salvos: vermelho direto ou por
  // 2º amarelo; em saves antigos, dois amarelos do mesmo jogador sem
  // vermelho registrado também contam como expulsão no minuto do segundo.
  const expulsionsOf = (teamId) => {
    const cards = (match.cards ?? []).filter((c) => c.teamId === teamId);
    const result = cards
      .filter((c) => c.type === "vermelho")
      .map((c) => ({ minute: c.minute, name: c.player, secondYellow: !!c.secondYellow }));
    const yellows = {};
    for (const c of cards.filter((c) => c.type === "amarelo")) {
      (yellows[c.player] ??= []).push(c.minute);
    }
    for (const [name, minutes] of Object.entries(yellows)) {
      if (minutes.length >= 2 && !result.some((r) => r.name === name)) {
        result.push({ minute: minutes.sort((a, b) => a - b)[1], name, secondYellow: true });
      }
    }
    return result.sort((a, b) => a.minute - b.minute);
  };
  // Gols e expulsões do clube em ordem cronológica, para a súmula do placar.
  const scorelineOf = (teamId) => [
    ...match.events.filter((e) => e.teamId === teamId)
      .map((e) => ({ minute: e.minute, kind: "gol", name: e.scorer, assist: e.assist })),
    ...expulsionsOf(teamId).map((r) => ({ ...r, kind: "expulso" })),
  ].sort((a, b) => a.minute - b.minute);
  const timeline = [
    ...match.events.map((e) => ({ minute: e.minute, text: `⚽ ${e.scorer} (${teamById[e.teamId].short})${e.assist ? ` — assistência de ${e.assist}` : ""}` })),
    ...match.cards.map((c) => ({ minute: c.minute, text: `${c.type === "vermelho" ? "🟥" : "🟨"} ${c.player} (${teamById[c.teamId].short})${c.secondYellow ? (c.type === "vermelho" ? " — expulso pelo 2º amarelo" : " — 2º amarelo") : ""}` })),
    ...match.subs.map((s) => ({ minute: s.minute, text: `🔁 Substituição no ${teamById[s.teamId].name}: entra ${s.player}` })),
    ...(match.injuries ?? []).map((inj) => ({ minute: inj.minute, text: `🚑 ${inj.player} (${teamById[inj.teamId].short}) ${inj.detail ?? "sentiu uma lesão"} e saiu machucado${inj.subIn ? ` — entra ${inj.subIn}` : ""}. Lesão ${inj.severity}: fora por ${inj.roundsOut} ${inj.roundsOut === 1 ? "rodada" : "rodadas"}.` })),
  ].sort((a, b) => a.minute - b.minute);

  return (
    <section className="panel report">
      <div className="report-head">
        <h2>{title ?? (round === 39 ? "Playoff de acesso · ida" : round === 40 ? "Playoff de acesso · volta" : `Série ${division} · Rodada ${round}`)} — {headline}</h2>
        {continueLabel && <button className="primary" onClick={onContinue}>{continueLabel}</button>}
      </div>
      {note && <p className="hint">{note}</p>}
      {match.formations && (
        <p className="hint formations-line">
          Formações: {home.name} no {formationById(match.formations.home).label} · {away.name} no {formationById(match.formations.away).label}
        </p>
      )}
      <div className="matchup score-big">
        <div>
          <Crest club={home} size={92} /><strong>{home.name}</strong>
          <span className="score-goals m-only">
            {scorelineOf(match.home).map((e, i) => (
              <span key={i} className={e.kind === "expulso" ? "expelled" : undefined}>
                {e.kind === "gol" ? `⚽ ${e.name} ${e.minute}'` : `🟥 ${e.name} ${e.minute}'${e.secondYellow ? " (2º amarelo)" : ""}`}
              </span>
            ))}
          </span>
        </div>
        <span className="big-score">{match.homeGoals}<span className="big-score-x">x</span>{match.awayGoals}</span>
        <div>
          <Crest club={away} size={92} /><strong>{away.name}</strong>
          <span className="score-goals m-only">
            {scorelineOf(match.away).map((e, i) => (
              <span key={i} className={e.kind === "expulso" ? "expelled" : undefined}>
                {e.kind === "gol" ? `⚽ ${e.name} ${e.minute}'` : `🟥 ${e.name} ${e.minute}'${e.secondYellow ? " (2º amarelo)" : ""}`}
              </span>
            ))}
          </span>
        </div>
      </div>
      <p className="fulltime-pill m-only">Fim de jogo</p>
      {(() => {
        const narrative = match.narrative ?? matchNarrative(match, { clubId, round, position, points, history, division });
        return narrative?.length ? (
          <div className="match-narrative" style={{ "--club": teamById[clubId].color }}>
            <h3>🗞️ A crônica do jogo</h3>
            {narrative.map((p, i) => <p key={i}>{p}</p>)}
          </div>
        ) : null;
      })()}
      <div className="match-highlights">
        <div className="highlight-card">
          <span className="highlight-label">⭐ Jogador da partida</span>
          <strong className="highlight-name">{match.bestPlayer.name}</strong>
          <span className="highlight-club"><Crest club={teamById[match.bestPlayer.teamId]} size={20} /> {teamById[match.bestPlayer.teamId].name}</span>
          <span className="highlight-value">Nota {String(match.bestPlayer.rating).replace(".", ",")}</span>
        </div>
        <div className="highlight-card">
          <span className="highlight-label">🧤 Goleiro que mais agarrou</span>
          <strong className="highlight-name">{goalkeeper.name}</strong>
          <span className="highlight-club"><Crest club={teamById[goalkeeper.teamId]} size={20} /> {teamById[goalkeeper.teamId].name}</span>
          <span className="highlight-value">{goalkeeper.saves} {goalkeeper.saves === 1 ? "defesa" : "defesas"}{goalkeeper.tied ? " (empate entre os goleiros)" : ""}</span>
        </div>
        <div className="highlight-card">
          <span className="highlight-label">🎯 Líder de assistências</span>
          {assists ? (
            <>
              {assists.leaders.slice(0, 3).map((leader) => (
                <span className="highlight-leader" key={`${leader.teamId}:${leader.name}`}>
                  <strong className="highlight-name">{leader.name}</strong>
                  <span className="highlight-club"><Crest club={teamById[leader.teamId]} size={20} /> {teamById[leader.teamId].name}</span>
                </span>
              ))}
              {assists.leaders.length > 3 && (
                <span className="highlight-club">e mais {assists.leaders.length - 3} empatados</span>
              )}
              <span className="highlight-value">
                {assists.assists} {assists.assists === 1 ? "assistência" : "assistências"}
                {assists.leaders.length > 1 ? " (empate)" : ""}
              </span>
            </>
          ) : (
            <>
              <strong className="highlight-name">—</strong>
              <span className="highlight-club">Nenhum gol saiu de assistência</span>
              <span className="highlight-value">Sem assistências nesta partida</span>
            </>
          )}
        </div>
      </div>
      <div className="goals-list">
        {[match.home, match.away].map((teamId) => (
          <div key={teamId}>
            {scorelineOf(teamId).map((e, i) => (
              <p key={i} className={e.kind === "expulso" ? "expelled" : undefined}>
                {e.kind === "gol"
                  ? `⚽ ${e.name} ${e.minute}'${e.assist ? ` (assist. ${e.assist})` : ""}`
                  : `🟥 ${e.name} ${e.minute}'${e.secondYellow ? " (expulso pelo 2º amarelo)" : " (expulso)"}`}
              </p>
            ))}
          </div>
        ))}
      </div>
      <div className="stats-card">
        <div className="stats-head">
          <span className="stats-club"><Crest club={home} size={26} /> {home.short}</span>
          <h3>Estatísticas da partida</h3>
          <span className="stats-club"><Crest club={away} size={26} /> {away.short}</span>
        </div>
        {/* Posse de bola: apresentação única, em destaque no topo do cartão. */}
        <div className="possession-block">
          <div className="possession-labels">
            <strong className={match.stats.home.possession >= match.stats.away.possession ? "lead" : undefined}>
              {match.stats.home.possession}%
            </strong>
            <span>Posse de bola</span>
            <strong className={match.stats.away.possession > match.stats.home.possession ? "lead" : undefined}>
              {match.stats.away.possession}%
            </strong>
          </div>
          <div
            className="possession"
            role="img"
            aria-label={`Posse de bola: ${home.name} ${match.stats.home.possession}%, ${away.name} ${match.stats.away.possession}%`}
          >
            <span style={{ width: `${match.stats.home.possession}%`, background: home.color }} />
            <span style={{ width: `${match.stats.away.possession}%`, background: away.color }} />
          </div>
        </div>
        {STAT_GROUPS.map(([group, rows]) => (
          <div className="stat-group-block" key={group}>
            <h4 className="stat-group">{group}</h4>
            <div className="stats">
              {rows.map(([key, label]) => {
                const h = match.stats.home[key], a = match.stats.away[key];
                const max = Math.max(h ?? 0, a ?? 0) || 1;
                const lowerBetter = STAT_LOWER_BETTER.has(key);
                const homeLead = h !== a && (lowerBetter ? h < a : h > a);
                const awayLead = h !== a && (lowerBetter ? a < h : a > h);
                return (
                  <div className="stat-row" key={key}>
                    <strong className={homeLead ? "lead" : undefined}>{formatStat(key, h)}</strong>
                    <div className="stat-mid">
                      <span>{label}</span>
                      <div className="stat-bars" aria-hidden="true">
                        <span className="stat-track home">
                          <i style={{ width: `${((h ?? 0) / max) * 100}%`, background: home.color }} />
                        </span>
                        <span className="stat-track away">
                          <i style={{ width: `${((a ?? 0) / max) * 100}%`, background: away.color }} />
                        </span>
                      </div>
                    </div>
                    <strong className={awayLead ? "lead" : undefined}>{formatStat(key, a)}</strong>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <h3>Linha do tempo</h3>
      <ul className="timeline">
        {timeline.map((item, i) => <li key={i}><span>{item.minute}'</span>{item.text}</li>)}
      </ul>
      {continueLabel && <button className="primary big" onClick={onContinue}>{continueLabel}</button>}
    </section>
  );
}

// Elenco do clube escolhido, ordenado por posição, com a situação
// disciplinar derivada dos cartões salvos: amarelos acumulados na série
// atual (2 = pendurado, a um do 3º que suspende), suspenso para a próxima
// rodada com o motivo, ou limpo. Gols e assistências da temporada ajudam a
// conhecer o elenco. Sem campo novo no save — tudo derivado dos resultados.
const SQUAD_GROUPS = [["GOL", "Goleiros"], ["LD", "Laterais-direitos"], ["ZAG", "Zagueiros"], ["LE", "Laterais-esquerdos"], ["VOL", "Volantes"], ["MEI", "Meias"], ["PON", "Pontas"], ["ATA", "Atacantes"]];

function SquadList({ club, results, finished, starters = new Set(), formationLabel = null, medical = { injured: {}, returning: {} }, health = {}, round = 0 }) {
  const { suspended, yellowSeries } = disciplineStateForNextRound(results);
  const suspendedByName = new Map((suspended[club.id] ?? []).map((d) => [d.name, d.reason]));
  const yellows = yellowSeries[club.id] ?? {};
  const numbers = new Map(club.players.map((p) => [p.name, { goals: 0, assists: 0 }]));
  for (const round of results) for (const m of round) for (const e of m.events ?? []) {
    if (e.teamId !== club.id) continue;
    if (numbers.has(e.scorer)) numbers.get(e.scorer).goals++;
    if (e.assist && numbers.has(e.assist)) numbers.get(e.assist).assists++;
  }
  const pendurados = club.players.filter((p) => !suspendedByName.has(p.name) && (yellows[p.name] ?? 0) >= 2).length;
  const suspensos = suspendedByName.size;
  // 0.3: departamento médico e desgaste individual.
  const injuredList = finished ? [] : (medical.injured[club.id] ?? []);
  const injuredByName = new Map(injuredList.map((d) => [d.name, d]));
  const returningList = finished ? [] : (medical.returning[club.id] ?? []);
  return (
    <div className="squad">
      <p className="hint squad-summary">
        {suspensos || pendurados
          ? `${suspensos ? `🟥 ${suspensos} suspenso${suspensos > 1 ? "s" : ""}` : ""}${suspensos && pendurados ? " · " : ""}${pendurados ? `🟨🟨 ${pendurados} pendurado${pendurados > 1 ? "s" : ""}` : ""} — 3 amarelos acumulados ou expulsão tiram o jogador da rodada seguinte.`
          : "Ninguém pendurado ou suspenso. 🟨 3 amarelos acumulados ou expulsão tiram o jogador da rodada seguinte."}
      </p>
      {formationLabel && !finished && (
        <p className="hint squad-summary">⭐ = titular no {formationLabel} para a próxima rodada (suspenso e lesionado saem do 11 automaticamente).</p>
      )}
      <p className="hint squad-summary">O número ao lado de cada jogador é o <strong>overall</strong> dele — e o overall do time em campo é a média dos 11 titulares. Overall base do elenco: {club.strength}.</p>
      {!finished && (
        <div className="medical-box">
          <h3>🚑 Departamento médico <span className="version-badge">atualização 0.3</span></h3>
          {injuredList.length === 0 && returningList.length === 0 ? (
            <p className="hint">Ninguém no departamento médico. Lesão leve tira 1–2 rodadas, moderada 3–5 e grave 6–8 — ninguém fica o campeonato inteiro fora.</p>
          ) : (
            <ul className="medical-list">
              {injuredList.map((d) => (
                <li key={d.name}>
                  🚑 <strong>{d.name}</strong> — lesão {d.severity}, fora por mais {d.remaining} {d.remaining === 1 ? "rodada" : "rodadas"} (volta na rodada {d.returnRound})
                </li>
              ))}
              {returningList.map((d) => (
                <li key={d.name}>✅ <strong>{d.name}</strong> — recuperado, volta a ficar à disposição na rodada {round + 1}</li>
              ))}
            </ul>
          )}
          <p className="hint">🔋 Desgaste: quem joga toda rodada acumula desgaste, rende um pouquinho menos e tem mais risco de lesão — e a pressão total perde força com o time cansado. Descansar uma rodada recupera bastante.</p>
        </div>
      )}
      {SQUAD_GROUPS.map(([pos, label]) => {
        const group = club.players.filter((p) => p.pos === pos)
          .sort((a, b) => (a.bench ? 1 : 0) - (b.bench ? 1 : 0) || b.weight - a.weight);
        if (!group.length) return null;
        return (
          <div key={pos} className="squad-group">
            <h3>{label}</h3>
            <ul className="squad-list">
              {group.map((p) => {
                const reason = suspendedByName.get(p.name);
                const series = yellows[p.name] ?? 0;
                const n = numbers.get(p.name);
                const injury = injuredByName.get(p.name);
                const wear = wearOf(health, club.id, p.name);
                const state = injury ? "lesionado" : reason ? "suspenso" : series >= 2 ? "pendurado" : series === 1 ? "amarelo" : "limpo";
                return (
                  <li key={p.name} className={`squad-row ${state}`}>
                    <span className="squad-pos">{p.pos}</span>
                    <span className="squad-name">{starters.has(p.name) && !finished ? "⭐ " : ""}{p.name}{starters.has(p.name) && !finished ? " (titular)" : p.bench ? " (reserva)" : ""}
                      {(n.goals > 0 || n.assists > 0) && (
                        <small>{n.goals > 0 ? `⚽ ${n.goals} gol${n.goals > 1 ? "s" : ""}` : ""}{n.goals > 0 && n.assists > 0 ? " · " : ""}{n.assists > 0 ? `🎯 ${n.assists} assist.` : ""}</small>
                      )}
                      {!finished && (
                        <small className={wear >= 55 ? "wear-high" : undefined}>🔋 desgaste {wear}% ({wearLabel(wear)})</small>
                      )}
                    </span>
                    <span className="squad-overall" title={`Overall de ${p.name}`}>{playerOverall(club, p)}</span>
                    <span className={`squad-badge ${state}`}>
                      {injury
                        ? `🚑 Lesionado (${injury.severity}) — volta na rodada ${injury.returnRound}`
                        : reason
                        ? `🟥 ${finished ? "Suspenso ao fim da temporada" : "Suspenso na próxima rodada"} (${reason})${series ? ` · volta com ${series} amarelo${series > 1 ? "s" : ""}` : ""}`
                        : series >= 2
                          ? `🟨🟨 ${series} amarelos — pendurado`
                          : series === 1
                            ? "🟨 1 amarelo"
                            : "Limpo"}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

function PlayerList({ title, rows, field, suffix, emptyText }) {
  return (
    <div>
      <h2>{title}</h2>
      {rows.length === 0 ? <p className="hint">{emptyText ?? "Ainda sem registros — jogue a primeira rodada."}</p> : (
        <ol className="players">
          {rows.map((p, i) => (
            <li key={`${p.teamId}-${p.name}`}>
              <span>{i + 1}.</span>
              <Crest club={teamById[p.teamId]} size={22} />
              <span className="player-name">{p.name} <small>({teamById[p.teamId].tableName ?? teamById[p.teamId].name})</small></span>
              <strong>{p[field]} {suffix}</strong>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function HistoryList({ history, setHistory }) {
  const titles = history.filter((h) => (h.division ?? "A") === "A" && h.position === 1).length;
  const accesses = history.filter((h) => h.outcome === "acesso" || h.outcome === "acesso-b").length;
  const relegations = history.filter((h) => h.outcome === "rebaixado" || h.outcome === "rebaixado-b").length;
  const libertadores = history.filter((h) => (h.division ?? "A") === "A" && h.position <= 6).length;
  const cupTitles = history.reduce((sum, h) => sum + Object.values(h.cups ?? {})
    .filter((c) => c.phase === "Campeão").length, 0);
  const best = history.length ? Math.min(...history.map((h) => h.position)) : null;
  const avg = history.length ? (history.reduce((s, h) => s + h.points, 0) / history.length).toFixed(1).replace(".", ",") : null;
  return (
    <section className="panel">
      <h2>Histórico de temporadas</h2>
      {history.length === 0 ? <p className="hint">Nenhuma temporada concluída ainda. Termine as 38 rodadas e ela fica guardada aqui, mesmo ao reiniciar.</p> : (
        <>
          <p className="hint">{history.length} temporada(s) · {titles} título(s) da Série A · {accesses} acesso(s) · {relegations} rebaixamento(s) · {libertadores} vaga(s) na Libertadores · {cupTitles} título(s) de copa · melhor posição: {best}º · média de {avg} pontos.</p>
          <ul className="history">
            {history.map((h) => (
              <li key={h.id}>
                <Crest club={teamById[h.clubId]} size={30} />
                <div>
                  <strong>{teamById[h.clubId].name} — Série {h.division ?? "A"}, {h.position}º lugar, {h.points} pts{h.outcome === "acesso" || h.outcome === "acesso-b" ? " · ⬆️ acesso" : h.outcome === "rebaixado" || h.outcome === "rebaixado-b" ? " · ⬇️ rebaixado" : h.outcome?.startsWith("campeao") ? " · 🏆 campeão" : ""}</strong>
                  <span>{h.wins}V {h.draws}E {h.losses}D · campeão da Série {h.division ?? "A"}: {teamById[h.championId].name} · {new Date(h.date).toLocaleDateString("pt-BR")}</span>
                  {h.cups && Object.entries(h.cups).map(([cupId, c]) => (
                    <span key={cupId}>{{ copaBrasil: "Copa do Brasil", libertadores: "Libertadores", sulAmericana: "Sul-Americana" }[cupId]}: campeão {c.champion ? teamById[c.champion].name : "—"}{c.phase ? ` · parou em: ${c.phase}` : ""}</span>
                  ))}
                  {h.summary && <details><summary>Ver resumo completo</summary><pre className="summary">{h.summary}</pre></details>}
                </div>
                <button className="ghost small" onClick={() => setHistory(history.filter((x) => x.id !== h.id))}>Excluir</button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
