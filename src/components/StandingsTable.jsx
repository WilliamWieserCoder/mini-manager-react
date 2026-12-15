import { sortTable } from "../logic/simulate.js";
import { TeamRow } from "./TeamRow";

export function StandingsTable({ teams, highlightId }) {
  const sorted = sortTable(teams);
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th>#</th><th>Clube</th><th>Pts</th><th>J</th><th>V</th><th>E</th><th>D</th><th>GP</th><th>GC</th><th>SG</th></tr>
        </thead>
        <tbody>
          {sorted.map((team, index) => (
            <TeamRow key={team.id} position={index + 1} team={team} highlight={team.id === highlightId} />
          ))}
        </tbody>
      </table>
      <ul className="zone-legend">
        <li><i className="dot champion" /> Campeão</li>
        <li><i className="dot libertadores" /> Libertadores (1º–5º)</li>
        <li><i className="dot pre" /> Pré-Libertadores (6º–7º)</li>
        <li><i className="dot sula" /> Sul-Americana (8º–13º)</li>
        <li><i className="dot relegation" /> Rebaixamento (17º–20º)</li>
      </ul>
    </div>
  );
}
