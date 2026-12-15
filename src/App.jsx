import { useEffect, useState } from "react";
import { teams as initialTeams } from "./data/teams";
import { StandingsTable } from "./components/StandingsTable";
import { simulateRound } from "./logic/simulate";

const SAVE_KEY = "mini-manager-react-save";

function loadSave() {
  try {
    const saved = localStorage.getItem(SAVE_KEY);
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
}

export default function App() {
  const [teams, setTeams] = useState(() => loadSave()?.teams ?? initialTeams);
  const [round, setRound] = useState(() => loadSave()?.round ?? 0);
  const [results, setResults] = useState(() => loadSave()?.results ?? []);

  useEffect(() => {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ teams, round, results }));
  }, [teams, round, results]);

  function playRound() {
    const next = simulateRound(teams);
    setTeams(next.teams);
    setResults(next.results);
    setRound(round + 1);
  }

  function restart() {
    setTeams(initialTeams);
    setResults([]);
    setRound(0);
  }

  return (
    <main>
      <h1>Mini Manager Brasileirão</h1>
      <p>Rodada {round} de 38</p>
      <button onClick={playRound} disabled={round >= 38}>
        Simular rodada
      </button>
      <button onClick={restart}>Reiniciar temporada</button>

      {results.length > 0 && (
        <section>
          <h2>Resultados da rodada {round}</h2>
          <ul>
            {results.map((result, index) => (
              <li key={index}>
                {result.home} {result.homeGoals} x {result.awayGoals} {result.away}
              </li>
            ))}
          </ul>
        </section>
      )}

      <StandingsTable teams={teams} />
    </main>
  );
}