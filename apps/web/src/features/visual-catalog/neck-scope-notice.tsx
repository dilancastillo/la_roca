import { useState } from "react";
import { Link } from "react-router-dom";
import type { ConfiguratorSession } from "@repo/shared/schemas/configurator";
import { getSelectedVisualDefinitions, matchesVisualSelection } from "@repo/shared/visual-catalog-runtime";
import { cloneVisualDefinition } from "./api";

export function getBlouseOnlyNeck(session: ConfiguratorSession, selection: Record<string, number[]>) {
  if (session.productTemplateId !== 7) return;
  const manifest = "blusa-antifluido-t180";
  const visible = getSelectedVisualDefinitions(session, selection, manifest).filter(d => d.slot === "neck");
  const changes = session.laboratoryNeckChanges;
  if (visible.length && (!changes || visible.some(d => changes.some(c => c.id === d.id)))) return;
  // Older APIs only expose the resolved snapshot. Never infer an update from
  // an unrelated historical Blusa revision when the explicit changes are known.
  const candidates = changes ?? getSelectedVisualDefinitions(
    { ...session, productTemplateId: 5 }, selection, manifest,
  ).filter(d => d.slot === "neck");
  const matching = candidates.filter(d =>
    d.binding.sourceValueId && d.binding.productTemplateIds.length === 1 &&
    d.binding.productTemplateIds[0] === 5 && matchesVisualSelection(d, session, selection),
  );
  if (matching.length !== 1) return;
  return { ...matching[0]!, shown: visible.map(d => `${d.displayName} v${d.version}`).join(", ") };
}

export function NeckScopeNotice({ definition }: { definition: NonNullable<ReturnType<typeof getBlouseOnlyNeck>> }) {
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(false);
  const [error, setError] = useState("");

  async function addUniform() {
    setBusy(true);
    setError("");
    try {
      const draft = await cloneVisualDefinition(definition.id, true);
      if (!draft.binding.productTemplateIds.includes(7)) {
        throw new Error("El borrador aún solo incluye Blusa. Marca Uniforme en el editor antes de aprobarlo.");
      }
      setCreated(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo crear el borrador.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="catalog-inline-warning">
      <strong>{definition.displayName} v{definition.version} solo aplica a Blusa (5).</strong>
      <p>En Uniforme (7) se muestra {definition.shown || "el cuello del catálogo base"}.
        {" "}Si el cambio también debe aplicarse a Uniforme, crea un borrador para ambas prendas.</p>
      {created ? (
        <p role="status">
          Borrador creado con el mismo SVG para ambas prendas.{" "}
          <Link to="/tools/visual-catalog?tab=versions">Revisar en Versiones</Link>, aprobar y crear una nueva candidata.
        </p>
      ) : (
        <button type="button" className="secondary-button secondary-button--compact" disabled={busy} onClick={addUniform}>
          {busy ? "Validando en Odoo…" : "Crear borrador para Blusa y Uniforme"}
        </button>
      )}
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}
