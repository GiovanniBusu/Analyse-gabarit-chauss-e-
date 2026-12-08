import type { PrecisionSettings, RoundingDirection } from "../calculations/precision";

interface Props {
  settings: PrecisionSettings;
  onChange: (next: PrecisionSettings) => void;
}

const DECIMALS_OPTIONS: [PrecisionSettings["decimals"], string][] = [
  [0, "0"],
  [1, "0.0"],
  [2, "0.00"],
  [3, "0.000"],
];

export default function PrecisionsPanel({ settings, onChange }: Props) {
  return (
    <section className="panel">
      <h2>Précisions</h2>
      <div className="extract-controls">
        <label>
          Option 1 : précision (nombre de décimales)
          <select
            value={settings.decimals}
            onChange={(e) => onChange({ ...settings, decimals: Number(e.target.value) as PrecisionSettings["decimals"] })}
          >
            {DECIMALS_OPTIONS.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Option 2 : arrondi (mm)
          <input
            type="number"
            min={0}
            step={1}
            value={settings.roundingStepMm}
            onChange={(e) => onChange({ ...settings, roundingStepMm: Math.max(0, parseFloat(e.target.value) || 0) })}
          />
        </label>
        <label>
          Option 3 : sens de l'arrondi
          <select
            value={settings.roundingDirection}
            onChange={(e) => onChange({ ...settings, roundingDirection: e.target.value as RoundingDirection })}
          >
            <option value="up">Arrondir vers le haut</option>
            <option value="down">Arrondir vers le bas</option>
          </select>
        </label>
      </div>
      <p className="help">
        {settings.roundingStepMm > 0
          ? `Chaque largeur mesurée est arrondie au ${settings.roundingStepMm} mm le plus proche, toujours ${
              settings.roundingDirection === "up" ? "vers le haut" : "vers le bas"
            }, avant d'être utilisée partout (correction manuelle, résultats, comparatif, export) — puis affichée avec ${
              settings.decimals
            } décimale(s).`
          : `Arrondi désactivé (0 mm) : les largeurs mesurées sont utilisées telles quelles, affichées avec ${settings.decimals} décimale(s).`}{" "}
        Ces réglages sont inscrits dans le journal, pour qu'on sache toujours comment les résultats ont été arrondis.
      </p>
    </section>
  );
}
