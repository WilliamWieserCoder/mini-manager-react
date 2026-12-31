import { useEffect, useRef, useState } from "react";
import { teamById } from "../data/teams.js";
import { Crest } from "./Crest";
import { playBoo, playGoalCheer, playWhistle } from "../logic/sounds.js";

const SOUND_KEY = "mini-manager-som";
const SPEED_KEY = "mini-manager-velocidade";
const SPEEDS = [1, 2, 4];

// Disputa de pênaltis apresentada cobrança a cobrança, do jeito que
// William pediu (31/12/2026): cinco bolinhas por time, verde para gol,
// vermelha para erro/defesa, enchendo uma a uma com o nome de quem
// bateu e o placar parcial. Empate nas 5 vira morte súbita com
// bolinhas extras. A disputa já vem decidida do motor (cups.js) — esta
// tela só apresenta, cobrança a cobrança, o mesmo resultado que
// classificou o vencedor no chaveamento. Recarregar a página no meio
// só recomeça a apresentação.
export function PenaltyShootout({ pens, homeId, awayId, clubId, label, onFinish }) {
  const kicks = pens.kicks ?? [];
  const [shown, setShown] = useState(0);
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
  const home = teamById[homeId];
  const away = teamById[awayId];
  const ended = shown >= kicks.length;
  const revealed = kicks.slice(0, shown);
  const score = revealed.length
    ? { home: revealed[revealed.length - 1].homeScore, away: revealed[revealed.length - 1].awayScore }
    : { home: 0, away: 0 };
  const winner = pens.home > pens.away ? home : away;
  const playerWon = winner.id === clubId;

  // Apito chamando para a marca da cal, uma vez só.
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    playWhistle(1, soundRef.current);
  }, []);

  useEffect(() => {
    try { localStorage.setItem(SOUND_KEY, sound ? "on" : "off"); } catch { /* preferência não salva */ }
  }, [sound]);

  useEffect(() => {
    try { localStorage.setItem(SPEED_KEY, String(speed)); } catch { /* preferência não salva */ }
  }, [speed]);

  useEffect(() => {
    if (paused || ended) return;
    const timer = setTimeout(() => {
      const kick = kicks[shown];
      const kickerId = kick.side === "home" ? homeId : awayId;
      if (kick.scored && kickerId === clubId) playGoalCheer(soundRef.current);
      const next = shown + 1;
      if (next >= kicks.length) {
        if (playerWon) playGoalCheer(soundRef.current);
        else playBoo(soundRef.current);
      }
      setShown(next);
    }, 1200 / speed);
    return () => clearTimeout(timer);
    // kicks/playerWon estáveis durante a apresentação.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, paused, speed, ended]);

  function skip() {
    if (ended) return;
    setShown(kicks.length);
    if (playerWon) playGoalCheer(soundRef.current);
    else playBoo(soundRef.current);
  }

  const kickText = (kick) => {
    const club = kick.side === "home" ? home : away;
    if (kick.detail === "gol") return `⚽ GOL! ${kick.player} (${club.short}) converte a cobrança.`;
    if (kick.detail === "defesa") return `🧤 ${kick.keeper} defende a cobrança de ${kick.player} (${club.short})!`;
    return `❌ ${kick.player} (${club.short}) manda a cobrança pra fora!`;
  };

  const dotsRow = (side, club) => {
    const mine = revealed.filter((k) => k.side === side);
    const total = Math.max(5, kicks.filter((k) => k.side === side).length);
    const suddenDeath = total > 5;
    return (
      <div className="pens-row">
        <span className="pens-club"><Crest club={club} size={30} /><strong>{club.name}</strong></span>
        <span className="pens-dots" aria-label={`${club.name}: ${mine.filter((k) => k.scored).length} convertidas de ${mine.length} cobranças`}>
          {Array.from({ length: total }, (_, i) => {
            const kick = mine[i];
            const cls = !kick ? "pens-dot pending"
              : kick.scored ? "pens-dot scored" : "pens-dot missed";
            return (
              <span key={i} className={cls} title={kick ? `${kick.player}: ${kick.detail === "gol" ? "gol" : kick.detail === "defesa" ? "defendido" : "pra fora"}` : "cobrança por vir"}>
                {kick ? (kick.scored ? "✓" : "✗") : ""}
              </span>
            );
          })}
          {suddenDeath && <small className="pens-sudden">morte súbita</small>}
        </span>
        <strong className="pens-row-score">{side === "home" ? score.home : score.away}</strong>
      </div>
    );
  };

  return (
    <section className="panel live pens" aria-label={`Disputa de pênaltis: ${label ?? ""}`}>
      <p className="live-eyebrow">🎯 Decisão nos pênaltis · {label}</p>
      <div className="matchup score-big live-score">
        <div><Crest club={home} size={56} /><strong>{home.name}</strong></div>
        <div className="big-score" aria-label={`Placar dos pênaltis: ${home.name} ${score.home}, ${away.name} ${score.away}`}>
          {score.home}<span className="big-score-x">x</span>{score.away}
        </div>
        <div><Crest club={away} size={56} /><strong>{away.name}</strong></div>
      </div>
      <div className="pens-board">
        {dotsRow("home", home)}
        {dotsRow("away", away)}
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
        {revealed.length === 0 && <p className="hint">Empate no tempo normal — a vaga se decide na marca da cal…</p>}
        {[...revealed].reverse().map((kick, i) => (
          <p key={`${kicks.length - i}-${kick.side}-${kick.player}`}
            className={`live-event ${kick.scored ? "live-gol" : "live-vermelho"}`}>
            {kickText(kick)} <span className="pens-partial">({home.short} {kick.homeScore} x {kick.awayScore} {away.short})</span>
          </p>
        ))}
      </div>
      {ended && (
        <>
          <p className="pens-verdict">
            {playerWon ? "🎉" : "💔"} {winner.name} classificado nos pênaltis: {pens.home} x {pens.away}!
          </p>
          <button className="primary big" onClick={onFinish}>Ver o relatório</button>
        </>
      )}
    </section>
  );
}
