import { useState } from "react";
import { Link } from "react-router-dom";
import type { ConfiguratorSession } from "@repo/shared/schemas/configurator";
import type { ActiveVisualDefinition } from "@repo/shared/schemas/visual-catalog";
import { getSelectedVisualDefinitions } from "@repo/shared/visual-catalog-runtime";
import { cloneVisualDefinition } from "./api";

export function getBlouseOnlyNeck(session: ConfiguratorSession, selection: Record<string, number[]>) {
  if (session.productTemplateId !== 7 || !session.visualDefinitions?.length) return;
  const manifest = "blusa-antifluido-t180";
  if (getSelectedVisualDefinitions(session, selection, manifest).some(d => d.slot === "neck")) return;
  // Diagnóstico del laboratorio. No ampliar la candidata ni el diseño de la línea al dibujar.
  const matching = getSelectedVisualDefinitions(
    { ...session, productTemplateId: 5 }, selection, manifest,
  ).filter(d => d.slot === "neck" && d.binding.sourceValueId && d.binding.productTemplateIds.length === 1);
  return matching.length === 1 ? matching[0] : undefined;
}

export function NeckScopeNotice({ definition }: { definition: ActiveVisualDefinition }) {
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
      <p>Esta línea usa Uniforme (7). La candidata muestra el cuello del catálogo base.</p>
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
