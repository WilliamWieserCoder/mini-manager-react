import { teamById } from "../data/teams.js";

// Crônica esportiva gerada a partir dos dados reais da partida simulada.
// Determinística: a mesma partida sempre gera o mesmo texto (semente derivada
// do confronto, placar e eventos), então relatórios antigos salvos sem
// descrição ganham a narrativa na hora, sem mudar a cada renderização.
// Textos neutros: nenhum clube recebe tratamento especial.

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
  // 0.5: clássicos da Série B.
  "atletico-go|goias": "clássico goiano",
  "goias|vila-nova": "clássico goiano",
  "atletico-go|vila-nova": "clássico goiano",
  "nautico|sport": "clássico dos clássicos",
  "avai|figueirense": "clássico catarinense",
  "crb|csa": "clássico das multidões",
  "america-mg|atletico-mg": "clássico mineiro",
  "america-mg|cruzeiro": "clássico mineiro",
  "ceara|fortaleza": "Clássico-Rei",
  "botafogo-sp|ponte-preta": "clássico do interior paulista",
};

export function classicName(homeId, awayId) {
  return CLASSICS[[homeId, awayId].sort().join("|")] ?? null;
}

// Artigo definido de cada clube ("o Grêmio", "a Chapecoense", "a Vitória").
const FEMININE = new Set(["chapecoense", "vitoria", "ponte-preta"]);
export const art = (club) => (FEMININE.has(club.id) ? "a" : "o");
export const Art = (club) => (FEMININE.has(club.id) ? "A" : "O");
export const doClub = (club) => `${FEMININE.has(club.id) ? "da" : "do"} ${club.name}`;
export const aoClub = (club) => `${FEMININE.has(club.id) ? "à" : "ao"} ${club.name}`;
export const peloClub = (club) => `${FEMININE.has(club.id) ? "pela" : "pelo"} ${club.name}`;

// Pluralização simples: plural(1, "gol", "gols") -> "1 gol".
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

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
  const { clubId = null, round = null, position = null, points = null, history = null, division = "A" } = context;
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
  // 0.4: zebra e tropeço leem o overall EM CAMPO da partida (média dos 11
  // que jogaram); save antigo sem o campo cai na força base, como antes.
  const overallOf = (club) => match.overalls?.[club.id === match.home ? "home" : "away"] ?? club.strength;
  const zebra = winner && overallOf(winner) + 8 <= overallOf(loser);
  const favoriteStumble = winner && overallOf(loser) + 8 <= overallOf(winner) && margin <= 1;
  // Desfalque pesado: overall em campo 2+ abaixo da força base do elenco.
  // Só então a crônica menciona o número — sem virar relatório frio.
  const heavyAbsence = [home, away]
    .map((club) => ({ club, drop: club.strength - overallOf(club) }))
    .filter(({ drop }) => drop >= 2)
    .sort((a, b) => b.drop - a.drop)[0] ?? null;
  const goleada = winner && (margin >= 3 || winnerGoals >= 4);
  const awayWin = winner && winner.id === away.id;

  // Perspectiva do clube do jogador: a crônica é lida por quem comanda esse
  // clube, então derrota dele pede tom sóbrio — reconhecer o mérito do
  // adversário sem festa nem superlativo desproporcional. Vale para qualquer
  // clube escolhido; sem clubId, a crônica segue neutra como antes.
  const mine = clubId && (match.home === clubId || match.away === clubId) ? teamById[clubId] : null;
  const opponent = mine ? (mine.id === home.id ? away : home) : null;
  const mineGoals = mine ? (mine.id === home.id ? hg : ag) : null;
  const opponentGoals = mine ? (mine.id === home.id ? ag : hg) : null;
  const mineLost = !!mine && mineGoals < opponentGoals;
  const mineLostHeavy = mineLost && margin >= 2;

  // Linha do tempo do placar: quem saiu na frente, virada, empate tardio.
  let h = 0, a = 0, firstScorer = null, comeback = false, lateEqualizer = null, lateWinner = null;
  let ledByTwo = false, equalizers = 0;
  const scorerCount = new Map();
  for (const e of events) {
    const before = h - a;
    if (e.teamId === match.home) h++; else a++;
    if (!firstScorer) firstScorer = e;
    scorerCount.set(e.scorer, (scorerCount.get(e.scorer) ?? 0) + 1);
    if (Math.abs(h - a) >= 2) ledByTwo = true;
    if (before !== 0 && h === a) equalizers++;
    if (winner && ((winner === home && before < 0 && h > a) || (winner === away && before > 0 && a > h))) comeback = true;
    if (draw && e.minute >= 85 && h === a && total > 0) lateEqualizer = e;
    if (!draw && e.minute >= 85 && Math.abs(h - a) === 1 && e.teamId === winner.id) lateWinner = e;
  }
  const hatTrick = [...scorerCount.entries()].find(([, n]) => n >= 3);
  const brace = [...scorerCount.entries()].find(([, n]) => n === 2);
  const reds = cards.filter((c) => c.type === "vermelho");
  const earlyGoal = firstScorer && firstScorer.minute <= 10;
  const firstTeam = firstScorer ? teamById[firstScorer.teamId] : null;

  const scoreText = `${home.name} ${hg} x ${ag} ${away.name}`;
  const paragraphs = [];
  // Eventos já citados na abertura, para o roteiro não repetir a mesma jogada.
  const mentioned = new Set();

  // Abertura: o tom da crônica conforme o roteiro do jogo. Em derrota do
  // clube do jogador, abertura sóbria: mérito do adversário reconhecido,
  // sem festa do outro lado na cara de quem perdeu.
  let opening;
  if (mineLost) {
    opening = pick(mineLostHeavy ? [
      `Noite dura para ${art(mine)} ${mine.name}: ${scoreText}. ${Art(opponent)} ${opponent.name} construiu a vantagem e administrou o resultado, e fica a lição de uma derrota pesada.`,
      `Derrota que machuca: ${scoreText}. ${Art(mine)} ${mine.name} não encontrou resposta para o jogo ${doClub(opponent)} e sai de campo devendo uma reação.`,
      `O placar de ${scoreText} resume uma noite infeliz ${doClub(mine)}. Mérito ${doClub(opponent)}, que foi superior nos momentos decisivos — fica o reconhecimento e a cobrança por resposta na próxima rodada.`,
      classic
        ? `Perder ${classic} já dói; perder por ${winnerGoals} a ${loserGoals} dói em dobro. ${scoreText}, e ${art(mine)} ${mine.name} terá de engolir a derrota e reagir rápido.`
        : `Não foi a noite ${doClub(mine)}: ${scoreText}. ${Art(opponent)} ${opponent.name} aproveitou melhor as chances e ${art(mine)} ${mine.name} não conseguiu reagir.`,
    ] : [
      `Derrota amarga para ${art(mine)} ${mine.name}: ${scoreText}, num jogo decidido no detalhe — e o detalhe, dessa vez, foi ${doClub(opponent)}.`,
      `Ficou no quase: ${scoreText}. ${Art(mine)} ${mine.name} lutou até o fim, mas ${art(opponent)} ${opponent.name} aproveitou a chance decisiva e levou os três pontos.`,
      lateWinner
        ? `Derrota no apagar das luzes: gol de ${lateWinner.scorer} aos ${lateWinner.minute} minutos fechou o ${scoreText} e deixou ${art(mine)} ${mine.name} sem tempo para reagir.`
        : comeback
          ? `Derrota de virada, daquelas que demoram a sair da cabeça: ${scoreText}. ${Art(mine)} ${mine.name} saiu na frente, mas não sustentou a vantagem.`
          : `Resultado que dói pelo equilíbrio do jogo: ${scoreText}. ${Art(opponent)} ${opponent.name} foi mais eficiente, e ${art(mine)} ${mine.name} sai de mãos vazias.`,
      classic
        ? `${classic} se decide no detalhe, e o detalhe sorriu para ${art(opponent)} ${opponent.name}: ${scoreText}. Para ${art(mine)} ${mine.name}, fica a frustração e a obrigação de responder na próxima rodada.`
        : `Não faltou entrega, faltou um gol a mais: ${scoreText} e uma derrota que ${art(mine)} ${mine.name} vai precisar digerir rápido.`,
    ]);
    if (lateWinner && opening.includes(lateWinner.scorer)) mentioned.add(lateWinner);
  } else if (classic && total >= 4) {
    opening = pick([
      `Que ${classic}, senhoras e senhores! ${scoreText}, num jogo que teve de tudo e deixou a torcida sem ar até o apito final.`,
      `Clássico é clássico — e esse ${classic} entregou tudo: ${scoreText}, com emoção do primeiro ao último minuto.`,
      `Quem gosta de futebol saiu de alma lavada desse ${classic}: ${scoreText}, ${plural(total, "gol", "gols")} e uma rivalidade que pegou fogo em campo.`,
      `Noite de ${classic} daquelas para guardar: ${scoreText}, com os dois lados se recusando a aceitar a derrota.`,
    ]);
  } else if (classic && draw) {
    opening = pick([
      `${classic} sem vencedor: ${scoreText}. Ninguém saiu feliz de verdade, mas também ninguém saiu de cabeça baixa.`,
      `Honras divididas no ${classic}. O ${hg} a ${ag} resume um duelo tenso, de marcação forte e pouquíssimo espaço para respirar.`,
      `Empate no ${classic}: ${scoreText}. Clássico assim não se explica só pelo placar — foi coração na boca do início ao fim.`,
    ]);
  } else if (classic) {
    opening = pick([
      `No ${classic}, quem levou a melhor foi ${art(winner)} ${winner.name}: ${scoreText}, num duelo tenso, de marcação forte e coração na boca.`,
      `${classic} não se joga, se vence — e o placar de ${scoreText} conta só parte da história de um confronto pegado do início ao fim.`,
      `A cidade amanhece de uma cor só depois desse ${classic}: ${scoreText}, vitória ${doClub(winner)} num jogo de nervos à flor da pele.`,
      `Rivalidade em estado puro no ${classic}. ${scoreText} — e a festa, dessa vez, é ${doClub(winner)}.`,
    ]);
  } else if (zebra) {
    opening = pick([
      `ZEBRAÇA no Brasileirão! ${Art(winner)} ${winner.name} derrubou o gigante ${loser.name} por ${winnerGoals} a ${loserGoals} e calou quem achava que os três pontos já tinham dono.`,
      `Ninguém apostava, mas o futebol adora contrariar: ${scoreText}. ${Art(winner)} ${winner.name} fez o jogo da vida e derrubou o favorito ${loser.name}.`,
      `O gigante caiu! ${scoreText} — atuação heroica ${doClub(winner)}, que encarou ${art(loser)} ${loser.name} de igual para igual e saiu com uma vitória para guardar na memória.`,
      `É para isso que o Brasileirão é o campeonato mais imprevisível do mundo: ${scoreText}, com ${art(winner)} ${winner.name} aprontando para cima ${doClub(loser)}.`,
      awayWin
        ? `Silêncio na casa ${doClub(loser)}: ${scoreText}. ${Art(winner)} ${winner.name} veio, viu e venceu o favorito fora de casa.`
        : `A torcida empurrou e o improvável aconteceu: ${scoreText}. ${Art(winner)} ${winner.name} derrubou o favorito ${loser.name} diante do seu povo.`,
    ]);
  } else if (goleada) {
    opening = pick([
      `Show de bola! ${Art(winner)} ${winner.name} atropelou ${art(loser)} ${loser.name} por ${winnerGoals} a ${loserGoals} e transformou a partida em festa.`,
      `Foi passeio: ${scoreText}. ${Art(winner)} ${winner.name} dominou do apito inicial ao final e não deu a menor chance ${aoClub(loser)}.`,
      `Goleada daquelas para embalar a semana: ${scoreText}, com ${art(winner)} ${winner.name} sobrando em campo e ${art(loser)} ${loser.name} sem resposta.`,
      `Noite para esquecer ${doClub(loser)} e para emoldurar ${doClub(winner)}: ${scoreText}, um atropelo do primeiro ao último minuto.`,
      awayWin
        ? `Goleada fora de casa tem um sabor especial: ${scoreText}. ${Art(winner)} ${winner.name} não tomou conhecimento do mando de campo ${doClub(loser)}.`
        : `A torcida fez a festa em casa: ${scoreText}. ${Art(winner)} ${winner.name} foi impiedoso e construiu a goleada sem tirar o pé.`,
    ]);
  } else if (comeback) {
    opening = pick([
      `Virada espetacular! ${Art(winner)} ${winner.name} saiu atrás, não se entregou e buscou o ${winnerGoals} a ${loserGoals} sobre ${art(loser)} ${loser.name} na base da raça.`,
      `Quem saiu do estádio mais cedo perdeu o melhor: depois de estar perdendo, ${art(winner)} ${winner.name} virou para ${winnerGoals} a ${loserGoals} diante ${doClub(loser)}.`,
      `O jogo parecia perdido, mas ${art(winner)} ${winner.name} tinha outros planos: virada por ${winnerGoals} a ${loserGoals} sobre ${art(loser)} ${loser.name}, daquelas que mudam o ânimo de uma temporada.`,
      `Futebol não aceita roteiro pronto: ${art(loser)} ${loser.name} saiu na frente, mas quem riu por último foi ${art(winner)} ${winner.name}, ${winnerGoals} a ${loserGoals}.`,
    ]);
  } else if (lateWinner) {
    mentioned.add(lateWinner);
    opening = pick([
      `No apagar das luzes! Gol de ${lateWinner.scorer} aos ${lateWinner.minute} minutos decidiu: ${scoreText}, e a torcida ${doClub(winner)} foi à loucura.`,
      `Futebol é cruel e maravilhoso ao mesmo tempo: quando tudo indicava o empate, ${lateWinner.scorer} apareceu aos ${lateWinner.minute}' e deu a vitória ${aoClub(winner)} por ${winnerGoals} a ${loserGoals}.`,
      `Segura esse coração! Aos ${lateWinner.minute} minutos, ${lateWinner.scorer} fez o gol que valeu três pontos: ${scoreText}.`,
      `O relógio já era inimigo, mas ${lateWinner.scorer} não quis saber: gol aos ${lateWinner.minute}' e vitória ${doClub(winner)} por ${winnerGoals} a ${loserGoals} sobre ${art(loser)} ${loser.name}.`,
    ]);
  } else if (lateEqualizer) {
    mentioned.add(lateEqualizer);
    const saved = teamById[lateEqualizer.teamId];
    opening = pick([
      `Empate com sabor de vitória! Aos ${lateEqualizer.minute} minutos, ${lateEqualizer.scorer} salvou ${art(saved)} ${saved.name} e decretou o ${hg} a ${ag} num final de jogo eletrizante.`,
      `Quando a derrota parecia certa, ${lateEqualizer.scorer} surgiu aos ${lateEqualizer.minute}' para empatar: ${scoreText}. Que final de partida!`,
      `Nunca conte um time como morto antes do apito final: ${lateEqualizer.scorer}, aos ${lateEqualizer.minute} minutos, buscou o empate ${doClub(saved)} — ${scoreText}.`,
    ]);
  } else if (total === 0) {
    opening = pick([
      `Zero a zero de tirar o ar: ${home.name} e ${away.name} travaram um duelo de defesas, com chances dos dois lados e os goleiros trabalhando dobrado.`,
      `Placar em branco, mas longe de ser jogo morno: ${home.name} e ${away.name} se anularam num 0 a 0 de muita entrega e pouca pontaria.`,
      `Faltou o gol, sobrou tensão: ${home.name} e ${away.name} ficaram no 0 a 0, num jogo em que cada ataque parecia o último.`,
      `Os goleiros foram os protagonistas do 0 a 0 entre ${home.name} e ${away.name} — quando a bola não entra, quem brilha é quem defende.`,
    ]);
  } else if (draw && total >= 4) {
    opening = pick([
      `Que jogo! ${scoreText}, ${plural(total, "gol", "gols")} e ninguém disposto a aceitar a derrota — empate daqueles que valem o ingresso.`,
      `Troca-troca de gols e honras divididas: ${scoreText}. Se todo empate fosse assim, ninguém reclamaria.`,
      `${scoreText} num duelo aberto, de área a área. Os dois ataques brilharam; as defesas, nem tanto.`,
    ]);
  } else if (draw) {
    opening = pick([
      `Jogo lá e cá, emoção até o fim e honras divididas: ${scoreText}, num empate que nenhum dos dois pode chamar de injusto.`,
      `${scoreText} — empate movimentado, com os dois times buscando a vitória até o último lance.`,
      `Ninguém merecia perder, e ninguém perdeu: ${scoreText}, num confronto equilibrado do início ao fim.`,
      equalizers >= 2
        ? `O placar mudou de dono o jogo inteiro até fechar em ${hg} a ${ag}: ${home.name} e ${away.name} protagonizaram um empate de tirar o ar.`
        : `Empate justo no fim das contas: ${scoreText}, com ${home.name} e ${away.name} se alternando no domínio da partida.`,
    ]);
  } else if (favoriteStumble) {
    opening = pick([
      `Sufoco do favorito! ${Art(winner)} ${winner.name} venceu ${art(loser)} ${loser.name} por ${winnerGoals} a ${loserGoals}, mas precisou suar muito mais do que o esperado.`,
      `Vitória com gosto de alívio: ${scoreText}. ${Art(winner)} ${winner.name} confirmou o favoritismo, mas ${art(loser)} ${loser.name} vendeu caro a derrota.`,
      `No papel era tranquilo; em campo, foi um parto. ${Art(winner)} ${winner.name} bateu ${art(loser)} ${loser.name} por ${winnerGoals} a ${loserGoals} e saiu de campo respirando fundo.`,
      `${Art(loser)} ${loser.name} quase aprontou: ${scoreText}, com ${art(winner)} ${winner.name} garantindo os três pontos no sufoco.`,
    ]);
  } else {
    opening = pick([
      `Vitória ${doClub(winner)}: ${scoreText}, em partida que premiou quem foi mais eficiente nas chances criadas.`,
      `${scoreText}. ${Art(winner)} ${winner.name} controlou os momentos decisivos e garantiu os três pontos diante ${doClub(loser)}.`,
      `Três pontos na conta ${doClub(winner)}: ${winnerGoals} a ${loserGoals} sobre ${art(loser)} ${loser.name}, num jogo de detalhes.`,
      awayWin
        ? `Vitória de visitante tem valor dobrado: ${scoreText}, com ${art(winner)} ${winner.name} calando a casa ${doClub(loser)}.`
        : `Em casa, quem manda é ${art(winner)} ${winner.name}: ${scoreText} e mais três pontos diante da sua torcida.`,
      margin === 1
        ? `Jogo apertado até o fim, decidido no detalhe: ${scoreText}, vitória ${doClub(winner)} sobre ${art(loser)} ${loser.name}.`
        : `${Art(winner)} ${winner.name} foi superior e traduziu isso no placar: ${scoreText}.`,
    ]);
  }
  paragraphs.push(opening);

  // O roteiro dos gols, em ordem cronológica e sem repetir a abertura.
  const storyEvents = events.filter((e) => !mentioned.has(e));
  if (storyEvents.length > 0) {
    const parts = [];
    const first = storyEvents[0];
    const isOpener = first === firstScorer;
    if (isOpener && earlyGoal) {
      parts.push(pick(mineLost && firstTeam.id === opponent.id ? [
        `O jogo começou mal para ${art(mine)} ${mine.name}: ${first.scorer} abriu o placar aos ${first.minute} minutos${first.assist ? `, após assistência de ${first.assist}` : ""} e obrigou o time a correr atrás desde cedo.`,
        `Gol sofrido logo aos ${first.minute}', de ${first.scorer}${first.assist ? ` servido por ${first.assist}` : ""} — o pior começo possível para ${art(mine)} ${mine.name}.`,
      ] : [
        `O jogo mal tinha começado e ${first.scorer} já balançava as redes aos ${first.minute} minutos${first.assist ? `, após assistência de ${first.assist}` : ""}, incendiando a partida ${peloClub(firstTeam)}.`,
        `Gol relâmpago: ${first.scorer} abriu o placar aos ${first.minute}'${first.assist ? ` servido por ${first.assist}` : ""} e obrigou todo mundo a recalcular os planos.`,
        `Nem deu tempo de sentar: aos ${first.minute} minutos, ${first.scorer} colocou ${art(firstTeam)} ${firstTeam.name} na frente${first.assist ? `, com passe de ${first.assist}` : ""}.`,
      ]));
    } else if (isOpener && first.minute >= 70 && total === 1) {
      parts.push(pick([
        `O gol solitário só saiu aos ${first.minute} minutos, dos pés de ${first.scorer}${first.assist ? `, após jogada de ${first.assist}` : ""} — paciência premiada.`,
        `Depois de muito martelar, ${first.scorer} finalmente furou o bloqueio aos ${first.minute}'${first.assist ? `, servido por ${first.assist}` : ""}.`,
      ]));
    } else if (isOpener) {
      parts.push(pick([
        `Quem abriu o placar foi ${first.scorer}, aos ${first.minute} minutos${first.assist ? `, com assistência de ${first.assist}` : ""}.`,
        `O primeiro grito de gol veio aos ${first.minute}', com ${first.scorer}${first.assist ? ` completando a jogada de ${first.assist}` : ""}.`,
        `${Art(firstTeam)} ${firstTeam.name} saiu na frente aos ${first.minute} minutos, gol de ${first.scorer}${first.assist ? ` após passe de ${first.assist}` : ""}.`,
        mineLost && firstTeam.id === opponent.id
          ? `A rede balançou pela primeira vez aos ${first.minute}': ${first.scorer}${first.assist ? `, bem servido por ${first.assist}` : ""}, colocou ${art(opponent)} ${opponent.name} em vantagem.`
          : `A rede balançou pela primeira vez aos ${first.minute}': ${first.scorer}${first.assist ? `, bem servido por ${first.assist}` : ""}, fez a festa ${doClub(firstTeam)}.`,
      ]));
    }
    const rest = isOpener ? storyEvents.slice(1) : storyEvents;
    if (rest.length === 1) {
      const e = rest[0];
      const eTeam = teamById[e.teamId];
      parts.push(pick([
        `O outro gol da partida foi de ${e.scorer} (${eTeam.short}), aos ${e.minute} minutos.`,
        `Depois, ${e.scorer} deixou o dele aos ${e.minute}' ${peloClub(eTeam)} e fechou a conta do jogo.`,
        eTeam.id !== firstTeam?.id
          ? `A resposta veio aos ${e.minute} minutos, com ${e.scorer} marcando ${peloClub(eTeam)}.`
          : `E ${art(eTeam)} ${eTeam.name} ampliou aos ${e.minute} minutos, com ${e.scorer} deixando o dele.`,
      ]));
    } else if (rest.length >= 2 && rest.length <= 3) {
      const mentions = rest.map((e) => `${e.scorer} (${teamById[e.teamId].short}, ${e.minute}')`).join(", ");
      parts.push(pick([
        `Depois vieram os gols de ${mentions}, num roteiro que manteve o jogo aberto até o fim.`,
        `O placar ainda se mexeu com ${mentions}.`,
        `Na sequência, balançaram as redes ${mentions} — e o jogo ganhou contornos de decisão.`,
      ]));
    } else if (rest.length > 3) {
      parts.push(pick(mineLost ? [
        `Daí em diante o placar seguiu se mexendo — ${plural(total, "gol", "gols")} no total — e o jogo foi escapando das mãos ${doClub(mine)}.`,
        `Foram ${plural(total, "gol", "gols")} somados num jogo aberto, em que ${art(opponent)} ${opponent.name} soube aproveitar melhor os espaços.`,
      ] : [
        `Daí em diante foi um festival: ${plural(total, "gol", "gols")} no total, com as redes balançando dos dois lados e nenhuma defesa tendo sossego.`,
        `O que se viu depois foi um troca-troca de gols — ${total} no total — daqueles jogos que ninguém quer que acabem.`,
        `Virou uma partida de área a área: ${plural(total, "gol", "gols")} somados e a sensação de que a qualquer minuto sairia mais um.`,
      ]));
    }
    // Hat-trick/dois gols do adversário em derrota do clube do jogador:
    // reconhecimento factual e sóbrio, sem "noite mágica" nem festa.
    const scorerTeamId = (name) => events.find((e) => e.scorer === name)?.teamId;
    if (hatTrick) {
      parts.push(pick(mineLost && scorerTeamId(hatTrick[0]) === opponent.id ? [
        `${hatTrick[0]} marcou ${plural(hatTrick[1], "gol", "gols")} ${peloClub(opponent)} e foi o jogador mais decisivo da partida — mérito dele, e lição para a defesa ${doClub(mine)}.`,
        `Os ${plural(hatTrick[1], "gol", "gols")} de ${hatTrick[0]} explicam boa parte do resultado: ${art(mine)} ${mine.name} não conseguiu contê-lo.`,
      ] : [
        `E teve dono da noite: ${hatTrick[0]} marcou ${plural(hatTrick[1], "vez", "vezes")} e levou a bola do jogo para casa.`,
        `Noite mágica de ${hatTrick[0]}, autor de ${plural(hatTrick[1], "gol", "gols")} — atuação para entrar na história da temporada.`,
        `Se alguém pergunta quem decidiu, a resposta é uma só: ${hatTrick[0]}, com ${plural(hatTrick[1], "gol", "gols")} marcados.`,
      ]));
    } else if (brace && total >= 3) {
      parts.push(pick(mineLost && scorerTeamId(brace[0]) === opponent.id ? [
        `${brace[0]} marcou duas vezes ${peloClub(opponent)} e teve participação direta na derrota ${doClub(mine)}.`,
        `Os dois gols de ${brace[0]} pesaram no resultado e expuseram as dificuldades defensivas ${doClub(mine)}.`,
      ] : [
        `${brace[0]} foi o nome do jogo no ataque, com dois gols marcados.`,
        `Destaque para ${brace[0]}, que balançou as redes duas vezes.`,
        `Quem chamou a responsabilidade foi ${brace[0]}: dois gols e atuação de protagonista.`,
      ]));
    } else if (ledByTwo && comeback) {
      parts.push(pick(mineLost ? [
        `E olha que a vantagem chegou a dois gols — deixar escapar um jogo assim é o que mais dói.`,
        `Estar dois gols na frente e ainda assim perder é daquelas lições que o vestiário não esquece.`,
      ] : [
        `E olha que a desvantagem chegou a dois gols — a reação teve gosto de epopeia.`,
        `Estar dois gols atrás e ainda assim vencer não é para qualquer um.`,
      ]));
    }
    if (parts.length) paragraphs.push(parts.join(" "));
  }

  // Leitura do jogo pelos números, sem repetir o que a crônica já contou.
  const notes = [];
  if (stats?.home && stats?.away) {
    const hs = stats.home, as = stats.away;
    const possLeader = hs.possession >= as.possession ? home : away;
    const possValue = Math.max(hs.possession, as.possession);
    const xgLeader = hs.xg >= as.xg ? home : away;
    const xgHigh = Math.max(hs.xg, as.xg), xgLow = Math.min(hs.xg, as.xg);
    if (possValue >= 62) {
      notes.push(pick([
        `${Art(possLeader)} ${possLeader.name} teve a bola nos pés (${possValue}% de posse) e tentou mandar no ritmo da partida`,
        `a posse foi quase um monólogo ${doClub(possLeader)}: ${possValue}% do tempo com a bola`,
        `com ${possValue}% de posse, ${art(possLeader)} ${possLeader.name} rondou a área adversária o jogo inteiro`,
      ]));
    }
    // Sem citar xG no texto (confunde quem lê): a leitura vira linguagem
    // simples de futebol — quem criou as melhores chances, quem foi eficiente.
    if (winner && xgLeader.id !== winner.id && xgHigh - xgLow >= 0.8) {
      notes.push(pick([
        `${art(loser)} ${loser.name} até criou as melhores chances, mas futebol se decide na rede — faltou capricho na hora de concluir`,
        `pelo que produziu, quem merecia mais era ${art(loser)} ${loser.name}: chegou mais, assustou mais, mas não transformou chance em gol`,
        `${art(winner)} ${winner.name} foi eficiente nas chances que teve, enquanto ${art(loser)} ${loser.name} desperdiçou as suas`,
      ]));
    } else if (xgHigh - xgLow >= 1.2) {
      notes.push(pick([
        `as melhores chances do jogo foram ${doClub(xgLeader)}, que produziu bem mais que o adversário`,
        `${art(xgLeader)} ${xgLeader.name} criou muito mais perigo que o adversário do início ao fim`,
        // "Placar barato" só quando não é esfregar a superioridade do
        // adversário na cara de quem perdeu.
        mineLost && xgLeader.id === opponent.id
          ? `em chances claras, ${art(xgLeader)} ${xgLeader.name} foi superior, o que ajuda a explicar o resultado`
          : `em chances claras, ${art(xgLeader)} ${xgLeader.name} foi bem superior — o placar até ficou barato`,
      ]));
    }
    const shotsLeader = hs.shots >= as.shots ? home : away;
    const shotsHigh = Math.max(hs.shots, as.shots);
    if (shotsHigh >= 18) {
      notes.push(pick([
        `${art(shotsLeader)} ${shotsLeader.name} finalizou ${plural(shotsHigh, "vez", "vezes")}, bombardeando a meta adversária`,
        `foram ${plural(shotsHigh, "finalização", "finalizações")} ${doClub(shotsLeader)} — volume de quem não aceitou outro resultado`,
      ]));
    }
    const savesLeader = hs.saves >= as.saves ? home : away;
    const savesHigh = Math.max(hs.saves, as.saves);
    if (savesHigh >= 6) {
      notes.push(pick([
        `o goleiro ${doClub(savesLeader)} foi exigido ao extremo, com ${plural(savesHigh, "defesa", "defesas")}`,
        `se não fosse o goleiro ${doClub(savesLeader)}, com ${plural(savesHigh, "intervenção", "intervenções")} decisivas, o placar seria bem outro`,
      ]));
    }
    if (draw && total === 0 && Math.max(hs.shots, as.shots) <= 8) {
      notes.push(pick([
        `as chances claras foram raras: ninguém quis se expor além da conta`,
        `foi um jogo de xadrez, com os dois treinadores mais preocupados em não perder do que em ganhar`,
      ]));
    }
  }
  if (heavyAbsence) {
    const { club, drop } = heavyAbsence;
    const dropText = String(Math.round(drop * 10) / 10).replace(".", ",");
    notes.push(pick([
      `${art(club)} ${club.name} entrou bem desfalcado: overall em campo ${dropText} abaixo do elenco completo, e isso pesou na leitura do jogo`,
      `os desfalques derrubaram o time ${doClub(club)} em campo (overall ${dropText} abaixo da força do elenco) — quem entrou precisou compensar na entrega`,
    ]));
  }
  const injuries = match.injuries ?? [];
  if (injuries.length > 0) {
    const inj = injuries[0];
    const injTeam = teamById[inj.teamId];
    const fora = inj.roundsOut === 1 ? "1 rodada" : `${inj.roundsOut} rodadas`;
    notes.unshift(pick([
      `o jogo ainda teve lesão: ${inj.player}, ${doClub(injTeam)}, ${inj.detail ?? "sentiu uma lesão"} aos ${inj.minute}' e saiu machucado${inj.subIn ? `, dando lugar a ${inj.subIn}` : ""} — lesão ${inj.severity}, fora por ${fora}`,
      `${inj.player} (${injTeam.short}) não conseguiu continuar: saiu lesionado aos ${inj.minute} minutos${inj.subIn ? ` e ${inj.subIn} entrou no lugar dele` : ""}. O departamento médico estima ${fora} de recuperação (${inj.severity})`,
      `preocupação ${doClub(injTeam)}: ${inj.player} ${inj.detail ?? "sentiu uma lesão"} aos ${inj.minute}' e deixou o campo machucado; a previsão é ficar fora por ${fora}`,
    ]));
    if (injuries.length > 1) {
      const other = injuries[1];
      notes.splice(1, 0, `${other.player} (${teamById[other.teamId].short}) também saiu lesionado, aos ${other.minute}', com previsão de ${other.roundsOut === 1 ? "1 rodada" : `${other.roundsOut} rodadas`} fora`);
    }
  }
  if (reds.length > 0) {
    const r = reds[0];
    const rTeam = teamById[r.teamId];
    // Expulsão entra na frente das outras observações: é lance que muda o
    // jogo, não pode ficar fora da crônica. Segundo amarelo é nomeado.
    notes.unshift(pick(r.secondYellow ? [
      `o jogo ainda teve expulsão: ${r.player}, ${doClub(rTeam)}, levou o segundo amarelo aos ${r.minute}' e deixou o time com um a menos`,
      `${r.player} (${rTeam.short}) já tinha amarelo, fez outra falta para cartão aos ${r.minute} minutos e foi para o chuveiro mais cedo`,
      `para apimentar, ${r.player} acabou expulso pelo segundo amarelo aos ${r.minute}' e ${art(rTeam)} ${rTeam.name} precisou se virar com dez em campo`,
    ] : [
      `o jogo ainda teve expulsão: ${r.player}, ${doClub(rTeam)}, viu o cartão vermelho aos ${r.minute}' e deixou o time com um a menos`,
      `${r.player} (${rTeam.short}) foi para o chuveiro mais cedo, expulso aos ${r.minute} minutos`,
      `para apimentar, ${r.player} acabou expulso aos ${r.minute}' e ${art(rTeam)} ${rTeam.name} precisou se virar com dez em campo`,
    ]));
    if (reds.length > 1) {
      notes.splice(1, 0, `e não foi a única: foram ${plural(reds.length, "expulsão", "expulsões")} no total`);
    }
  }
  if (notes.length) {
    // No máximo duas observações, para a leitura não virar relatório frio.
    const chosen = notes.slice(0, 2);
    const connectors = ["; ", ". Além disso, ", ". E mais: "];
    let sentence = chosen[0];
    if (chosen[1]) sentence += pick(connectors) + chosen[1];
    paragraphs.push(sentence.charAt(0).toUpperCase() + sentence.slice(1) + ".");
  }


  // Momento de sequência do clube do jogador: alívio, embalo ou crise,
  // a partir dos resultados anteriores da temporada (context.history, em
  // ordem cronológica, sem a partida atual). Sem histórico (saves antigos
  // ou relatório avulso), a crônica segue como antes.
  const streakMoment = (() => {
    if (!clubId || !Array.isArray(history) || history.length === 0) return null;
    if (match.home !== clubId && match.away !== clubId) return null;
    const mine = teamById[clubId];
    const gf = match.home === clubId ? hg : ag;
    const ga = match.home === clubId ? ag : hg;
    const cur = gf > ga ? "W" : gf < ga ? "L" : "D";
    const tail = (pred) => { let n = 0; for (let i = history.length - 1; i >= 0 && pred(history[i]); i--) n++; return n; };
    const winlessBefore = tail((r) => r.result !== "W");
    const lossesBefore = tail((r) => r.result === "L");
    const winsBefore = tail((r) => r.result === "W");
    const unbeatenBefore = tail((r) => r.result !== "L");
    const cleanBefore = tail((r) => r.ga === 0);
    const scorelessBefore = tail((r) => r.gf === 0);
    const neverWon = !history.some((r) => r.result === "W");
    const winless = cur === "W" ? 0 : winlessBefore + 1;
    const losses = cur === "L" ? lossesBefore + 1 : 0;
    const wins = cur === "W" ? winsBefore + 1 : 0;
    const unbeaten = cur === "L" ? 0 : unbeatenBefore + 1;
    const inDropZone = position != null && position >= 17;
    const jogos = (n) => plural(n, "jogo", "jogos");

    // Alívio: a vitória que encerra o jejum.
    if (cur === "W" && neverWon && history.length >= 4) {
      return pick([
        `Ufa! Finalmente a primeira vitória ${doClub(mine)} no campeonato veio — depois de ${jogos(history.length)} de espera, o time sai do sufoco. Será que agora vai?`,
        `Saiu o grito preso na garganta: primeira vitória ${doClub(mine)} na temporada, após ${jogos(history.length)} tentando. O alívio no vestiário deve ser enorme — e a pergunta que fica é se agora engrena.`,
        `Demorou, mas veio! ${Art(mine)} ${mine.name} vence pela primeira vez no campeonato e espanta, pelo menos por uma rodada, o fantasma da crise.`,
      ]);
    }
    if (cur === "W" && winlessBefore >= 5) {
      return pick([
        `Ufa! Depois de ${jogos(winlessBefore)} sem vencer, finalmente a vitória veio para ${art(mine)} ${mine.name}, tirando o time do sufoco. Será que agora vai?`,
        `Acabou o jejum: eram ${jogos(winlessBefore)} sem saber o que é vencer, e a torcida ${doClub(mine)} pode respirar aliviada. Que essa vitória seja o ponto de virada.`,
        `O peso saiu das costas: ${art(mine)} ${mine.name} encerra uma sequência de ${jogos(winlessBefore)} sem vitória e volta a sorrir. Agora é embalar.`,
        `Respira, torcedor: a vitória tão esperada chegou depois de ${jogos(winlessBefore)} de jejum. O sufoco deu uma trégua — resta saber se o time engrena de vez.`,
      ]);
    }
    if (cur === "W" && lossesBefore >= 3) {
      return pick([
        `Fim da sequência de derrotas: depois de ${jogos(lossesBefore)} perdendo, ${art(mine)} ${mine.name} volta a vencer e estanca a sangria.`,
        `A maré virou: ${art(mine)} ${mine.name} encerra a série de ${plural(lossesBefore, "derrota seguida", "derrotas seguidas")} e ganha um respiro para reorganizar a casa.`,
      ]);
    }
    // Embalo e invencibilidade.
    if (cur === "W" && wins >= 4) {
      return pick([
        `E o embalo continua: já são ${plural(wins, "vitória seguida", "vitórias seguidas")} ${doClub(mine)}, que joga com confiança de quem não quer parar tão cedo.`,
        `Ninguém segura: ${plural(wins, "vitória consecutiva", "vitórias consecutivas")} e um time que entra em campo acreditando que vai ganhar.`,
        `Sequência de respeito: ${art(mine)} ${mine.name} soma a ${wins}ª vitória seguida e vira o time a ser batido no momento.`,
      ]);
    }
    if (cur === "L" && unbeatenBefore >= 6) {
      return pick([
        `Caiu a invencibilidade: depois de ${jogos(unbeatenBefore)} sem perder, ${art(mine)} ${mine.name} volta a conhecer a derrota. Hora de mostrar poder de reação.`,
        `Toda série tem fim: a invencibilidade de ${jogos(unbeatenBefore)} ${doClub(mine)} terminou, e agora o desafio é não deixar o tropeço virar crise.`,
      ]);
    }
    if (cur !== "L" && unbeaten >= 7) {
      return pick([
        `Invencibilidade que impõe respeito: já são ${jogos(unbeaten)} sem perder para ${art(mine)} ${mine.name}.`,
        `Difícil de bater: ${art(mine)} ${mine.name} chega a ${jogos(unbeaten)} de invencibilidade e segue somando pontos rodada após rodada.`,
      ]);
    }
    // Crise: sequência ruim com tensão crescente.
    if (cur !== "W" && (losses >= 3 || winless >= 6 || (inDropZone && winless >= 4))) {
      const severe = losses >= 5 || winless >= 8;
      const medium = losses >= 4 || winless >= 7;
      if (severe) {
        return pick([
          `A crise se instalou de vez: já são ${winless >= 8 ? `${jogos(winless)} sem vencer` : `${plural(losses, "derrota seguida", "derrotas seguidas")}`} e o clima ${doClub(mine)} é pesado. A torcida cobra, a pressão sobre o treinador cresce a cada rodada e a próxima partida vira uma final.`,
          `Sinal de alerta máximo: ${art(mine)} ${mine.name} não vence há ${jogos(winless)} e a paciência da torcida acabou. Sem uma reação imediata, a temporada pode desandar de vez.`,
          `O ambiente é de crise declarada: sequência terrível, torcida impaciente e um treinador que sabe que precisa de resultado já na próxima rodada.`,
        ]);
      }
      if (medium) {
        return pick([
          `O clima pesa ${doClub(mine)}: são ${jogos(winless)} sem vitória e a torcida já demonstra impaciência nas arquibancadas. O treinador sente a pressão e sabe que a reação precisa vir logo.`,
          `A sequência preocupa: ${winless >= 7 ? `${jogos(winless)} sem vencer` : `${plural(losses, "derrotas seguidas", "derrotas seguidas")}`} colocam ${art(mine)} ${mine.name} sob pressão, e cada rodada sem reação aumenta o barulho em volta do time.`,
          `Tensão no ar: o jejum de vitórias já dura ${jogos(winless)}, a torcida cobra e o próximo jogo ganha contornos de decisão para ${art(mine)} ${mine.name}.`,
        ]);
      }
      return pick([
        `Acende o sinal amarelo: ${losses >= 3 ? `terceira derrota seguida` : `${jogos(winless)} sem vencer`} e a torcida ${doClub(mine)} começa a cobrar uma reação. Nada irreversível, mas o time precisa responder já.`,
        `A sequência incomoda: ${art(mine)} ${mine.name} ${losses >= 3 ? "perde pela terceira vez seguida" : `chega a ${jogos(winless)} sem vitória`} e o clima, que era de confiança, vira de desconfiança.`,
        inDropZone
          ? `Na zona de rebaixamento e sem vencer há ${jogos(winless)}, ${art(mine)} ${mine.name} sente o peso da tabela. A próxima rodada já é tratada como final.`
          : `O momento pede atenção: sem vencer há ${jogos(winless)}, ${art(mine)} ${mine.name} vê a pressão crescer e precisa reagir antes que o sufoco vire crise.`,
      ]);
    }
    if (cur !== "W" && winless >= 4) {
      return pick([
        `O jejum continua: já são ${jogos(winless)} sem vitória para ${art(mine)} ${mine.name}, e a ansiedade começa a bater na porta do vestiário.`,
        cur === "D"
          ? `Pelo menos pontuou, mas o jejum de vitórias ${doClub(mine)} já dura ${jogos(winless)}. A torcida quer mais — e o time sabe disso.`
          : `Mais uma rodada sem vencer: ${jogos(winless)} de jejum e um sufoco que só aumenta para ${art(mine)} ${mine.name}.`,
      ]);
    }
    // Sequências defensivas/ofensivas.
    if (ga === 0 && cleanBefore + 1 >= 4) {
      return pick([
        `E a defesa virou muralha: são ${jogos(cleanBefore + 1)} seguidos sem sofrer gol para ${art(mine)} ${mine.name}.`,
        `Clean sheet atrás de clean sheet: ${art(mine)} ${mine.name} não é vazado há ${jogos(cleanBefore + 1)}.`,
      ]);
    }
    if (gf === 0 && scorelessBefore + 1 >= 3) {
      return pick([
        `O ataque, porém, segue em branco: ${jogos(scorelessBefore + 1)} seguidos sem marcar para ${art(mine)} ${mine.name}. A pontaria precisa voltar.`,
        `Preocupa a seca ofensiva: ${art(mine)} ${mine.name} não balança as redes há ${jogos(scorelessBefore + 1)}.`,
      ]);
    }
    return null;
  })();
  if (streakMoment) paragraphs.push(streakMoment);

  // Craque e contexto na tabela/temporada.
  const closing = [];
  const best = match.bestPlayer;
  if (best?.name && !(hatTrick && hatTrick[0] === best.name)) {
    const bestTeam = teamById[best.teamId];
    const rating = Number(best.rating);
    if (!Number.isFinite(rating)) {
      closing.push(`O melhor em campo foi ${best.name}, ${doClub(bestTeam)}.`);
    } else {
      // Elogio proporcional à nota: "atuação de gala", "saiu aplaudido",
      // "show" e "destaque absoluto" só para nota realmente alta (8,5+) ou
      // participação decisiva excepcional. Nota na casa de 7 recebe elogio
      // moderado e honesto. E se o craque é do adversário que venceu o clube
      // do jogador, o reconhecimento é sóbrio em qualquer nota: mérito sem
      // festa.
      const bestGoals = events.filter((e) => e.scorer === best.name && e.teamId === best.teamId).length;
      const bestAssists = events.filter((e) => e.assist === best.name && e.teamId === best.teamId).length;
      const participation = bestGoals + bestAssists;
      const decisiveExceptional = participation >= 3 || (bestGoals >= 2 && bestAssists >= 1);
      const exceptional = rating >= 8.5 || (rating >= 8.2 && decisiveExceptional);
      const bestIsOpponent = !!mine && best.teamId === opponent.id;
      const pos = bestTeam.players?.find((p) => p.name === best.name)?.pos;
      const rolePhrase = pos === "GOL" ? "seguro debaixo das traves"
        : pos === "ZAG" || pos === "DEF" ? "firme na marcação"
        : pos === "LD" || pos === "LE" ? "fechando o lado do campo e apoiando na frente"
        : pos === "VOL" ? "dando equilíbrio e proteção à defesa"
        : pos === "MEI" ? (rating >= 7.5 ? "comandando o meio-campo" : "dando ritmo ao meio-campo")
        : pos === "PON" ? "incomodando a defesa pelos lados o jogo todo"
        : pos === "ATA" ? "incomodando a defesa o jogo todo"
        : "participando bem do jogo";
      const nota = `nota ${fmt(rating)}`;
      if (bestIsOpponent && mineLost) {
        // Craque adversário em derrota do clube do jogador: sóbrio sempre.
        closing.push(pick(exceptional ? [
          `Pelo lado adversário, ${best.name}, ${doClub(bestTeam)}, foi o jogador mais influente da partida, com ${nota}${participation > 0 ? " e participação direta no resultado" : ""}. Mérito reconhecido — e lição para ${art(mine)} ${mine.name} tirar da derrota.`,
          `O nome do jogo foi ${best.name} (${bestTeam.name}), com ${nota}: foi quem mais desequilibrou, e ${art(mine)} ${mine.name} não encontrou forma de contê-lo.`,
        ] : rating >= 8 ? [
          `${best.name}, ${doClub(bestTeam)}, foi o destaque da partida, com ${nota}, ${rolePhrase} e ajudando a decidir a favor do adversário.`,
          `O melhor em campo foi ${best.name} (${bestTeam.name}), com ${nota} — atuação consistente, daquelas que ajudam a explicar o resultado.`,
        ] : rating >= 7.5 ? [
          `O melhor em campo foi ${best.name}, ${doClub(bestTeam)}, com ${nota}: boa atuação, ${rolePhrase}, num jogo em que o adversário aproveitou melhor as chances.`,
          `${best.name} (${bestTeam.name}) foi o nome do jogo pelo lado adversário, com ${nota} e participação importante no resultado.`,
          `A eleição de melhor em campo ficou com ${best.name}, ${doClub(bestTeam)} (${nota}), reflexo de um adversário mais eficiente nos momentos decisivos.`,
        ] : [
          `Num jogo sem atuação individual brilhante, ${best.name}, ${doClub(bestTeam)}, acabou eleito o melhor em campo, com ${nota}.`,
          `A eleição de melhor em campo ficou com ${best.name} (${bestTeam.name}), com ${nota} — partida mais coletiva que individual, em que o adversário foi mais eficiente.`,
          `${best.name}, ${doClub(bestTeam)}, foi eleito o melhor em campo com ${nota}, sem que ninguém tenha realmente sobrado em campo.`,
        ]));
      } else if (exceptional) {
        closing.push(pick([
          `Quem saiu de campo aplaudido foi ${best.name}, ${doClub(bestTeam)}: ${nota} e atuação de gala.`,
          `Destaque absoluto para ${best.name} (${bestTeam.name}), eleito o melhor em campo com ${nota} — show de bola.`,
          `O craque da partida foi ${best.name}, ${doClub(bestTeam)}, com ${nota}: atuação daquelas que decidem jogo sozinhas.`,
        ]));
      } else if (rating >= 8) {
        closing.push(pick([
          `O craque da partida foi ${best.name}, ${doClub(bestTeam)}, com ${nota} e atuação de alto nível, ${rolePhrase}.`,
          `${best.name} (${bestTeam.name}) foi o melhor em campo, com ${nota}${participation > 0 ? " e participação direta nos lances decisivos" : ""}.`,
          `Destaque para ${best.name}, ${doClub(bestTeam)}: ${nota} e o jogo passando pelos pés dele nos momentos importantes.`,
        ]));
      } else if (rating >= 7.5) {
        closing.push(pick([
          `O nome do jogo foi ${best.name}, ${doClub(bestTeam)}, com ${nota}: boa atuação, ${rolePhrase}.`,
          `${best.name} (${bestTeam.name}) foi eleito o melhor em campo, com ${nota}, participando bem do início ao fim.`,
          `Destaque para ${best.name}, ${doClub(bestTeam)}, com ${nota} — atuação consistente, sem exagero.`,
        ]));
      } else {
        // Nota na casa de 7,0–7,4 (ou abaixo): elogio honesto, sem inflar.
        closing.push(pick([
          `Num jogo sem atuação individual dominante, ${best.name}, ${doClub(bestTeam)}, foi eleito o melhor em campo, com ${nota}.`,
          `${best.name} (${bestTeam.name}) ficou com a eleição de melhor em campo, com ${nota} — destaque discreto numa partida equilibrada.`,
          `O melhor em campo foi ${best.name}, ${doClub(bestTeam)}, com ${nota}, ${rolePhrase} sem sobrar em campo.`,
        ]));
      }
    }
  }
  if (round === 1) {
    closing.push(pick([
      "Era só a estreia — e o campeonato já mostrou que ninguém vai ter vida fácil.",
      "Primeira rodada, primeiras impressões: o Brasileirão promete.",
    ]));
  } else if (round === 19) {
    closing.push(pick([
      "Com o fim do primeiro turno, a tabela começa a separar quem briga no topo de quem luta embaixo.",
      "Fecha-se o turno: metade do caminho andado e a tabela já conta suas verdades.",
    ]));
  } else if (round === 20) {
    closing.push("Começou o returno — agora cada ponto vale em dobro na cabeça de quem está na tabela.");
  } else if (round > 38) {
    closing.push(round === 39
      ? "Playoff de acesso, jogo de ida: a vaga na Série A se decide na volta — e ninguém quer ficar pelo caminho."
      : "Playoff de acesso decidido: quem venceu, carimbou o passaporte para a Série A.");
  } else if (round === 38) {
    closing.push(pick([
      "Na rodada final, cada lance valia uma temporada inteira — e foi assim que a história se escreveu.",
      "Apito final da temporada: o que fica é a história que esse jogo ajudou a contar.",
    ]));
  } else if (round >= 34) {
    closing.push(pick([
      "Na reta final do campeonato, cada ponto pesa como uma final.",
      "Faltando tão pouco para o fim, ninguém pode se dar ao luxo de tropeçar.",
    ]));
  }
  if (clubId && position && teamById[clubId]) {
    const mine = teamById[clubId];
    const zone = division === "B"
      ? position === 1 ? "na liderança da Série B"
        : position <= 2 ? "na zona de acesso direto à Série A"
        : position <= 6 ? "na zona de playoff de acesso"
        : position >= 17 ? "na zona de rebaixamento à Série C, precisando reagir"
        : "no meio da tabela da B"
      : division === "C"
      ? position === 1 ? "na liderança da Série C"
        : position <= 4 ? "na zona de acesso à Série B"
        : position >= 17 ? "no Z4 da Série C"
        : "no meio da tabela da C"
      : position === 1 ? "na liderança do campeonato"
      : position <= 6 ? "na zona de classificação para a Libertadores"
      : position <= 12 ? "na zona da Sul-Americana"
      : position >= 17 ? "na zona de rebaixamento, precisando reagir"
      : "no meio da tabela";
    const pts = points != null ? `, com ${plural(points, "ponto", "pontos")}` : "";
    closing.push(pick([
      `Com o resultado, ${art(mine)} ${mine.name} ocupa o ${position}º lugar${pts}, ${zone}.`,
      `Na tabela, ${art(mine)} ${mine.name} aparece em ${position}º${pts} — ${zone}.`,
      `O resultado deixa ${art(mine)} ${mine.name} na ${position}ª posição${pts}, ${zone}.`,
    ]));
  }
  if (closing.length) paragraphs.push(closing.join(" "));

  return paragraphs;
}
