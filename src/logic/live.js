// Linha do tempo do timer da partida: revela, minuto a minuto, os eventos
// que a simulação já calculou (sem resimular nada). Gols, cartões e
// substituições entram ordenados; no mesmo minuto, gol antes de cartão e
// o amarelo antes do vermelho do segundo amarelo.
export function buildTimeline(match) {
  const goals = (match.events ?? []).map((e) => ({
    minute: e.minute, kind: "gol", teamId: e.teamId,
    scorer: e.scorer, assist: e.assist ?? null, order: 0,
  }));
  const cards = (match.cards ?? []).map((c) => ({
    minute: c.minute, kind: c.type === "vermelho" ? "vermelho" : "amarelo",
    teamId: c.teamId, player: c.player, secondYellow: Boolean(c.secondYellow),
    order: c.type === "vermelho" ? 2 : 1,
  }));
  const subs = (match.subs ?? []).map((s) => ({
    minute: s.minute, kind: "substituicao", teamId: s.teamId,
    player: s.player, order: 3,
  }));
  return [...goals, ...cards, ...subs]
    .sort((a, b) => a.minute - b.minute || a.order - b.order);
}

// Qual som cada evento dispara: comemoração no gol do clube do jogador,
// vaia no gol do adversário (nada de aplaudir quem fez gol na gente),
// apito duplo na expulsão (vermelho direto ou segundo amarelo) e silêncio
// no amarelo e na substituição — como o William pediu. A distinção é pelo
// clube do jogador, não por mandante/visitante.
export function soundForEvent(event, clubId) {
  if (event.kind === "gol") return event.teamId === clubId ? "comemoracao" : "vaia";
  if (event.kind === "vermelho") return "apito-duplo";
  return null;
}

export function scoreAtMinute(match, timeline, minute) {
  let home = 0, away = 0;
  for (const e of timeline) {
    if (e.minute > minute) break;
    if (e.kind !== "gol") continue;
    if (e.teamId === match.home) home++;
    else away++;
  }
  return { home, away };
}
