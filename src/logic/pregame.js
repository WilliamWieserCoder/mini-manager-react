import { teamById } from "../data/teams.js";
import { sortTable } from "./simulate.js";
import { classicName, art, Art, doClub, aoClub, peloClub, plural } from "./narrative.js";

// Painel pré-jogo: informações e curiosidades do duelo, geradas dos dados
// reais da temporada (tabela, resultados anteriores, artilharia). Textos
// neutros, com bancos amplos de frases e semente estável por confronto/rodada,
// para o mesmo duelo sempre mostrar o mesmo painel.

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

function zoneOf(position, division = "A") {
  if (division === "B") {
    if (position === 1) return "líder da Série B";
    if (position <= 2) return "zona de acesso direto";
    if (position <= 6) return "zona de playoff de acesso";
    if (position >= 17) return "zona de rebaixamento à Série C";
    return "meio da tabela da B";
  }
  if (division === "C") {
    if (position === 1) return "líder da Série C";
    if (position <= 4) return "zona de acesso à Série B";
    if (position >= 17) return "Z4 da Série C";
    return "meio da tabela da C";
  }
  if (position === 1) return "líder";
  if (position <= 6) return "zona da Libertadores";
  if (position <= 12) return "zona da Sul-Americana";
  if (position >= 17) return "zona de rebaixamento";
  return "meio da tabela";
}

// Artilheiro de um clube no campeonato, direto dos eventos (sem depender do
// recorte top-15 da aba de artilharia).
function clubTopScorer(results, clubId) {
  const goals = new Map();
  for (const roundMatches of results) {
    for (const m of roundMatches) {
      for (const e of m.events ?? []) {
        if (e.teamId === clubId) goals.set(e.scorer, (goals.get(e.scorer) ?? 0) + 1);
      }
    }
  }
  let best = null;
  for (const [name, n] of goals) if (!best || n > best.goals) best = { name, goals: n };
  return best;
}

// Campanha como mandante/visitante, para curiosidades de mando de campo.
function splitRecord(results, clubId, asHome) {
  let played = 0, wins = 0, unbeaten = 0;
  for (const roundMatches of results) {
    const m = roundMatches.find((x) => (asHome ? x.home === clubId : x.away === clubId));
    if (!m) continue;
    played++;
    const mine = asHome ? m.homeGoals : m.awayGoals;
    const theirs = asHome ? m.awayGoals : m.homeGoals;
    if (mine > theirs) wins++;
    if (mine >= theirs) unbeaten++;
  }
  return { played, wins, unbeaten };
}

// overallInfo (0.4, opcional): { [clubId]: { inField, drop } } com o
// overall em campo de cada lado e a queda por desfalque contra o 11 de
// referência. Sem ele (chamada antiga), o favoritismo lê a força base.
export function preMatchInfo({ fixture, table, results, round, overallInfo = {}, division = "A" }) {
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
  const city = home.city.split("/")[0];

  // Favorito: overall em campo (0.4) + mando de campo. O texto fala de
  // futebol, não de número frio — o overall só aparece de vez em quando,
  // como referência rápida.
  const homeOverall = overallInfo[home.id]?.inField ?? home.strength;
  const awayOverall = overallInfo[away.id]?.inField ?? away.strength;
  const homeEdge = homeOverall + 4 - awayOverall;
  const favorite = Math.abs(homeEdge) <= 2 ? null : homeEdge > 0 ? home : away;
  const favoriteText = !favorite
    ? pick([
        `Confronto equilibradíssimo no papel: forças parelhas e o mando de campo, em ${city}, pode ser o fiel da balança.`,
        "Sem favorito claro — os dois chegam em pé de igualdade e o detalhe vai decidir.",
        `É daqueles jogos que ninguém crava: ${home.name} e ${away.name} se equivalem, e quem errar menos leva.`,
        `Equilíbrio total no duelo. ${Art(home)} ${home.name} tem a torcida; ${art(away)} ${away.name}, a chance de aprontar fora de casa.`,
      ])
    : favorite === home
      ? pick([
          `${Art(home)} ${home.name} é o favorito: joga em casa, diante da sua torcida, contra ${art(away)} ${away.name}, que precisará de uma atuação quase perfeita.`,
          `Favoritismo do mandante em ${city}: ${art(home)} ${home.name} recebe ${art(away)} ${away.name} com a torcida empurrando e o elenco mais forte no papel.`,
          `Em casa, ${art(home)} ${home.name} costuma mandar no jogo — e chega como favorito diante ${doClub(away)}. Mas Brasileirão adora uma zebra...`,
          `O favoritismo é ${doClub(home)} (overall em campo ${Math.round(homeOverall)} contra ${Math.round(awayOverall)}), ainda mais com o mando de campo. Resta saber se o papel se confirma na grama.`,
        ])
      : pick([
          `Mesmo fora de casa, ${art(away)} ${away.name} chega como favorito. Mas mando de campo em Brasileirão pesa — e muito.`,
          `O visitante é o favorito no papel, mas jogar em ${city} nunca é simples: ${art(home)} ${home.name} vai se fechar e esperar a chance de aprontar.`,
          `${Art(away)} ${away.name} entra com o time mais forte no papel (overall em campo ${Math.round(awayOverall)} contra ${Math.round(homeOverall)}), só que favoritismo fora de casa é sempre uma promessa, não uma garantia.`,
          `A lógica aponta para ${art(away)} ${away.name}; a arquibancada, para ${art(home)} ${home.name}. É esse o tempero do duelo.`,
        ]);

  // Curiosidades: cada uma entra com um tema, para nunca repetir assunto.
  // A ordem final mistura prioridade e sorteio da semente, então painéis de
  // rodadas diferentes não parecem carimbados.
  const pool = [];
  const add = (topic, priority, text) => pool.push({ topic, priority, text });

  if (classic) {
    add("classico", 100, pick([
      `É dia de ${classic}! Clássico não tem favorito: tem camisa, rivalidade e um estádio inteiro prendendo a respiração.`,
      `Hoje tem ${classic} — daqueles jogos que param a cidade e valem muito mais que três pontos para a torcida.`,
      `Respira fundo: é ${classic}. Em clássico, tabela e força viram detalhe diante da rivalidade.`,
      `${classic} em ${city}: quem vencer dorme com a cidade nas mãos; quem perder, ouve provocação a semana inteira.`,
    ]));
  }

  if (played === 0) {
    add("estreia", 90, pick([
      `Estreia no campeonato! ${home.name} e ${away.name} entram em campo zerados, com a temporada inteira pela frente — primeira impressão também conta na tabela.`,
      "Rodada de abertura: todo mundo com 0 pontos e o mesmo sonho. Quem largar vencendo já sai na frente na corrida.",
      `Primeiro capítulo da temporada em ${city}: ${home.name} e ${away.name} ainda são uma página em branco — hoje começa a história.`,
    ]));
  } else {
    const gap = Math.abs(homeRow.points - awayRow.points);
    const ahead = homeRow.points >= awayRow.points ? home : away;
    const behind = ahead === home ? away : home;
    if (gap === 0) {
      add("tabela", 70, pick([
        `Os dois estão empatados com ${plural(homeRow.points, "ponto", "pontos")} — quem vencer ultrapassa o rival direto e ainda ganha moral.`,
        `Mesma pontuação, mesmo objetivo: ${home.name} e ${away.name} brigam ponto a ponto, e hoje um deles desempata essa história.`,
      ]));
    } else if (gap <= 3) {
      add("tabela", 70, pick([
        gap === 1
          ? `Só 1 ponto separa os dois: se ${art(behind)} ${behind.name} vencer, passa ${art(ahead)} ${ahead.name} na tabela.`
          : `Só ${plural(gap, "ponto", "pontos")} separam os dois — ${art(ahead)} ${ahead.name} pode ver ${art(behind)} ${behind.name} encostar de vez se tropeçar.`,
        `Confronto direto na tabela: ${art(ahead)} ${ahead.name} tem ${plural(Math.max(homeRow.points, awayRow.points), "ponto", "pontos")}, ${art(behind)} ${behind.name} vem logo atrás, com ${Math.min(homeRow.points, awayRow.points)}.`,
      ]));
    } else if (gap >= 15) {
      add("tabela", 55, pick([
        `São ${plural(gap, "ponto", "pontos")} de distância na tabela — ${art(ahead)} ${ahead.name} vive outro campeonato, mas zebra adora um duelo assim.`,
        `No papel, um abismo de ${plural(gap, "ponto", "pontos")} separa os dois. Em campo, porém, são onze contra onze.`,
      ]));
    }

    // Melhor ataque / defesa do campeonato envolvidos?
    const bestAttack = [...table].sort((a, b) => b.gf - a.gf || a.ga - b.ga)[0];
    const bestDefense = [...table].sort((a, b) => a.ga - b.ga || b.gf - a.gf)[0];
    if (bestAttack.gf > 0 && (bestAttack.id === home.id || bestAttack.id === away.id)) {
      const club = teamById[bestAttack.id];
      const rival = club.id === home.id ? away : home;
      add("ataque", 60, pick([
        `${Art(club)} ${club.name} tem o melhor ataque do campeonato até aqui, com ${plural(bestAttack.gf, "gol marcado", "gols marcados")} — a defesa ${doClub(rival)} que se cuide.`,
        `Ninguém balança mais as redes que ${art(club)} ${club.name}: já são ${plural(bestAttack.gf, "gol", "gols")} no campeonato.`,
      ]));
    }
    if ((bestDefense.id === home.id || bestDefense.id === away.id) && played >= 3) {
      const club = teamById[bestDefense.id];
      add("defesa", 60, pick([
        `A defesa menos vazada do campeonato é ${doClub(club)}: só ${plural(bestDefense.ga, "gol sofrido", "gols sofridos")} em ${plural(played, "rodada", "rodadas")}. Furar esse bloqueio é missão das mais ingratas.`,
        `Muralha: ${art(club)} ${club.name} sofreu apenas ${plural(bestDefense.ga, "gol", "gols")} até aqui, a melhor marca defensiva do campeonato.`,
      ]));
    }

    // Artilheiros de cada lado (o mais relevante dos dois).
    const scorers = [home, away]
      .map((club) => ({ club, top: clubTopScorer(results, club.id) }))
      .filter((x) => x.top && x.top.goals >= 3)
      .sort((a, b) => b.top.goals - a.top.goals);
    if (scorers.length) {
      const { club, top } = scorers[0];
      add("artilheiro", 65, pick([
        `Olho nele: ${top.name} é o artilheiro ${doClub(club)} no campeonato, com ${plural(top.goals, "gol", "gols")}. Se derem espaço, ele guarda.`,
        `O homem-gol ${doClub(club)} atende por ${top.name}: ${plural(top.goals, "gol", "gols")} na temporada e faro apurado dentro da área.`,
        `Quem pode decidir é ${top.name}, artilheiro ${doClub(club)} com ${plural(top.goals, "gol marcado", "gols marcados")} até aqui.`,
      ]));
    }

    // Sequências dos dois lados.
    for (const club of [home, away]) {
      const form = recentForm(results, club.id, 38);
      const unbeaten = streak(form, "invicto");
      const winless = streak(form, "sem-vencer");
      const wins = streak(form, "vitorias");
      if (wins >= 3) {
        add(`sequencia-${club.id}`, 75, pick([
          `${Art(club)} ${club.name} vem embalado: ${plural(wins, "vitória seguida", "vitórias seguidas")} e moral lá em cima. Parar esse embalo é o desafio do adversário.`,
          `Sequência quente ${doClub(club)}: ${plural(wins, "triunfo consecutivo", "triunfos consecutivos")}. Time que entra em campo acreditando que não perde.`,
        ]));
      } else if (unbeaten >= 5) {
        add(`sequencia-${club.id}`, 68, pick([
          `${Art(club)} ${club.name} está invicto há ${plural(unbeaten, "jogo", "jogos")} — sequência que impõe respeito em qualquer adversário.`,
          `Faz ${plural(unbeaten, "rodada", "rodadas")} que ninguém vence ${art(club)} ${club.name}. A invencibilidade virou escudo e motivação.`,
        ]));
      } else if (winless >= 4) {
        add(`sequencia-${club.id}`, 72, pick([
          `Pressão ${doClub(club)}: já são ${plural(winless, "jogo", "jogos")} sem vencer, e a torcida cobra reação imediata.`,
          `O jejum ${doClub(club)} preocupa: ${plural(winless, "rodada", "rodadas")} sem vitória. Hoje, qualquer tropeço vira crise.`,
        ]));
      }
    }

    // Mando de campo: fortaleza do mandante ou visitante indigesto.
    const homeSplit = splitRecord(results, home.id, true);
    const awaySplit = splitRecord(results, away.id, false);
    if (homeSplit.played >= 4 && homeSplit.unbeaten === homeSplit.played) {
      add("mando", 62, pick([
        `${Art(home)} ${home.name} ainda não perdeu em casa neste campeonato: ${plural(homeSplit.played, "jogo", "jogos")} como mandante e nenhuma derrota. ${city} virou fortaleza.`,
        `Jogar em ${city} tem sido um pesadelo para os visitantes — ${art(home)} ${home.name} segue invicto diante da sua torcida.`,
      ]));
    } else if (awaySplit.played >= 4 && awaySplit.wins >= Math.ceil(awaySplit.played * 0.6)) {
      add("mando", 62, pick([
        `${Art(away)} ${away.name} é visitante indigesto: venceu ${awaySplit.wins} dos ${plural(awaySplit.played, "jogo", "jogos")} fora de casa. Mando de campo, para eles, é detalhe.`,
        `Fora de casa é que ${art(away)} ${away.name} gosta: ${plural(awaySplit.wins, "vitória", "vitórias")} como visitante até aqui.`,
      ]));
    }

    // Confronto anterior na temporada (returno).
    if (round > 19 && round <= 38) {
      const firstLeg = results[round - 20]?.find((m) =>
        (m.home === home.id && m.away === away.id) || (m.home === away.id && m.away === home.id));
      if (firstLeg) {
        const fh = teamById[firstLeg.home], fa = teamById[firstLeg.away];
        const firstWinner = firstLeg.homeGoals === firstLeg.awayGoals ? null
          : firstLeg.homeGoals > firstLeg.awayGoals ? fh : fa;
        add("reencontro", 80, pick([
          firstWinner
            ? `No primeiro turno, ${art(firstWinner)} ${firstWinner.name} levou a melhor: ${fh.name} ${firstLeg.homeGoals} x ${firstLeg.awayGoals} ${fa.name}. Hoje tem revanche — ou confirmação.`
            : `No primeiro turno, tudo igual: ${fh.name} ${firstLeg.homeGoals} x ${firstLeg.awayGoals} ${fa.name}. Quem desempata esse duelo no returno?`,
          `Reencontro: no turno, ${fh.name} ${firstLeg.homeGoals} x ${firstLeg.awayGoals} ${fa.name}. Quem leva o segundo capítulo?`,
          `Os dois já se enfrentaram nesta temporada e o placar foi ${fh.name} ${firstLeg.homeGoals} x ${firstLeg.awayGoals} ${fa.name}. Memória fresca dos dois lados.`,
        ]));
      }
    }
  }

  // Ordena por prioridade com um toque de sorteio e fica com até 3 temas.
  const curiosities = pool
    .map((c) => ({ ...c, score: c.priority + rand() * 18 }))
    .sort((a, b) => b.score - a.score)
    .filter((c, i, arr) => arr.findIndex((x) => x.topic === c.topic) === i)
    .slice(0, 3)
    .map((c) => c.text);

  // O que está em jogo, conforme rodada e zonas dos dois clubes.
  const topZone = (pos) => division === "A" ? pos <= 6 : division === "B" ? pos <= 6 : pos <= 4;
  const dropZone = (pos) => pos >= 17;
  let stakes;
  if (round > 38) {
    stakes = round === 39
      ? "Playoff de acesso, jogo de ida: quem sair na frente leva a vantagem para a volta — e empate no agregado premia o melhor colocado na tabela."
      : "Playoff de acesso, jogo de volta: é hoje que se decide quem sobe para a Série A. Sem rede de proteção.";
  } else if (division === "B" && round === 38) {
    stakes = pick([
      "Rodada final da Série B: acesso direto, playoff e o Z4 se decidem hoje.",
      "Última rodada da B: depois do apito final, quem sobe e quem vai ao playoff estará definido.",
    ]);
  } else if (division === "B" && round >= 34) {
    stakes = pick([
      "Reta final da Série B: cada ponto vale ouro na briga pelo acesso e pelo playoff.",
      "Faltam poucas rodadas na B e não há margem para erro — é jogo de decisão pelo acesso.",
    ]);
  } else if (division === "B" && homePos <= 6 && awayPos <= 6 && played >= 5) {
    stakes = pick([
      "Confronto direto pelo acesso: os dois estão na zona de subida/playoff e quem vencer ganha força na briga para voltar à Série A.",
      "Jogo de seis pontos na parte de cima da B: vencer aqui é abrir distância de um rival direto pelo acesso.",
    ]);
  } else if (division === "B" && homePos >= 15 && awayPos >= 15 && played >= 5) {
    stakes = pick([
      "Confronto direto na parte de baixo da B: perder aqui complica — e muito — a vida na tabela.",
      "Jogo de seis pontos contra o Z4 da Série B: quem vencer respira; quem perder, afunda.",
    ]);
  } else if (division === "B" && ((homePos <= 6 && awayPos >= 15) || (awayPos <= 6 && homePos >= 15)) && played >= 5) {
    stakes = "Extremos da tabela da B se encontram: um briga pelo acesso, o outro para não cair para a Série C. Motivação não falta de nenhum lado.";
  } else if (division === "C" && round === 38) {
    stakes = pick([
      "Rodada final da Série C: os quatro acessos à Série B se decidem hoje.",
      "Última rodada da C: depois do apito final, quem sobe para a B estará definido.",
    ]);
  } else if (division === "C" && round >= 34) {
    stakes = pick([
      "Reta final da Série C: cada ponto vale ouro na briga pelo acesso à Série B.",
      "Faltam poucas rodadas na C e o G4 não perdoa tropeço — é jogo de decisão pelo acesso.",
    ]);
  } else if (division === "C" && homePos <= 4 && awayPos <= 4 && played >= 5) {
    stakes = pick([
      "Confronto direto pelo acesso: os dois estão no G4 da Série C e quem vencer ganha força na briga para subir à B.",
      "Jogo de seis pontos na parte de cima da C: vencer aqui é abrir distância de um rival direto pelo acesso.",
    ]);
  } else if (division === "C" && ((homePos <= 4 && awayPos >= 15) || (awayPos <= 4 && homePos >= 15)) && played >= 5) {
    stakes = "Extremos da tabela da C se encontram: um briga pelo acesso à Série B, o outro para sair do fundo. Motivação não falta de nenhum lado.";
  } else if (round === 38) {
    stakes = pick([
      "Rodada final! É o último capítulo da temporada: título, vagas continentais e rebaixamento se decidem hoje.",
      "Última rodada do campeonato: depois do apito final, não há mais conserto. É tudo ou nada.",
    ]);
  } else if (round >= 34) {
    stakes = pick([
      "Reta final do campeonato: cada ponto vale ouro na briga por título, Libertadores e contra o rebaixamento.",
      "Faltam poucas rodadas e não há mais margem para erro — é jogo de decisão.",
      `Contagem regressiva: restam ${plural(39 - round, "rodada", "rodadas")} e cada resultado redesenha a tabela.`,
    ]);
  } else if (classic && played >= 3) {
    stakes = pick([
      "Além dos três pontos, está em jogo o orgulho da torcida — clássico se ganha também na arquibancada.",
      "Vale três pontos na tabela e uma semana inteira de paz (ou de provocação) fora dela.",
    ]);
  } else if (topZone(homePos) && topZone(awayPos) && played >= 5) {
    stakes = pick([
      "Duelo direto na parte de cima: os dois estão na zona da Libertadores e quem vencer ganha força na briga pelo topo.",
      "Confronto de G6: vencer aqui é abrir distância de um rival direto na corrida continental.",
    ]);
  } else if (homePos >= 15 && awayPos >= 15 && round >= 30) {
    stakes = pick([
      "Confronto direto contra o rebaixamento, jogo de seis pontos: quem vencer respira; quem perder fica a um passo da Série B.",
      "Na reta final, duelo de quem briga para não cair: perder aqui pode significar um ano inteiro na Série B.",
    ]);
  } else if (dropZone(homePos) && dropZone(awayPos) && played >= 5) {
    stakes = pick([
      "Confronto direto contra o rebaixamento: perder aqui complica — e muito — a vida na tabela.",
      "Jogo de seis pontos na parte de baixo: quem vencer respira; quem perder, afunda.",
    ]);
  } else if ((topZone(homePos) && dropZone(awayPos)) || (dropZone(homePos) && topZone(awayPos))) {
    const top = topZone(homePos) ? home : away;
    const bottom = top === home ? away : home;
    stakes = played >= 5
      ? pick([
          `Extremos da tabela se encontram: ${art(top)} ${top.name} defende lugar no G6, enquanto ${art(bottom)} ${bottom.name} luta para sair do Z4. Motivação não falta de nenhum lado.`,
          `Para ${art(top)} ${top.name}, é jogo de se firmar no topo; para ${art(bottom)} ${bottom.name}, é questão de sobrevivência.`,
        ])
      : pick([
          "Três pontos que podem mudar o humor da semana e a posição na tabela.",
          "Jogo para somar e subir: no Brasileirão, quem pisca perde posição.",
        ]);
  } else if ((homePos === 1 || awayPos === 1) && played >= 5) {
    const leader = homePos === 1 ? home : away;
    stakes = pick([
      `O líder ${leader.name} entra em campo defendendo a ponta — todo mundo quer derrubar quem está no topo.`,
      `Quem manda no campeonato é ${art(leader)} ${leader.name}, e manter a liderança passa por vencer esse duelo.`,
    ]);
  } else if (round === 19) {
    stakes = "Última rodada do primeiro turno: fechar a metade do campeonato bem posicionado faz diferença no returno.";
  } else if (round === 20) {
    stakes = "Começa o returno: agora é jogo de volta contra todo mundo, e cada tropeço custa mais caro.";
  } else if (division === "A" && played >= 8 && (homePos <= 12 || awayPos <= 12)) {
    stakes = pick([
      "Na briga pelas vagas continentais, tropeçar contra rival direto custa dobrado.",
      "Cada ponto aproxima ou afasta da Libertadores — e a concorrência não espera ninguém.",
    ]);
  } else if (played < 5) {
    stakes = pick([
      "Começo de campeonato é terra de ninguém: quem somar cedo ganha tranquilidade para o resto da temporada.",
      "Ainda é cedo, mas ponto perdido agora faz falta lá na frente — ninguém quer largar atrás.",
      `Em ${city}, ${art(home)} ${home.name} quer fazer valer o mando; ${art(away)} ${away.name} sonha em voltar para casa com pontos na bagagem.`,
      "As primeiras rodadas desenham o humor da temporada: vencer embala, perder acende o sinal amarelo.",
    ]);
  } else {
    stakes = pick([
      "Três pontos que podem mudar o humor da semana e a posição na tabela.",
      "Jogo para somar e subir: no Brasileirão, quem pisca perde posição.",
      `Em ${city}, ${art(home)} ${home.name} quer fazer valer o mando; ${art(away)} ${away.name} sonha em voltar para casa com pontos na bagagem.`,
      "Campeonato longo se constrói rodada a rodada — e essa vale tanto quanto qualquer final.",
      `${Art(home)} ${home.name} joga pela afirmação em casa; ${art(away)} ${away.name}, para provar que pode pontuar em qualquer estádio.`,
    ]);
  }

  return {
    classic,
    favoriteText,
    stakes,
    curiosities,
    home: { club: home, position: homePos, row: homeRow, form: recentForm(results, home.id), zone: zoneOf(homePos, division), overall: homeOverall, overallDrop: overallInfo[home.id]?.drop ?? 0 },
    away: { club: away, position: awayPos, row: awayRow, form: recentForm(results, away.id), zone: zoneOf(awayPos, division), overall: awayOverall, overallDrop: overallInfo[away.id]?.drop ?? 0 },
    played,
  };
}
