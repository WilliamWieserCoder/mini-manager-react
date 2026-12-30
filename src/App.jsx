import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { teams as CLUBS_A, serieBTeams as CLUBS_B, teamById } from "./data/teams.js";
import { StandingsTable } from "./components/StandingsTable";
import { ZoneLegend } from "./components/ZoneLegend";
import { Crest } from "./components/Crest";
import { LiveMatch } from "./components/LiveMatch";
import {
  TACTICS, DECISIONS, DECISIONS_ENABLED, buildFixtures, emptyTable, simulateMatch,
  applyResult, sortTable, playerStats, money, initialPatrimonio, clamp, assistLeader,
  disciplineForNextRound, disciplineStateForNextRound,
  medicalStateForNextRound, updateHealth, wearOf, wearLabel, averageWear, pressureEfficiency,
} from "./logic/simulate.js";
import { matchNarrative } from "./logic/narrative.js";
import { FORMATIONS, buildLineup, defaultFormationFor, aiFormationFor, formationById, swapOptions, restSwapCandidate, REST_WEAR_THRESHOLD, SECTOR_LABELS, playerOverall, lineupOverall, referenceOverall } from "./logic/lineup.js";
import { preMatchInfo } from "./logic/pregame.js";

const SAVE_KEY = "mini-manager-brasileirao-save-v2";
const HISTORY_KEY = "mini-manager-brasileirao-historico-v2";
// Tabela fixa das temporadas salvas antes do sorteio de confrontos: quem já
// está no meio de uma carreira continua com a tabela que começou. Temporada
// nova sorteia a sua em freshSeason e guarda no save.
const LEGACY_FIXTURES = buildFixtures(CLUBS_A.map((c) => c.id), false);

// 0.5 — Série B e rebaixamento. O universo tem 40 clubes: a composição
// inicial é a Série A de hoje + a Série B 2026; a cada fim de temporada o
// sobe/desce redesenha as duas divisões. A temporada guarda a divisão do
// jogador nos campos de sempre (table/results/fixtures) e a outra divisão
// em `other`, enxuta (placar, eventos, cartões e lesões — o bastante para
// tabela, artilharia, disciplina e departamento médico dela).
const INITIAL_COMPOSITION = {
  A: CLUBS_A.map((c) => c.id),
  B: CLUBS_B.map((c) => c.id),
};
const ACCESS_BONUS = 10; // bônus de patrimônio ao subir para a Série A

const slimMatch = (m) => ({
  home: m.home, away: m.away, homeGoals: m.homeGoals, awayGoals: m.awayGoals,
  events: m.events, cards: m.cards, injuries: m.injuries ?? [],
});

function unavailableMap(results) {
  const discipline = disciplineForNextRound(results);
  const medical = medicalStateForNextRound(results);
  const unavailable = {};
  for (const [clubId, list] of Object.entries(discipline)) {
    unavailable[clubId] = list.map((d) => d.name);
  }
  for (const [clubId, list] of Object.entries(medical.injured)) {
    unavailable[clubId] = [...(unavailable[clubId] ?? []), ...list.map((d) => d.name)];
  }
  const injuredCount = Object.fromEntries(
    Object.entries(medical.injured).map(([clubId, list]) => [clubId, list.length]),
  );
  return { unavailable, injuredCount };
}

// Simula uma rodada inteira de uma divisão (10 jogos) com disciplina,
// lesões e desgaste derivados dos resultados dela. Devolve os jogos e o
// desgaste atualizado; quem chama decide o que guardar (a divisão do
// jogador guarda tudo, a outra guarda a versão enxuta).
function simulateDivisionRound(fixturesRound, resultsSoFar, health, userCtx = null, formationSeed = null) {
  const { unavailable, injuredCount } = unavailableMap(resultsSoFar);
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
function simulatePlayoff(sortedB, resultsB, health, formationSeed = null) {
  const ties = playoffTies(sortedB);
  let results = resultsB;
  let currentHealth = health;
  for (const leg of [1, 2]) {
    const fixturesRound = ties.map((t) => leg === 1
      ? { home: t.worse, away: t.better }
      : { home: t.better, away: t.worse });
    const sim = simulateDivisionRound(fixturesRound, results, currentHealth, null,
      formationSeed == null ? null : `${formationSeed}:playoff${leg}`);
    currentHealth = sim.health;
    sim.matches.forEach((m, i) => { ties[i][leg === 1 ? "leg1" : "leg2"] = slimMatch(m); });
    results = [...results, sim.matches.map(slimMatch)];
  }
  for (const tie of ties) tie.winner = tieWinner(tie);
  return { ties, health: currentHealth };
}

// Sobe/desce do fim da temporada e a composição das divisões do ano
// seguinte: 4 caem da A; 1º e 2º da B sobem direto + os 2 vencedores do
// playoff. O Z4 da B fica na B (sem Série C nesta versão).
function computeSobeDesce(tableA, tableB, playoff) {
  const sortedA = sortTable(tableA);
  const sortedB = sortTable(tableB);
  const relegated = sortedA.slice(16).map((r) => r.id);
  const direct = sortedB.slice(0, 2).map((r) => r.id);
  const viaPlayoff = playoff.ties.map((t) => t.winner);
  const promoted = [...direct, ...viaPlayoff];
  return {
    relegated, direct, viaPlayoff, promoted,
    championA: sortedA[0].id, championB: sortedB[0].id,
    playoff,
    nextComposition: {
      A: [...sortedA.slice(0, 16).map((r) => r.id), ...promoted],
      B: [...sortedB.map((r) => r.id).filter((id) => !promoted.includes(id)), ...relegated],
    },
  };
}

function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}

function freshSeason(clubId, composition = INITIAL_COMPOSITION, carry = {}) {
  const club = teamById[clubId];
  const division = composition.A.includes(clubId) ? "A" : "B";
  const otherDivision = division === "A" ? "B" : "A";
  return {
    clubId, division, divisionClubs: composition,
    round: 0, table: emptyTable(composition[division]), results: [],
    fixtures: buildFixtures(composition[division]),
    other: {
      table: emptyTable(composition[otherDivision]), results: [],
      fixtures: buildFixtures(composition[otherDivision]),
    },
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

// Migração 0.4 → 0.5: temporada em andamento continua onde está (Série A,
// estado atual) e a Série B é simulada de uma vez até a rodada atual, para
// a tabela dela nascer coerente — sem rejogar nada e sem perder formação,
// trocas, patrimônio, saúde ou histórico.
function migrateSeason(saved) {
  if (!saved || typeof saved !== "object" || saved.divisionClubs) return saved;
  const composition = INITIAL_COMPOSITION;
  const fixtures = saved.fixtures ?? LEGACY_FIXTURES;
  const otherFixtures = buildFixtures(composition.B);
  let health = saved.health ?? {};
  let otherTable = emptyTable(composition.B);
  const otherResults = [];
  const rounds = Math.min(saved.round ?? 0, 38);
  for (let r = 0; r < rounds; r++) {
    const sim = simulateDivisionRound(otherFixtures[r], otherResults, health, null, `migracao:${r}`);
    health = sim.health;
    for (const m of sim.matches) otherTable = applyResult(otherTable, m);
    otherResults.push(sim.matches.map(slimMatch));
  }
  let sobeDesce = null;
  if ((saved.round ?? 0) >= 38) {
    const playoff = simulatePlayoff(sortTable(otherTable), otherResults, health, "migracao");
    health = playoff.health;
    sobeDesce = computeSobeDesce(saved.table, otherTable, playoff);
  }
  return {
    ...saved, division: "A", divisionClubs: composition, fixtures, health,
    other: { table: otherTable, results: otherResults, fixtures: otherFixtures },
    playoff: null, sobeDesce,
  };
}

const difficulty = (s, division = "A") => division === "B"
  ? (s >= 72 ? "Favorito ao acesso" : s >= 68 ? "Briga pelo playoff" : s >= 64 ? "Meio de tabela da B" : "Fugir da lanterna")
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
  const [statsDivision, setStatsDivision] = useState(null);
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
  const otherStats = useMemo(() => playerStats(season?.other?.results ?? []), [season]);
  const division = season?.division ?? "A";
  const fixtures = season?.fixtures ?? LEGACY_FIXTURES;
  const finished = !!season && season.round >= 38 && !!season.sobeDesce;
  const inPlayoff = !!season?.playoff && !season.sobeDesce && season.round >= 38;
  const nextFixture = season && !finished && fixtures[season.round]
    ? fixtures[season.round].find((m) => m.home === season.clubId || m.away === season.clubId)
    : null;
  const lastMatch = season?.results.length
    ? season.results[season.results.length - 1].find((m) => m.home === season.clubId || m.away === season.clubId)
    : null;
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
  // 0.3: lesionado sai do 11 igual ao suspenso; o estado médico é derivado
  // das lesões guardadas nos resultados.
  const medicalNow = season ? medicalStateForNextRound(season.results) : { injured: {}, returning: {} };
  const myUnavailable = season
    ? [...(disciplineNow[season.clubId] ?? []).map((d) => d.name),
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
  const overallInfo = (() => {
    if (!season || !club || !nextFixture) return {};
    const unavailableFor = (clubId) => [
      ...(disciplineNow[clubId] ?? []).map((d) => d.name),
      ...(medicalNow.injured[clubId] ?? []).map((d) => d.name),
    ];
    const infoFor = (sideClub, sideFormationId, sideLineup) => ({
      inField: lineupOverall(sideClub, sideLineup),
      drop: referenceOverall(sideClub, sideFormationId)
        - lineupOverall(sideClub, buildLineup(sideClub, sideFormationId, unavailableFor(sideClub.id), {})),
    });
    const oppId = nextFixture.home === season.clubId ? nextFixture.away : nextFixture.home;
    const oppClub = teamById[oppId];
    // Formação situacional da IA nesta partida (retranca sobretudo
    // contra superior), com a mesma semente que playRound usa — o
    // pré-jogo mostra exatamente a formação que entra em campo.
    const oppFormationId = aiFormationFor(oppId, season.clubId, {
      seed: `${season.seasonSeed ?? "legado"}:${season.round}`,
      isHome: nextFixture.home === oppId,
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
    setSeason(freshSeason(season.clubId, season.sobeDesce.nextComposition, {
      patrimonio: season.patrimonio,
      formationId,
      tacticId: season.tacticId,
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
    if (!season || finished || pendingDecision) return;
    const tactic = TACTICS.find((t) => t.id === season.tacticId);
    const isPlayoffRound = season.round >= 38; // pernas do playoff (B, 3º–6º)
    const ctx = {
      clubId: season.clubId, tactic, bonus: season.bonus, morale: season.morale,
      formationId, lineupOverrides,
    };
    // Divisão do jogador: rodada completa com tudo guardado.
    const formationSeed = `${season.seasonSeed ?? "legado"}:${season.round}`;
    const simMine = simulateDivisionRound(fixtures[season.round], season.results, season.health ?? {}, ctx, formationSeed);
    const matches = simMine.matches;
    let health = simMine.health;
    let table = season.table;
    if (!isPlayoffRound) for (const m of matches) table = applyResult(table, m);
    // Outra divisão em paralelo, no mesmo clique (versão enxuta no save).
    let other = season.other;
    if (!isPlayoffRound && other) {
      const simOther = simulateDivisionRound(other.fixtures[season.round], other.results, health, null, formationSeed);
      health = simOther.health;
      let otherTable = other.table;
      for (const m of simOther.matches) otherTable = applyResult(otherTable, m);
      other = { ...other, table: otherTable, results: [...other.results, simOther.matches.map(slimMatch)] };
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
    // 0.5: na Série B a receita cai para ~55% e o custo fixo também cai
    // (1,6 → 1,1). Sem confisco na queda: o castigo é o ano de receita menor.
    const revenueFactor = division === "B" ? 0.55 : 1;
    const fixedCost = division === "B" ? 1.1 : 1.6;
    const revenue = ((atHome ? 2.4 : 1.1) + (result === "win" ? 1.2 : result === "draw" ? 0.5 : 0)) * revenueFactor - tactic.cost;
    const round = season.round + 1;
    const results = [...season.results, matches];
    let patrimonio = Math.max(0, Number((season.patrimonio + revenue - fixedCost).toFixed(1)));
    let nextFixtures = fixtures;
    let playoff = season.playoff ?? null;
    let sobeDesce = null;
    let finalize = false;

    if (round === 38) {
      const myPos = sortedAfter.findIndex((r) => r.id === season.clubId) + 1;
      if (division === "B" && myPos >= 3 && myPos <= 6) {
        // Player no playoff: ele joga ida e volta (rodadas 39 e 40).
        playoff = { ties: playoffTies(sortedAfter) };
        nextFixtures = [...fixtures,
          playoff.ties.map((t) => ({ home: t.worse, away: t.better })),
          playoff.ties.map((t) => ({ home: t.better, away: t.worse }))];
      } else {
        const tableA = division === "A" ? table : other.table;
        const tableB = division === "B" ? table : other.table;
        const resultsB = division === "B" ? results : other.results;
        const sim = simulatePlayoff(sortTable(tableB), resultsB, health, season.seasonSeed ?? "legado");
        health = sim.health;
        playoff = { ties: sim.ties };
        sobeDesce = computeSobeDesce(tableA, tableB, playoff);
        finalize = true;
      }
    } else if (isPlayoffRound && playoff) {
      const leg = round === 39 ? "leg1" : "leg2";
      const ties = playoff.ties.map((tie, i) => ({ ...tie, [leg]: slimMatch(matches[i]) }));
      playoff = { ties };
      if (round === 40) {
        for (const tie of playoff.ties) tie.winner = tieWinner(tie);
        sobeDesce = computeSobeDesce(other.table, table, playoff);
        finalize = true;
      }
    }
    if (finalize && sobeDesce.promoted.includes(season.clubId)) {
      patrimonio = Number((patrimonio + ACCESS_BONUS).toFixed(1));
    }
    const next = {
      ...season, health, table, other, results, round,
      fixtures: nextFixtures, playoff, sobeDesce,
      patrimonio,
      morale: clamp(season.morale + tactic.morale + (result === "win" ? 7 : result === "draw" ? 1 : -7)),
      // Primeiro o resultado acontecendo no timer da partida (com sons);
      // depois o relatório completo e a consequência (sobe/desce).
      phase: "live",
      lastDecision: null,
    };
    setSeason(next);
    setTab("jogo");
    if (finalize && !season.archived) archive(next);
  }

  function archive(finalSeason) {
    const table = sortTable(finalSeason.table);
    const pos = table.findIndex((r) => r.id === finalSeason.clubId) + 1;
    const row = finalSeason.table.find((r) => r.id === finalSeason.clubId);
    const sd = finalSeason.sobeDesce;
    const div = finalSeason.division ?? "A";
    const outcome = div === "A"
      ? (pos === 1 ? "campeao" : sd?.relegated.includes(finalSeason.clubId) ? "rebaixado" : "ficou")
      : (sd?.promoted.includes(finalSeason.clubId) ? "acesso" : pos >= 17 ? "z4-b" : "ficou");
    const entry = {
      id: `${Date.now()}`, date: new Date().toISOString(), clubId: finalSeason.clubId,
      division: div, outcome,
      position: pos, points: row.points, wins: row.wins, draws: row.draws, losses: row.losses,
      gf: row.gf, ga: row.ga, championId: table[0].id,
      promoted: sd?.promoted ?? [], relegated: sd?.relegated ?? [],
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
    const names = (rows) => rows.map((r) => teamById[r.id].name).join(", ");
    const verdict = div === "B"
      ? (pos === 1 ? "CAMPEÃO DA SÉRIE B — acesso garantido! 🏆"
        : sd?.promoted.includes(s.clubId) ? "ACESSO! De volta à Série A! 🎉"
        : pos >= 3 && pos <= 6 ? "Caiu no playoff de acesso. Que temporada dura."
        : pos >= 17 ? "Z4 da Série B. Ano para esquecer — mas o clube fica na B."
        : "Temporada de meio de tabela na Série B.")
      : (pos === 1 ? "CAMPEÃO BRASILEIRO! 🏆" : pos <= 5 ? "Vaga na Libertadores!" : pos <= 7 ? "Pré-Libertadores garantida." : pos <= 13 ? "Sul-Americana garantida." : pos >= 17 ? "Rebaixado para a Série B. Que temporada dura." : "Temporada de meio de tabela.");
    return [
      `⚽ Mini Manager Brasileirão — resumo da temporada (Série ${div})`,
      `${teamById[s.clubId].name}: ${pos}º lugar, ${row.points} pontos (${row.wins}V ${row.draws}E ${row.losses}D, ${row.gf} gols pró, ${row.ga} contra).`,
      verdict,
      div === "B"
        ? `Campeão da Série B: ${teamById[table[0].id].name} (${table[0].points} pts).`
        : `Campeão: ${teamById[table[0].id].name} (${table[0].points} pts).`,
      ...(div === "A" ? [
        `Libertadores: ${names(table.slice(0, 5))}.`,
        `Pré-Libertadores: ${names(table.slice(5, 7))}.`,
        `Sul-Americana: ${names(table.slice(7, 13))}.`,
      ] : []),
      sd ? `Subiram para a Série A: ${namesOf(sd.promoted)}.` : "",
      sd ? `Caíram para a Série B: ${namesOf(sd.relegated)}.` : "",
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
          <p className="eyebrow">Séries A e B · 38 rodadas · atualização 0.5</p>
          <h1>Mini Manager <span className="title-club">Brasileirão</span></h1>
          <p className="hero-subtitle m-only">Escolha seu clube e comande a temporada inteira.</p>
          <div className="intro">
            <p>Você é o treinador de um dos <strong>40 clubes</strong> das Séries A e B. São <strong>38 rodadas</strong> por divisão, ida e volta — e as duas divisões rodam em paralelo, com <strong>acesso e rebaixamento de verdade</strong>: caiu, você joga a Série B na temporada seguinte; subiu, volta para a elite.</p>
            <ol>
              <li><strong>Escolha seu clube</strong> e, a cada partida, defina a tática (pressão total, equilíbrio, retranca ou base e ousadia), a <strong>formação</strong> (4-3-3, 4-4-2, 4-2-3-1, 3-5-2 ou 5-3-2) e ajuste os titulares trocando por reservas do mesmo setor. Cada jogador tem seu <strong>overall</strong> — e o do time é a média dos 11 em campo, então desfalque e troca pesam no número.</li>
              <li><strong>Cuide do patrimônio e da moral</strong> do elenco: quem joga sempre acumula <strong>desgaste</strong> e pode se <strong>lesionar</strong> (no máximo 8 rodadas fora), então rodízio importa.</li>
              <li><strong>Some pontos e suba na tabela:</strong> na Série A, o 1º é campeão, do 1º ao 5º vai à Libertadores e os quatro últimos caem para a B. Na Série B, 1º e 2º sobem direto e do 3º ao 6º disputam o <strong>playoff de acesso</strong>. Dá para começar direto na B e construir a subida.</li>
            </ol>
            <p className="hint">Você pode trocar de clube (inclusive de divisão) até jogar a 1ª rodada. A carreira salva automaticamente neste aparelho, temporada após temporada.</p>
          </div>
        </header>
        <div className="division-toggle" role="group" aria-label="Escolha a divisão">
          {[["A", "Série A"], ["B", "Série B"]].map(([id, label]) => (
            <button key={id} className={chooseDivision === id ? "active" : ""} aria-pressed={chooseDivision === id}
              onClick={() => { setChooseDivision(id); setPreviewId(null); }}>{label}</button>
          ))}
        </div>
        <section className="club-grid" aria-label="Escolha seu clube" onMouseLeave={() => setPreviewId(null)}>
          {(chooseDivision === "A" ? CLUBS_A : CLUBS_B).map((c) => (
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
        {[["jogo", "Meu jogo"], ["tabela", "Tabela"], ["artilharia", "Artilharia"], ["elenco", "Elenco"], ["calendario", "Calendário"], ["historico", `Histórico${history.length ? ` (${history.length})` : ""}`]].map(([id, label]) => (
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
            label={season.round === 39 ? "Playoff de acesso · ida" : season.round === 40 ? "Playoff de acesso · volta" : `Série ${division} · Rodada ${season.round}`}
            onFinish={() => setSeason({ ...season, phase: "report" })} />
        </div>
      )}

      {tab === "jogo" && (
        <>
          {season.phase === "preview" && nextFixture && (
            <section className="panel">
              <h2>{season.round === 38 ? "Playoff de acesso — jogo de ida" : season.round === 39 ? "Playoff de acesso — jogo de volta" : `Série ${division} · Rodada ${season.round + 1}: próximo jogo`}</h2>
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
              <PreMatchPanel fixture={nextFixture} table={season.table} results={season.results} round={season.round + 1} division={division} discipline={disciplineNow} medical={medicalNow} overallInfo={overallInfo}
                formations={{
                  [season.clubId]: formationId,
                  [nextFixture.home === season.clubId ? nextFixture.away : nextFixture.home]:
                    overallInfo[nextFixture.home === season.clubId ? nextFixture.away : nextFixture.home]?.formationId
                      ?? defaultFormationFor(nextFixture.home === season.clubId ? nextFixture.away : nextFixture.home),
                }} />
              <LineupPanel
                club={club} lineup={myLineup} formationId={formationId}
                suspended={disciplineNow[season.clubId] ?? []}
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
              <button className="primary big" onClick={playRound}>{season.round === 38 ? "Jogar a ida do playoff" : season.round === 39 ? "Jogar a volta do playoff" : `Jogar a rodada ${season.round + 1}`}</button>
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
              note={season.lastDecision ? `Decisão de bastidores: ${season.lastDecision}.` : null}
              continueLabel={pendingDecision ? "⏸️ Continuar para a decisão" : finished ? "Ver o sobe e desce da temporada" : season.round === 38 ? "Continuar para o playoff de acesso" : season.round === 39 ? "Continuar para a volta do playoff" : `Continuar para a rodada ${season.round + 1}`}
              onContinue={() => setSeason({ ...season, phase: pendingDecision ? "decision" : finished ? "final" : "preview" })} />
          )}

          {season.phase === "final" && season.sobeDesce && (() => {
            const sd = season.sobeDesce;
            const promotedMe = sd.promoted.includes(season.clubId);
            const relegatedMe = sd.relegated.includes(season.clubId);
            const nextDiv = sd.nextComposition.A.includes(season.clubId) ? "A" : "B";
            const headline = division === "A" && myPosition === 1 ? "🏆 Campeão brasileiro!"
              : division === "B" && myPosition === 1 ? "🏆 Campeão da Série B!"
              : promotedMe ? "🎉 Acesso! De volta à Série A!"
              : relegatedMe ? "⬇️ Rebaixado para a Série B"
              : "Fim da temporada";
            const consequence = promotedMe
              ? `O ${club.name} subiu para a Série A${sd.viaPlayoff.includes(season.clubId) ? " pelo playoff" : ""} e ainda embolsou o bônus de acesso de ${money(ACCESS_BONUS)} de patrimônio.`
              : relegatedMe
              ? `O ${club.name} caiu para a Série B. Na próxima temporada, a missão é subir — 38 rodadas, receita menor e o playoff como rede de proteção.`
              : division === "B" && myPosition >= 17
              ? `O ${club.name} terminou no Z4 da Série B, mas fica na B: a próxima temporada é para sair do fundo e brigar pelo acesso.`
              : division === "B"
              ? `O ${club.name} segue na Série B. Na próxima temporada, o acesso é a missão.`
              : `O ${club.name} segue na Série A para a próxima temporada.`;
            return (
            <section className="panel final">
              <h2>{headline}</h2>
              <p className="final-line">
                O {club.name} terminou a Série {division} em <strong>{myPosition}º lugar</strong>, com {myRow.points} pontos
                ({myRow.wins}V {myRow.draws}E {myRow.losses}D). Campeão da Série {division}: <strong>{teamById[sorted[0].id].name}</strong>.
              </p>
              <p className="final-line">{consequence}</p>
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
                  <ul>
                    {sd.direct.map((id) => (
                      <li key={id}><Crest club={teamById[id]} size={26} /> {teamById[id].name} <small>(acesso direto)</small></li>
                    ))}
                    {sd.viaPlayoff.map((id) => (
                      <li key={id}><Crest club={teamById[id]} size={26} /> {teamById[id].name} <small>(playoff)</small></li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3>⬇️ Caíram para a Série B</h3>
                  <ul>
                    {sd.relegated.map((id) => (
                      <li key={id}><Crest club={teamById[id]} size={26} /> {teamById[id].name}</li>
                    ))}
                  </ul>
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
              <h2>Meu último jogo ({season.round > 38 ? "playoff de acesso" : `rodada ${season.round}`})</h2>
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
            {[["A", "Série A"], ["B", "Série B"]].map(([id, label]) => (
              <button key={id} className={shown === id ? "active" : ""} aria-pressed={shown === id}
                onClick={() => setTableDivision(id)}>{label}{id === division ? " (seu clube)" : ""}</button>
            ))}
          </div>
          <StandingsTable teams={shown === division ? season.table : season.other.table}
            highlightId={season.clubId} division={shown} />
        </section>
        );
      })()}

      {tab === "artilharia" && (() => {
        const shown = statsDivision ?? division;
        const shownStats = shown === division ? stats : otherStats;
        return (
        <section className="panel">
          <div className="division-toggle" role="group" aria-label="Divisão da artilharia">
            {[["A", "Série A"], ["B", "Série B"]].map(([id, label]) => (
              <button key={id} className={shown === id ? "active" : ""} aria-pressed={shown === id}
                onClick={() => setStatsDivision(id)}>{label}{id === division ? " (seu clube)" : ""}</button>
            ))}
          </div>
          <div className="two-col">
            <PlayerList title={`⚽ Artilharia da Série ${shown}`} rows={shownStats.scorers} field="goals" suffix="gols" />
            <PlayerList title={`🎯 Assistências da Série ${shown}`} rows={shownStats.assists} field="assists" suffix="assist." />
          </div>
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
  // descansado que entraria num clique só — nome, overall e desgaste de
  // quem entra aparecem no botão, antes de clicar. Sem reserva descansado
  // no setor, a linha explica e não troca ninguém.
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
              <p className="hint">Titular cansado descansa com um clique e entra o reserva mais descansado do setor:</p>
              <div className="rest-options">
                {wornStarters.map(({ slot, player, wear, candidate }) => candidate ? (
                  <button key={slot.key} className="rest-option"
                    aria-label={`Descansar ${player.name}, desgaste ${wear}%. Entra ${candidate.name}, overall ${playerOverall(club, candidate)}, desgaste ${wearOf(health, club.id, candidate.name)}%.`}
                    onClick={() => onSwap(slot.key, candidate.name, player.name)}>
                    <span>⇄ Descansar <strong>{player.name}</strong> ({wear}%)</span>
                    <span className="rest-in">entra {candidate.name} · overall {playerOverall(club, candidate)} · desgaste {wearOf(health, club.id, candidate.name)}%</span>
                  </button>
                ) : (
                  <p key={slot.key} className="rest-none">
                    {player.name} ({wear}%) — sem reserva descansado disponível no setor {SECTOR_LABELS[slot.sector].toLowerCase()} para descansar agora.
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

function MatchReport({ match, clubId, round, position, points, history, continueLabel, onContinue, note, division = "A" }) {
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
        <h2>{round === 39 ? "Playoff de acesso · ida" : round === 40 ? "Playoff de acesso · volta" : `Série ${division} · Rodada ${round}`} — {headline}</h2>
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

function PlayerList({ title, rows, field, suffix }) {
  return (
    <div>
      <h2>{title}</h2>
      {rows.length === 0 ? <p className="hint">Ainda sem registros — jogue a primeira rodada.</p> : (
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
  const accesses = history.filter((h) => h.outcome === "acesso").length;
  const relegations = history.filter((h) => h.outcome === "rebaixado").length;
  const libertadores = history.filter((h) => (h.division ?? "A") === "A" && h.position <= 5).length;
  const best = history.length ? Math.min(...history.map((h) => h.position)) : null;
  const avg = history.length ? (history.reduce((s, h) => s + h.points, 0) / history.length).toFixed(1).replace(".", ",") : null;
  return (
    <section className="panel">
      <h2>Histórico de temporadas</h2>
      {history.length === 0 ? <p className="hint">Nenhuma temporada concluída ainda. Termine as 38 rodadas e ela fica guardada aqui, mesmo ao reiniciar.</p> : (
        <>
          <p className="hint">{history.length} temporada(s) · {titles} título(s) da Série A · {accesses} acesso(s) · {relegations} rebaixamento(s) · {libertadores} vaga(s) na Libertadores · melhor posição: {best}º · média de {avg} pontos.</p>
          <ul className="history">
            {history.map((h) => (
              <li key={h.id}>
                <Crest club={teamById[h.clubId]} size={30} />
                <div>
                  <strong>{teamById[h.clubId].name} — Série {h.division ?? "A"}, {h.position}º lugar, {h.points} pts{h.outcome === "acesso" ? " · ⬆️ acesso" : h.outcome === "rebaixado" ? " · ⬇️ rebaixado" : h.outcome === "campeao" ? " · 🏆 campeão" : ""}</strong>
                  <span>{h.wins}V {h.draws}E {h.losses}D · campeão da Série {h.division ?? "A"}: {teamById[h.championId].name} · {new Date(h.date).toLocaleDateString("pt-BR")}</span>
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
