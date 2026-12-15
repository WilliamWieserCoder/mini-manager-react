import { teamById } from "../data/teams.js";

// Crônica esportiva gerada a partir dos dados reais da partida simulada.
// Determinística: a mesma partida sempre gera o mesmo texto (semente derivada
// do confronto, placar e eventos), então relatórios antigos salvos sem
// descrição ganham a narrativa na hora, sem mudar a cada renderização.

const CLASSICS = {
  "gremio|internacional": "Grenal",
  "atletico-mg|cruzeiro": "clássico mineiro",
  "bahia|vitoria": "Ba-Vi",
  "athletico|coritiba": "Atletiba",
  "botafogo|flamengo": "clássico da rivalidade",
  "botafogo|fluminense": "clássico vovô",
  "botafogo|vasco": "clássico da amizade",
  "flamengo|fluminense": "Fla-Flu",
  "flamengo|vasco": "Clássico dos Milhões",
  "fluminense|vasco": "clássico dos gigantes",
  "corinthians|palmeiras": "Dérbi Paulista",
  "corinthians|santos": "clássico alvinegro",
  "corinthians|sao-paulo": "Majestoso",
  "palmeiras|santos": "clássico da saudade",
  "palmeiras|sao-paulo": "Choque-Rei",
  "santos|sao-paulo": "San-São",
};

export function classicName(homeId, awayId) {
  return CLASSICS[[homeId, awayId].sort().join("|")] ?? null;
}

function seedFrom(match, round) {
  const raw = [
    match.home, match.away, match.homeGoals, match.awayGoals, round ?? "",
    ...(match.events ?? []).map((e) => `${e.minute}${e.scorer}`),
  ].join("|");
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed) {
  let s = seed || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const fmt = (v) => String(v).replace(".", ",");

export function matchNarrative(match, context = {}) {
  if (!match || !teamById[match.home] || !teamById[match.away]) return null;
  const { clubId = null, round = null, position = null, points = null } = context;
  const home = teamById[match.home];
  const away = teamById[match.away];
  const hg = match.homeGoals ?? 0;
  const ag = match.awayGoals ?? 0;
  const events = [...(match.events ?? [])].sort((a, b) => a.minute - b.minute);
  const cards = match.cards ?? [];
  const stats = match.stats ?? null;
  const rand = rng(seedFrom(match, round));
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];

  const draw = hg === ag;
  const winner = draw ? null : hg > ag ? home : away;
  const loser = draw ? null : hg > ag ? away : home;
  const winnerGoals = Math.max(hg, ag);
  const loserGoals = Math.min(hg, ag);
  const margin = winnerGoals - loserGoals;
  const total = hg + ag;
  const classic = classicName(match.home, match.away);
  const zebra = winner && winner.strength + 8 <= loser.strength;
  const favoriteStumble = winner && loser.strength + 8 <= winner.strength && margin <= 1;
  const goleada = margin >= 3 || winnerGoals >= 4;

  // Linha do tempo do placar: quem saiu na frente, virada, empate tardio.
  let h = 0, a = 0, firstScorer = null, comeback = false, lateEqualizer = null, lateWinner = null;
  const scorerCount = new Map();
  for (const e of events) {
    const before = h - a;
    if (e.teamId === match.home) h++; else a++;
    if (!firstScorer) firstScorer = e;
    scorerCount.set(e.scorer, (scorerCount.get(e.scorer) ?? 0) + 1);
    if (winner && ((winner === home && before < 0 && h > a) || (winner === away && before > 0 && a > h))) comeback = true;
    if (draw && e.minute >= 85 && h === a && total > 0) lateEqualizer = e;
    if (!draw && e.minute >= 85 && Math.abs(h - a) === 1 && e.teamId === winner.id) lateWinner = e;
  }
  const hatTrick = [...scorerCount.entries()].find(([, n]) => n >= 3);
  const brace = [...scorerCount.entries()].find(([, n]) => n === 2);
  const reds = cards.filter((c) => c.type === "vermelho");
  const earlyGoal = firstScorer && firstScorer.minute <= 10;

  const scoreText = `${home.name} ${hg} x ${ag} ${away.name}`;
  const paragraphs = [];

  // Abertura: o tom da crônica conforme o roteiro do jogo.
  let opening;
  if (classic && total >= 4) {
    opening = pick([
      `Que ${classic}, senhoras e senhores! ${scoreText}, num jogo que teve de tudo e deixou a torcida sem fôlego até o apito final.`,
      `Clássico é clássico — e esse ${classic} entregou tudo: ${scoreText}, com emoção do primeiro ao último minuto.`,
    ]);
  } else if (classic) {
    opening = pick([
      `No ${classic}, quem levou a melhor foi ${winner ? `o ${winner.name}` : "ninguém: honras divididas"} — ${scoreText}, num duelo tenso, de marcação forte e coração na boca.`,
      `${classic} não se joga, se vence — e o placar de ${scoreText} conta só parte da história de um confronto pegado do início ao fim.`,
    ]);
  } else if (zebra) {
    opening = pick([
      `ZEBRAÇA no Brasileirão! O ${winner.name} derrubou o gigante ${loser.name} por ${winnerGoals} a ${loserGoals} e calou quem achava que os três pontos já tinham dono.`,
      `Ninguém apostava, mas o futebol adora contrariar: ${scoreText}. O ${winner.name} fez o jogo da vida e derrubou o favorito ${loser.name}.`,
      `O gigante caiu! ${scoreText} — atuação heroica do ${winner.name}, que encarou o ${loser.name} de igual para igual e saiu com uma vitória para guardar na memória.`,
    ]);
  } else if (goleada) {
    opening = pick([
      `Show de bola! O ${winner.name} atropelou o ${loser.name} por ${winnerGoals} a ${loserGoals} e transformou a partida em festa.`,
      `Foi passeio: ${scoreText}. O ${winner.name} dominou do apito inicial ao final e não deu a menor chance ao ${loser.name}.`,
      `Goleada daquelas para embalar a semana: ${scoreText}, com o ${winner.name} sobrando em campo e o ${loser.name} sem resposta.`,
    ]);
  } else if (comeback) {
    opening = pick([
      `Virada espetacular! O ${winner.name} saiu atrás, não se entregou e buscou o ${winnerGoals} a ${loserGoals} sobre o ${loser.name} na base da raça.`,
      `Quem saiu do estádio mais cedo perdeu o melhor: depois de estar perdendo, o ${winner.name} virou para ${winnerGoals} a ${loserGoals} diante do ${loser.name}.`,
    ]);
  } else if (lateWinner) {
    opening = pick([
      `No apagar das luzes! Gol de ${lateWinner.scorer} aos ${lateWinner.minute} minutos decidiu: ${scoreText}, e a torcida do ${winner.name} foi à loucura.`,
      `Futebol é cruel e maravilhoso ao mesmo tempo: quando tudo indicava o empate, ${lateWinner.scorer} apareceu aos ${lateWinner.minute}' e deu a vitória ao ${winner.name} por ${winnerGoals} a ${loserGoals}.`,
    ]);
  } else if (lateEqualizer) {
    opening = pick([
      `Empate com sabor de vitória! Aos ${lateEqualizer.minute} minutos, ${lateEqualizer.scorer} salvou o ${teamById[lateEqualizer.teamId].name} e decretou o ${hg} a ${ag} num final de jogo eletrizante.`,
      `Quando a derrota parecia certa, ${lateEqualizer.scorer} surgiu aos ${lateEqualizer.minute}' para empatar: ${scoreText}. Que final de partida!`,
    ]);
  } else if (total === 0) {
    opening = pick([
      `Zero a zero de tirar o fôlego: ${home.name} e ${away.name} travaram um duelo de defesas, com chances dos dois lados e os goleiros trabalhando dobrado.`,
      `Placar em branco, mas longe de ser jogo morno: ${home.name} e ${away.name} se anularam num 0 a 0 de muita entrega e pouca pontaria.`,
    ]);
  } else if (draw) {
    opening = pick([
      `Jogo lá e cá, emoção até o fim e honras divididas: ${scoreText}, num empate que nenhum dos dois pode chamar de injusto.`,
      `${scoreText} — empate movimentado, com os dois times buscando a vitória até o último lance.`,
    ]);
  } else if (favoriteStumble) {
    opening = pick([
      `Sufoco do favorito! O ${winner.name} venceu o ${loser.name} por ${winnerGoals} a ${loserGoals}, mas precisou suar muito mais do que o esperado.`,
      `Vitória com gosto de alívio: ${scoreText}. O ${winner.name} confirmou o favoritismo, mas o ${loser.name} vendeu caro a derrota.`,
    ]);
  } else {
    opening = pick([
      `Vitória do ${winner.name}: ${scoreText}, em partida que premiou quem foi mais eficiente nas chances criadas.`,
      `${scoreText}. O ${winner.name} controlou os momentos decisivos e garantiu os três pontos diante do ${loser.name}.`,
      `Três pontos na conta do ${winner.name}: ${winnerGoals} a ${loserGoals} sobre o ${loser.name}, num jogo de detalhes.`,
    ]);
  }
  paragraphs.push(opening);

  // O roteiro dos gols.
  if (events.length > 0) {
    const parts = [];
    if (earlyGoal) {
      parts.push(pick([
        `O jogo mal tinha começado e ${firstScorer.scorer} já balançava as redes aos ${firstScorer.minute} minutos${firstScorer.assist ? `, após assistência de ${firstScorer.assist}` : ""}, incendiando a partida.`,
        `Gol relâmpago: ${firstScorer.scorer} abriu o placar aos ${firstScorer.minute}'${firstScorer.assist ? ` servido por ${firstScorer.assist}` : ""} e mudou o roteiro do confronto.`,
      ]));
    } else if (firstScorer) {
      parts.push(pick([
        `Quem abriu o placar foi ${firstScorer.scorer}, aos ${firstScorer.minute} minutos${firstScorer.assist ? `, com assistência de ${firstScorer.assist}` : ""}.`,
        `O primeiro grito de gol veio aos ${firstScorer.minute}', com ${firstScorer.scorer}${firstScorer.assist ? ` completando a jogada de ${firstScorer.assist}` : ""}.`,
      ]));
    }
    const rest = events.slice(1);
    if (rest.length > 0 && rest.length <= 3) {
      const mentions = rest.map((e) => `${e.scorer} (${teamById[e.teamId].short}, ${e.minute}')`).join(", ");
      parts.push(pick([
        `Depois vieram os gols de ${mentions}, num roteiro que manteve o jogo aberto até o fim.`,
        `O placar ainda se mexeu com ${mentions}.`,
      ]));
    } else if (rest.length > 3) {
      parts.push(pick([
        `Daí em diante foi um festival: ${total} gols no total, com as redes balançando dos dois lados e nenhuma defesa tendo sossego.`,
        `O que se viu depois foi um troca-troca de gols — ${total} no total — daqueles jogos que ninguém quer que acabem.`,
      ]));
    }
    if (hatTrick) {
      parts.push(pick([
        `E teve dono da noite: ${hatTrick[0]} marcou ${hatTrick[1]} vezes e levou a bola do jogo para casa.`,
        `Noite mágica de ${hatTrick[0]}, autor de ${hatTrick[1]} gols — atuação para entrar na história da temporada.`,
      ]));
    } else if (brace && total >= 3) {
      parts.push(`${brace[0]} foi o nome do jogo no ataque, com dois gols marcados.`);
    }
    if (parts.length) paragraphs.push(parts.join(" "));
  }

  // Leitura do jogo pelos números.
  if (stats?.home && stats?.away) {
    const hs = stats.home, as = stats.away;
    const notes = [];
    const possLeader = hs.possession >= as.possession ? home : away;
    const possValue = Math.max(hs.possession, as.possession);
    const xgLeader = hs.xg >= as.xg ? home : away;
    if (possValue >= 62) {
      notes.push(`O ${possLeader.name} teve a bola nos pés (${possValue}% de posse) e tentou mandar no ritmo da partida`);
    }
    if (winner && xgLeader.id !== winner.id && Math.abs(hs.xg - as.xg) >= 0.8) {
      notes.push(`o ${loser.name} até criou mais (xG de ${fmt(Math.max(hs.xg, as.xg))} contra ${fmt(Math.min(hs.xg, as.xg))}), mas futebol se decide na rede, não na estatística`);
    } else if (Math.abs(hs.xg - as.xg) >= 1.2) {
      notes.push(`nos gols esperados, o ${xgLeader.name} foi bem superior (${fmt(Math.max(hs.xg, as.xg))} a ${fmt(Math.min(hs.xg, as.xg))} de xG)`);
    }
    const shotsLeader = hs.shots >= as.shots ? home : away;
    if (Math.max(hs.shots, as.shots) >= 18) {
      notes.push(`o ${shotsLeader.name} finalizou ${Math.max(hs.shots, as.shots)} vezes, bombardeando a meta adversária`);
    }
    const savesLeader = hs.saves >= as.saves ? home : away;
    if (Math.max(hs.saves, as.saves) >= 6) {
      notes.push(`o goleiro do ${savesLeader.name} foi exigido ao extremo, com ${Math.max(hs.saves, as.saves)} defesas`);
    }
    if (reds.length > 0) {
      const r = reds[0];
      notes.push(`o jogo ainda teve expulsão: ${r.player}, do ${teamById[r.teamId].name}, viu o cartão vermelho aos ${r.minute}' e deixou o time com um a menos`);
    }
    if (notes.length) {
      const chosen = notes.slice(0, 2);
      const sentence = chosen.join("; ");
      paragraphs.push(sentence.charAt(0).toUpperCase() + sentence.slice(1) + ".");
    }
  } else if (reds.length > 0) {
    const r = reds[0];
    paragraphs.push(`O jogo ainda teve expulsão: ${r.player}, do ${teamById[r.teamId].name}, foi para o chuveiro mais cedo aos ${r.minute} minutos.`);
  }

  // Craque e contexto na tabela/temporada.
  const closing = [];
  if (match.bestPlayer?.name) {
    closing.push(pick([
      `O craque da partida foi ${match.bestPlayer.name}, do ${teamById[match.bestPlayer.teamId].name}, com nota ${fmt(match.bestPlayer.rating)}.`,
      `Destaque absoluto para ${match.bestPlayer.name} (${teamById[match.bestPlayer.teamId].name}), eleito o melhor em campo com nota ${fmt(match.bestPlayer.rating)}.`,
    ]));
  }
  if (round === 1) {
    closing.push("Era só a estreia — e o campeonato já mostrou que ninguém vai ter vida fácil.");
  } else if (round === 19) {
    closing.push("Com o fim do primeiro turno, a tabela começa a separar quem briga no topo de quem luta embaixo.");
  } else if (round === 38) {
    closing.push("Na rodada final, cada lance valia uma temporada inteira — e foi assim que a história se escreveu.");
  } else if (round >= 34) {
    closing.push("Na reta final do campeonato, cada ponto pesa como uma final.");
  }
  if (clubId && position) {
    const mine = teamById[clubId];
    const zone = position === 1 ? "na liderança do campeonato"
      : position <= 5 ? "na zona de classificação para a Libertadores"
      : position <= 7 ? "na zona da pré-Libertadores"
      : position <= 13 ? "na zona da Sul-Americana"
      : position >= 17 ? "na zona de rebaixamento, precisando reagir"
      : "no meio da tabela";
    closing.push(`Com o resultado, o ${mine.name} ocupa o ${position}º lugar${points != null ? `, com ${points} pontos` : ""}, ${zone}.`);
  }
  if (closing.length) paragraphs.push(closing.join(" "));

  return paragraphs;
}
