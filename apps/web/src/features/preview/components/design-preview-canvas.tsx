import type { Outerwear } from "../outerwear";
import { useEffect, useRef, useState } from "react";
import type { PreviewScene } from "../../configurator/lib/derive-configurator-ui";
import { composeDesign, composeJacket } from "../canvas-renderer";

const uniformOuterwearTabs = ["Bata"] as const;

type Props = {
  showBlouseTab?: boolean;
  outerwear?: Outerwear;
  scene: PreviewScene;
  renderKey: string;
  readOnly: boolean;
  onBlobReady: (renderKey: string, blob: Blob | null) => void;
};

function createRenderCanvas(target: HTMLCanvasElement) {
  const canvas = document.createElement("canvas");
  canvas.width = target.width;
  canvas.height = target.height;

  return canvas;
}

function copyRenderedCanvas(
  target: HTMLCanvasElement,
  rendered: HTMLCanvasElement,
) {
  const context = target.getContext("2d");

  if (!context) {
    throw new Error("Canvas 2D no disponible");
  }

  context.clearRect(0, 0, target.width, target.height);
  context.drawImage(rendered, 0, 0);
}

export function DesignPreviewCanvas({
  scene,
  showBlouseTab = false,
  outerwear,
  renderKey,
  onBlobReady,
}: Props) {
  const [side, setSide] = useState<"Frente" | "Espalda">("Frente");
  const garment = outerwear?.model;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [uniformViewMode, setUniformViewMode] = useState<
    "set" | "blouse" | "pants"
  >("set");
  const [status, setStatus] = useState<"idle" | "rendering" | "ready" | "error">(
    "idle",
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const hasUniformParts = Boolean(scene.uniformParts);

  useEffect(() => {
    let cancelled = false;

    async function render() {
      if (!canvasRef.current) {
        return;
      }

      setStatus("rendering");
      setErrorMessage(null);
      onBlobReady(renderKey, null);

      try {
        const targetCanvas = canvasRef.current;
        const renderCanvas = createRenderCanvas(targetCanvas);
        const visibleScene =
          scene.uniformParts && showBlouseTab && uniformViewMode === "blouse"
            ? scene.uniformParts.blouse
            : scene.uniformParts && uniformViewMode === "pants"
              ? scene.uniformParts.pants
              : scene;
        const blob =
          visibleScene === scene
            ? await composeDesign(renderCanvas, scene)
            : await composeDesign(createRenderCanvas(targetCanvas), scene);

        if (scene.jacket && side === "Espalda") {
          await composeJacket(renderCanvas, scene, side);
        } else if (visibleScene !== scene) {
          await composeDesign(renderCanvas, visibleScene);
        }

        if (cancelled) {
          return;
        }

        if (!canvasRef.current) {
          return;
        }

        copyRenderedCanvas(canvasRef.current, renderCanvas);
        onBlobReady(renderKey, blob);
        setStatus("ready");
      } catch (error) {
        if (cancelled) {
          return;
        }

        onBlobReady(renderKey, null);
        setStatus("error");
        setErrorMessage(
          error instanceof Error
            ? error.message
            : "No se pudo generar la previsualizacion.",
        );
      }
    }

    void render();

    return () => {
      cancelled = true;
    };
  }, [scene, showBlouseTab, renderKey, onBlobReady, uniformViewMode, side]);

  return (
    <section className="preview-card" aria-label="Preview de diseno">
      <div className={"preview-card__status-strip" + (outerwear && hasUniformParts ? " extended-views" : "")} aria-live="polite">
        <p className="eyebrow">Preview</p>
        {scene.jacket ? (
          <div className="preview-card__view-toggle" aria-label="Vista de la chaqueta">
            {(["Frente", "Espalda"] as const).map(value =>
              <button type="button" key={value} aria-pressed={side === value}
                className={side === value ? "is-active" : ""} onClick={() => setSide(value)}>{value}</button>)}
          </div>
        ) : hasUniformParts ? (
          <div className="preview-card__view-toggle" aria-label="Vista del uniforme">
            <button
              type="button"
              className={!garment && uniformViewMode === "set" ? "is-active" : ""}
              onClick={() => { outerwear?.select(null); setUniformViewMode("set"); }}
            >
              Conjunto
            </button>
            {showBlouseTab && (
              <button
                type="button"
                className={!garment && uniformViewMode === "blouse" ? "is-active" : ""}
                onClick={() => { outerwear?.select(null); setUniformViewMode("blouse"); }}
              >
                Blusa
              </button>
            )}
            <button
              type="button"
              className={!garment && uniformViewMode === "pants" ? "is-active" : ""}
              onClick={() => { outerwear?.select(null); setUniformViewMode("pants"); }}
            >
              Pantalón
            </button>
            {outerwear && uniformOuterwearTabs.map(family =>
              <button key={family} type="button" aria-pressed={outerwear.family === family}
                className={outerwear.family === family ? "is-active" : ""}
                onClick={() => outerwear.select(family)}>{family}</button>
            )}
          </div>
        ) : null}
        {garment ? <span className="eyebrow">Vista previa</span> : <span
          className={[
            "status-pill",
            status === "ready" ? "status-pill--success" : "",
            status === "rendering" ? "status-pill--warning" : "",
            status === "error" ? "status-pill--danger" : "",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          {status === "idle" ? "Inicializando" : null}
          {status === "rendering" ? "Renderizando" : null}
          {status === "ready" ? "Listo" : null}
          {status === "error" ? "Error" : null}
        </span>}
      </div>

      <div className="preview-card__canvas-wrap">
        {garment && <div className="garment-view">
          <img src={garment[side]} alt={garment.name + " · " + side} />
          <div className="preview-card__view-toggle">
            {(["Frente", "Espalda"] as const).map(value =>
              <button type="button" key={value} aria-pressed={side === value}
                className={side === value ? "is-active" : ""} onClick={() => setSide(value)}>{value}</button>)}
          </div>
        </div>}
        <canvas
          style={garment ? { display: "none" } : undefined}
          ref={canvasRef}
          width={900}
          height={1200}
          className="preview-canvas"
        />
      </div>

      {!garment && errorMessage ? (
        <p className="error-banner" role="alert">
          {errorMessage}
        </p>
      ) : null}
    </section>
  );
}
