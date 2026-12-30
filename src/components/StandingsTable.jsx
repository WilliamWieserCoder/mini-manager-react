import { sortTable } from "../logic/simulate.js";
import { TeamRow } from "./TeamRow";
import { ZoneLegend } from "./ZoneLegend";

export function StandingsTable({ teams, highlightId, division = "A" }) {
  const sorted = sortTable(teams);
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th>#</th><th>Clube</th><th>Pts</th><th>J</th><th>V</th><th>E</th><th>D</th><th className="col-gp">GP</th><th className="col-gc">GC</th><th>SG</th></tr>
        </thead>
        <tbody>
          {sorted.map((team, index) => (
            <TeamRow key={team.id} position={index + 1} team={team} highlight={team.id === highlightId} division={division} />
          ))}
        </tbody>
      </table>
      <ZoneLegend division={division} />
    </div>
  );
}
