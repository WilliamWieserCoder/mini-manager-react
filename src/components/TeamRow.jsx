import { teamById } from "../data/teams.js";
import { Crest } from "./Crest";

export function TeamRow({ position, team, highlight, division = "A" }) {
  const club = teamById[team.id];
  const gd = team.gf - team.ga;
  const played = team.wins + team.draws + team.losses;
  // Zonas por divisão (copas + Série C): na A, G6 vai à Libertadores e
  // 7º–12º à Sul-Americana; na B, acesso direto, playoff e Z4 que cai
  // para a C; na C, os 4 primeiros sobem e o Z4 fica (sem Série D).
  const zone = division === "B"
    ? position <= 2 ? "zone-access"
      : position <= 6 ? "zone-playoff"
      : position >= 17 ? "zone-relegation" : ""
    : division === "C"
    ? position <= 4 ? "zone-access"
      : position >= 17 ? "zone-playoff" : ""
    : position === 1 ? "zone-champion"
    : position <= 6 ? "zone-libertadores"
    : position <= 12 ? "zone-sula"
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
