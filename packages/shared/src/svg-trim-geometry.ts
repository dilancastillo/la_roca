const geometry = /<(path|line|polyline|polygon|rect|circle|ellipse)\b[^>]*>/gi;
const trimPaintToken = /(?:^|;)\s*(fill|stroke)\s*:\s*__VC_TRIM_(FILL|STROKE)_(\d+)__\s*(?:!important)?(?=;|$)/g;

function getSvgAttribute(markup: string, name: string) {
  const match = markup.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"));
  return match?.[1] ?? match?.[2];
}

type StyleRule = { selector: string; css: string };

function readSvgStyles(svg: string): StyleRule[] {
  return Array.from(svg.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi))
    .flatMap(([, sheet]) =>
      Array.from((sheet ?? "").replace(/<!\[CDATA\[|\]\]>|\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g))
        .flatMap(([, selectors, css]) =>
          (selectors ?? "").split(",").map((selector) => ({
            selector: selector.trim(),
            css: css ?? "",
          })),
        ),
    );
}

function getAuthoredSvgPaint(
  markup: string,
  rules: StyleRule[],
  property: "fill" | "stroke" | "stroke-width",
) {
  let value = getSvgAttribute(markup, property);
  let priority = -1;
  const consider = (css: string, specificity: number) => {
    for (const declaration of css.split(";")) {
      const [key, raw] = declaration.split(":", 2);
      if (key?.trim().toLowerCase() !== property || !raw || /__VC_/.test(raw)) continue;
      const important = /\s*!important\s*$/i.test(raw);
      const rank = specificity + (important ? 10000 : 0);
      if (rank >= priority) {
        value = raw.replace(/\s*!important\s*$/i, "").trim();
        priority = rank;
      }
    }
  };

  const tag = markup.match(/^<([\w-]+)/)?.[1];
  const id = getSvgAttribute(markup, "id");
  const classes = (getSvgAttribute(markup, "class") ?? "").split(/\s+/);
  for (const { selector, css } of rules) {
    const simple = selector.match(/^([\w-]+)?((?:[.#][\w-]+)*)$/);
    if (!simple || !selector || (simple[1] && simple[1] !== tag)) continue;
    const parts = [...(simple[2] ?? "").matchAll(/([.#])([\w-]+)/g)];
    if (!parts.every(([, prefix, name]) => prefix === "#" ? id === name : classes.includes(name ?? ""))) continue;
    const specificity = Number(Boolean(simple[1])) +
      parts.reduce((total, [, prefix]) => total + (prefix === "#" ? 100 : 10), 0);
    consider(css, specificity);
  }
  consider(getSvgAttribute(markup, "style") ?? "", 1000);
  return value;
}

export function preserveAuthoredTrimFills(
  svg: string,
  hasTrimColor?: (sourceValueId: number) => boolean,
) {
  const rules = readSvgStyles(svg);
  return svg.replace(geometry, (markup, tag: string) => {
    const style = getSvgAttribute(markup, "style");
    if (!style?.includes("__VC_TRIM_") || /\bdata-vc-safe-trim-fill=(?:"true"|'true')/i.test(markup)) return markup;
    const authoredFill = getAuthoredSvgPaint(markup, rules, "fill");
    const hasAuthoredFill = Boolean(authoredFill) &&
      !/^(none|inherit|initial|unset|transparent)$/i.test(authoredFill ?? "");
    const isArea = /^(polygon|rect|circle|ellipse)$/i.test(tag) ||
      (tag.toLowerCase() === "path" && hasAuthoredFill);
    if (!isArea) return markup;

    let isTrimFill = false;
    const normalizedStyle = style.replace(trimPaintToken, (declaration, property: string, mode: string, sourceValueId: string) => {
      if (mode === "STROKE") {
        // A saved stroke assignment can target the cogotera's filled outline.
        // Paint that area only when selected, keeping its original outline otherwise.
        if (property !== "stroke" || !hasAuthoredFill || !hasTrimColor?.(Number(sourceValueId))) return declaration;
        const authoredStroke = getAuthoredSvgPaint(markup, rules, "stroke");
        if (authoredStroke && authoredStroke.toLowerCase() !== "none") return declaration;
      }
      isTrimFill = true;
      return `${declaration.startsWith(";") ? ";" : ""}fill:__VC_TRIM_FILL_${sourceValueId}__!important`;
    },
    );
    if (!isTrimFill) return markup;
    const updated = markup.replace(/\sstyle\s*=\s*(?:"[^"]*"|'[^']*')/i, (attribute) =>
      attribute.replace(style, () => normalizedStyle),
    );
    return updated.replace(/^<([\w-]+)/, '<$1 data-vc-safe-trim-fill="true"');
  });
}

export function getAuthoredTrimFallbackScale(svg: string) {
  // The editor wraps the original viewBox in this placement group.
  const placement = svg.match(/<g\s+transform=["']translate\([^)]*\) scale\(([^)]+)\) translate\(/i);
  const scale = placement?.[1]?.trim().split(/[\s,]+/).map(Number);
  if (scale?.length && scale.every((value) => Number.isFinite(value) && value !== 0)) {
    return Math.min(...scale.map(Math.abs));
  }
  const root = svg.match(/<svg\b[^>]*>/i)?.[0] ?? "";
  const [, , width, height] = (getSvgAttribute(root, "viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  return width && height && width > 0 && height > 0
    ? Math.min(1080 / width, 1350 / height)
    : 1;
}

export function moveAuthoredTrimAboveBase(svg: string, shouldRaiseTrim: (sourceValueId: number) => boolean) {
  const lastBaseFill = svg.lastIndexOf("fill:__VC_BASE_COLOR__");
  if (lastBaseFill < 0) return svg;

  // Corel can put the back-neck trim inside a group below the collar's base
  // fill. Move its painted geometry, keeping the original placement groups.
  const groups: string[] = [];
  const foreground: string[] = [];
  const content = svg.replace(
    /<!--[^]*?-->|<!\[CDATA\[[^]*?\]\]>|<defs\b[^]*?<\/defs\s*>|<(\/?)g\b[^>]*>|<(path|line|polyline)\b[^>]*?(?:\/>|>[^]*?<\/\2\s*>)/gi,
    (markup, closingGroup: string | undefined, drawable: string | undefined, offset: number) => {
      if (closingGroup !== undefined) {
        if (closingGroup) groups.pop();
        else if (!markup.endsWith("/>")) groups.push(markup);
      }
      if (!drawable || offset >= lastBaseFill) return markup;

      const sourceId = getSvgAttribute(markup, "style")?.match(/__VC_TRIM_(?:FILL|STROKE)_(\d+)__/)?.[1];
      if (!sourceId || !shouldRaiseTrim(Number(sourceId))) return markup;

      foreground.push(groups.map((group) => group.replace(/\sid\s*=\s*(?:"[^"]*"|'[^']*')/i, "")).join("") +
        markup + "</g>".repeat(groups.length));
      return "";
    },
  );

  return content.replace(/<\/svg>\s*$/i, (closing) => foreground.join("") + closing);
}

export function getAuthoredStrokeWidths(svg: string) {
  const rules = readSvgStyles(svg);
  const widths = new Map<number, string>();
  const ancestors: (string | undefined)[] = [];
  for (const match of svg.matchAll(/<(\/?)(svg|g|a|switch|path|line|polyline|polygon|rect|circle|ellipse)\b[^>]*>/gi)) {
    const [markup, closing, tag] = match;
    const isContainer = /^(svg|g|a|switch)$/i.test(tag ?? "");
    if (closing) {
      if (isContainer) ancestors.pop();
      continue;
    }
    const authored = getAuthoredSvgPaint(markup, rules, "stroke-width");
    const width = authored && !/^(inherit|unset)$/i.test(authored)
      ? authored
      : ancestors.at(-1);
    if (isContainer && !markup.endsWith("/>")) ancestors.push(width);
    if (!isContainer && width !== undefined && match.index !== undefined) {
      widths.set(match.index, width);
    }
  }
  return widths;
}
