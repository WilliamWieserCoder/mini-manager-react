import { teamById } from "../data/teams.js";
import { Crest } from "./Crest";

export function TeamRow({ position, team, highlight, division = "A" }) {
  const club = teamById[team.id];
  const gd = team.gf - team.ga;
  const played = team.wins + team.draws + team.losses;
  // 0.5: zonas da Série B — acesso direto (1º–2º), playoff de acesso
  // (3º–6º) e Z4 (17º–20º, que nesta versão fica na B: sem Série C).
  const zone = division === "B"
    ? position <= 2 ? "zone-access"
      : position <= 6 ? "zone-playoff"
      : position >= 17 ? "zone-relegation" : ""
    : position === 1 ? "zone-champion"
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
