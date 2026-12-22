import type { ConfiguratorSession } from "./schemas/configurator.js";
import { CONFIGURATOR_VALUE_IDS, getTrimSectionKeyBySourceValueId } from "./configurator-id-rules.js";
import type {
  ActiveVisualDefinition,
  VisualActivationCondition,
  VisualPlacement,
  VisualSlot,
} from "./schemas/visual-catalog.js";
import {
  getAuthoredStrokeWidths,
  getAuthoredTrimFallbackScale,
  moveAuthoredTrimAboveBase,
  preserveAuthoredTrimFills,
} from "./svg-trim-geometry.js";

export { preserveAuthoredTrimFills } from "./svg-trim-geometry.js";

export type VisualRuntimeTrimSection = {
  valueId: number;
  sourceValueId?: number | undefined;
  colorHex: string;
  /** Metadatos semánticos disponibles en sesiones actuales de configurador. */
  key?: string | undefined;
  label?: string | undefined;
  role?:
    | "backNeck"
    | "upperNeck"
    | "lowerNeck"
    | "chestPocket"
    | "lowerPockets"
    | "auxiliaryPocket"
    | "none"
    | undefined;
};

export type MaterializedVisualDefinition = {
  definitionId: string;
  slot: VisualSlot;
  svgDataUri: string;
  replacesBaseSilhouette: boolean;
  placement: VisualPlacement;
};

export type VisualDefinitionRenderInput = Pick<ActiveVisualDefinition,
  "displayName" | "slot" | "runtimeSvg" | "activationConditions" | "selectedElementIds" | "elementPaints"
> & {
  binding: Pick<ActiveVisualDefinition["binding"], "valueId" | "sourceValueId"> & { valueName?: string | undefined };
};

const DEFAULT_VISUAL_PLACEMENT: VisualPlacement = {
  targetWidth: 1080,
  targetHeight: 1350,
  x: 0,
  y: 0,
  scaleX: 1,
  scaleY: 1,
  rotation: 0,
};


function replacesBaseSilhouette(definition: Pick<VisualDefinitionRenderInput, "slot" | "runtimeSvg">) {
  // El reemplazo solo es válido para cuello y debe venir de una decisión
  // explícita guardada en el SVG. Los modelos históricos con el marcador
  // antiguo se mantienen; los SVG ambiguos sin marcador pasan a overlay.
  if (definition.slot !== "neck") {
    return false;
  }

  return (
    /<svg\b[^>]*\bdata-vc-render-mode=(?:"replace-base"|'replace-base')/i.test(
      definition.runtimeSvg,
    ) || definition.runtimeSvg.includes("data-vc-replaces-base-silhouette")
  );
}

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();
}

function isSlotSupportedByManifest(slot: VisualSlot, manifestKey: string) {
  const normalizedManifest = normalize(manifestKey);

  if (slot === "boot") {
    return (
      normalizedManifest.includes("pantalon") ||
      normalizedManifest.includes("uniforme")
    );
  }

  return (
    normalizedManifest.includes("blusa") ||
    normalizedManifest.includes("uniforme")
  );
}

function getSelectedSourceValueIds(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
  attributeId: number,
) {
  const selectedIds = new Set(selectedValueIds[String(attributeId)] ?? []);
  const attribute = session.attributes.find(
    (candidate) => candidate.id === attributeId,
  );

  if (!attribute) {
    return new Set<number>();
  }

  const usesLivePtavIds = attribute.values.some((value) => selectedIds.has(value.id));
  return new Set(
    attribute.values
      .filter(
        (value) =>
          selectedIds.has(value.id) ||
          (!usesLivePtavIds &&
          (value.sourceValueId !== undefined &&
            selectedIds.has(value.sourceValueId))),
      )
      .map((value) => value.sourceValueId ?? value.id),
  );
}

function areActivationConditionsSelected(
  conditions: VisualActivationCondition[],
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
) {
  const alternativesByAttribute = new Map<number, Set<number>>();

  for (const condition of conditions) {
    const alternatives =
      alternativesByAttribute.get(condition.attributeId) ?? new Set<number>();
    condition.sourceValueIds.forEach((sourceValueId) =>
      alternatives.add(sourceValueId),
    );
    alternativesByAttribute.set(condition.attributeId, alternatives);
  }

  return Array.from(alternativesByAttribute.entries()).every(
    ([attributeId, alternatives]) => {
    const selectedSourceIds = getSelectedSourceValueIds(
      session,
      selectedValueIds,
      attributeId,
    );

    return Array.from(alternatives).some((sourceValueId) =>
      selectedSourceIds.has(sourceValueId),
    );
    },
  );
}

export function matchesVisualSelection(
  definition: Pick<ActiveVisualDefinition, "binding" | "activationConditions">,
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
) {
  const selectedIds =
    selectedValueIds[String(definition.binding.attributeId)] ?? [];

  // PTAV IDs can be reused for a different option in another database.
  // An explicit source binding must win over a coincidentally equal PTAV.
  const matchesBinding = definition.binding.sourceValueId === undefined
    ? selectedIds.includes(definition.binding.valueId)
    : getSelectedSourceValueIds(session, selectedValueIds, definition.binding.attributeId)
        .has(definition.binding.sourceValueId);
  return matchesBinding &&
    areActivationConditionsSelected(definition.activationConditions, session, selectedValueIds);
}

function normalizeNonGenderConditions(definition: ActiveVisualDefinition) {
  return JSON.stringify(
    definition.activationConditions
      .filter((condition) => normalize(condition.attributeName) !== "genero")
      .map((condition) => ({
        attributeId: condition.attributeId,
        sourceValueIds: [...condition.sourceValueIds].sort(
          (left, right) => left - right,
        ),
      }))
      .sort(
        (left, right) =>
          left.attributeId - right.attributeId ||
          JSON.stringify(left.sourceValueIds).localeCompare(
            JSON.stringify(right.sourceValueIds),
          ),
      ),
  );
}

function getGenderScopedTargetKey(definition: ActiveVisualDefinition) {
  const sourceValueId =
    definition.binding.sourceValueId ?? definition.binding.valueId;

  // Esta clave se calcula después de filtrar por la plantilla activa. Incluir
  // de nuevo todo el alcance de plantillas deja convivir una versión amplia y
  // otra más específica que ambas aplican a la prenda actual; el resultado es
  // que el Lab pinta el componente dos veces. La plantilla seleccionada ya
  // forma parte del filtro anterior, así que aquí importa la identidad visual
  // (slot, atributo, valor y condiciones no relacionadas con género).
  // La capa no forma parte de la identidad: la estructura histórica y el
  // componente actualizado del mismo bolsillo son revisiones alternativas.
  return [
    definition.slot,
    definition.binding.attributeId,
    sourceValueId,
    normalizeNonGenderConditions(definition),
  ].join("|");
}

function getGenderMatchPriority(
  definition: ActiveVisualDefinition,
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
) {
  const genderConditions = definition.activationConditions.filter(
    (condition) => normalize(condition.attributeName) === "genero",
  );

  // Las versiones históricas no tenían género. Siguen siendo un respaldo para
  // la silueta que no posee una versión propia, pero no pueden reemplazar una
  // definición que sí fue publicada expresamente para el género elegido.
  if (genderConditions.length === 0) {
    return 1;
  }

  const selectedGenderSourceIds = new Set<number>();
  for (const condition of genderConditions) {
    getSelectedSourceValueIds(
      session,
      selectedValueIds,
      condition.attributeId,
    ).forEach((sourceValueId) => selectedGenderSourceIds.add(sourceValueId));
  }
  const configuredGenderSourceIds = new Set(
    genderConditions.flatMap((condition) => condition.sourceValueIds),
  );

  // Una sola alternativa es el alcance explícito creado automáticamente por
  // el editor (Hombre o Mujer). Las reglas antiguas que mezclan ambos géneros
  // son compatibles, pero menos específicas que esa versión explícita.
  return configuredGenderSourceIds.size === 1 &&
    Array.from(configuredGenderSourceIds).some((sourceValueId) =>
      selectedGenderSourceIds.has(sourceValueId),
    )
    ? 2
    : 0;
}

function isNewerDefinition(
  candidate: ActiveVisualDefinition,
  current: ActiveVisualDefinition,
) {
  return (
    candidate.version > current.version ||
    (candidate.version === current.version &&
      candidate.id.localeCompare(current.id) > 0)
  );
}

function replaceTrimColorTokens(
  runtimeSvg: string,
  trimSections: VisualRuntimeTrimSection[],
  preserveUnselectedTrimStrokes = false,
  preserveAuthoredTrimWidth = false,
) {
  return runtimeSvg
    .replace(
      /(fill|stroke):(__VC_TRIM_(?:FILL|STROKE)_(\d+)__)(!important)?;?/g,
      (
        _declaration,
        property: string,
        _token: string,
        sourceValueId: string,
        important: string | undefined,
      ) => {
        const color = getTrimColor(
          trimSections,
          Number(sourceValueId),
        );

        if (color) {
          // Los vectores históricos de cuello y bolsillo de blusa llegan a
          // esta rama después de convertir un fill imposible en stroke. Con
          // blanco, el grosor de contorno heredado (3px) deja que se vea el
          // color de la prenda a través del vivo. Reforzamos únicamente ese
          // trazo blanco; los vivos rellenos siguen usando su fill original.
          if (property === "stroke" && !preserveAuthoredTrimWidth && isNearWhiteColor(color)) {
            return `${property}:${color}${important ?? ""};stroke-width:${LINEAR_TRIM_MAIN_WIDTH}px!important;stroke-linecap:round!important;stroke-linejoin:round!important;`;
          }
          return `${property}:${color}${important ?? ""};`;
        }

        if (
          preserveUnselectedTrimStrokes &&
          _token.includes("__VC_TRIM_STROKE_")
        ) {
          return `${property}:#111827${important ?? ""};`;
        }

        // Una linea sin color conserva el trazo original porque ese mismo
        // vector puede dibujar el bolsillo. Un relleno sin color debe ocultarse:
        // conservarlo reactivaria fondos blancos del SVG sobre la prenda.
        return property === "fill"
          ? `fill:none${important ?? ""};`
          : "";
      },
    )
    .replace(
      /__VC_TRIM_FILL_(\d+)__/g,
      (_token, sourceValueId: string) =>
        getTrimColor(trimSections, Number(sourceValueId)) ??
        "none",
    )
    .replace(
      /__VC_TRIM_STROKE_(\d+)__/g,
      (_token, sourceValueId: string) =>
        getTrimColor(trimSections, Number(sourceValueId)) ??
        (preserveUnselectedTrimStrokes ? "#111827" : "none"),
    );
}

function normalizeImpossibleLinePaints(runtimeSvg: string) {
  return runtimeSvg.replace(/<line\b[^>]*>/g, (lineMarkup) =>
    lineMarkup.replace(
      /fill:(__VC_(?:BASE_COLOR|TRIM_FILL_\d+)__)(!important)?;?/g,
      (_declaration, token: string, important: string | undefined) => {
        // Un <line> no admite relleno. Cuando el editor lo marcó por error
        // como trim_fill, al convertirlo a trazo también debe cambiar de
        // semántica: así entra por la ruta de vivo lineal (incluido el
        // contraste de blanco) y no queda como un blanco semitransparente.
        const strokeToken = token.replace("__VC_TRIM_FILL_", "__VC_TRIM_STROKE_");
        return `stroke:${strokeToken}${important ?? ""};`;
      },
    ),
  );
}

export function usesModernTrimFillSemantics(runtimeSvg: string) {
  // Los SVG creados antes de la corrección de rellenos no tienen ninguna de
  // estas marcas. Aplicarles la normalización moderna transforma áreas que
  // antes eran rellenos en contornos y altera modelos ya aprobados.
  //
  // `data-vc-render-mode` identifica el formato actual completo y la marca
  // `data-vc-safe-trim-fill` cubre los SVG de transición que ya separaban
  // subpaths cerrados, aunque aún no serializaban el modo de composición.
  return (
    /\bdata-vc-runtime-format=(?:"2"|'2')/i.test(runtimeSvg) ||
    /\bdata-vc-render-mode=(?:"[^"']*"|'[^"']*')/i.test(runtimeSvg) ||
    /\bdata-vc-safe-trim-fill=(?:"true"|'true')/i.test(runtimeSvg)
  );
}

function normalizeUnfilledTrimAreas(runtimeSvg: string) {
  const unfilledClasses = new Set<string>();

  // Solo se analiza CSS dentro de <style>: metadata de Illustrator/Corel puede
  // contener decenas de miles de caracteres y no representa estilos SVG.
  for (const styleMatch of runtimeSvg.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    const styleText = styleMatch[1] ?? "";
    for (const rule of styleText.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
      const selectors = rule[1] ?? "";
      const declarations = rule[2] ?? "";
      if (!/\bfill\s*:\s*none\b/i.test(declarations)) continue;
      for (const className of selectors.matchAll(/\.([\w-]+)/g)) {
        if (className[1]) unfilledClasses.add(className[1]);
      }
    }
  }

  return runtimeSvg.replace(
    /<(path|rect|circle|ellipse|polyline|polygon)\b[^>]*>/gi,
    (markup) => {
      const trimFill = markup.match(
        /fill:(__VC_TRIM_FILL_\d+__)(!important)?;?/,
      );
      // El editor separa las áreas cerradas de un path compuesto y las marca
      // como seguras. Esas áreas sí representan relleno aunque el CSS de
      // Corel use `fill:none` como estilo base para el path original.
      if (
        !trimFill ||
        /\bdata-vc-safe-trim-fill=(?:"true"|'true')/i.test(markup)
      ) {
        return markup;
      }

      const classMatch = markup.match(
        /\bclass=(?:"([^"]*)"|'([^']*)')/i,
      );
      const classNames = (classMatch?.[1] ?? classMatch?.[2] ?? "")
        .split(/\s+/)
        .filter(Boolean);
      const isUnfilled =
        /\bfill=(?:"none"|'none')/i.test(markup) ||
        /(?:^|[;\s])fill\s*:\s*none(?:!important)?\s*;/i.test(markup) ||
        classNames.some((className) => unfilledClasses.has(className));

      const pathData = markup.match(/\bd=(?:"([^"]*)"|'([^']*)')/i);
      const subpathStarts = (pathData?.[1] ?? pathData?.[2] ?? "").match(/[Mm]/g)
        ?.length ?? 0;
      const subpathClosures = (pathData?.[1] ?? pathData?.[2] ?? "").match(/[Zz]/g)
        ?.length ?? 0;
      // Un path abierto no es un área de vivo: SVG lo cierra de forma
      // implícita al rellenarlo, que es lo que generaba bloques rectangulares
      // en los cuellos masculinos creados desde el editor.
      const isOpenPathWithTrimFill =
        markup.startsWith("<path") &&
        subpathStarts > 0 &&
        subpathStarts !== subpathClosures;

      return isUnfilled || isOpenPathWithTrimFill
        ? markup.replace(
            trimFill[0],
            // El token original describe cómo se guardó el elemento, no cómo
            // debe dibujarse. Un área abierta o fill:none es un vivo lineal;
            // conservar TRIM_FILL la sacaba de addLinearTrimTexture y el
            // blanco se mezclaba visualmente con el color de la prenda.
            `stroke:${(trimFill[1] ?? "").replace("__VC_TRIM_FILL_", "__VC_TRIM_STROKE_")}${trimFill[2] ?? ""};`,
          )
        : markup;
    },
  );
}

function applyBaseColorToUnselectedSafeTrimFills(
  runtimeSvg: string,
  baseColorHex: string,
  trimSections: VisualRuntimeTrimSection[],
) {
  return runtimeSvg.replace(
    /<(path|rect|circle|ellipse|polyline|polygon)\b[^>]*>/gi,
    (markup) => {
      // Solo las áreas cerradas que el editor separó son seguras para recibir
      // color base. Así un cuello dinámico sin vivo se integra a la prenda sin
      // reactivar fondos o contornos exportados como fill:none por Corel.
      if (!/\bdata-vc-safe-trim-fill=(?:"true"|'true')/i.test(markup)) {
        return markup;
      }

      // Si la sección no tiene color de vivo, sustituimos el token por el
      // color base; si sí lo tiene, dejamos el token para que se resuelva al
      // color seleccionado en el paso normal de materialización.
      return markup.replace(
        /fill:(__VC_TRIM_FILL_(\d+)__)(!important)?;?/g,
        (
          declaration,
          _token: string,
          sourceValueId: string,
          important: string | undefined,
        ) =>
          getTrimColor(
            trimSections,
            Number(sourceValueId),
          )
            ? declaration
            : `fill:${baseColorHex}${important ?? ""};`,
      );
    },
  );
}

export function isThinVisualPolygonPoints(rawPoints: string | undefined) {
  if (!rawPoints) {
    return false;
  }

  const coordinates = rawPoints.match(
    /[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi,
  );

  if (!coordinates || coordinates.length < 6 || coordinates.length % 2 !== 0) {
    return false;
  }

  const points = Array.from({ length: coordinates.length / 2 }, (_, index) => ({
    x: Number(coordinates[index * 2]),
    y: Number(coordinates[index * 2 + 1]),
  }));

  if (points.some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))) {
    return false;
  }

  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  const boundingArea =
    (Math.max(...xs) - Math.min(...xs)) *
    (Math.max(...ys) - Math.min(...ys));

  if (boundingArea <= 0) {
    return false;
  }

  const polygonArea = Math.abs(
    points.reduce((area, point, index) => {
      const nextPoint = points[(index + 1) % points.length] ?? point;
      return area + point.x * nextPoint.y - nextPoint.x * point.y;
    }, 0) / 2,
  );

  // Corel y otros editores convierten con frecuencia una linea gruesa en un
  // poligono largo y angosto. En esos casos el color visible pertenece al
  // relleno de la figura, aunque funcionalmente el usuario lo configure como
  // "Vivo, linea".
  return polygonArea / boundingArea <= 0.2;
}

function normalizeThinPolygonVisualStrokes(runtimeSvg: string) {
  return runtimeSvg.replace(/<polygon\b[^>]*>/g, (polygonMarkup) => {
    const persistedLinearFill = polygonMarkup.match(
      /fill:(__VC_TRIM_STROKE_\d+__)(!important)?;?/,
    );

    if (persistedLinearFill) {
      const token = persistedLinearFill[1] ?? "";
      const important = persistedLinearFill[2] ?? "";
      const withDarkEdgeToken = polygonMarkup.includes(`stroke:${token}`)
        ? polygonMarkup
        : polygonMarkup.replace(
            persistedLinearFill[0],
            `fill:${token}${important};stroke:${token}${important};`,
          );

      return withDarkEdgeToken.includes("data-vc-linear-trim-polygon")
        ? withDarkEdgeToken
        : withDarkEdgeToken.replace(
            /<polygon\b/i,
            '<polygon data-vc-linear-trim-polygon="true"',
          );
    }

    const points = polygonMarkup.match(/\bpoints=(?:"([^"]*)"|'([^']*)')/i);

    if (!isThinVisualPolygonPoints(points?.[1] ?? points?.[2])) {
      return polygonMarkup;
    }

    const normalizedMarkup = polygonMarkup.replace(
      /stroke:(__VC_TRIM_STROKE_\d+__)(!important)?;?/g,
      (_declaration, token: string, important: string | undefined) =>
        `fill:${token}${important ?? ""};stroke:${token}${important ?? ""};`,
    );

    return normalizedMarkup.replace(
      /<polygon\b/i,
      '<polygon data-vc-linear-trim-polygon="true"',
    );
  });
}

function normalizeNeckVectorStrokeWidths(runtimeSvg: string, preserveAuthoredTrimWidth: boolean) {
  // Un cuello del Editor ya identifica explícitamente sus líneas con los
  // token `outline` o un vivo marcado explícitamente. Solo esas líneas
  // semánticas pueden reforzarse: un
  // selector global por etiqueta SVG también engrosaría cierres, franjas,
  // botones y la silueta completa de la prenda.
  return runtimeSvg.replace(
    /<(path|rect|circle|ellipse|line|polyline|polygon|use)\b[^>]*(?:__VC_OUTLINE_COLOR__|__VC_TRIM_(?:FILL|STROKE)_\d+__)[^>]*>/gi,
    (elementMarkup) => {
      if (preserveAuthoredTrimWidth && /__VC_TRIM_(?:FILL|STROKE)_\d+__/.test(elementMarkup)) {
        return elementMarkup;
      }
      const strokeStyle =
        "stroke-width:3px!important;vector-effect:non-scaling-stroke;stroke-linecap:round;stroke-linejoin:round;";
      const styleMatch = elementMarkup.match(/\bstyle=("([^"]*)"|'([^']*)')/i);

      if (styleMatch) {
        const styleValue = styleMatch[2] ?? styleMatch[3] ?? "";
        const quote = styleMatch[1]?.startsWith("'") ? "'" : '"';
        return elementMarkup.replace(
          styleMatch[0],
          `style=${quote}${styleValue}${strokeStyle}${quote}`,
        );
      }

      return elementMarkup.replace(/\s*\/>$|>$/, (ending: string) =>
        ending === "/>"
          ? ` style="${strokeStyle}"/>`
          : ` style="${strokeStyle}">`,
      );
    },
  );
}

const LINEAR_TRIM_MAIN_WIDTH = 10;
const NEAR_WHITE_LINEAR_TRIM_OUTLINE_COLOR = "#1f2937";
const NEAR_WHITE_LINEAR_TRIM_OUTLINE_WIDTH = LINEAR_TRIM_MAIN_WIDTH + 4;

function isNearWhiteColor(colorHex: string) {
  const compact = colorHex.trim().replace("#", "");
  const hex =
    compact.length === 3
      ? compact
          .split("")
          .map((channel) => `${channel}${channel}`)
          .join("")
      : compact;

  if (!/^[0-9a-f]{6}$/i.test(hex)) {
    return false;
  }

  const red = Number.parseInt(hex.slice(0, 2), 16);
  const green = Number.parseInt(hex.slice(2, 4), 16);
  const blue = Number.parseInt(hex.slice(4, 6), 16);
  return red >= 240 && green >= 240 && blue >= 240;
}

function appendInlineSvgStyle(markup: string, declarations: string) {
  const styleAttribute = /\sstyle=("([^"]*)"|'([^']*)')/i;

  if (styleAttribute.test(markup)) {
    return markup.replace(
      styleAttribute,
      (_attribute, _quotedStyle: string, doubleStyle: string, singleStyle: string) => {
        const currentStyle = doubleStyle ?? singleStyle ?? "";
        const separator =
          currentStyle.length === 0 || currentStyle.endsWith(";") ? "" : ";";
        return ` style="${currentStyle}${separator}${declarations}"`;
      },
    );
  }

  return markup.replace(/\s*\/>$/, ` style="${declarations}" />`);
}

function hideUnselectedDividedNeckBorders(
  runtimeSvg: string,
  trimSections: VisualRuntimeTrimSection[],
) {
  return runtimeSvg.replace(
    /<(?:path|line|polyline|polygon|rect|circle|ellipse)\b[^>]*\b(?:fill|stroke)\s*:\s*__VC_TRIM_(?:FILL|STROKE)_(\d+)__[^>]*>/gi,
    (markup, sourceValueId: string) => {
      const id = Number(sourceValueId);
      const key = getTrimSectionKeyBySourceValueId(id);
      // Los bordes divididos son piezas opcionales sobre el contorno del cuello.
      // El relleno negro de Corel y el trazo de respaldo deben quedar ocultos.
      return (key === "cuello borde dividido inferior" || key === "cuello borde dividido superior") &&
        !getTrimColor(trimSections, id)
        ? appendInlineSvgStyle(markup, "display:none!important;")
        : markup;
    },
  );
}

function replaceLinearTrimStrokeToken(markup: string, stroke: string) {
  return markup.replace(
    /stroke:__VC_TRIM_STROKE_\d+__(?:!important)?;?/g,
    `stroke:${stroke}!important;`,
  );
}

function addLinearTrimTexture(
  runtimeSvg: string,
  trimSections: VisualRuntimeTrimSection[],
  preserveAuthoredTrimWidth: boolean,
) {
  // Un SVG puede serializar sus geometrías como `<path />` o como
  // `<path></path>`. El editor conserva ambos formatos según el archivo de
  // origen. Limitar esta regla a etiquetas autocerradas hacía que un vivo
  // lineal blanco perdiera su arista de contraste al volver a abrirlo.
  const geometryElement =
    /<(path|line|polyline|polygon|rect|circle|ellipse)\b[^>]*stroke:__VC_TRIM_STROKE_(\d+)__[^>]*?(?:\/>|>[\s\S]*?<\/\1\s*>)/gi;
  const authoredWidths = preserveAuthoredTrimWidth ? getAuthoredStrokeWidths(runtimeSvg) : undefined;
  const fallbackScale = preserveAuthoredTrimWidth ? getAuthoredTrimFallbackScale(runtimeSvg) : 1;

  return runtimeSvg.replace(
    geometryElement,
    (markup, _tagName: string, sourceValueId: string, offset: number) => {
      if (markup.includes('data-vc-linear-trim-polygon="true"')) {
        return markup;
      }

      const trimColor = getTrimColor(
        trimSections,
        Number(sourceValueId),
      );
      if (!trimColor) {
        return markup;
      }
      const visibility = markup.match(
        /display:(__VC_VISIBILITY_\d+__)(!important)?;?/,
      );
      const visibilityStyle = visibility
        ? ` style="display:${visibility[1]}${visibility[2] ?? ""};"`
        : "";
      const cleanMarkup = visibility ? markup.replace(visibility[0], "") : markup;
      const commonStyle = preserveAuthoredTrimWidth
        ? "fill:none!important;"
        : "fill:none!important;vector-effect:non-scaling-stroke;stroke-linecap:round!important;stroke-linejoin:round!important;";
      const authoredWidth = authoredWidths?.get(offset);
      const fallbackWidth = LINEAR_TRIM_MAIN_WIDTH / fallbackScale;
      const mainWidth = authoredWidth ? "" : `stroke-width:${fallbackWidth}px!important;`;
      const authoredLength = authoredWidth?.match(/^([+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(px|mm|cm|in|pt|pc|em|ex|%)?$/i);
      const contrastWidth = authoredLength
        ? `${Number(authoredLength[1]) * (NEAR_WHITE_LINEAR_TRIM_OUTLINE_WIDTH / LINEAR_TRIM_MAIN_WIDTH)}${authoredLength[2] ?? "px"}`
        : authoredWidth ? undefined : `${NEAR_WHITE_LINEAR_TRIM_OUTLINE_WIDTH / fallbackScale}px`;
      const main = appendInlineSvgStyle(
        replaceLinearTrimStrokeToken(cleanMarkup, trimColor),
        commonStyle + mainWidth,
      );
      // El blanco sí se conserva como blanco, pero necesita una arista oscura
      // para no desaparecer sobre una silueta clara. Esta capa solo existe en
      // vivos lineales: nunca se aplica a vivos rellenos.
      const outline = contrastWidth && isNearWhiteColor(trimColor)
        ? appendInlineSvgStyle(
            replaceLinearTrimStrokeToken(
              cleanMarkup,
              NEAR_WHITE_LINEAR_TRIM_OUTLINE_COLOR,
            ),
            `${commonStyle}stroke-width:${contrastWidth}!important;`,
          )
        : "";
      return `<g data-vc-linear-trim-texture="cord"${visibilityStyle}>${outline}${main}</g>`;
    },
  );
}

// Envuelve en un <g> con outline oscuro los elementos que ya tienen un trazo
// near-white resuelto. Opera después de replaceTrimColorTokens para cubrir los
// vivos históricos (cuello, bolsillos de blusa) que no pasan por
// addLinearTrimTexture y quedarían invisibles sobre siluetas claras.

// La puntada blanca pertenecía a la textura eliminada; se retira el helper
// para que el runtime conserve únicamente el vivo poligonal sólido aprobado.
function addLinearTrimPolygonTexture(
  runtimeSvg: string,
  trimSections: VisualRuntimeTrimSection[],
) {
  // Igual que con los trazos, los polígonos angostos pueden llegar con cierre
  // explícito. Deben conservar el contorno cuando el vivo seleccionado es
  // blanco, pero los vivos rellenos no entran por esta ruta.
  const texturedPolygon =
    /<polygon\b[^>]*data-vc-linear-trim-polygon="true"[^>]*fill:__VC_TRIM_STROKE_(\d+)__[^>]*?(?:\/>|>[\s\S]*?<\/polygon\s*>)/gi;
  const texturedSvg = runtimeSvg.replace(
    texturedPolygon,
    (markup, sourceValueId: string) => {
      const trimColor = getTrimColor(
        trimSections,
        Number(sourceValueId),
      );
      if (!trimColor) {
        return markup;
      }
      const visibility = markup.match(
        /display:(__VC_VISIBILITY_\d+__)(!important)?;?/,
      );
      const visibilityStyle = visibility
        ? ` style="display:${visibility[1]}${visibility[2] ?? ""};"`
        : "";
      const cleanMarkup = visibility ? markup.replace(visibility[0], "") : markup;
      const main = appendInlineSvgStyle(
        replaceLinearTrimStrokeToken(
          cleanMarkup.replace(
            /fill:__VC_TRIM_STROKE_\d+__(?:!important)?;?/g,
            `fill:${trimColor}!important;`,
          ),
          trimColor,
        ),
        "vector-effect:non-scaling-stroke;stroke-width:7px!important;stroke-linejoin:round!important;",
      );
      const outline = isNearWhiteColor(trimColor)
        ? appendInlineSvgStyle(
            replaceLinearTrimStrokeToken(
              cleanMarkup.replace(
                /fill:__VC_TRIM_STROKE_\d+__(?:!important)?;?/g,
                "fill:none!important;",
              ),
              NEAR_WHITE_LINEAR_TRIM_OUTLINE_COLOR,
            ),
            "fill:none!important;vector-effect:non-scaling-stroke;stroke-width:11px!important;stroke-linejoin:round!important;",
          )
        : "";
      return `<g data-vc-linear-trim-texture="woven"${visibilityStyle}>${outline}${main}</g>`;
    },
  );
  return texturedSvg;
}

// Estos tres modelos de blusa se renderizan como siluetas completas desde el
// catálogo. Sus polígonos históricos de manga lineal quedaron trazados hacia
// el interior del puño. El renderer de la app conoce el borde real de cada
// manga y los vuelve a dibujar allí; por eso ocultamos únicamente las tres
// capas duplicadas del SVG dinámico antes de materializarlo.
function suppressMisalignedFemaleSleeveLinearTrims(
  definition: Pick<VisualDefinitionRenderInput, "slot" | "displayName">,
  runtimeSvg: string,
) {
  if (definition.slot !== "neck") {
    return runtimeSvg;
  }

  const displayName = normalize(definition.displayName);
  const isAffectedNeck =
    displayName.includes("cuello v") ||
    displayName.includes("mariposa cruzado") ||
    displayName.includes("el hato");

  if (!isAffectedNeck) {
    return runtimeSvg;
  }

  return runtimeSvg.replace(
    /<(path|line|polyline|polygon|rect|circle|ellipse)\b[^>]*__VC_TRIM_(?:STROKE|FILL)_(?:1972|1973|1974)__[^>]*>/gi,
    (markup) => appendInlineSvgStyle(markup, "display:none!important;"),
  );
}

function getTrimColor(
  trimSections: VisualRuntimeTrimSection[],
  sourceValueId: number,
) {
  // A token identifies one selected section, never a whole color family.
  // Transactional PTAV IDs can collide numerically with other sections' PAV
  // IDs, so use valueId only when the source identity is unavailable.
  return trimSections.find(
    (section) => (section.sourceValueId ?? section.valueId) === sourceValueId,
  )?.colorHex;
}

export function getSelectedVisualDefinitions(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
  manifestKey: string,
) {
  const applicableDefinitions = session.visualDefinitions ?? [];

  // Una serie representa la historia de un mismo componente. Una release puede
  // conservar varias revisiones aprobadas de la misma serie y, tras editar una
  // referencia de Odoo, esas revisiones pueden dejar de tener la misma clave de
  // activación. No deben dibujarse juntas: dentro de una misma serie,
  // solo la revisión más reciente puede llegar al renderer.
  const newestDefinitionBySeriesLayer = new Map<
    string,
    ActiveVisualDefinition
  >();
  for (const definition of applicableDefinitions) {
    const key = definition.seriesId;
    const current = newestDefinitionBySeriesLayer.get(key);
    if (!current || isNewerDefinition(definition, current)) {
      newestDefinitionBySeriesLayer.set(key, definition);
    }
  }

  // Resolve revision identity before activation. Otherwise changing the Odoo
  // binding in v2 lets v1 reappear whenever its former binding is selected.
  const newestSeriesDefinitions = applicableDefinitions.filter((definition) => {
    const key = definition.seriesId;
    return newestDefinitionBySeriesLayer.get(key)?.id === definition.id &&
      definition.binding.productTemplateIds.includes(session.productTemplateId) &&
      isSlotSupportedByManifest(definition.slot, manifestKey) &&
      matchesVisualSelection(definition, session, selectedValueIds);
  });

  // Una release puede guardar revisiones históricas del mismo cuello o
  // bolsillo: algunas sin género y otras con alcances de plantilla distintos.
  // A esta altura ya solo quedan definiciones que aplican a la prenda y la
  // selección actual. Por eso, para una misma identidad visual, conserva solo
  // la revisión más nueva sin depender de cómo se haya expresado el género.
  const newestDefinitionByTarget = new Map<string, ActiveVisualDefinition>();
  for (const definition of newestSeriesDefinitions) {
    const isVersionedVisualSlot =
      definition.slot === "neck" || definition.slot === "lower_pocket";
    if (!isVersionedVisualSlot) {
      continue;
    }

    const key = getGenderScopedTargetKey(definition);
    const current = newestDefinitionByTarget.get(key);
    const candidatePriority = getGenderMatchPriority(
      definition,
      session,
      selectedValueIds,
    );
    const currentPriority = current
      ? getGenderMatchPriority(current, session, selectedValueIds)
      : -1;
    if (
      !current ||
      candidatePriority > currentPriority ||
      (candidatePriority === currentPriority &&
        isNewerDefinition(definition, current))
    ) {
      newestDefinitionByTarget.set(key, definition);
    }
  }

  const definitions = newestSeriesDefinitions.filter((definition) => {
    const isVersionedVisualSlot =
      definition.slot === "neck" || definition.slot === "lower_pocket";
    if (!isVersionedVisualSlot) {
      return true;
    }

    return (
      newestDefinitionByTarget.get(getGenderScopedTargetKey(definition))
        ?.id === definition.id
    );
  });

  return definitions.sort((left, right) => {
    const layerOrder = {
      structure: 0,
      component: 1,
      detail: 2,
      accent: 3,
    } as const;

    return (
      layerOrder[left.layer] - layerOrder[right.layer] ||
      left.displayName.localeCompare(right.displayName, "es") ||
      left.id.localeCompare(right.id)
    );
  });
}

export function getVisualElementVisibilityToken(index: number) {
  return `__VC_VISIBILITY_${index}__`;
}

export function materializeVisualDefinitionSvg(
  definition: VisualDefinitionRenderInput,
  baseColorHex: string,
  trimSections: VisualRuntimeTrimSection[],
  context?: {
    session: ConfiguratorSession;
    selectedValueIds: Record<string, number[]>;
  },
) {
  const preserveAuthoredTrimWidth = definition.slot === "neck" &&
    (definition.binding.sourceValueId ?? definition.binding.valueId) === CONFIGURATOR_VALUE_IDS.vDividedNeck &&
    definition.activationConditions.some((condition) =>
      normalize(condition.attributeName) === "genero" &&
      (condition.sourceValueIds.some((id) => CONFIGURATOR_VALUE_IDS.woman.some((womanId) => womanId === id)) ||
        condition.valueNames.some((name) => normalize(name) === "mujer")),
    );
  const usesModernTrimFills = usesModernTrimFillSemantics(
    definition.runtimeSvg,
  );
  let runtimeSvg = normalizeImpossibleLinePaints(definition.runtimeSvg);
  if (preserveAuthoredTrimWidth) {
    runtimeSvg = hideUnselectedDividedNeckBorders(runtimeSvg, trimSections);
    runtimeSvg = preserveAuthoredTrimFills(runtimeSvg, (sourceValueId) =>
      Boolean(getTrimColor(trimSections, sourceValueId)),
    );
    runtimeSvg = moveAuthoredTrimAboveBase(runtimeSvg, (sourceValueId) =>
      getTrimSectionKeyBySourceValueId(sourceValueId) === "cogotera" &&
      Boolean(getTrimColor(trimSections, sourceValueId)),
    );
  }

  // El blanco literal de los bolsillos históricos es el fondo de la tela.
  // Resolverlo antes de los tokens conserva los vivos blancos seleccionados.
  if (definition.slot === "lower_pocket") {
    // En RECTANGULAR los vivos bajos son independientes del contorno.
    // Quitar solo el color deja visible el trazo heredado del SVG original.
    if (normalize(definition.displayName) === "rectangular" ||
        normalize(definition.binding.valueName ?? "") === "rectangular") {
      runtimeSvg = runtimeSvg.replace(
        /<(?:path|line|polyline|polygon|rect)\b[^>]*\b(?:fill|stroke)\s*(?::\s*|=\s*["'])__VC_TRIM_(?:FILL|STROKE)_(638|2130)__[^>]*>/gi,
        (markup, id: string) => getTrimColor(trimSections, Number(id))
          ? markup
          : appendInlineSvgStyle(markup, "display:none!important;"),
      );
    }
    runtimeSvg = runtimeSvg
      .replace(/(\bfill\s*:\s*)(?:#ffffff|#fff|white)(?=\s*[;!}])/gi, `$1${baseColorHex}`)
      .replace(/(\bfill\s*=\s*["'])(?:#ffffff|#fff|white)(["'])/gi, `$1${baseColorHex}$2`);
  }

  if (usesModernTrimFills) {
    runtimeSvg = normalizeUnfilledTrimAreas(runtimeSvg);
  }
  if (preserveAuthoredTrimWidth) {
    // Older editor versions can store a stroke with a fill token so the
    // persisted definition still matches the selected paint mode.
    runtimeSvg = runtimeSvg.replace(/stroke:__VC_TRIM_FILL_(\d+)__/g, "stroke:__VC_TRIM_STROKE_$1__");
  }

  runtimeSvg = normalizeThinPolygonVisualStrokes(runtimeSvg);

  if (definition.slot === "neck") {
    runtimeSvg = normalizeNeckVectorStrokeWidths(runtimeSvg, preserveAuthoredTrimWidth);
    // Esta regla es exclusiva de cuellos dinámicos: los demás componentes
    // pueden tener áreas vacías intencionales y no deben recibir color base.
    if (usesModernTrimFills) {
      runtimeSvg = applyBaseColorToUnselectedSafeTrimFills(
        runtimeSvg,
        baseColorHex,
        trimSections,
      );
    }
  }

  runtimeSvg = suppressMisalignedFemaleSleeveLinearTrims(
    definition,
    runtimeSvg,
  );
  runtimeSvg = addLinearTrimPolygonTexture(
    runtimeSvg,
    trimSections,
  );
  runtimeSvg = addLinearTrimTexture(
    runtimeSvg,
    trimSections,
    preserveAuthoredTrimWidth,
  );

  definition.selectedElementIds.forEach((elementId, index) => {
    const conditions =
      definition.elementPaints[elementId]?.visibilityConditions ?? [];
    const isVisible =
      conditions.length === 0 ||
      (context
        ? areActivationConditionsSelected(
            conditions,
            context.session,
            context.selectedValueIds,
          )
        : true);
    runtimeSvg = runtimeSvg.replaceAll(
      getVisualElementVisibilityToken(index),
      isVisible ? "inline" : "none",
    );
  });

  const svg = replaceTrimColorTokens(
    runtimeSvg
      .replaceAll("__VC_BASE_COLOR__", baseColorHex)
      .replaceAll("__VC_OUTLINE_COLOR__", "#111827"),
    trimSections,
    replacesBaseSilhouette(definition),
    preserveAuthoredTrimWidth,
  );

  const coloredSvg = svg.replace(/<svg\b/i, '<svg data-vc-preserve-white="true"');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(coloredSvg)}`;
}

export function materializeSelectedVisualDefinitions(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
  manifestKey: string,
  baseColorHex: string,
  trimSections: VisualRuntimeTrimSection[],
): MaterializedVisualDefinition[] {
  return getSelectedVisualDefinitions(
    session,
    selectedValueIds,
    manifestKey,
  ).map((definition) => ({
    definitionId: definition.id,
    slot: definition.slot,
    replacesBaseSilhouette: replacesBaseSilhouette(definition),
    placement: definition.placement ?? DEFAULT_VISUAL_PLACEMENT,
    svgDataUri: materializeVisualDefinitionSvg(
      definition,
      baseColorHex,
      trimSections,
      { session, selectedValueIds },
    ),
  }));
}
