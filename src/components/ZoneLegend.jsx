export function ZoneLegend({ className = "" }) {
  return (
    <ul className={`zone-legend ${className}`.trim()} aria-label="Legenda das zonas da tabela">
      <li><i className="dot champion" /> Campeão (1º)</li>
      <li><i className="dot libertadores" /> Libertadores (1º–5º)</li>
      <li><i className="dot pre" /> Pré-Libertadores (6º–7º)</li>
      <li><i className="dot sula" /> Sul-Americana (8º–13º)</li>
      <li><i className="dot relegation" /> Rebaixamento (17º–20º)</li>
    </ul>
  );
}
