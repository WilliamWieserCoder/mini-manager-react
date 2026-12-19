import { teamById } from "../data/teams.js";
import { Crest } from "./Crest";

export function TeamRow({ position, team, highlight }) {
  const club = teamById[team.id];
  const gd = team.gf - team.ga;
  const played = team.wins + team.draws + team.losses;
  const zone = position === 1 ? "zone-champion"
    : position <= 5 ? "zone-libertadores"
    : position <= 7 ? "zone-pre"
    : position <= 13 ? "zone-sula"
    : position >= 17 ? "zone-relegation" : "";
  return (
    <tr className={`${zone} ${highlight ? "row-highlight" : ""}`}>
      <td>{position}</td>
      <td className="club-cell"><Crest club={club} size={24} /><span>{club.tableName ?? club.name}</span></td>
      <td><strong>{team.points}</strong></td>
      <td>{played}</td><td>{team.wins}</td><td>{team.draws}</td><td>{team.losses}</td>
      <td className="col-gp">{team.gf}</td><td className="col-gc">{team.ga}</td><td>{gd > 0 ? `+${gd}` : gd}</td>
    </tr>
  );
}
