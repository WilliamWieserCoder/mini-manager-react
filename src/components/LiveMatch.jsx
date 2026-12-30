import { useEffect, useMemo, useRef, useState } from "react";
import { teamById } from "../data/teams.js";
import { Crest } from "./Crest";
import { buildTimeline, scoreAtMinute, soundForEvent } from "../logic/live.js";
import { playBoo, playGoalCheer, playWhistle } from "../logic/sounds.js";

const SOUND_KEY = "mini-manager-som";
const SPEED_KEY = "mini-manager-velocidade";
const SPEEDS = [1, 2, 4];

// Timer da partida: relógio acelerado de 0' a 90' (~27s no normal)
// revelando os eventos já calculados pela simulação, com apito no início,
// comemoração no gol do clube do jogador, vaia no gol do adversário,
// apito duplo na expulsão, apito triplo no fim e
// amarelo sem som. Recarregar a página durante o timer só recomeça a
// apresentação — a rodada já está salva e não é jogada de novo.
export function LiveMatch({ match, round, clubId, onFinish, label = null }) {
  const timeline = useMemo(() => buildTimeline(match), [match]);
  const [minute, setMinute] = useState(0);
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(SPEED_KEY));
      return SPEEDS.includes(saved) ? saved : 1;
    } catch { return 1; }
  });
  const [sound, setSound] = useState(() => {
    try { return localStorage.getItem(SOUND_KEY) !== "off"; } catch { return true; }
  });
  const soundRef = useRef(sound);
  useEffect(() => { soundRef.current = sound; }, [sound]);
  const startedRef = useRef(false);
  const home = teamById[match.home];
  const away = teamById[match.away];
  const score = scoreAtMinute(match, timeline, minute);
  const revealed = timeline.filter((e) => e.minute <= minute);
  const ended = minute >= 90;

  // Apito inicial, uma vez só, quando a partida começa a ser apresentada.
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    playWhistle(1, soundRef.current);
  }, []);

  useEffect(() => {
    try { localStorage.setItem(SOUND_KEY, sound ? "on" : "off"); } catch { /* preferência não salva */ }
  }, [sound]);

  // Velocidade lembrada entre partidas: trocar uma vez basta.
  useEffect(() => {
    try { localStorage.setItem(SPEED_KEY, String(speed)); } catch { /* preferência não salva */ }
  }, [speed]);

  function fireSounds(nextMinute) {
    for (const event of timeline) {
      if (event.minute !== nextMinute) continue;
      const cue = soundForEvent(event, clubId);
      if (cue === "comemoracao") playGoalCheer(soundRef.current);
      else if (cue === "vaia") playBoo(soundRef.current);
      else if (cue === "apito-duplo") playWhistle(2, soundRef.current);
    }
    if (nextMinute >= 90) playWhistle(3, soundRef.current);
  }

  useEffect(() => {
    if (paused || ended) return;
    const timer = setTimeout(() => {
      const next = Math.min(90, minute + 1);
      fireSounds(next);
      setMinute(next);
    }, 300 / speed);
    return () => clearTimeout(timer);
    // fireSounds lê timeline/soundRef, estáveis o bastante para o relógio.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minute, paused, speed, ended]);

  function skip() {
    if (ended) return;
    setMinute(90);
    playWhistle(3, soundRef.current);
  }

  const eventText = (e) => {
    const club = teamById[e.teamId];
    if (e.kind === "gol") {
      return `⚽ ${e.minute}' GOL do ${club.name}! ${e.scorer}${e.assist ? ` (assistência de ${e.assist})` : ""}`;
    }
    if (e.kind === "vermelho") {
      return `🟥 ${e.minute}' EXPULSÃO no ${club.name}: ${e.player}${e.secondYellow ? " (segundo amarelo)" : ""}`;
    }
    if (e.kind === "amarelo") return `🟨 ${e.minute}' Cartão amarelo para ${e.player} (${club.short})`;
    if (e.kind === "lesao") {
      return `🚑 ${e.minute}' ${e.player} ${e.detail} e sai machucado (${club.short})${e.subIn ? ` — entra ${e.subIn}` : ""}. Lesão ${e.severity}: fora por ${e.roundsOut} ${e.roundsOut === 1 ? "rodada" : "rodadas"}.`;
    }
    return `🔄 ${e.minute}' Substituição no ${club.name}: entra ${e.player}`;
  };

  return (
    <section className="panel live" aria-label={`Partida ao vivo: ${label ?? `rodada ${round}`}`}>
      <p className="live-eyebrow">{ended ? "⏱️ Fim de jogo" : "🔴 Ao vivo"} · {label ?? `Rodada ${round}`}</p>
      <div className="matchup score-big live-score">
        <div><Crest club={home} size={56} /><strong>{home.name}</strong></div>
        <div className="big-score" aria-label={`Placar: ${home.name} ${score.home}, ${away.name} ${score.away}`}>
          {score.home}<span className="big-score-x">x</span>{score.away}
        </div>
        <div><Crest club={away} size={56} /><strong>{away.name}</strong></div>
      </div>
      <div className="live-clock" aria-label={`Relógio da partida: ${minute} minutos`}>{minute}'</div>
      <div className="live-bar" aria-hidden="true">
        <span style={{ width: `${(minute / 90) * 100}%` }} />
      </div>
      <div className="live-controls">
        {!ended && (
          <button className="ghost" onClick={() => setPaused((p) => !p)}>
            {paused ? "▶ Continuar" : "⏸ Pausar"}
          </button>
        )}
        {!ended && <button className="ghost" onClick={skip}>⏩ Pular pro fim</button>}
        <button className="ghost" onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])}>
          Velocidade: {speed === 1 ? "normal" : `${speed}x`}
        </button>
        <button className="ghost" aria-pressed={sound} onClick={() => setSound((s) => !s)}>
          {sound ? "🔊 Som ligado" : "🔇 Som desligado"}
        </button>
      </div>
      <div className="live-feed" aria-live="polite">
        {revealed.length === 0 && <p className="hint">A bola rolou! Aguardando os primeiros lances…</p>}
        {[...revealed].reverse().map((e, i) => (
          <p key={`${e.minute}-${e.kind}-${e.teamId}-${e.scorer ?? e.player}-${i}`}
            className={`live-event live-${e.kind}`}>
            {eventText(e)}
          </p>
        ))}
      </div>
      {ended && (
        <button className="primary big" onClick={onFinish}>Ver o relatório da rodada</button>
      )}
    </section>
  );
}
