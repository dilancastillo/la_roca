import type {
  VisualElementPaint,
  VisualPlacement,
  VisualRenderMode,
} from "@repo/shared/schemas/visual-catalog";
import {
  getVisualElementVisibilityToken,
  isThinVisualPolygonPoints,
  materializeVisualDefinitionSvg,
  preserveAuthoredTrimFills,
  type VisualDefinitionRenderInput,
} from "@repo/shared/visual-catalog-runtime";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const DRAWABLE_SELECTOR =
  "path,rect,circle,ellipse,line,polyline,polygon,use,text";
const BLOCKED_SELECTOR =
  "script,foreignObject,iframe,object,embed,image,audio,video";

export type SelectableSvgElement = {
  id: string;
  label: string;
  tagName: string;
};

export type IndexedVisualSvg = {
  normalizedSvg: string;
  elements: SelectableSvgElement[];
  viewBox: {
    minX: number;
    minY: number;
    width: number;
    height: number;
  };
};

export type TrimFillCompatibility = "legacy" | "modern";

type RuntimeSvgInput = {
  normalizedSvg: string;
  selectedElementIds: string[];
  elementPaints: Record<string, VisualElementPaint>;
  placement: VisualPlacement;
  allowIncompletePaints?: boolean;
  renderMode?: VisualRenderMode;
  trimFillCompatibility?: TrimFillCompatibility;
  useAuthoredTrimGeometry?: boolean;
};

function parseSvg(svgText: string) {
  const document = new DOMParser().parseFromString(svgText, "image/svg+xml");
  const parserError = document.querySelector("parsererror");
  const root = document.documentElement;

  if (
    parserError ||
    root.localName.toLowerCase() !== "svg" ||
    root.namespaceURI !== SVG_NAMESPACE
  ) {
    throw new Error("El archivo no contiene un SVG valido.");
  }

  return document;
}

function sanitizeSvgDocument(document: Document) {
  document.querySelectorAll(BLOCKED_SELECTOR).forEach((element) => {
    element.remove();
  });

  document.querySelectorAll("*").forEach((element) => {
    for (const attribute of Array.from(element.attributes)) {
      const attributeName = attribute.name.toLowerCase();
      const attributeValue = attribute.value.trim();

      if (
        attributeName.startsWith("on") ||
        attributeValue.toLowerCase().includes("javascript:")
      ) {
        element.removeAttribute(attribute.name);
        continue;
      }

      if (
        (attributeName === "href" ||
          attributeName === "xlink:href" ||
          attributeName === "src") &&
        attributeValue.length > 0 &&
        !attributeValue.startsWith("#")
      ) {
        element.removeAttribute(attribute.name);
      }

      if (
        attributeName === "style" &&
        (attributeValue.includes("@import") ||
          /url\s*\(/i.test(attributeValue))
      ) {
        element.removeAttribute(attribute.name);
      }
    }
  });

  document.querySelectorAll("style").forEach((styleElement) => {
    const css = styleElement.textContent ?? "";

    if (css.includes("@import") || /url\s*\(/i.test(css)) {
      styleElement.remove();
    }
  });
}

function readViewBox(root: SVGElement) {
  const rawViewBox = root.getAttribute("viewBox");

  if (rawViewBox) {
    const values = rawViewBox
      .trim()
      .split(/[\s,]+/)
      .map(Number);

    if (
      values.length === 4 &&
      values.every(Number.isFinite) &&
      (values[2] ?? 0) > 0 &&
      (values[3] ?? 0) > 0
    ) {
      return {
        minX: values[0] ?? 0,
        minY: values[1] ?? 0,
        width: values[2] ?? 1080,
        height: values[3] ?? 1350,
      };
    }
  }

  const width = Number.parseFloat(root.getAttribute("width") ?? "");
  const height = Number.parseFloat(root.getAttribute("height") ?? "");

  return {
    minX: 0,
    minY: 0,
    width: Number.isFinite(width) && width > 0 ? width : 1080,
    height: Number.isFinite(height) && height > 0 ? height : 1350,
  };
}

function serialize(document: Document) {
  return new XMLSerializer().serializeToString(document.documentElement);
}

function isInsideDefinition(element: Element) {
  return Boolean(
    element.closest("defs,clipPath,mask,marker,pattern,symbol"),
  );
}

export function indexVisualSvg(svgText: string): IndexedVisualSvg {
  const document = parseSvg(svgText);
  sanitizeSvgDocument(document);
  const root = document.documentElement as unknown as SVGElement;
  const elements = Array.from(
    document.querySelectorAll<SVGElement>(DRAWABLE_SELECTOR),
  ).filter((element) => !isInsideDefinition(element));
  const usedIds = new Set<string>();
  const indexedElements = elements.map((element, index) => {
    const originalId = element.getAttribute("id")?.trim();
    let candidateId =
      originalId && !usedIds.has(originalId)
        ? originalId
        : "";
    let generatedIndex = index + 1;

    while (!candidateId || usedIds.has(candidateId)) {
      candidateId = `vc-element-${generatedIndex}`;
      generatedIndex += 1;
    }

    usedIds.add(candidateId);
    element.setAttribute("data-vc-id", candidateId);

    return {
      id: candidateId,
      tagName: element.localName,
      label: originalId
        ? `${element.localName} #${originalId}`
        : `${element.localName} ${index + 1}`,
    };
  });

  if (indexedElements.length === 0) {
    throw new Error(
      "El SVG no contiene trazos, rectangulos o figuras seleccionables.",
    );
  }

  return {
    normalizedSvg: serialize(document),
    elements: indexedElements,
    viewBox: readViewBox(root),
  };
}

export function buildSelectableSvgMarkup(
  normalizedSvg: string,
  selectedElementIds: string[],
  activeElementId: string | null = null,
) {
  const document = parseSvg(normalizedSvg);
  const selectedIds = new Set(selectedElementIds);

  document.querySelectorAll<SVGElement>("[data-vc-id]").forEach((element) => {
    const elementId = element.dataset.vcId ?? "";
    const isSelected = selectedIds.has(elementId);
    if (isSelected) {
      element.setAttribute("data-vc-selected", "true");
    } else {
      element.removeAttribute("data-vc-selected");
    }
    if (isSelected && elementId === activeElementId) {
      element.setAttribute("data-vc-active", "true");
    } else {
      element.removeAttribute("data-vc-active");
    }
  });

  return serialize(document);
}

function appendImportantStyle(element: Element, declaration: string) {
  const currentStyle = element.getAttribute("style")?.trim() ?? "";
  const separator =
    currentStyle.length > 0 && !currentStyle.endsWith(";") ? ";" : "";
  element.setAttribute(
    "style",
    `${currentStyle}${separator}${declaration}`,
  );
}

const PATH_COMMAND_PARAMETER_COUNTS: Record<string, number> = {
  A: 7,
  C: 6,
  H: 1,
  L: 2,
  M: 2,
  Q: 4,
  S: 4,
  T: 2,
  V: 1,
  Z: 0,
};

/**
 * Corel puede exportar varias piezas cerradas en un único path. Un fill sobre
 * ese path rellena también el espacio entre piezas y termina como una caja.
 */
function splitClosedPathSubpaths(rawPathData: string) {
  const tokens = Array.from(
    rawPathData.matchAll(
      /([AaCcHhLlMmQqSsTtVvZz])|([-+]?(?:(?:\d+\.\d*|\.\d+|\d+)(?:[eE][-+]?\d+)?))/g,
    ),
    (match) => match[1] ?? match[2] ?? "",
  );
  const subpaths: string[] = [];
  let index = 0;
  let command = "";
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let currentSubpath: string[] | null = null;
  let currentSubpathIsClosed = false;
  let hasUnclosedSubpath = false;

  const pushCurrentSubpath = () => {
    if (currentSubpath?.length) {
      if (currentSubpathIsClosed) {
        subpaths.push(currentSubpath.join(" "));
      } else {
        hasUnclosedSubpath = true;
      }
    }
    currentSubpath = null;
    currentSubpathIsClosed = false;
  };

  while (index < tokens.length) {
    if (/^[AaCcHhLlMmQqSsTtVvZz]$/.test(tokens[index] ?? "")) {
      command = tokens[index] ?? "";
      index += 1;
    }
    if (!command) return null;

    const upperCommand = command.toUpperCase();
    const parameterCount = PATH_COMMAND_PARAMETER_COUNTS[upperCommand];
    if (parameterCount === undefined) return null;

    if (upperCommand === "Z") {
      currentSubpath?.push("Z");
      x = startX;
      y = startY;
      currentSubpathIsClosed = true;
      command = "";
      continue;
    }

    let isFirstMove = upperCommand === "M";
    while (
      index < tokens.length &&
      !/^[AaCcHhLlMmQqSsTtVvZz]$/.test(tokens[index] ?? "")
    ) {
      const values: number[] = tokens
        .slice(index, index + parameterCount)
        .map(Number);
      if (values.length !== parameterCount || values.some(Number.isNaN)) {
        return null;
      }
      index += parameterCount;

      const isRelative = command === command.toLowerCase();
      if (upperCommand === "M" && isFirstMove) {
        pushCurrentSubpath();
        x = isRelative ? x + (values[0] ?? 0) : (values[0] ?? 0);
        y = isRelative ? y + (values[1] ?? 0) : (values[1] ?? 0);
        startX = x;
        startY = y;
        currentSubpath = [`M ${x} ${y}`];
        isFirstMove = false;
        continue;
      }

      if (!currentSubpath) return null;
      currentSubpath.push(`${command} ${values.join(" ")}`);
      const lastX = values[values.length - 2] ?? 0;
      const lastY = values[values.length - 1] ?? 0;
      if (upperCommand === "H") {
        x = isRelative ? x + (values[0] ?? 0) : (values[0] ?? 0);
      } else if (upperCommand === "V") {
        y = isRelative ? y + (values[0] ?? 0) : (values[0] ?? 0);
      } else {
        x = isRelative ? x + lastX : lastX;
        y = isRelative ? y + lastY : lastY;
      }
    }
  }

  pushCurrentSubpath();
  // Un vivo relleno solo es seguro cuando *todos* los subtrazados cierran.
  // SVG rellena implícitamente un path abierto uniendo el último punto con el
  // primero; en los cuellos masculinos eso creaba el rectángulo reportado.
  return !hasUnclosedSubpath && subpaths.length > 0 ? subpaths : null;
}

function splitCompoundTrimFillPath(element: SVGElement) {
  if (element.localName !== "path") return [element];

  const subpaths = splitClosedPathSubpaths(element.getAttribute("d") ?? "");
  if (!subpaths) return [element];

  return subpaths.map((pathData, index) => {
    const path =
      index === 0 ? element : (element.cloneNode(true) as SVGElement);
    path.setAttribute("d", pathData);
    path.setAttribute("data-vc-safe-trim-fill", "true");
    return path;
  });
}

function isSafeTrimFillElement(element: Element) {
  if (["rect", "circle", "ellipse", "polygon"].includes(element.localName)) {
    return true;
  }

  return (
    element.localName === "path" &&
    element.getAttribute("data-vc-safe-trim-fill") === "true"
  );
}

function applyElementPaint(
  element: Element,
  paint: VisualElementPaint | undefined,
  visibilityToken: string,
  allowIncompletePaints = false,
) {
  if (paint?.visibilityConditions.length) {
    appendImportantStyle(
      element,
      `display:${visibilityToken}!important;`,
    );
  }

  if (!paint || paint.mode === "preserve") {
    return;
  }

  if (
    element.localName === "line" &&
    (paint.mode === "base_fill" || paint.mode === "trim_fill")
  ) {
    throw new Error(
      "Un elemento line no admite relleno. Usa Color base, linea o Vivo, linea.",
    );
  }

  if (paint.mode === "base_fill") {
    appendImportantStyle(element, "fill:__VC_BASE_COLOR__!important;");
    return;
  }

  if (paint.mode === "base_stroke") {
    appendImportantStyle(element, "stroke:__VC_BASE_COLOR__!important;");
    return;
  }

  if (paint.mode === "outline") {
    appendImportantStyle(
      element,
      "fill:none!important;stroke:__VC_OUTLINE_COLOR__!important;",
    );
    return;
  }

  if (paint.trimSourceValueId === undefined) {
    if (allowIncompletePaints) {
      return;
    }
    throw new Error(
      "Cada elemento de vivo debe vincularse con una opcion de Seccion de vivo.",
    );
  }

  const token =
    paint.mode === "trim_fill"
      ? `__VC_TRIM_FILL_${paint.trimSourceValueId}__`
      : `__VC_TRIM_STROKE_${paint.trimSourceValueId}__`;
  const canFillTrim =
    paint.mode === "trim_fill" && isSafeTrimFillElement(element);
  const isThinVisualPolygon =
    paint.mode === "trim_stroke" &&
    element.localName === "polygon" &&
    isThinVisualPolygonPoints(element.getAttribute("points") ?? undefined);
  const property =
    canFillTrim || isThinVisualPolygon ? "fill" : "stroke";
  if (canFillTrim) {
    element.setAttribute("data-vc-safe-trim-fill", "true");
  }
  appendImportantStyle(element, `${property}:${token}!important;`);
}

export function buildRuntimeVisualSvg({
  normalizedSvg,
  selectedElementIds,
  elementPaints,
  placement,
  allowIncompletePaints = false,
  renderMode = "overlay",
  trimFillCompatibility = "modern",
  useAuthoredTrimGeometry = false,
}: RuntimeSvgInput) {
  if (selectedElementIds.length === 0) {
    throw new Error("Selecciona al menos un elemento del SVG.");
  }

  const duplicateSelectedIds = Array.from(
    new Set(
      selectedElementIds.filter(
        (elementId, index) => selectedElementIds.indexOf(elementId) !== index,
      ),
    ),
  );

  if (duplicateSelectedIds.length > 0) {
    throw new Error(
      `La seleccion contiene IDs duplicados: ${duplicateSelectedIds.join(", ")}. Vuelve a seleccionar los elementos del SVG.`,
    );
  }

  const document = parseSvg(normalizedSvg);
  const sourceRoot = document.documentElement as unknown as SVGElement;
  const sourceViewBox = readViewBox(sourceRoot);
  const selectedIds = new Set(selectedElementIds);
  const selectedIdOccurrences = new Map<string, number>();

  document.querySelectorAll<SVGElement>(DRAWABLE_SELECTOR).forEach((element) => {
    if (isInsideDefinition(element)) {
      return;
    }

    const elementId = element.dataset.vcId;

    if (!elementId || !selectedIds.has(elementId)) {
      element.remove();
      return;
    }

    selectedIdOccurrences.set(
      elementId,
      (selectedIdOccurrences.get(elementId) ?? 0) + 1,
    );

    const paint = elementPaints[elementId];
    const paintedElements =
      paint?.mode === "trim_fill" && trimFillCompatibility === "modern"
        ? splitCompoundTrimFillPath(element)
        : [element];

    if (paintedElements.length > 1) {
      element.replaceWith(...paintedElements);
    }

    for (const paintedElement of paintedElements) {
      applyElementPaint(
        paintedElement,
        paint,
        getVisualElementVisibilityToken(selectedElementIds.indexOf(elementId)),
        allowIncompletePaints,
      );
      paintedElement.removeAttribute("data-vc-id");
      paintedElement.removeAttribute("data-vc-selected");
      paintedElement.removeAttribute("data-vc-active");
    }
  });

  const missingSelectedIds = selectedElementIds.filter(
    (elementId) => !selectedIdOccurrences.has(elementId),
  );

  if (missingSelectedIds.length > 0) {
    throw new Error(
      `Los elementos seleccionados ya no existen en el SVG normalizado: ${missingSelectedIds.join(", ")}. Vuelve a seleccionar los elementos antes de guardar.`,
    );
  }

  const duplicateNormalizedIds = Array.from(selectedIdOccurrences.entries())
    .filter(([, occurrences]) => occurrences > 1)
    .map(([elementId]) => elementId);

  if (duplicateNormalizedIds.length > 0) {
    throw new Error(
      `El SVG normalizado contiene IDs visuales duplicados: ${duplicateNormalizedIds.join(", ")}. Vuelve a cargar el archivo SVG.`,
    );
  }

  const runtimeDocument = document.implementation.createDocument(
    SVG_NAMESPACE,
    "svg",
    null,
  );
  const runtimeRoot = runtimeDocument.documentElement;
  runtimeRoot.setAttribute(
    "viewBox",
    `0 0 ${placement.targetWidth} ${placement.targetHeight}`,
  );
  runtimeRoot.setAttribute("width", String(placement.targetWidth));
  runtimeRoot.setAttribute("height", String(placement.targetHeight));
  if (trimFillCompatibility === "modern") {
    // Permite que el runtime distinga sin ambigüedad este formato de los SVG
    // guardados antes de la separación segura de áreas de vivo.
    runtimeRoot.setAttribute("data-vc-runtime-format", "2");
    // La decisión se guarda en la raíz del SVG de ejecución, no se infiere de
    // la geometría. Así un fondo o rectángulo grande no puede ser la base.
    runtimeRoot.setAttribute(
      "data-vc-render-mode",
      renderMode === "replace_base" ? "replace-base" : "overlay",
    );
  }

  const rotationGroup = runtimeDocument.createElementNS(SVG_NAMESPACE, "g");
  const centerX = placement.targetWidth / 2;
  const centerY = placement.targetHeight / 2;
  rotationGroup.setAttribute(
    "transform",
    `translate(${centerX} ${centerY}) rotate(${placement.rotation}) translate(${-centerX} ${-centerY})`,
  );

  const placementGroup = runtimeDocument.createElementNS(SVG_NAMESPACE, "g");
  const scaleX =
    (placement.targetWidth / sourceViewBox.width) * placement.scaleX;
  const scaleY =
    (placement.targetHeight / sourceViewBox.height) * placement.scaleY;
  placementGroup.setAttribute(
    "transform",
    `translate(${placement.x} ${placement.y}) scale(${scaleX} ${scaleY}) translate(${-sourceViewBox.minX} ${-sourceViewBox.minY})`,
  );
  const sourceStrokeWidth = sourceRoot.getAttribute("stroke-width");
  if (useAuthoredTrimGeometry && sourceStrokeWidth) {
    placementGroup.setAttribute("stroke-width", sourceStrokeWidth);
  }

  for (const child of Array.from(sourceRoot.children)) {
    const importedChild = runtimeDocument.importNode(child, true);

    if (child.localName === "defs" || child.localName === "style") {
      runtimeRoot.append(importedChild);
    } else {
      placementGroup.append(importedChild);
    }
  }

  rotationGroup.append(placementGroup);
  runtimeRoot.append(rotationGroup);

  const runtimeSvg = new XMLSerializer().serializeToString(runtimeRoot);
  return useAuthoredTrimGeometry ? preserveAuthoredTrimFills(runtimeSvg) : runtimeSvg;
}

export function buildRuntimePreviewDataUri(
  runtimeSvg: string,
  definition?: Omit<VisualDefinitionRenderInput, "runtimeSvg">,
) {
  if (definition) {
    // El editor muestra todas las secciones de prueba en turquesa. El mismo
    // materializador que usa el configurador decide su grosor y canal de pintura.
    const trimIds = new Set(Array.from(
      runtimeSvg.matchAll(/__VC_TRIM_(?:FILL|STROKE)_(\d+)__/g),
      ([, id]) => Number(id),
    ));
    return materializeVisualDefinitionSvg(
      { ...definition, runtimeSvg },
      "#cbd5e1",
      [...trimIds].map((sourceValueId) => ({ valueId: sourceValueId, colorHex: "#007d8a" })),
    );
  }

  const previewSvg = runtimeSvg
    .replaceAll("__VC_BASE_COLOR__", "#cbd5e1")
    .replaceAll("__VC_OUTLINE_COLOR__", "#111827")
    .replace(/__VC_VISIBILITY_\d+__/g, "inline")
    .replace(/__VC_TRIM_(?:FILL|STROKE)_\d+__/g, "#007d8a");

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(previewSvg)}`;
}

export function buildRuntimeHighlightPreviewDataUri(
  normalizedSvg: string,
  elementId: string,
  placement: VisualPlacement,
) {
  // The selection overlay follows the source geometry, independently of the
  // paint mode and whether a trim section has been assigned yet.
  const runtimeSvg = buildRuntimeVisualSvg({
    normalizedSvg,
    selectedElementIds: [elementId],
    elementPaints: {},
    placement,
  });
  const document = parseSvg(runtimeSvg);
  const root = document.documentElement;
  const rotationGroup = root.lastElementChild;

  if (!rotationGroup) return "";

  for (const element of rotationGroup.querySelectorAll(DRAWABLE_SELECTOR)) {
    if (isInsideDefinition(element)) continue;

    const isClosedShape = element.matches("rect,circle,ellipse,polygon,text") ||
      (element.localName === "path" && splitClosedPathSubpaths(element.getAttribute("d") ?? "") !== null);
    appendImportantStyle(element,
      `fill:${isClosedShape ? "#39ff14" : "none"}!important;` +
      "stroke:#39ff14!important;stroke-width:3px!important;vector-effect:non-scaling-stroke!important;" +
      "stroke-linecap:round!important;stroke-linejoin:round!important;stroke-dasharray:none!important;" +
      "fill-opacity:1!important;stroke-opacity:1!important;opacity:1!important;visibility:visible!important;",
    );
  }
  const filterId = "vc-preview-neon-highlight";
  // Horizontal and vertical lines have a zero-size bounding box on one axis.
  const filterMarkup = `<defs><filter id="${filterId}" filterUnits="userSpaceOnUse" x="-24" y="-24" width="${placement.targetWidth + 48}" height="${placement.targetHeight + 48}" color-interpolation-filters="sRGB"><feFlood flood-color="#39ff14" result="neon-color"/><feComposite in="neon-color" in2="SourceAlpha" operator="in" result="neon"/><feGaussianBlur in="neon" stdDeviation="5" result="glow"/><feMerge><feMergeNode in="glow"/><feMergeNode in="neon"/></feMerge></filter></defs>`;
  const defs = parseSvg(`<svg xmlns="${SVG_NAMESPACE}">${filterMarkup}</svg>`).documentElement.firstElementChild!;
  root.prepend(document.importNode(defs, true));
  rotationGroup.setAttribute("filter", `url(#${filterId})`);

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialize(document))}`;
}
