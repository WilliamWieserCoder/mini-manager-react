export function TeamRow({ position, team }) {
  const gd = team.gf - team.ga;
  const played = team.wins + team.draws + team.losses;

  return (
    <tr>
      <td>{position}</td>
      <td>{team.name}</td>
      <td>{team.points}</td>
      <td>{played}</td>
      <td>{team.wins}</td>
      <td>{team.draws}</td>
      <td>{team.losses}</td>
      <td>{team.gf}</td>
      <td>{team.ga}</td>
      <td>{gd}</td>
    </tr>
  );
}