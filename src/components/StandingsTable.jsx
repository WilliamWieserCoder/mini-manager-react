import { TeamRow } from "./TeamRow";

export function StandingsTable({ teams }) {
  const sorted = [...teams].sort(
    (a, b) =>
      b.points - a.points ||
      b.wins - a.wins ||
      (b.gf - b.ga) - (a.gf - a.ga) ||
      b.gf - a.gf
  );

  return (
    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>Clube</th>
          <th>Pts</th>
          <th>J</th>
          <th>V</th>
          <th>E</th>
          <th>D</th>
          <th>GP</th>
          <th>GC</th>
          <th>SG</th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((team, index) => (
          <TeamRow key={team.id} position={index + 1} team={team} />
        ))}
      </tbody>
    </table>
  );
}