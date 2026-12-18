import { CONFIGURATOR_VALUE_IDS } from "./configurator-id-rules.js";
import type { ConfiguratorSession, UploadedAttachment } from "./schemas/configurator.js";

const LOGO_MARKER_POSITIONS = {
  chestLeft: { x: 595, y: 430 },
  chestRight: { x: 330, y: 430 },
  chestPocketLeft: { x: 570, y: 455 },
  chestPocketRight: { x: 330, y: 455 },
  lowerLeft: { x: 585, y: 850 },
  lowerRight: { x: 355, y: 850 },
  rightSleeve: { x: 170, y: 408 },
  leftSleeve: { x: 742, y: 408 },
} as const;

type Point = { x: number; y: number };
type LogoSpot = Point & { imageSrc?: string };
export type LogoMarker = {
  placement: string;
  sourceValueIds?: number[];
  spots?: LogoSpot[];
};

export const LOGO_IMAGE_SIZE = 88;

export function logosByPlacement(attachments: ConfiguratorSession["existingLogoAttachments"]) {
  return Object.fromEntries((attachments ?? []).map(({ placementValueId, ...file }) =>
    [placementValueId, file] as const,
  ));
}

export function getLogoMarkerPositions(placement: string, sourceValueIds: number[] = []): Point[] {
  const positions: Point[] = [];
  for (const [key, ids] of Object.entries(CONFIGURATOR_VALUE_IDS.logoPlacement)) {
    if (key === "back" || !ids.some((id) => sourceValueIds.includes(id))) continue;
    positions.push(LOGO_MARKER_POSITIONS[key as Exclude<keyof typeof CONFIGURATOR_VALUE_IDS.logoPlacement, "back">]);
  }
  // La espalda no tiene proyección en la vista frontal.
  if (positions.length || CONFIGURATOR_VALUE_IDS.logoPlacement.back.some(id => sourceValueIds.includes(id))) {
    return positions;
  }

  for (const label of placement.split(",")) {
    const key = label.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
    if (key.includes("espalda")) continue;
    const left = key.includes("izquierd");
    if (!left && !key.includes("derech")) continue;
    if (key.includes("bolsillo") && key.includes("pecho")) {
      positions.push(left ? LOGO_MARKER_POSITIONS.chestPocketLeft : LOGO_MARKER_POSITIONS.chestPocketRight);
    } else if (key.includes("bolsillo") && key.includes("inferior")) {
      positions.push(left ? LOGO_MARKER_POSITIONS.lowerLeft : LOGO_MARKER_POSITIONS.lowerRight);
    } else if (key.includes("pecho")) {
      positions.push(left ? LOGO_MARKER_POSITIONS.chestLeft : LOGO_MARKER_POSITIONS.chestRight);
    } else if (key.includes("manga")) {
      positions.push(left ? LOGO_MARKER_POSITIONS.leftSleeve : LOGO_MARKER_POSITIONS.rightSleeve);
    }
  }
  return positions;
}

// Los adjuntos de Odoo ya pueden incluir el prefijo de la imagen.
// Solo se incorporan datos locales, nunca URLs externas ni marcado en el SVG.
export function logoImageSrc(file: UploadedAttachment) {
  const data = file.dataBase64.replace(/\s/g, "");
  const src = data.startsWith("data:") ? data : `data:${file.mimeType};base64,${data}`;
  return /^data:image\/(?:png|jpeg|webp|gif|svg\+xml);base64,[a-z0-9+/]+={0,2}$/i.test(src)
    ? src : undefined;
}

export function buildLogoMarker(
  options: ReadonlyArray<{ id: number; name: string; sourceValueId?: number | undefined }>,
  attachments: Record<number, UploadedAttachment>,
): LogoMarker {
  const sourceValueIds = options.flatMap(({ sourceValueId }) =>
    sourceValueId === undefined ? [] : [sourceValueId],
  );
  // El adjunto pertenece al valor de esta plantilla. El ID de origen indica la posición.
  const spots = options.flatMap(({ id, name, sourceValueId }) => {
    const file = attachments[id];
    const imageSrc = file && logoImageSrc(file);
    const positions = getLogoMarkerPositions(name, sourceValueId === undefined ? [] : [sourceValueId]);
    return positions.map((point) => imageSrc ? { ...point, imageSrc } : point);
  });
  return {
    placement: options.map(({ name }) => name).join(", "),
    ...(sourceValueIds.length ? { sourceValueIds } : {}),
    ...(spots.some(spot => "imageSrc" in spot) ? { spots } : {}),
  };
}

export function getLogoSpots(marker: LogoMarker): LogoSpot[] {
  return marker.spots ?? getLogoMarkerPositions(marker.placement, marker.sourceValueIds);
}
