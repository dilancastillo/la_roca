// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import type { ConfiguratorSession } from "@repo/shared/schemas/configurator";
import type { ActiveVisualDefinition } from "@repo/shared/schemas/visual-catalog";
import { materializeVisualDefinitionSvg } from "@repo/shared/visual-catalog-runtime";
import {
  buildRuntimeHighlightPreviewDataUri,
  buildRuntimePreviewDataUri,
  buildRuntimeVisualSvg,
  buildSelectableSvgMarkup,
  indexVisualSvg,
} from "./svg-editor";

const SOURCE_SVG = `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 200">
    <script>alert("no")</script>
    <image href="https://example.com/external.png" />
    <rect id="body" x="10" y="20" width="80" height="160" fill="#fff" onclick="alert(1)" />
    <path id="trim" d="M20 60 L80 60" stroke="#f00" />
    <circle cx="50" cy="100" r="8" />
  </svg>
`;

describe("svg-editor", () => {
  it("sanea el SVG y asigna IDs estables a los elementos seleccionables", () => {
    const indexed = indexVisualSvg(SOURCE_SVG);

    expect(indexed.elements).toEqual([
      { id: "body", label: "rect #body", tagName: "rect" },
      { id: "trim", label: "path #trim", tagName: "path" },
      { id: "vc-element-3", label: "circle 3", tagName: "circle" },
    ]);
    expect(indexed.normalizedSvg).not.toContain("<script");
    expect(indexed.normalizedSvg).not.toContain("<image");
    expect(indexed.normalizedSvg).not.toContain("onclick");
  });

  it("evita colisiones entre IDs originales y generados", () => {
    const indexed = indexVisualSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <path id="vc-element-2" d="M0 0 L10 10" />
        <circle cx="20" cy="20" r="5" />
      </svg>
    `);

    expect(indexed.elements.map((element) => element.id)).toEqual([
      "vc-element-2",
      "vc-element-3",
    ]);
  });

  it("marca visualmente solo los elementos seleccionados", () => {
    const indexed = indexVisualSvg(SOURCE_SVG);
    const markup = buildSelectableSvgMarkup(indexed.normalizedSvg, ["trim"]);
    const document = new DOMParser().parseFromString(markup, "image/svg+xml");

    expect(
      document.querySelector('[data-vc-id="trim"]')?.getAttribute(
        "data-vc-selected",
      ),
    ).toBe("true");
    expect(
      document.querySelector('[data-vc-id="body"]')?.hasAttribute(
        "data-vc-selected",
      ),
    ).toBe(false);
  });

  it("resalta en el lienzo solo el elemento activo y retira el resaltado anterior", () => {
    const { normalizedSvg } = indexVisualSvg(SOURCE_SVG);
    const selection = ["trim", "body"];
    const parser = new DOMParser();
    const first = buildSelectableSvgMarkup(normalizedSvg, selection, "trim");
    const active = (markup: string) => Array.from(parser.parseFromString(markup, "image/svg+xml")
      .querySelectorAll('[data-vc-active="true"]'), (element) => element.getAttribute("data-vc-id"));

    expect(active(first)).toEqual(["trim"]);
    expect(active(buildSelectableSvgMarkup(first, selection, "body"))).toEqual(["body"]);
    expect(active(buildSelectableSvgMarkup(first, ["body"], "trim"))).toEqual([]);
  });

  it("extrae solo la seleccion, aplica tokens y crea el lienzo canonico", () => {
    const indexed = indexVisualSvg(SOURCE_SVG);
    const runtimeSvg = buildRuntimeVisualSvg({
      normalizedSvg: indexed.normalizedSvg,
      selectedElementIds: ["body", "trim"],
      elementPaints: {
        body: { mode: "base_fill", visibilityConditions: [] },
        trim: {
          mode: "trim_stroke",
          trimSourceValueId: 9001,
          visibilityConditions: [
            {
              attributeId: 90,
              attributeName: "Seccion de vivo",
              sourceValueIds: [9001],
              valueNames: ["Cuello"],
            },
          ],
        },
      },
      placement: {
        targetWidth: 1080,
        targetHeight: 1350,
        x: 12,
        y: -8,
        scaleX: 1,
        scaleY: 1,
        rotation: 2,
      },
    });

    expect(runtimeSvg).toContain('viewBox="0 0 1080 1350"');
    expect(runtimeSvg).toContain('data-vc-runtime-format="2"');
    expect(runtimeSvg).toContain("__VC_BASE_COLOR__");
    expect(runtimeSvg).toContain("__VC_TRIM_STROKE_9001__");
    expect(runtimeSvg).toContain("__VC_VISIBILITY_1__");
    expect(runtimeSvg).not.toContain("vc-element-3");
    expect(runtimeSvg).toContain("rotate(2)");
    expect(runtimeSvg).toContain("translate(12 -8)");
    expect(
      decodeURIComponent(
        buildRuntimePreviewDataUri(runtimeSvg).split(",")[1] ?? "",
      ),
    ).toContain("display:inline");
  });

  it("separa piezas cerradas de un path antes de aplicar vivo relleno", () => {
    const indexed = indexVisualSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <path id="cuello" d="M10 10 L30 10 L30 30 Z m40 0 L20 0 L20 20 Z" />
      </svg>
    `);

    const runtimeSvg = buildRuntimeVisualSvg({
      normalizedSvg: indexed.normalizedSvg,
      selectedElementIds: ["cuello"],
      elementPaints: {
        cuello: {
          mode: "trim_fill",
          trimSourceValueId: 635,
          visibilityConditions: [],
        },
      },
      placement: {
        targetWidth: 100,
        targetHeight: 100,
        x: 0,
        y: 0,
        scaleX: 1,
        scaleY: 1,
        rotation: 0,
      },
    });

    expect((runtimeSvg.match(/<path\b/g) ?? [])).toHaveLength(2);
    expect(runtimeSvg).toContain('data-vc-safe-trim-fill="true"');
    expect((runtimeSvg.match(/__VC_TRIM_FILL_635__/g) ?? [])).toHaveLength(2);
  });

  it("convierte un path abierto marcado como vivo relleno en vivo lineal", () => {
    const indexed = indexVisualSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <path id="cogotera" d="M10 10 L50 80 L90 10" fill="none" />
      </svg>
    `);

    const runtimeSvg = buildRuntimeVisualSvg({
      normalizedSvg: indexed.normalizedSvg,
      selectedElementIds: ["cogotera"],
      elementPaints: {
        cogotera: {
          mode: "trim_fill",
          trimSourceValueId: 635,
          visibilityConditions: [],
        },
      },
      placement: {
        targetWidth: 100,
        targetHeight: 100,
        x: 0,
        y: 0,
        scaleX: 1,
        scaleY: 1,
        rotation: 0,
      },
    });

    expect(runtimeSvg).toContain("stroke:__VC_TRIM_FILL_635__!important");
    expect(runtimeSvg).not.toContain('data-vc-safe-trim-fill="true"');
  });

  it("conserva las áreas de Corel y los tokens de guardado aunque un path relleno no tenga Z", () => {
    const indexed = indexVisualSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21590 27940">
      <style>.fil2{fill:#111111}.str2{stroke-width:91.72;fill:none}</style>
      <path id="marca" class="str2" d="M30 30L40 40"/>
      <path id="area" class="fil2" d="M30 200H600V400H30"/>
      <polygon id="poligono" class="fil2" points="31,200 601,200 601,400 31,400"/>
    </svg>`);
    const fill = { mode: "trim_fill" as const, trimSourceValueId: 635, visibilityConditions: [] };
    const runtime = buildRuntimeVisualSvg({
      normalizedSvg: indexed.normalizedSvg,
      selectedElementIds: ["marca", "area", "poligono"],
      elementPaints: { marca: fill, area: fill, poligono: fill },
      placement: { targetWidth: 1080, targetHeight: 1350, x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 },
      useAuthoredTrimGeometry: true,
    });
    expect(runtime.match(/__VC_TRIM_FILL_635__/g)).toHaveLength(3);
    expect(runtime).toMatch(/id="marca"[^>]*stroke:__VC_TRIM_FILL_635__/);
    expect(runtime).toMatch(/id="area"[^>]*fill:__VC_TRIM_FILL_635__/);
    expect(runtime).toContain('d="M30 200H600V400H30"');
    expect(runtime.match(/data-vc-safe-trim-fill="true"/g)).toHaveLength(2);
    const parsedRuntime = new DOMParser().parseFromString(runtime, "image/svg+xml");
    expect(parsedRuntime.querySelector("parsererror")).toBeNull();
    expect(parsedRuntime.documentElement.namespaceURI).toBe("http://www.w3.org/2000/svg");
  });

  it("muestra el mismo grosor del V - DIVIDIDO en Editor y Publicador para el mismo SVG", () => {
    const runtimeSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1350" data-vc-runtime-format="2">
      <style><![CDATA[.str0 { stroke: black; stroke-width: 360; } .fil0 { fill: black; }]]></style>
      <g transform="translate(0 0) scale(0.05 0.05) translate(0 0)">
        <path id="marca" class="str0" fill="none" d="M100 200H8000" style="stroke:__VC_TRIM_STROKE_628__!important;"/>
        <path id="cogotera" class="fil0" d="M100 600H8000V940H100Z" style="stroke:__VC_TRIM_STROKE_628__!important;"/>
        <polygon id="pieza" points="100,1200 8000,1200 8000,1650 100,1650" style="fill:__VC_TRIM_FILL_1980__!important;"/>
      </g>
    </svg>`;
    const definition = {
      displayName: "V - DIVIDIDO",
      slot: "neck" as const,
      binding: { valueId: 3072, sourceValueId: 562 },
      activationConditions: [{ attributeId: 142, attributeName: "Género", sourceValueIds: [532], valueNames: ["Mujer"] }],
      selectedElementIds: ["marca", "cogotera", "pieza"],
      elementPaints: {},
    };

    const editor = buildRuntimePreviewDataUri(runtimeSvg, definition);
    const publisher = materializeVisualDefinitionSvg({ ...definition, runtimeSvg }, "#cbd5e1", [
      { valueId: 628, colorHex: "#007d8a" },
      { valueId: 1980, colorHex: "#007d8a" },
    ]);

    expect(editor).toBe(publisher);
    const svg = decodeURIComponent(editor.split(",")[1]!);
    expect(svg).toMatch(/id="marca"[^>]*stroke:#007d8a/);
    expect(svg).toContain("stroke-width: 360");
    expect(svg).not.toContain("stroke-width:10px");
    expect(svg).toMatch(/id="cogotera"[^>]*fill:#007d8a/);
    expect(svg).toMatch(/id="pieza"[^>]*fill:#007d8a/);
  });

  it("corrige en laboratorio un runtime moderno ya guardado con path abierto", () => {
    const definition = {
      id: "open-neck-trim",
      seriesId: "open-neck-trim-series",
      version: 1,
      displayName: "Cogotera masculina",
      slot: "neck",
      layer: "component",
      binding: {
        productTemplateIds: [7],
        attributeId: 63,
        valueId: 2952,
        sourceValueId: 2952,
        attributeName: "Modelo de cuello",
        valueName: "CUELLO ALTO CON CREMALLERA",
      },
      activationConditions: [],
      selectedElementIds: ["cogotera"],
      elementPaints: {
        cogotera: {
          mode: "trim_fill",
          trimSourceValueId: 414,
          visibilityConditions: [],
        },
      },
      runtimeSvg: `<svg data-vc-runtime-format="2" viewBox="0 0 100 100"><path d="M10 10 L50 80 L90 10" style="fill:__VC_TRIM_FILL_414__!important;" /></svg>`,
    } satisfies ActiveVisualDefinition;

    const materializedSvg = decodeURIComponent(
      materializeVisualDefinitionSvg(definition, "#ffffff", [
        { valueId: 1, sourceValueId: 414, colorHex: "#00a6d6" },
      ]).split(",")[1] ?? "",
    );

    expect(materializedSvg).toContain("stroke:#00a6d6!important");
    expect(materializedSvg).not.toContain("fill:#00a6d6!important");
  });

  it("conserva los subtrazados de un SVG legado al volver a guardarlo", () => {
    const indexed = indexVisualSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <path id="cuello" d="M10 10 L30 10 L30 30 Z m40 0 L20 0 L20 20 Z" />
      </svg>
    `);

    const runtimeSvg = buildRuntimeVisualSvg({
      normalizedSvg: indexed.normalizedSvg,
      selectedElementIds: ["cuello"],
      elementPaints: {
        cuello: {
          mode: "trim_fill",
          trimSourceValueId: 635,
          visibilityConditions: [],
        },
      },
      placement: {
        targetWidth: 100,
        targetHeight: 100,
        x: 0,
        y: 0,
        scaleX: 1,
        scaleY: 1,
        rotation: 0,
      },
      trimFillCompatibility: "legacy",
    });

    expect(runtimeSvg).not.toContain("data-vc-runtime-format");
    expect(runtimeSvg).not.toContain("data-vc-safe-trim-fill");
    expect(runtimeSvg.match(/__VC_TRIM_FILL_635__/g)).toHaveLength(1);
  });

  it("mantiene la vista previa visible mientras falta elegir la seccion del vivo", () => {
    const indexed = indexVisualSvg(SOURCE_SVG);
    const runtimeSvg = buildRuntimeVisualSvg({
      normalizedSvg: indexed.normalizedSvg,
      selectedElementIds: ["body", "trim"],
      elementPaints: {
        body: { mode: "preserve", visibilityConditions: [] },
        trim: { mode: "trim_stroke", visibilityConditions: [] },
      },
      placement: {
        targetWidth: 1080,
        targetHeight: 1350,
        x: 0,
        y: 0,
        scaleX: 1,
        scaleY: 1,
        rotation: 0,
      },
      allowIncompletePaints: true,
    });

    expect(runtimeSvg).toContain('id="body"');
    expect(runtimeSvg).toContain('id="trim"');
    expect(runtimeSvg).not.toContain("__VC_TRIM_STROKE_");
  });

  it("crea un resaltado neon aislado para la vista previa", () => {
    const indexed = indexVisualSvg(SOURCE_SVG);
    const highlightDataUri = buildRuntimeHighlightPreviewDataUri(
      indexed.normalizedSvg,
      "trim",
      { targetWidth: 1080, targetHeight: 1350, x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 },
    );
    const highlightedSvg = decodeURIComponent(
      highlightDataUri.split(",")[1] ?? "",
    );

    expect(highlightedSvg).toContain("#39ff14");
    expect(highlightedSvg).toContain("vc-preview-neon-highlight");
    expect(highlightedSvg).toContain(
      'filter="url(#vc-preview-neon-highlight)"',
    );
    const document = new DOMParser().parseFromString(highlightedSvg, "image/svg+xml");
    expect(document.querySelector("parsererror")).toBeNull();
    expect(document.querySelector("filter")?.getAttribute("filterUnits")).toBe("userSpaceOnUse");
    expect(document.getElementById("body")).toBeNull();
    expect(document.getElementById("trim")?.getAttribute("style")).toContain("fill:none!important;stroke:#39ff14!important;");
    expect(indexed.normalizedSvg).not.toContain("vc-preview-neon-highlight");
  });

  it.each([
    ["pieza", "#39ff14"],
    ["horizontal", "none"],
    ["vertical", "none"],
  ])("mantiene visible %s de Corel aunque todavía no tenga pintura", (id, fill) => {
    const { normalizedSvg } = indexVisualSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21590 27940">
      <polygon id="pieza" points="3000,4000 8000,4000 8100,4050 3000,4050" fill="none" />
      <line id="horizontal" x1="3000" x2="8000" y1="4000" y2="4000" />
      <path id="vertical" d="M10000 3500V9000" />
    </svg>`);
    const preview = buildRuntimeHighlightPreviewDataUri(normalizedSvg, id, {
      targetWidth: 1080, targetHeight: 1350, x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0,
    });
    const svg = decodeURIComponent(preview.split(",")[1]!);
    const document = new DOMParser().parseFromString(svg, "image/svg+xml");
    expect(document.querySelector("parsererror")).toBeNull();
    expect(document.querySelectorAll("polygon,line,path")).toHaveLength(1);
    const style = document.getElementById(id)?.getAttribute("style");
    expect(style).toContain(`fill:${fill}!important;`);
    expect(style).toContain("stroke-width:3px!important;vector-effect:non-scaling-stroke!important;");
  });

  it("materializa vivos y condiciones aunque el runtime no conserve los IDs del editor", () => {
    const indexed = indexVisualSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <rect id="body" x="5" y="5" width="90" height="90" />
        <path id="trim-line" d="M10 20 L90 20" />
        <rect id="trim-fill" x="10" y="30" width="80" height="10" />
        <circle id="unused-circle" cx="20" cy="60" r="5" />
        <line id="unused-line" x1="30" y1="60" x2="70" y2="60" />
        <polygon id="unused-polygon" points="10,80 20,70 30,80" />
        <ellipse id="unused-ellipse" cx="70" cy="80" rx="10" ry="5" />
      </svg>
    `);
    const selectedElementIds = ["body", "trim-line", "trim-fill"];
    const elementPaints: ActiveVisualDefinition["elementPaints"] = {
      body: { mode: "base_fill", visibilityConditions: [] },
      "trim-line": {
        mode: "trim_stroke",
        trimSourceValueId: 9001,
        visibilityConditions: [
          {
            attributeId: 90,
            attributeName: "Seccion de vivo",
            sourceValueIds: [9001],
            valueNames: ["Cuello"],
          },
        ],
      },
      "trim-fill": {
        mode: "trim_fill",
        trimSourceValueId: 9002,
        visibilityConditions: [
          {
            attributeId: 90,
            attributeName: "Seccion de vivo",
            sourceValueIds: [9002],
            valueNames: ["Bolsillo"],
          },
        ],
      },
    };
    const runtimeSvg = buildRuntimeVisualSvg({
      normalizedSvg: indexed.normalizedSvg,
      selectedElementIds,
      elementPaints,
      placement: {
        targetWidth: 1080,
        targetHeight: 1350,
        x: 0,
        y: 0,
        scaleX: 1,
        scaleY: 1,
        rotation: 0,
      },
    });
    const definition: ActiveVisualDefinition = {
      id: "878f0d1a-6b95-44c9-b42f-b0b90b9c8466",
      seriesId: "2387ea71-e800-40ca-82e0-b343a7740141",
      version: 1,
      displayName: "Regresion H-005",
      slot: "lower_pocket",
      layer: "component",
      binding: {
        productTemplateIds: [7],
        attributeId: 63,
        valueId: 334,
        sourceValueId: 562,
        attributeName: "Modelo",
        valueName: "COSTURA",
      },
      activationConditions: [],
      selectedElementIds,
      elementPaints,
      runtimeSvg,
    };
    const session = {
      saleOrderLineId: 1,
      saleOrderId: 2,
      orderName: "S00001",
      productId: 3,
      productTemplateId: 7,
      productName: "Uniforme",
      graphicManifestKey: "uniforme",
      attributes: [
        {
          id: 90,
          name: "Seccion de vivo",
          displayType: "multi",
          selectionMode: "multiple",
          variantMode: "no_variant",
          values: [
            {
              id: 501,
              sourceValueId: 9001,
              name: "Cuello",
              attributeId: 90,
              attributeName: "Seccion de vivo",
            },
          ],
        },
      ],
      selectedValueIds: { "90": [501] },
      customValuesByValueId: {},
      exclusions: [],
      visualDefinitions: [definition],
      status: {
        orderState: "draft",
        canEdit: true,
        isLocked: false,
        version: 0,
        generatedAt: null,
      },
      existingDesignBase64: null,
      warnings: [],
    } satisfies ConfiguratorSession;
    const materializedSvg = decodeURIComponent(
      materializeVisualDefinitionSvg(
        definition,
        "#aabbcc",
        [
          { valueId: 501, sourceValueId: 9001, colorHex: "#123456" },
          { valueId: 502, sourceValueId: 9002, colorHex: "#654321" },
        ],
        { session, selectedValueIds: session.selectedValueIds },
      ).split(",")[1] ?? "",
    );
    expect(indexed.normalizedSvg.match(/data-vc-id=/g)).toHaveLength(7);
    expect(runtimeSvg).not.toContain("data-vc-id");
    expect(
      runtimeSvg.match(/<(?:rect|path|circle|line|polygon|ellipse)\b/g),
    ).toHaveLength(3);
    expect(runtimeSvg).toContain("__VC_BASE_COLOR__");
    expect(runtimeSvg).toContain("__VC_TRIM_STROKE_9001__");
    expect(runtimeSvg).toContain("__VC_TRIM_FILL_9002__");
    expect(materializedSvg).toContain("fill:#aabbcc!important");
    expect(materializedSvg).toContain("stroke:#123456!important");
    expect(materializedSvg).toContain('data-vc-linear-trim-texture="cord"');
    expect(materializedSvg).toContain("fill:#654321!important");
    expect(materializedSvg).toContain("display:inline!important");
    expect(materializedSvg).toContain("display:none!important");
    expect(materializedSvg).not.toMatch(/__VC_[A-Z0-9_]+__/);
  });

  it("rechaza selecciones que ya no existen en el SVG normalizado", () => {
    const indexed = indexVisualSvg(SOURCE_SVG);

    expect(() =>
      buildRuntimeVisualSvg({
        normalizedSvg: indexed.normalizedSvg,
        selectedElementIds: ["body", "elemento-desactualizado"],
        elementPaints: {
          body: { mode: "base_fill", visibilityConditions: [] },
          "elemento-desactualizado": {
            mode: "trim_stroke",
            trimSourceValueId: 9001,
            visibilityConditions: [],
          },
        },
        placement: {
          targetWidth: 1080,
          targetHeight: 1350,
          x: 0,
          y: 0,
          scaleX: 1,
          scaleY: 1,
          rotation: 0,
        },
      }),
    ).toThrow(/elemento-desactualizado/);
  });

  it("rechaza IDs seleccionados duplicados para conservar el orden de condiciones", () => {
    const indexed = indexVisualSvg(SOURCE_SVG);

    expect(() =>
      buildRuntimeVisualSvg({
        normalizedSvg: indexed.normalizedSvg,
        selectedElementIds: ["body", "body"],
        elementPaints: {
          body: { mode: "base_fill", visibilityConditions: [] },
        },
        placement: {
          targetWidth: 1080,
          targetHeight: 1350,
          x: 0,
          y: 0,
          scaleX: 1,
          scaleY: 1,
          rotation: 0,
        },
      }),
    ).toThrow(/duplicados/i);
  });

  it("rechaza Vivo relleno sobre lineas que solo pueden pintarse por trazo", () => {
    const indexed = indexVisualSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <line id="auxiliary" x1="10" y1="20" x2="90" y2="20" stroke="#000" />
      </svg>
    `);

    expect(() =>
      buildRuntimeVisualSvg({
        normalizedSvg: indexed.normalizedSvg,
        selectedElementIds: ["auxiliary"],
        elementPaints: {
          auxiliary: {
            mode: "trim_fill",
            trimSourceValueId: 634,
            visibilityConditions: [],
          },
        },
        placement: {
          targetWidth: 1080,
          targetHeight: 1350,
          x: 0,
          y: 0,
          scaleX: 1,
          scaleY: 1,
          rotation: 0,
        },
      }),
    ).toThrow(/Vivo, linea/i);
  });

  it("pinta como relleno los vivos lineales exportados como poligonos delgados", () => {
    const indexed = indexVisualSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <polygon id="thin-trim" points="10,10 90,90 88,92 8,12" fill="#000" />
        <polygon id="regular-shape" points="10,80 50,20 90,80" fill="#000" />
        <polyline id="real-line" points="10,50 50,55 90,50" stroke="#000" fill="none" />
      </svg>
    `);
    const runtimeSvg = buildRuntimeVisualSvg({
      normalizedSvg: indexed.normalizedSvg,
      selectedElementIds: ["thin-trim", "regular-shape", "real-line"],
      elementPaints: {
        "thin-trim": {
          mode: "trim_stroke",
          trimSourceValueId: 1967,
          visibilityConditions: [],
        },
        "regular-shape": {
          mode: "trim_stroke",
          trimSourceValueId: 630,
          visibilityConditions: [],
        },
        "real-line": {
          mode: "trim_stroke",
          trimSourceValueId: 633,
          visibilityConditions: [],
        },
      },
      placement: {
        targetWidth: 1080,
        targetHeight: 1350,
        x: 0,
        y: 0,
        scaleX: 1,
        scaleY: 1,
        rotation: 0,
      },
    });

    expect(runtimeSvg).toContain("fill:__VC_TRIM_STROKE_1967__!important");
    expect(runtimeSvg).toContain("stroke:__VC_TRIM_STROKE_630__!important");
    expect(runtimeSvg).toContain("stroke:__VC_TRIM_STROKE_633__!important");
  });

  it("guarda el reemplazo de base solo cuando el editor lo solicita explícitamente", () => {
    const indexed = indexVisualSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <path d="M10 10 H90 V90 H10 Z" />
        <path d="M40 10 L50 30 L60 10" />
      </svg>
    `);
    const runtimeSvg = buildRuntimeVisualSvg({
      normalizedSvg: indexed.normalizedSvg,
      selectedElementIds: ["vc-element-1", "vc-element-2"],
      elementPaints: {
        "vc-element-1": { mode: "preserve", visibilityConditions: [] },
        "vc-element-2": { mode: "preserve", visibilityConditions: [] },
      },
      renderMode: "replace_base",
      placement: {
        targetWidth: 1080,
        targetHeight: 1350,
        x: 0,
        y: 0,
        scaleX: 1,
        scaleY: 1,
        rotation: 0,
      },
    });

    expect(runtimeSvg).toContain('data-vc-render-mode="replace-base"');
    expect(runtimeSvg).not.toContain("data-vc-replaces-base-silhouette");
  });

  it("usa overlay por defecto aunque un rectángulo sea el elemento más grande", () => {
    const indexed = indexVisualSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <rect id="fondo" x="0" y="0" width="100" height="100" />
        <path id="cuello" d="M40 10 L50 30 L60 10" />
      </svg>
    `);
    const runtimeSvg = buildRuntimeVisualSvg({
      normalizedSvg: indexed.normalizedSvg,
      selectedElementIds: ["fondo", "cuello"],
      elementPaints: {
        fondo: { mode: "preserve", visibilityConditions: [] },
        cuello: { mode: "preserve", visibilityConditions: [] },
      },
      placement: {
        targetWidth: 1080,
        targetHeight: 1350,
        x: 0,
        y: 0,
        scaleX: 1,
        scaleY: 1,
        rotation: 0,
      },
    });

    expect(runtimeSvg).toContain('data-vc-render-mode="overlay"');
    expect(runtimeSvg).not.toContain("data-vc-replaces-base-silhouette");
  });

  it("corrige al materializar runtimes historicos con vivos lineales en poligonos", () => {
    const definition = {
      id: "878f0d1a-6b95-44c9-b42f-b0b90b9c8466",
      seriesId: "2387ea71-e800-40ca-82e0-b343a7740141",
      version: 1,
      displayName: "Cuello historico",
      slot: "neck",
      layer: "component",
      binding: {
        productTemplateIds: [7],
        attributeId: 145,
        valueId: 334,
        sourceValueId: 554,
        attributeName: "Modelo de cuello",
        valueName: "CUELLO V",
      },
      activationConditions: [],
      selectedElementIds: ["thin-trim"],
      elementPaints: {
        "thin-trim": {
          mode: "trim_stroke",
          trimSourceValueId: 1967,
          visibilityConditions: [],
        },
      },
      runtimeSvg: `
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
          <polygon points="10,10 90,90 88,92 8,12" fill="#000"
            style="stroke:__VC_TRIM_STROKE_1967__!important;" />
        </svg>
      `,
    } satisfies ActiveVisualDefinition;
    const materializedSvg = decodeURIComponent(
      materializeVisualDefinitionSvg(definition, "#ffffff", [
        { valueId: 501, sourceValueId: 1967, colorHex: "#00a6d6" },
      ]).split(",")[1] ?? "",
    );

    expect(materializedSvg).toContain("fill:#00a6d6!important");
    expect(materializedSvg).toContain("stroke:#00a6d6!important");
    expect(materializedSvg).not.toContain("#003f59");
    expect(materializedSvg).toContain('data-vc-linear-trim-texture="woven"');
    expect(materializedSvg).not.toContain("__VC_TRIM_STROKE_1967__");
  });
});
