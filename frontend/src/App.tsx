import { useMemo, useState } from "react";
import "./App.css";
import UploadPanel from "./components/UploadPanel";
import MappingTable from "./components/MappingTable";
import ResultsPanel from "./components/ResultsPanel";
import ComparisonPanel from "./components/ComparisonPanel";
import ThresholdsPanel from "./components/ThresholdsPanel";
import PrecisionsPanel from "./components/PrecisionsPanel";
import ExportPanel from "./components/ExportPanel";
import { computeRatios } from "./calculations/ratios";
import { compareStates } from "./calculations/comparison";
import {
  applyRoundingToSamples,
  DEFAULT_PRECISION,
  precisionLogEntry,
  recomputeBandStats,
  type PrecisionSettings,
} from "./calculations/precision";
import { extractInWorker, fileToInput } from "./engine/worker/extractionClient";
import { buildWorkbook } from "./engine/export/excelExport";
import { buildDxf, type DxfExportOptions } from "./engine/export/dxfExport";
import type { Point } from "./engine/geometry";
import type { LogEntry } from "./engine/log";
import type { Band, ElementType, Side, Threshold, UploadRole, WidthSample } from "./types/domain";
import { DEFAULT_DELTA_SEUIL_M, DEFAULT_THRESHOLDS } from "./types/domain";

type Tab = "mapping" | "precisions" | "results" | "comparison" | "thresholds" | "export";

function App() {
  const [files, setFiles] = useState<Partial<Record<UploadRole, File>>>({});
  const [gabarit, setGabarit] = useState("route");
  const [dxfStepEnabled, setDxfStepEnabled] = useState(true);
  const [dxfStepM, setDxfStepM] = useState(5.0);
  const [rawBands, setRawBands] = useState<Band[]>([]);
  const [rawSamples, setRawSamples] = useState<WidthSample[]>([]);
  const [precision, setPrecision] = useState<PrecisionSettings>(DEFAULT_PRECISION);
  const [axisConfidence, setAxisConfidence] = useState<string | null>(null);
  const [axisPoints, setAxisPoints] = useState<Point[]>([]);
  const [extractionLog, setExtractionLog] = useState<LogEntry[]>([]);
  const [thresholds, setThresholds] = useState<Threshold[]>(DEFAULT_THRESHOLDS);
  const [deltaSeuilM, setDeltaSeuilM] = useState(DEFAULT_DELTA_SEUIL_M);
  const [tab, setTab] = useState<Tab>("mapping");
  const [error, setError] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);

  const allThreeUploaded = ["axes_profils", "existant", "projet"].every((r) => files[r as UploadRole]);

  // Rounding/précision applies live on top of the raw extraction, the same
  // way editing a seuil recalculates ratios live — no need to re-extract
  // just because the précision settings changed. Band overrides (see
  // handleOverride) are applied to the raw data underneath, so they survive
  // this derivation untouched.
  const samples = useMemo(() => applyRoundingToSamples(rawSamples, precision), [rawSamples, precision]);
  const bands = useMemo(() => recomputeBandStats(rawBands, samples), [rawBands, samples]);
  const log = useMemo(
    () => (rawSamples.length > 0 ? [...extractionLog, precisionLogEntry(precision)] : extractionLog),
    [extractionLog, precision, rawSamples.length],
  );

  const ratios = useMemo(() => computeRatios(samples, thresholds), [samples, thresholds]);
  const comparisonRows = useMemo(() => compareStates(samples, deltaSeuilM), [samples, deltaSeuilM]);

  const handleFileSelected = (role: UploadRole, file: File) => {
    setFiles((prev) => ({ ...prev, [role]: file }));
    setError(null);
  };

  const handleExtract = async () => {
    if (!files.axes_profils || !files.existant || !files.projet) return;
    setExtracting(true);
    setError(null);
    try {
      const [axesInput, existantInput, projetInput, projetV1Input] = await Promise.all([
        fileToInput(files.axes_profils),
        fileToInput(files.existant),
        fileToInput(files.projet),
        files.projet_v1 ? fileToInput(files.projet_v1) : Promise.resolve(null),
      ]);
      const res = await extractInWorker(
        axesInput,
        existantInput,
        projetInput,
        gabarit,
        dxfStepEnabled ? dxfStepM : null,
        projetV1Input,
      );
      setRawBands(res.bands);
      setRawSamples(res.samples);
      setAxisConfidence(res.axisConfidence);
      setAxisPoints(res.axisPoints);
      setExtractionLog(res.log);
      setTab("mapping");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setExtracting(false);
    }
  };

  // Overriding a band's classification is a pure relabel of already-extracted
  // samples, done entirely in the browser — everything downstream (ratios,
  // comparatif, export) runs client-side too, so this never needs the
  // original DXF/IFC files re-parsed, and there is no server to lose state.
  // Applied to the raw data, underneath the précision rounding derivation.
  const handleOverride = (bandId: string, side: Side, elementType: ElementType) => {
    setRawBands((prev) =>
      prev.map((b) =>
        b.band_id === bandId ? { ...b, side, element_type: elementType, source: "menu_deroulant", confidence: 1.0 } : b,
      ),
    );
    setRawSamples((prev) => prev.map((s) => (s.band_id === bandId ? { ...s, side, element_type: elementType } : s)));
  };

  const handleThresholdsChange = (next: Threshold[], nextDelta: number) => {
    setThresholds(next);
    setDeltaSeuilM(nextDelta);
  };

  const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportExcel = async () => {
    try {
      const wb = await buildWorkbook(samples, thresholds, deltaSeuilM, comparisonRows, log, precision.decimals);
      const buffer = await wb.xlsx.writeBuffer();
      downloadBlob(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "analyse_gabarit.xlsx");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleExportDxf = (options: DxfExportOptions) => {
    try {
      const content = buildDxf(samples, thresholds, comparisonRows, options, axisPoints, log);
      downloadBlob(new Blob([content], { type: "application/dxf" }), "analyse_gabarit.dxf");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="app">
      <header>
        <h1>Analyse gabarit chaussée</h1>
        <p className="subtitle">Largeurs BAU / voie le long du PK — existant vs projet (DXF / IFC)</p>
      </header>

      {error && <div className="error-banner">{error}</div>}

      <UploadPanel
        onUpload={async (role, file) => handleFileSelected(role, file)}
        uploaded={Object.fromEntries(Object.entries(files).map(([k, f]) => [k, f?.name])) as Partial<Record<UploadRole, string>>}
      />

      <section className="panel">
        <h2>Extraction</h2>
        <div className="extract-controls">
          <label>
            Gabarit routier :
            <select value={gabarit} onChange={(e) => setGabarit(e.target.value)}>
              <option value="route">Route (Accotement/Trottoir/Cycle/Voie)</option>
              <option value="autoroute">Autoroute (Accotement/BAU/Voie/Voie/TPC)</option>
            </select>
          </label>
          <label className="checkbox-inline">
            <input type="checkbox" checked={dxfStepEnabled} onChange={(e) => setDxfStepEnabled(e.target.checked)} />
            Échantillonnage à pas fixe (DXF)
          </label>
          <label>
            Pas d'échantillonnage DXF (m) :
            <input
              type="number"
              value={dxfStepM}
              min={1}
              step={1}
              disabled={!dxfStepEnabled}
              onChange={(e) => setDxfStepM(parseFloat(e.target.value))}
            />
          </label>
          {!dxfStepEnabled && (
            <p className="help">
              Désactivé : les mesures se font aux points déjà présents dans le dessin, sans intervalle régulier.
              (Concerne seulement l'ancien mode DXF par lignes ; sans effet pour l'IFC ou le DXF par calques.)
            </p>
          )}
          <button disabled={!allThreeUploaded || extracting} onClick={handleExtract}>
            {extracting ? "Extraction en cours…" : "Lancer l'extraction"}
          </button>
        </div>
        {axisConfidence && (
          <p className="help">
            Référence PK : <strong>{axisConfidence}</strong>{" "}
            {axisConfidence === "relative" &&
              "(le fichier ne contient pas de vrais PK : les valeurs affichées comptent juste la distance depuis le début de la route)"}
            {axisConfidence === "profile_markers" &&
              "(l'axe a été retrouvé à partir des repères de profils du fichier — ce ne sont pas forcément les vrais PK du projet)"}
          </p>
        )}
        {log.length > 0 && (
          <details className="extraction-log">
            <summary>
              {log.length} remarque{log.length > 1 ? "s" : ""} sur les fichiers importés — à lire
              avant de valider les résultats
            </summary>
            <p className="extraction-log-intro">
              Ces remarques signalent ce que l'outil n'a pas trouvé tel quel dans vos fichiers et a dû deviner ou
              ignorer. Elles ne bloquent pas les résultats, mais valent la peine d'être vérifiées — surtout si vous
              débutez avec ce logiciel.
            </p>
            <ul>
              {log.map((entry, i) => (
                <li key={i}>
                  <strong>{entry.context}</strong> — {entry.message}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <nav className="tabs">
        {(["mapping", "precisions", "results", "comparison", "thresholds", "export"] as Tab[]).map((t) => (
          <button key={t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>
            {
              {
                mapping: "Correction manuelle",
                precisions: "Précisions",
                results: "Résultats",
                comparison: "Comparatif",
                thresholds: "Seuils",
                export: "Export",
              }[t]
            }
          </button>
        ))}
      </nav>

      {(tab === "mapping" || tab === "results" || tab === "comparison") && (
        <section className="panel">
          {tab === "mapping" && <MappingTable bands={bands} onOverride={handleOverride} decimals={precision.decimals} />}
          {tab === "results" && <ResultsPanel ratios={ratios} />}
          {tab === "comparison" && <ComparisonPanel rows={comparisonRows} decimals={precision.decimals} />}
        </section>
      )}
      {tab === "precisions" && <PrecisionsPanel settings={precision} onChange={setPrecision} />}
      {tab === "thresholds" && (
        <ThresholdsPanel thresholds={thresholds} deltaSeuilM={deltaSeuilM} onChange={handleThresholdsChange} />
      )}
      {tab === "export" && <ExportPanel onExportExcel={handleExportExcel} onExportDxf={handleExportDxf} />}
    </div>
  );
}

export default App;
