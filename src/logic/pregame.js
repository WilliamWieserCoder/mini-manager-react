import { teamById } from "../data/teams.js";
import { sortTable, playerStats } from "./simulate.js";
import { classicName } from "./narrative.js";

// Painel pré-jogo: informações e curiosidades do duelo, geradas dos dados
// reais da temporada (tabela, resultados anteriores, artilharia). Textos
// neutros, com variedade de frases e semente estável por confronto/rodada.

function rng(seed) {
  let s = seed || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function seedFrom(fixture, round) {
  const raw = `${fixture.home}|${fixture.away}|${round}`;
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) { h ^= raw.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function recentForm(results, clubId, limit = 5) {
  const form = [];
  for (const roundMatches of results) {
    const m = roundMatches.find((x) => x.home === clubId || x.away === clubId);
    if (!m) continue;
    const mine = m.home === clubId ? m.homeGoals : m.awayGoals;
    const theirs = m.home === clubId ? m.awayGoals : m.homeGoals;
    form.push(mine > theirs ? "V" : mine < theirs ? "D" : "E");
  }
  return form.slice(-limit);
}

function streak(form, kind) {
  let n = 0;
  for (let i = form.length - 1; i >= 0; i--) {
    const ok = kind === "invicto" ? form[i] !== "D"
      : kind === "sem-vencer" ? form[i] !== "V"
      : form[i] === "V";
    if (!ok) break;
    n++;
  }
  return n;
}

function zoneOf(position) {
  if (position === 1) return "líder";
  if (position <= 5) return "zona da Libertadores";
  if (position <= 7) return "zona da pré-Libertadores";
  if (position <= 13) return "zona da Sul-Americana";
  if (position >= 17) return "zona de rebaixamento";
  return "meio da tabela";
}

export function preMatchInfo({ fixture, table, results, round }) {
  const home = teamById[fixture.home];
  const away = teamById[fixture.away];
  const sorted = sortTable(table);
  const posOf = (id) => sorted.findIndex((r) => r.id === id) + 1;
  const rowOf = (id) => table.find((r) => r.id === id);
  const homeRow = rowOf(home.id), awayRow = rowOf(away.id);
  const homePos = posOf(home.id), awayPos = posOf(away.id);
  const played = results.length;
  const rand = rng(seedFrom(fixture, round));
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const classic = classicName(home.id, away.id);

  // Favorito: força + mando de campo.
  const homeEdge = home.strength + 4 - away.strength;
  const favorite = Math.abs(homeEdge) <= 2 ? null : homeEdge > 0 ? home : away;
  const favoriteText = !favorite
    ? pick([
        "Confronto equilibradíssimo no papel: forças parelhas e o mando de campo pode ser o fiel da balança.",
        "Sem favorito claro — os dois chegam em pé de igualdade e o detalhe vai decidir.",
      ])
    : favorite === home
      ? pick([
          `O ${home.name} é o favorito: joga em casa, diante da sua torcida, e tem força ${home.strength} contra ${away.strength} do ${away.name}.`,
          `Favoritismo do mandante: o ${home.name} (força ${home.strength}) recebe o ${away.name} (força ${away.strength}) com a torcida empurrando.`,
        ])
      : pick([
          `Mesmo fora de casa, o ${away.name} chega como favorito: força ${away.strength} contra ${home.strength} do ${home.name}. Mas mando de campo em Brasileirão pesa...`,
          `O visitante é o favorito no papel — ${away.name} tem força ${away.strength} contra ${home.strength} do ${home.name} —, mas jogar fora de casa nunca é simples.`,
        ]);

  const curiosities = [];

  if (classic) {
    curiosities.push(pick([
      `É dia de ${classic}! Clássico não tem favorito: tem camisa, rivalidade e um estádio inteiro prendendo a respiração.`,
      `Hoje tem ${classic} — daqueles jogos que param a cidade e valem muito mais que três pontos para a torcida.`,
      `Respira fundo: é ${classic}. Em clássico, tabela e força viram detalhe diante da rivalidade.`,
    ]));
  }

  if (played === 0) {
    curiosities.push(pick([
      `Estreia no campeonato! ${home.name} e ${away.name} entram em campo zerados, com a temporada inteira pela frente — primeira impressão também conta na tabela.`,
      `Rodada de abertura: todo mundo com 0 pontos e o mesmo sonho. Quem largar vencendo já sai na frente na corrida.`,
    ]));
  } else {
    const gap = Math.abs(homeRow.points - awayRow.points);
    if (gap === 0) {
      curiosities.push(`Os dois estão empatados em pontos (${homeRow.points}) — quem vencer ultrapassa o rival direto na tabela.`);
    } else if (gap <= 3) {
      const ahead = homeRow.points > awayRow.points ? home : away;
      const behind = ahead === home ? away : home;
      curiosities.push(`Só ${gap} ponto(s) separam os dois: o ${ahead.name} (${Math.max(homeRow.points, awayRow.points)} pts) pode ver o ${behind.name} encostar de vez se tropeçar.`);
    } else if (gap >= 15) {
      const ahead = homeRow.points > awayRow.points ? home : away;
      curiosities.push(`São ${gap} pontos de distância na tabela — o ${ahead.name} vive outro campeonato, mas zebra adora um duelo assim.`);
    }

    // Melhor ataque / defesa do campeonato envolvidos?
    const bestAttack = [...table].sort((a, b) => b.gf - a.gf)[0];
    const bestDefense = [...table].sort((a, b) => a.ga - b.ga)[0];
    if (bestAttack.gf > 0 && (bestAttack.id === home.id || bestAttack.id === away.id)) {
      curiosities.push(`O ${teamById[bestAttack.id].name} tem o melhor ataque do Brasileirão até aqui, com ${bestAttack.gf} gols marcados.`);
    }
    if ((bestDefense.id === home.id || bestDefense.id === away.id) && played >= 3) {
      curiosities.push(`A defesa menos vazada do campeonato é a do ${teamById[bestDefense.id].name}: só ${bestDefense.ga} gols sofridos em ${played} rodadas.`);
    }

    // Artilheiros de cada lado.
    const { scorers } = playerStats(results);
    for (const club of [home, away]) {
      const top = scorers.find((p) => p.teamId === club.id);
      if (top && top.goals >= 3) {
        curiosities.push(`Olho nele: ${top.name} é o artilheiro do ${club.name} no campeonato, com ${top.goals} gols.`);
        break;
      }
    }

    // Sequências.
    for (const club of [home, away]) {
      const form = recentForm(results, club.id, 38);
      const unbeaten = streak(form, "invicto");
      const winless = streak(form, "sem-vencer");
      const wins = streak(form, "vitorias");
      if (wins >= 3) { curiosities.push(`O ${club.name} vem embalado: ${wins} vitórias seguidas e moral lá em cima.`); break; }
      if (unbeaten >= 5) { curiosities.push(`O ${club.name} está invicto há ${unbeaten} jogos — sequência que impõe respeito.`); break; }
      if (winless >= 4) { curiosities.push(`Pressão no ${club.name}: já são ${winless} jogos sem vencer, e a torcida cobra reação.`); break; }
    }

    // Confronto anterior na temporada (returno).
    if (round > 19) {
      const firstLeg = results[round - 20]?.find((m) =>
        (m.home === home.id && m.away === away.id) || (m.home === away.id && m.away === home.id));
      if (firstLeg) {
        const fh = teamById[firstLeg.home], fa = teamById[firstLeg.away];
        curiosities.push(pick([
          `No primeiro turno, deu ${fh.name} ${firstLeg.homeGoals} x ${firstLeg.awayGoals} ${fa.name}. Hoje tem revanche — ou confirmação.`,
          `Reencontro: no turno, ${fh.name} ${firstLeg.homeGoals} x ${firstLeg.awayGoals} ${fa.name}. Quem leva o segundo capítulo?`,
        ]));
      }
    }
  }

  // O que está em jogo.
  let stakes;
  if (round === 38) {
    stakes = "Rodada final! É o último capítulo da temporada: título, vagas continentais e rebaixamento se decidem hoje.";
  } else if (round >= 34) {
    stakes = pick([
      "Reta final do campeonato: cada ponto vale ouro na briga por título, Libertadores e contra o rebaixamento.",
      "Faltam poucas rodadas e não há mais margem para erro — é jogo de decisão.",
    ]);
  } else if (homePos <= 5 && awayPos <= 5 && played >= 5) {
    stakes = "Duelo direto na parte de cima: os dois estão na zona da Libertadores e quem vencer ganha fôlego na briga pelo topo.";
  } else if (homePos >= 17 && awayPos >= 17 && played >= 5) {
    stakes = "Confronto direto contra o rebaixamento: perder aqui complica — e muito — a vida na tabela.";
  } else if ((homePos === 1 || awayPos === 1) && played >= 5) {
    const leader = homePos === 1 ? home : away;
    stakes = `O líder ${leader.name} entra em campo defendendo a ponta — todo mundo quer derrubar quem está no topo.`;
  } else if (round === 19) {
    stakes = "Última rodada do primeiro turno: fechar a metade do campeonato bem posicionado faz diferença no returno.";
  } else if (round === 20) {
    stakes = "Começa o returno: agora é jogo de volta contra todo mundo, e cada tropeço custa mais caro.";
  } else {
    stakes = pick([
      "Três pontos que podem mudar o humor da semana e a posição na tabela.",
      "Jogo para somar e subir: no Brasileirão, quem pisca perde posição.",
    ]);
  }

  return {
    classic,
    favoriteText,
    stakes,
    curiosities: curiosities.slice(0, 3),
    home: { club: home, position: homePos, row: homeRow, form: recentForm(results, home.id), zone: zoneOf(homePos) },
    away: { club: away, position: awayPos, row: awayRow, form: recentForm(results, away.id), zone: zoneOf(awayPos) },
    played,
  };
}
