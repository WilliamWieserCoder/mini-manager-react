import { teams as CLUBS, teamById, posGroup } from "../data/teams.js";
import { buildLineup, aiFormationFor, sectorOf, lineupOverall } from "./lineup.js";

// Ajusta o desgaste individual (0.3) do elenco do jogador nas decisões de
// bastidores: delta negativo recupera, positivo cansa. Sem health/clubId
// (save antigo), devolve o estado de desgaste como está.
const adjustWear = (s, delta) => {
  if (!s?.clubId || !s?.health?.[s.clubId]) return s?.health ?? {};
  const clubWear = Object.fromEntries(
    Object.entries(s.health[s.clubId]).map(([name, wear]) => [
      name, Math.max(0, Math.min(100, wear + delta)),
    ]),
  );
  return { ...s.health, [s.clubId]: clubWear };
};


export const TACTICS = [
  { id: "pressao", name: "Pressão total", desc: "Ataca mais e cria mais chances, mas cansa o elenco e se expõe atrás. Com o time desgastado, ela rende bem menos: pressionar cansado cria pouco e deixa espaço atrás.", attack: 0.32, defense: -0.16, morale: 2, cost: 0.4 },
  { id: "equilibrio", name: "Equilíbrio", desc: "Postura segura, sem exageros: o time joga o seu futebol.", attack: 0, defense: 0, morale: 0, cost: 0 },
  { id: "retranca", name: "Retranca", desc: "Fecha a casinha: sofre menos, mas cria pouco e a torcida cobra.", attack: -0.28, defense: 0.3, morale: -1, cost: 0 },
  // Base: os titulares descansam enquanto a molecada joga, então o
  // desgaste deles cai de verdade (updateHealth poupa quem joga de base).
  // A contrapartida é esportiva: time reserva, mais fraco dos dois lados
  // do campo — usar sempre custa pontos.
  { id: "base", name: "Base e ousadia", desc: "Molecada da base em campo e titulares descansando: desgaste menor e economia de patrimônio, mas o time reserva é mais fraco e pode sofrer.", attack: -0.14, defense: -0.18, morale: 2, cost: -0.6 },
];

// Pausas de bastidores (após as rodadas 10, 20 e 29): seis caminhos por
// pausa, com custo-benefício distinto — força permanente custa patrimônio ou
// desgaste do elenco, moral e recuperação são ganhos de curto prazo, e
// guardar/vender enche o patrimônio cobrando no campo. Nenhuma opção ganha
// em tudo: a escolha certa depende do momento (patrimônio, moral e
// desgaste atuais).
// `cost` é o patrimônio exigido; opção sem patrimônio fica indisponível na tela.
// Decisões das pausas DESLIGADAS por enquanto (pedido do William em
// 19/12/2026: campeonato rolando solto, sem interrupção). O código e os
// dados abaixo ficam guardados para aprimorar e religar no futuro —
// basta voltar esta flag para true.
export const DECISIONS_ENABLED = false;

export const DECISIONS = {
  10: { title: "Janela de transferências", text: "A janela abriu e a diretoria pergunta: como usar o patrimônio para o restante do campeonato?", options: [
    { label: "Contratar um reforço de peso", desc: "Nome que chega para decidir: −R$ 18 mi de patrimônio, força do elenco +3, moral +4.", cost: 18, apply: (s) => ({ ...s, patrimonio: s.patrimonio - 18, bonus: s.bonus + 3, morale: clamp(s.morale + 4) }) },
    { label: "Reforço pontual", desc: "Um titular para a posição mais carente: −R$ 9 mi, força +2, moral +1 (a adaptação cobra um pouco).", cost: 9, apply: (s) => ({ ...s, patrimonio: s.patrimonio - 9, bonus: s.bonus + 2, morale: clamp(s.morale + 1) }) },
    { label: "Aposta promissora", desc: "Jovem de clube menor, barato e com fome: −R$ 4 mi, força +1, moral +1.", cost: 4, apply: (s) => ({ ...s, patrimonio: s.patrimonio - 4, bonus: s.bonus + 1, morale: clamp(s.morale + 1) }) },
    { label: "Apostar na base", desc: "Promover a molecada e dar minutos: moral +8, desgaste do elenco −15, sem gastar nada.", apply: (s) => ({ ...s, morale: clamp(s.morale + 8), health: adjustWear(s, -15) }) },
    { label: "Investir em recuperação", desc: "Fisiologia, nutrição e departamento médico de ponta: −R$ 6 mi, desgaste do elenco zerado, moral +3.", cost: 6, apply: (s) => ({ ...s, patrimonio: s.patrimonio - 6, health: adjustWear(s, -100), morale: clamp(s.morale + 3) }) },
    { label: "Segurar o patrimônio", desc: "Nada de gastar agora: +R$ 6 mi de economia, mas a torcida e o elenco cobram (moral −3).", apply: (s) => ({ ...s, patrimonio: s.patrimonio + 6, morale: clamp(s.morale - 3) }) },
  ]},
  20: { title: "Virada do returno", text: "Começa o returno. Qual é o plano para a segunda metade do campeonato?", options: [
    { label: "Semana de treino intensivo", desc: "Período integral de trabalho tático: força +2, moral +2, desgaste do elenco +20.", apply: (s) => ({ ...s, bonus: s.bonus + 2, morale: clamp(s.morale + 2), health: adjustWear(s, 20) }) },
    { label: "Reforço por empréstimo", desc: "Jogador experiente só para o returno: −R$ 9 mi, força +2, moral +2.", cost: 9, apply: (s) => ({ ...s, patrimonio: s.patrimonio - 9, bonus: s.bonus + 2, morale: clamp(s.morale + 2) }) },
    { label: "Descanso e recuperação", desc: "Semana leve para recarregar as baterias: desgaste do elenco zerado, moral +2.", apply: (s) => ({ ...s, health: adjustWear(s, -100), morale: clamp(s.morale + 2) }) },
    { label: "Bicho dobrado", desc: "Premiação extra por vitória no returno: −R$ 5 mi, moral +10.", cost: 5, apply: (s) => ({ ...s, patrimonio: s.patrimonio - 5, morale: clamp(s.morale + 10) }) },
    { label: "Ação com a torcida", desc: "Campanha de sócios e estádio cheio: +R$ 5 mi, moral +5, desgaste do elenco +10 com os compromissos.", apply: (s) => ({ ...s, patrimonio: s.patrimonio + 5, morale: clamp(s.morale + 5), health: adjustWear(s, 10) }) },
    { label: "Vender um reserva excedente", desc: "Enxugar o elenco e reforçar o patrimônio: +R$ 8 mi, força −1, moral −4.", apply: (s) => ({ ...s, patrimonio: s.patrimonio + 8, bonus: s.bonus - 1, morale: clamp(s.morale - 4) }) },
  ]},
  29: { title: "Reta final", text: "Nove rodadas para o fim. Como encarar a reta final do campeonato?", options: [
    { label: "Tudo ou nada", desc: "Força máxima no campo, custe o que custar: força +3, moral +4, desgaste do elenco +30.", apply: (s) => ({ ...s, bonus: s.bonus + 3, morale: clamp(s.morale + 4), health: adjustWear(s, 30) }) },
    { label: "Contratação de impacto", desc: "Último reforço para decidir a reta final: −R$ 14 mi, força +3, moral +5.", cost: 14, apply: (s) => ({ ...s, patrimonio: s.patrimonio - 14, bonus: s.bonus + 3, morale: clamp(s.morale + 5) }) },
    { label: "Bicho pela classificação", desc: "Premiação amarrada na vaga: −R$ 6 mi, moral +11.", cost: 6, apply: (s) => ({ ...s, patrimonio: s.patrimonio - 6, morale: clamp(s.morale + 11) }) },
    { label: "Gestão de elenco", desc: "Rodízio e recuperação para chegar inteiro: desgaste do elenco −40, moral +3.", apply: (s) => ({ ...s, health: adjustWear(s, -40), morale: clamp(s.morale + 3) }) },
    { label: "Mobilizar a torcida", desc: "Ingresso popular e mosaico na reta final: +R$ 6 mi, moral +4, desgaste do elenco +10.", apply: (s) => ({ ...s, patrimonio: s.patrimonio + 6, morale: clamp(s.morale + 4), health: adjustWear(s, 10) }) },
    { label: "Vender um titular", desc: "Proposta irrecusável do exterior: +R$ 22 mi, força −2, moral −6.", apply: (s) => ({ ...s, patrimonio: s.patrimonio + 22, bonus: s.bonus - 2, morale: clamp(s.morale - 6) }) },
  ]},
};

export const clamp = (v, min = 0, max = 100) => Math.max(min, Math.min(max, Math.round(v)));
const rand = (min, max) => min + Math.random() * (max - min);
const ri = (min, max) => Math.floor(rand(min, max + 1));

// 0.5: a tabela é de uma divisão (20 clubes). Sem ids, cai na Série A
// (compatibilidade com chamadas antigas).
export function emptyTable(ids = CLUBS.map((c) => c.id)) {
  return ids.map((id) => ({ id, points: 0, wins: 0, draws: 0, losses: 0, gf: 0, ga: 0 }));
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
export function buildFixtures(clubIds = CLUBS.map((c) => c.id), shuffle = true) {
  const ids = [...clubIds];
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

function pickWeighted(players, exclude, benchFactor = 1) {
  const pool = players.filter((p) => p.name !== exclude);
  const weightOf = (p) => p.weight * (p.bench ? benchFactor : 1);
  const total = pool.reduce((s, p) => s + weightOf(p), 0);
  let roll = Math.random() * total;
  for (const p of pool) { roll -= weightOf(p); if (roll <= 0) return p; }
  return pool[pool.length - 1];
}

// Eventos de gol respeitando as expulsões: quem já foi expulso (segundo
// amarelo ou vermelho direto) não marca nem assiste depois de sair. Quem
// é expulso mais tarde pode ter participado antes, normalmente.
function matchEvents(club, goals, expelledAt = new Map(), injuredAt = new Map(), injurySubs = []) {
  const events = [];
  const minutes = new Set();
  for (let i = 0; i < goals; i++) {
    let minute = ri(2, 90);
    while (minutes.has(minute)) minute = ri(2, 90);
    minutes.add(minute);
    // Goleiro não faz gol em jogada normal nem dá assistência (correção
    // pedida pelo William: goleiro marcando "do nada" quebra a imersão;
    // o motor não tem evento de pênalti distinto). Expulso e lesionado
    // não participam depois de sair; quem entrou no lugar do lesionado
    // só participa depois de entrar.
    const eligible = club.players.filter((p) => p.pos !== "GOL"
      && !(expelledAt.get(p.name) <= minute)
      && !(injuredAt.get(p.name) <= minute)
      && !injurySubs.some((sub) => sub.name === p.name && minute < sub.minute));
    // Reserva entra no segundo tempo: participa de gol, mas com bem menos
    // minutos que o titular — o protagonismo segue dos principais nomes.
    const scorer = pickWeighted(eligible.length ? eligible : club.players, undefined, 0.35);
    const assistPool = eligible.filter((p) => p.name !== scorer.name);
    const assist = Math.random() < 0.72 && assistPool.length ? pickWeighted(assistPool, undefined, 0.35).name : null;
    events.push({ minute, scorer: scorer.name, assist, teamId: club.id });
  }
  return events.sort((a, b) => a.minute - b.minute);
}

// Cartões gerados em ordem cronológica, com memória: o segundo amarelo do
// mesmo jogador vira expulsão (registrado como amarelo + vermelho no mesmo
// minuto, marcados com secondYellow), e jogador expulso não recebe mais
// cartão. A propensão segue a posição — zagueiro e volante apanham mais,
// atacante menos, goleiro raramente (mas pode, inclusive ser expulso).
// Quem já tem amarelo joga mais cauteloso (e corre risco de sair), então
// o segundo amarelo acontece, mas sem virar rotina.
const CARD_PROPENSITY = { GOL: 0.12, LD: 1.05, ZAG: 1.25, LE: 1.05, VOL: 1.2, MEI: 0.9, PON: 0.5, ATA: 0.5, DEF: 1.15 };
function yellowCount() {
  const roll = Math.random();
  return roll < 0.08 ? 0 : roll < 0.3 ? 1 : roll < 0.62 ? 2 : roll < 0.85 ? 3 : roll < 0.96 ? 4 : 5;
}
function matchCards(club, injuredAt = new Map(), injurySubs = []) {
  const planned = [];
  for (let i = 0, n = yellowCount(); i < n; i++) planned.push({ minute: ri(5, 90), type: "amarelo" });
  if (Math.random() < 0.04) planned.push({ minute: ri(15, 90), type: "vermelho" });
  planned.sort((a, b) => a.minute - b.minute);

  const cards = [];
  const yellowed = new Set();
  const expelledAt = new Map();
  const pickCardPlayer = (minute) => {
    const pool = club.players.filter((p) => !expelledAt.has(p.name)
      && !(injuredAt.get(p.name) <= minute)
      && !injurySubs.some((sub) => sub.name === p.name && minute < sub.minute));
    // Reserva joga menos minutos: leva cartão com bem menos frequência,
    // mas pode ser amarelado/expulso entrando no segundo tempo.
    const weightOf = (p) => (CARD_PROPENSITY[p.pos] ?? 0.8) * (p.bench ? 0.22 : 1) * (yellowed.has(p.name) ? 0.22 : 1);
    const total = pool.reduce((s, p) => s + weightOf(p), 0);
    let roll = Math.random() * total;
    for (const p of pool) { roll -= weightOf(p); if (roll <= 0) return p; }
    return pool[pool.length - 1];
  };

  for (const plan of planned) {
    const player = pickCardPlayer(plan.minute);
    if (!player) break;
    if (plan.type === "amarelo" && yellowed.has(player.name)) {
      // Segundo amarelo = expulsão: os dois cartões aparecem na linha do
      // tempo, e o jogador sai de campo neste minuto.
      cards.push({ minute: plan.minute, player: player.name, teamId: club.id, type: "amarelo", secondYellow: true });
      cards.push({ minute: plan.minute, player: player.name, teamId: club.id, type: "vermelho", secondYellow: true });
      expelledAt.set(player.name, plan.minute);
    } else {
      cards.push({ minute: plan.minute, player: player.name, teamId: club.id, type: plan.type });
      if (plan.type === "amarelo") yellowed.add(player.name);
      else expelledAt.set(player.name, plan.minute);
    }
  }
  return { cards, expelledAt };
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
    // Expulsão por segundo amarelo já soma os dois amarelos; o vermelho
    // entra com peso menor para o total ficar parecido com o direto.
    const penalty = card.type === "vermelho" ? (card.secondYellow ? 0.67 : 1.15) : 0.24;
    cardPenalty.set(key, (cardPenalty.get(key) ?? 0) + penalty);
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
      const group = posGroup(player.pos);
      const quality = group === "DEF" ? (player.weight - 2.5) * 0.04
        : group === "MEI" ? (player.weight - 6) * 0.025
        : group === "ATA" ? (player.weight - 8.5) * 0.025
        : 0;
      let score = 6.48 + form + Math.max(-0.12, Math.min(0.14, quality));
      // Reserva parte atrás: sem participar de gol, dificilmente é o craque;
      // entrando e decidindo, pode levar o prêmio normalmente. Goleiro que
      // não é o titular em campo (o primeiro GOL disponível) não recebe o
      // crédito das defesas.
      const effectiveKeeper = side.club.players.find((p) => p.pos === "GOL");
      if (player.pos === "GOL" && player !== effectiveKeeper) score -= 2;
      else if (player.bench) score -= involved ? 0.18 : 0.6;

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
      } else if (group === "DEF") {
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
      } else if (group === "MEI") {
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

// Disciplina da próxima rodada, derivada dos cartões já guardados nos
// resultados — sem campo novo no save, então temporada antiga em andamento
// também passa a respeitar a regra a partir da rodada seguinte.
// Regra completa, como no Brasileirão: vermelho (direto ou por segundo
// amarelo) = fora da próxima rodada; 3 amarelos acumulados na temporada =
// fora da próxima rodada e a contagem zera ao cumprir. Amarelos do jogo em
// que o jogador foi expulso pelo 2º amarelo não contam para a série (a
// suspensão é pela expulsão, e a série anterior fica como estava). Amarelo
// em jogo de vermelho direto conta normalmente. Saves antigos sem o campo
// secondYellow: dois amarelos do mesmo jogador no mesmo jogo são lidos
// como expulsão pelo 2º amarelo, igual à súmula. disciplineForNextRound
// retorna { [clubId]: [{ name, reason }] } com os suspensos da próxima
// rodada; disciplineStateForNextRound devolve também os amarelos
// acumulados na série atual de cada jogador (para a aba Elenco mostrar
// quem está pendurado):
// { suspended, yellowSeries: { [clubId]: { [name]: n } } }.
export function disciplineForNextRound(results = []) {
  return computeDiscipline(results).suspended;
}

export function disciplineStateForNextRound(results = []) {
  return computeDiscipline(results);
}

function computeDiscipline(results = []) {
  const yellowSeries = new Map(); // "clubId:nome" -> amarelos na série atual
  let pending = new Map(); // clubId -> Map(name -> reason), vale p/ próxima rodada
  for (const round of results ?? []) {
    const next = new Map();
    const suspend = (clubId, name, reason) => {
      if (!next.has(clubId)) next.set(clubId, new Map());
      // Expulsão tem prioridade sobre o 3º amarelo no motivo exibido.
      if (!next.get(clubId).has(name) || reason !== "3º amarelo acumulado") {
        next.get(clubId).set(name, reason);
      }
    };
    for (const match of round ?? []) {
      const cards = match.cards ?? [];
      // Quem foi expulso pelo 2º amarelo neste jogo (com ou sem a marca
      // secondYellow, para saves antigos).
      const yellowsInMatch = new Map();
      for (const card of cards) {
        if (card.type !== "amarelo") continue;
        const key = `${card.teamId}:${card.player}`;
        yellowsInMatch.set(key, (yellowsInMatch.get(key) ?? 0) + 1);
      }
      const secondYellowExpelled = new Set(
        cards.filter((c) => c.type === "vermelho" && c.secondYellow)
          .map((c) => `${c.teamId}:${c.player}`),
      );
      for (const [key, count] of yellowsInMatch) {
        if (count >= 2) secondYellowExpelled.add(key);
      }
      for (const card of cards) {
        const key = `${card.teamId}:${card.player}`;
        if (card.type === "vermelho") {
          suspend(card.teamId, card.player,
            secondYellowExpelled.has(key) ? "expulso pelo 2º amarelo" : "cartão vermelho");
        } else if (card.type === "amarelo" && !secondYellowExpelled.has(key)) {
          const series = (yellowSeries.get(key) ?? 0) + 1;
          if (series >= 3) {
            suspend(card.teamId, card.player, "3º amarelo acumulado");
            yellowSeries.set(key, 0); // cumpriu a série: contagem zera
          } else {
            yellowSeries.set(key, series);
          }
        }
      }
      // Expulsão pelo 2º amarelo em save antigo pode não ter o vermelho
      // registrado — suspende mesmo assim.
      for (const key of secondYellowExpelled) {
        const [clubId, ...rest] = key.split(":");
        suspend(clubId, rest.join(":"), "expulso pelo 2º amarelo");
      }
    }
    pending = next; // quem cumpriu na rodada que passou está liberado
  }
  const suspended = Object.fromEntries(
    [...pending].map(([clubId, names]) => [
      clubId,
      [...names].map(([name, reason]) => ({ name, reason })),
    ]),
  );
  const series = {};
  for (const [key, count] of yellowSeries) {
    if (!count) continue;
    const sep = key.indexOf(":");
    const clubId = key.slice(0, sep);
    (series[clubId] ??= {})[key.slice(sep + 1)] = count;
  }
  return { suspended, yellowSeries: series };
}


// Atualização 0.3 — lesões e desgaste (formato aprovado pelo William).
// Regra de ouro: ninguém fica o campeonato inteiro fora. Leve 1–2 rodadas,
// moderada 3–5, grave 6–8 (rara, teto absoluto 8) e nada transborda para
// a temporada seguinte. Frequência calibrada em simulação em massa para
// ~1 lesão a cada 3–5 partidas do clube, maioria leve, no máximo 1 por
// clube por partida e teto de lesionados simultâneos por elenco — lesão é
// tempero, não festival de desfalque. O desgaste (0–100 por jogador, salvo
// na temporada) sobe jogando, cai descansando, aumenta o risco de lesão e
// derruba um pouquinho o rendimento de quem está no limite (teto pequeno).
export const MAX_INJURED_PER_CLUB = 4;
const INJURY_DETAILS = [
  "sente a coxa", "sente o joelho", "sente a panturrilha",
  "sente o tornozelo", "sente o adutor", "sente as costas",
];
const INJURY_RISK_BY_POS = { GOL: 0.35, LD: 1, ZAG: 0.9, LE: 1, VOL: 1.05, MEI: 1.1, PON: 1.2, ATA: 1.15, DEF: 0.95 };

export function wearOf(health, clubId, name) {
  return health?.[clubId]?.[name] ?? 0;
}
export const wearLabel = (wear) =>
  wear >= 75 ? "no limite" : wear >= 55 ? "cansado" : wear >= 30 ? "desgastado" : "descansado";

// Pressão total × desgaste (feedback do William em 30/12/2026): time
// cansado não sustenta pressão. Até 30% de desgaste médio dos 11 ela
// rende 100%; daí cai em linha reta até 15% aos 100%. O bônus de ataque
// é multiplicado por esse rendimento e a exposição atrás aumenta um
// pouco conforme o rendimento cai — pressionar estourado cria pouco e
// ainda deixa espaço. A regra é a mesma para o jogador e para a IA nos
// 40 clubes; o custo de desgaste da pressão (+20) não muda, para não
// punir duas vezes pelo mesmo motivo (o risco de lesão já sobe com o
// desgaste na 0.3).
export function pressureEfficiency(avgWear) {
  const worn = Math.max(0, Math.min(1, (avgWear - 30) / 70));
  return 1 - 0.85 * worn;
}
export function effectiveTactic(tactic, avgWear) {
  if (!tactic || tactic.id !== "pressao") return tactic;
  const efficiency = pressureEfficiency(avgWear);
  return {
    ...tactic,
    attack: tactic.attack * efficiency,
    defense: tactic.defense - 0.08 * (1 - efficiency),
    pressureEfficiency: efficiency,
  };
}
export function averageWear(health, clubId, players) {
  if (!players?.length) return 0;
  return players.reduce((sum, p) => sum + wearOf(health, clubId, p.name), 0) / players.length;
}

// Estado médico para a próxima rodada, derivado das lesões guardadas nos
// resultados (sem campo novo além do evento): quem ainda está fora, com
// gravidade, rodadas restantes e rodada de volta; e quem volta justamente
// na próxima rodada. Save 0.2 (sem lesões nos resultados) entra saudável.
export function medicalStateForNextRound(results = []) {
  const played = (results ?? []).length;
  const injured = {};
  const returning = {};
  (results ?? []).forEach((roundMatches, roundIndex) => {
    for (const match of roundMatches ?? []) {
      for (const inj of match.injuries ?? []) {
        const missed = played - (roundIndex + 1); // rodadas já cumpridas fora
        const remaining = inj.roundsOut - missed;
        const entry = {
          name: inj.player, severity: inj.severity, roundsOut: inj.roundsOut,
          remaining: Math.max(0, remaining), returnRound: roundIndex + 2 + inj.roundsOut,
        };
        if (remaining > 0) (injured[inj.teamId] ??= []).push(entry);
        else if (remaining === 0 && missed > 0) (returning[inj.teamId] ??= []).push(entry);
      }
    }
  });
  return { injured, returning };
}

// Atualiza o desgaste depois de uma rodada: titular acumula, quem entrou
// no segundo tempo acumula menos, quem não jogou (rodízio, banco, suspenso
// ou lesionado) recupera. Pressão total desgasta mais (+20) e base e
// ousadia poupa (+7), igual para o jogador e para a IA — a tática de
// cada lado vem gravada no resultado da partida (match.tactics).
// Retorna um objeto novo (save antigo sem o campo entra descansado).
export function updateHealth(health, matches, userCtx = null) {
  const next = JSON.parse(JSON.stringify(health ?? {}));
  for (const match of matches ?? []) {
    for (const clubId of [match.home, match.away]) {
      const club = teamById[clubId];
      if (!club) continue;
      const starters = new Set(match.starters?.[clubId === match.home ? "home" : "away"] ?? []);
      const entered = new Set([
        ...(match.subs ?? []).filter((sub) => sub.teamId === clubId).map((sub) => sub.player),
        ...(match.injuries ?? []).filter((inj) => inj.teamId === clubId && inj.subIn).map((inj) => inj.subIn),
      ]);
      const tacticId = match.tactics?.[clubId === match.home ? "home" : "away"]
        ?? (userCtx && clubId === userCtx.clubId ? userCtx.tacticId : null);
      let gain = 14;
      if (tacticId === "pressao") gain = 20;
      else if (tacticId === "base") gain = 7;
      next[clubId] ??= {};
      for (const player of club.players) {
        const wear = next[clubId][player.name] ?? 0;
        const delta = starters.has(player.name) ? gain : entered.has(player.name) ? 7 : -40;
        next[clubId][player.name] = Math.max(0, Math.min(100, wear + delta));
      }
    }
  }
  return next;
}

// Sorteia no máximo uma lesão por clube na partida. O risco do clube sobe
// com o desgaste médio dos titulares; a vítima é sorteada pesando posição
// e desgaste individual. Quem entra é o melhor reserva disponível do mesmo
// setor (goleiro reserva se o lesionado for o goleiro).
function rollInjury(club, health, injuredCount) {
  if (injuredCount >= MAX_INJURED_PER_CLUB) return null;
  const starters = club.players;
  const avgWear = starters.reduce((sum, p) => sum + wearOf(health, club.id, p.name), 0) / Math.max(1, starters.length);
  const chance = Math.min(0.38, 0.17 * (0.85 + avgWear / 100));
  if (Math.random() >= chance) return null;
  const weightOf = (p) => (INJURY_RISK_BY_POS[p.pos] ?? 1) * (0.6 + wearOf(health, club.id, p.name) / 60);
  const total = starters.reduce((sum, p) => sum + weightOf(p), 0);
  let roll = Math.random() * total;
  let victim = starters[starters.length - 1];
  for (const p of starters) { roll -= weightOf(p); if (roll <= 0) { victim = p; break; } }
  const sevRoll = Math.random();
  const severity = sevRoll < 0.65 ? "leve" : sevRoll < 0.92 ? "moderada" : "grave";
  const roundsOut = severity === "leve" ? ri(1, 2) : severity === "moderada" ? ri(3, 5) : ri(6, 8);
  const bench = club.benchPlayers ?? [];
  const byQuality = (a, b) => (b.weight - a.weight);
  const subIn = victim.pos === "GOL"
    ? bench.filter((p) => p.pos === "GOL").sort(byQuality)[0]
    : bench.filter((p) => p.pos === victim.pos).sort(byQuality)[0]
      ?? bench.filter((p) => p.pos !== "GOL" && sectorOf(p.pos) === sectorOf(victim.pos)).sort(byQuality)[0]
      ?? bench.filter((p) => p.pos !== "GOL").sort(byQuality)[0];
  return {
    minute: ri(5, 88), player: victim.name, teamId: club.id,
    severity, roundsOut,
    detail: INJURY_DETAILS[ri(0, INJURY_DETAILS.length - 1)],
    subIn: subIn?.name ?? null,
    subPlayer: subIn ?? null,
  };
}

// Simula um jogo. Zebras frequentes (recalibrado a pedido do William em
// 18/12/2026: "os times grandes ainda estão muito overpower, quero que
// tropecem mais"): a diferença de overall em campo (0.4: média dos 11)
// pesa pouco no xG (0,025 por ponto),
// a "forma do dia" oscila bastante (±9) e o xG tem piso e teto. Medido em
// simulação em massa, o menor força (Remo 66) contra o maior (Flamengo 90)
// vence ~14% e empata ~21% (antes ~8%/~17%); grande contra pequeno vence
// ~58% (antes ~67%). Favorito segue favorito e a tabela segue crível —
// campeão típico com ~74 pontos —, mas o grande tropeça bem mais.
export function simulateMatch(homeId, awayId, userCtx) {
  // Atualização 0.2: cada clube entra com formação e 11 titulares.
  // - Clube do jogador: formação e trocas manuais vêm do userCtx
  //   (formationId/lineupOverrides, salvos na temporada).
  // - Clubes da IA: formação situacional (aiFormationFor) — repertório
  //   normal do clube, com o 5-3-2 aparecendo sobretudo contra
  //   adversário superior, nunca como padrão fixo de clube fraco
  //   (feedback do William em 30/12/2026). A semente
  //   (userCtx.formationSeed) torna a escolha determinística por
  //   partida: o pré-jogo mostra exatamente a formação que entra aqui.
  // - userCtx.formations ({ [clubId]: formationId }) força a formação de
  //   qualquer clube (usado nos testes de balanceamento).
  // Suspensos (userCtx.unavailable: { [clubId]: [nomes] }) ficam fora de
  // tudo nesta partida: não entram no 11 nem no banco, não marcam, não
  // assistem, não levam cartão e não são o jogador da partida — o reserva
  // do setor entra automaticamente no lugar. Só quem está no 11 participa
  // dos eventos (gol, assistência, cartão, craque); quem está no banco só
  // aparece entrando como substituto no segundo tempo.
  const formationOf = (id, opponentId, isHome) =>
    userCtx?.formations?.[id]
    ?? (userCtx && id === userCtx.clubId && userCtx.formationId
      ? userCtx.formationId
      : aiFormationFor(id, opponentId, { seed: userCtx?.formationSeed ?? null, isHome }));
  const lineupView = (club, opponentId, isHome) => {
    const lineup = buildLineup(
      club,
      formationOf(club.id, opponentId, isHome),
      userCtx?.unavailable?.[club.id] ?? [],
      userCtx && club.id === userCtx.clubId ? userCtx.lineupOverrides ?? {} : {},
    );
    return {
      ...club,
      // Titular é titular: quem foi promovido do banco joga com
      // protagonismo de titular (sem o desconto de reserva nos eventos).
      players: lineup.starters.map(({ player }) => ({ ...player, bench: false })),
      benchPlayers: lineup.bench.map((player) => ({ ...player, bench: true })),
      formation: lineup.formation,
      // 0.4: overall em campo = média simples dos 11 escalados. É ele que
      // entra no motor no lugar da força fixa — desfalque e troca manual
      // pesam no número (e só nele: o antigo deltaXg das trocas saiu para
      // a mesma troca não pesar duas vezes).
      overall: lineupOverall(club, lineup),
    };
  };
  const home = lineupView(teamById[homeId], awayId, true);
  const away = lineupView(teamById[awayId], homeId, false);
  const homeAvgWear = averageWear(userCtx?.health, homeId, home.players);
  const awayAvgWear = averageWear(userCtx?.health, awayId, away.players);
  // IA escolhe a postura sentindo o próprio desgaste: quanto mais
  // cansado o time, menos ele tenta pressão total (que renderia pouco)
  // e mais ele se protege ou poupa. A eficácia da pressão, quando ela
  // é usada, é exatamente a mesma regra do jogador.
  const aiTactic = (avgWear) => {
    const eff = pressureEfficiency(avgWear);
    const weights = [eff, 1, 0.9 + 0.3 * (1 - eff), 0.7 + 0.6 * (1 - eff)];
    let roll = Math.random() * weights.reduce((sum, w) => sum + w, 0);
    for (let i = 0; i < TACTICS.length; i++) {
      roll -= weights[i];
      if (roll <= 0) return TACTICS[i];
    }
    return TACTICS[1];
  };
  const tacticOf = (id, avgWear) =>
    userCtx?.tactics?.[id]
    ?? (userCtx && id === userCtx.clubId ? userCtx.tactic : aiTactic(avgWear));
  const homeTactic = tacticOf(homeId, homeAvgWear);
  const awayTactic = tacticOf(awayId, awayAvgWear);
  const ht = effectiveTactic(homeTactic, homeAvgWear);
  const at = effectiveTactic(awayTactic, awayAvgWear);
  const bonusOf = (id) => (userCtx && id === userCtx.clubId ? userCtx.bonus + (userCtx.morale - 60) / 12 : 0);
  const hStr = home.overall + bonusOf(homeId) + rand(-9, 9);
  const aStr = away.overall + bonusOf(awayId) + rand(-9, 9);
  // Formação entra como ajuste pequeno de ataque/defesa: muda a leitura do
  // duelo sem virar botão de vitória. A linha de cinco (5-3-2, pedido do
  // William para time retranqueiro) absorve ainda um pouco mais de
  // pressão quando o adversário é superior no overall em campo — até
  // +0,05 de defesa contra um favorito bem mais forte, nada entre iguais.
  // É o que torna a retranca útil para o time fraco sem dominar o duelo
  // equilibrado: ela troca ataque e posse por sofrer menos.
  const hf = home.formation, af = away.formation;
  const formationDefense = (formation, ownOverall, oppOverall) => formation.defense
    + (formation.id === "5-3-2"
      ? Math.min(0.05, Math.max(0, oppOverall - ownOverall) * 0.003)
      : 0);
  const hfDefense = formationDefense(hf, home.overall, away.overall);
  const afDefense = formationDefense(af, away.overall, home.overall);
  let homeXg = Math.max(0.35, Math.min(3.4, 1.38 + (hStr - aStr) * 0.025 + ht.attack - at.defense
    + hf.attack - afDefense));
  let awayXg = Math.max(0.3, Math.min(3.2, 1.12 + (aStr - hStr) * 0.025 + at.attack - ht.defense
    + af.attack - hfDefense));

  // 0.3: desgaste médio dos titulares derruba um pouquinho o ataque de
  // quem está no limite (teto pequeno: sinal para rodar o elenco, não
  // punição) e dá uma ajudinha ao adversário.
  const avgWearOf = (club) => averageWear(userCtx?.health, club.id, club.players);
  const wearPenalty = (club) => Math.max(0, (avgWearOf(club) - 55) / 45) * 0.07;
  homeXg = Math.max(0.3, homeXg - wearPenalty(home) + wearPenalty(away) / 2);
  awayXg = Math.max(0.25, awayXg - wearPenalty(away) + wearPenalty(home) / 2);

  // 0.3: lesão sorteada antes dos eventos, para o lesionado não marcar,
  // assistir nem levar cartão depois de sair — e quem entrou no lugar dele
  // só participar depois de entrar. Vale igual para os dois lados e para
  // todos os clubes da IA.
  const homeInjury = rollInjury(home, userCtx?.health, userCtx?.injuredCount?.[homeId] ?? 0);
  const awayInjury = rollInjury(away, userCtx?.health, userCtx?.injuredCount?.[awayId] ?? 0);
  const injuries = [homeInjury, awayInjury].filter(Boolean)
    .map(({ subPlayer: _subPlayer, ...inj }) => inj)
    .sort((a, b) => a.minute - b.minute);
  const withInjurySub = (club, injury) => injury?.subPlayer
    ? { ...club, players: [...club.players, { ...injury.subPlayer, bench: true }] }
    : club;
  const homeEff = withInjurySub(home, homeInjury);
  const awayEff = withInjurySub(away, awayInjury);
  const injuredAtOf = (injury) => new Map(injury ? [[injury.player, injury.minute]] : []);
  const injurySubsOf = (injury) => injury?.subIn ? [{ name: injury.subIn, minute: injury.minute }] : [];

  // Cartões primeiro, porque a expulsão muda o jogo: com um a menos pelo
  // resto da partida, o time cria menos e o adversário cria mais, em
  // proporção ao tempo restante. Vale igual para vermelho direto e para
  // expulsão por segundo amarelo.
  const homeCards = matchCards(homeEff, injuredAtOf(homeInjury), injurySubsOf(homeInjury));
  const awayCards = matchCards(awayEff, injuredAtOf(awayInjury), injurySubsOf(awayInjury));
  const disadvantage = (expelledAt) =>
    [...expelledAt.values()].reduce((s, minute) => s + (90 - minute) / 90, 0);
  const homeDown = disadvantage(homeCards.expelledAt);
  const awayDown = disadvantage(awayCards.expelledAt);
  homeXg = Math.max(0.15, homeXg * (1 - 0.35 * homeDown) * (1 + 0.22 * awayDown));
  awayXg = Math.max(0.12, awayXg * (1 - 0.35 * awayDown) * (1 + 0.22 * homeDown));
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
      fouls: ri(8, 20), yellows: 0, reds: 0,
      touchesBox: Math.round(shots * rand(1.4, 2.6)),
    };
  };
  const hs = statsFor(homeXg, homeGoals);
  const as = statsFor(awayXg, awayGoals);
  // Defesas coerentes com o jogo: tudo que foi no alvo e não entrou, o
  // goleiro agarrou. É daqui que sai o "goleiro que mais agarrou".
  hs.saves = Math.max(0, as.onTarget - awayGoals);
  as.saves = Math.max(0, hs.onTarget - homeGoals);
  // Posse também sente o um a menos.
  const possessionHome = clamp(50 + (hStr - aStr) * 0.7 + rand(-9, 9) + (awayDown - homeDown) * 7
    + (hf.midfield - af.midfield), 28, 72);
  hs.possession = possessionHome; as.possession = 100 - possessionHome;

  const cards = [...homeCards.cards, ...awayCards.cards].sort((a, b) => a.minute - b.minute);
  // Estatísticas de cartões derivadas dos cartões reais da partida —
  // segundo amarelo conta como amarelo e como expulsão.
  for (const [st, teamCards] of [[hs, homeCards.cards], [as, awayCards.cards]]) {
    st.yellows = teamCards.filter((c) => c.type === "amarelo").length;
    st.reds = teamCards.filter((c) => c.type === "vermelho").length;
    st.fouls = Math.max(st.fouls, st.yellows + st.reds);
  }

  const events = [
    ...matchEvents(homeEff, homeGoals, homeCards.expelledAt, injuredAtOf(homeInjury), injurySubsOf(homeInjury)),
    ...matchEvents(awayEff, awayGoals, awayCards.expelledAt, injuredAtOf(awayInjury), injurySubsOf(awayInjury)),
  ].sort((a, b) => a.minute - b.minute);

  // Substituição (0.2): quem entra vem do banco da partida — disponível,
  // fora do 11 e sem suspensão. Titular não "entra" de novo e suspenso
  // nunca aparece. O mesmo nome não entra duas vezes.
  const subs = [[home, homeInjury], [away, awayInjury]].flatMap(([club, injury]) => {
    const entered = new Set(injury?.subIn ? [injury.subIn] : []);
    return [ri(55, 70), ri(70, 85)].map((minute) => {
      // Goleiro reserva não entra como jogador de linha em substituição
      // normal; ele só entra se o goleiro titular se lesionar/for expulso.
      const pool = (club.benchPlayers ?? []).filter((p) => p.pos !== "GOL" && !entered.has(p.name));
      const player = pickWeighted(pool.length ? pool : club.players.filter((p) => p.pos !== "GOL"));
      entered.add(player.name);
      return { minute, player: player.name, teamId: club.id };
    });
  });
  const bestPlayer = chooseBestPlayer(homeEff, awayEff, homeGoals, awayGoals, events, cards, hs, as);

  // Goleiro que mais agarrou na partida (nome real do elenco, posição GOL).
  // Se o titular foi expulso, quem fecha o jogo é o reserva — o destaque
  // não credita as defesas da partida inteira a quem saiu mais cedo.
  const keeperOf = (club, expelledAt, injury) => {
    const starter = club.players.find((p) => p.pos === "GOL");
    const starterOut = starter && (expelledAt.has(starter.name) || injury?.player === starter.name);
    if (starter && !starterOut) return starter.name;
    // Titular expulso ou lesionado: quem entrou no lugar (ou o reserva
    // real do elenco) assume o gol e leva o crédito das defesas.
    if (injury?.player === starter?.name && injury?.subIn) return injury.subIn;
    const reserve = (club.benchPlayers ?? []).find((p) => p.pos === "GOL" && !expelledAt.has(p.name))
      ?? club.players.find((p) => p.pos === "GOL" && p !== starter && !expelledAt.has(p.name));
    return reserve?.name ?? `Goleiro reserva do ${club.name}`;
  };
  const keepers = [
    { name: keeperOf(home, homeCards.expelledAt, homeInjury), teamId: home.id, saves: hs.saves },
    { name: keeperOf(away, awayCards.expelledAt, awayInjury), teamId: away.id, saves: as.saves },
  ].sort((a, b) => b.saves - a.saves);
  const goalkeeper = { ...keepers[0], otherSaves: keepers[1].saves, tied: keepers[0].saves === keepers[1].saves };

  return {
    home: homeId, away: awayId, homeGoals, awayGoals, events, cards, subs, injuries,
    // Titulares da partida: usados só para atualizar o desgaste da rodada
    // (o App remove antes de salvar, para o save não inchar).
    starters: { home: home.players.map((p) => p.name), away: away.players.map((p) => p.name) },
    // Tática de cada lado: usada só para atualizar o desgaste da rodada
    // (pressão +20, base +7, igual para jogador e IA). O App remove
    // antes de salvar, como faz com os titulares.
    tactics: { home: homeTactic.id, away: awayTactic.id },
    // Formações usadas (só os ids — o save não incha com os 22 nomes).
    formations: { home: hf.id, away: af.id },
    // Overalls em campo da partida (0.4), com 1 casa decimal: a crônica só
    // menciona quando ele conta a história (zebra/desfalque pesado). Save
    // antigo sem o campo cai na força base, como antes.
    overalls: {
      home: Number(home.overall.toFixed(1)),
      away: Number(away.overall.toFixed(1)),
    },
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
// 0.5: piso de 10 para clube da Série B não começar zerado/negativo
// (força 60 → 9 pela fórmula; o piso levanta para 10).
export const initialPatrimonio = (club) => Math.max(10, Math.round((club.strength - 58) * 4.5));
