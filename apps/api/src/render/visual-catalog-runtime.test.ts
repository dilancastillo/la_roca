import { describe, expect, it } from "vitest";
import sharp from "sharp";
import type { ConfiguratorSession } from "@repo/shared/schemas/configurator";
import type { ActiveVisualDefinition } from "@repo/shared/schemas/visual-catalog";
import {
  getSelectedVisualDefinitions,
  materializeVisualDefinitionSvg,
} from "@repo/shared/visual-catalog-runtime";

const session: ConfiguratorSession = {
  saleOrderLineId: 1,
  saleOrderId: 2,
  orderName: "S00001",
  productId: 3,
  productTemplateId: 7,
  productName: "Uniforme",
  graphicManifestKey: "uniforme",
  attributes: [
    {
      id: 63,
      name: "Modelo de cuello",
      displayType: "radio",
      selectionMode: "single",
      variantMode: "no_variant",
      values: [
        {
          id: 334,
          sourceValueId: 562,
          name: "V - DIVIDIDO",
          attributeId: 63,
          attributeName: "Modelo de cuello",
        },
      ],
    },
    {
      id: 90,
      name: "Seccion de vivo",
      displayType: "multi",
      selectionMode: "multiple",
      variantMode: "no_variant",
      values: [
        {
          id: 500,
          sourceValueId: 1000,
          name: "Cuello",
          attributeId: 90,
          attributeName: "Seccion de vivo",
        },
        {
          id: 501,
          sourceValueId: 1001,
          name: "Cogotera",
          attributeId: 90,
          attributeName: "Seccion de vivo",
        },
      ],
    },
  ],
  selectedValueIds: {
    "63": [334],
    "90": [501],
  },
  customValuesByValueId: {},
  exclusions: [],
  visualDefinitions: [],
  status: {
    orderState: "draft",
    canEdit: true,
    isLocked: false,
    version: 0,
    generatedAt: null,
  },
  existingDesignBase64: null,
  warnings: [],
};

it.each([[], [638], [2130], [638, 2130]])("oculta el trazo heredado del rectangular con selección %#", async (...ids: number[]) => {
  const definition = {
    ...makeDefinition("RECTANGULAR", "component", []),
    slot: "lower_pocket" as const,
    runtimeSvg: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="60">' +
      '<rect width="100" height="60" fill="white"/><path d="M0 10H100" stroke="black" stroke-width="4"/>' +
      '<path d="M0 25H45" stroke="gray" style="stroke:__VC_TRIM_STROKE_638__;stroke-width:4"/>' +
      '<path d="M55 25H100" stroke="gray" style="stroke:__VC_TRIM_STROKE_2130__;stroke-width:4"/></svg>',
  };
  const url = materializeVisualDefinitionSvg(definition, "#ffffff", ids.map(id => ({
    valueId: id, sourceValueId: id, colorHex: "#760020", key: "lower_pockets", label: "Bolsillos inferiores",
  })));
  const pixels = await sharp(Buffer.from(decodeURIComponent(url.split(",")[1] ?? ""))).removeAlpha().raw().toBuffer();
  const rgb = (x: number, y: number) => pixels.subarray((100*y+x)*3, (100*y+x)*3+3).toString("hex");
  expect(rgb(20, 10)).toBe("000000");
  expect(rgb(20, 25)).toBe(ids.includes(638) ? "760020" : "ffffff");
  expect(rgb(80, 25)).toBe(ids.includes(2130) ? "760020" : "ffffff");
});

it("conserva tela del bolsillo y vivo blanco como colores independientes", () => {
  const definition = {
    ...makeDefinition("pocket-white-background", "component", []),
    slot: "lower_pocket" as const,
    runtimeSvg: '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="#ffffff" width="80" height="90"/><rect style="fill:__VC_TRIM_FILL_1000__;" width="80" height="10"/></svg>',
  };
  const svg = decodeURIComponent(materializeVisualDefinitionSvg(definition, "#ffee77", [
    { valueId: 500, sourceValueId: 1000, colorHex: "#ffffff", key: "lower_pockets", label: "Bolsillos inferiores" },
  ]).split(",")[1] ?? "");
  expect(svg).toContain('fill="#ffee77"');
  expect(svg).toContain("fill:#ffffff;");
});

it("no reactiva la referencia antigua de una serie cuando cambia su binding", () => {
  const old = makeDefinition("binding-old", "component", []);
  const current = {
    ...makeDefinition("binding-current", "component", []),
    seriesId: old.seriesId,
    version: old.version + 1,
    binding: { ...old.binding, sourceValueId: 9999, valueId: 9999 },
  };
  expect(getSelectedVisualDefinitions(
    { ...session, visualDefinitions: [old, current] },
    session.selectedValueIds,
    "uniforme",
  )).toEqual([]);
  // A historical saved snapshot containing only v1 still reproduces v1.
  expect(getSelectedVisualDefinitions(
    { ...session, visualDefinitions: [old] },
    session.selectedValueIds,
    "uniforme",
  ).map((definition) => definition.id)).toEqual([old.id]);
  expect(getSelectedVisualDefinitions(
    { ...session, visualDefinitions: [old, {
      ...current,
      binding: { ...old.binding, productTemplateIds: [5] },
    }] },
    session.selectedValueIds,
    "uniforme",
  )).toEqual([]);
});

function makeDefinition(
  id: string,
  layer: ActiveVisualDefinition["layer"],
  conditionSourceIds: number[],
): ActiveVisualDefinition {
  return {
    id,
    // Cada invocación representa un componente independiente salvo que la
    // prueba indique expresamente que dos versiones pertenecen a una serie.
    seriesId: `series-${id}`,
    version: 1,
    displayName: id,
    slot: "neck",
    layer,
    binding: {
      productTemplateIds: [7],
      attributeId: 63,
      valueId: 334,
      sourceValueId: 562,
      attributeName: "Modelo de cuello",
      valueName: "V - DIVIDIDO",
    },
    activationConditions: conditionSourceIds.length
      ? [
          {
            attributeId: 90,
            attributeName: "Seccion de vivo",
            sourceValueIds: conditionSourceIds,
            valueNames: [],
          },
        ]
      : [],
    selectedElementIds: ["left", "right"],
    elementPaints: {
      left: {
        mode: "trim_stroke",
        trimSourceValueId: 1001,
        visibilityConditions: [
          {
            attributeId: 90,
            attributeName: "Seccion de vivo",
            sourceValueIds: [1001],
            valueNames: ["Cogotera"],
          },
        ],
      },
      right: {
        mode: "trim_stroke",
        trimSourceValueId: 1000,
        visibilityConditions: [
          {
            attributeId: 90,
            attributeName: "Seccion de vivo",
            sourceValueIds: [1000],
            valueNames: ["Cuello"],
          },
        ],
      },
    },
    runtimeSvg:
      '<svg><path style="display:__VC_VISIBILITY_0__;stroke:__VC_TRIM_STROKE_1001__"/><path style="display:__VC_VISIBILITY_1__;stroke:__VC_TRIM_STROKE_1000__"/></svg>',
  };
}

describe("runtime del catalogo visual general", () => {
  it("refuerza solo el contorno semantico de un cuello, sin tocar su decoracion", () => {
    const definition: ActiveVisualDefinition = {
      ...makeDefinition("4a364c0a-289c-48c9-a655-f5bfa77a115c", "component", []),
      selectedElementIds: ["contorno"],
      elementPaints: {
        contorno: { mode: "outline", visibilityConditions: [] },
      },
      runtimeSvg:
        '<svg><path id="contorno" style="stroke:__VC_OUTLINE_COLOR__!important"/><path id="cierre" style="stroke:#111827;stroke-width:1px"/></svg>',
    };

    const svg = decodeURIComponent(
      materializeVisualDefinitionSvg(definition, "#132c5a", []).split(",")[1] ?? "",
    );

    expect(svg).toContain('id="contorno"');
    expect(svg).toContain("stroke-width:3px!important");
    expect(svg).toContain('id="cierre" style="stroke:#111827;stroke-width:1px"');
  });

  it("aplica AND entre condiciones, OR dentro de una condicion y orden por capa", () => {
    const definitions = [
      makeDefinition(
        "878f0d1a-6b95-44c9-b42f-b0b90b9c8466",
        "accent",
        [9999, 1001],
      ),
      makeDefinition(
        "96a59935-8513-429b-b7a0-9f931631a2f4",
        "structure",
        [1000],
      ),
      makeDefinition(
        "92ea851a-0ee5-4545-9458-12b3854c8d22",
        "component",
        [],
      ),
    ];
    const selected = getSelectedVisualDefinitions(
      { ...session, visualDefinitions: definitions },
      session.selectedValueIds,
      "uniforme",
    );

    expect(selected.map((definition) => definition.layer)).toEqual([
      "component",
      "accent",
    ]);
  });

  it("prefiere el cuello específico de Hombre y conserva el heredado para Mujer", () => {
    const legacy = makeDefinition("cuello-heredado", "component", []);
    const man = makeDefinition("cuello-hombre", "component", []);
    man.activationConditions = [
      {
        attributeId: 142,
        attributeName: "Genero",
        sourceValueIds: [531],
        valueNames: ["Hombre"],
      },
    ];

    const sessionWithGender: ConfiguratorSession = {
      ...session,
      attributes: [
        ...session.attributes,
        {
          id: 142,
          name: "Genero",
          displayType: "radio",
          selectionMode: "single",
          variantMode: "no_variant",
          values: [
            {
              id: 531,
              sourceValueId: 531,
              name: "Hombre",
              attributeId: 142,
              attributeName: "Genero",
            },
            {
              id: 530,
              sourceValueId: 530,
              name: "Mujer",
              attributeId: 142,
              attributeName: "Genero",
            },
          ],
        },
      ],
    };

    const forMan = getSelectedVisualDefinitions(
      { ...sessionWithGender, visualDefinitions: [legacy, man] },
      { ...session.selectedValueIds, "142": [531] },
      "uniforme",
    );
    const forWoman = getSelectedVisualDefinitions(
      { ...sessionWithGender, visualDefinitions: [legacy, man] },
      { ...session.selectedValueIds, "142": [530] },
      "uniforme",
    );

    expect(forMan.map((definition) => definition.id)).toEqual(["cuello-hombre"]);
    expect(forWoman.map((definition) => definition.id)).toEqual(["cuello-heredado"]);
  });

  it("aísla un bolsillo específico de Hombre sin duplicar el heredado de Mujer", () => {
    const legacy = makeDefinition("bolsillo-heredado", "component", []);
    legacy.slot = "lower_pocket";
    legacy.binding.productTemplateIds = [6, 7];
    const man = makeDefinition("bolsillo-hombre", "component", []);
    man.slot = "lower_pocket";
    man.binding.productTemplateIds = [7];
    man.activationConditions = [
      {
        attributeId: 142,
        attributeName: "Genero",
        sourceValueIds: [531],
        valueNames: ["Hombre"],
      },
    ];

    const sessionWithGender: ConfiguratorSession = {
      ...session,
      attributes: [
        ...session.attributes,
        {
          id: 142,
          name: "Genero",
          displayType: "radio",
          selectionMode: "single",
          variantMode: "no_variant",
          values: [
            {
              id: 531,
              sourceValueId: 531,
              name: "Hombre",
              attributeId: 142,
              attributeName: "Genero",
            },
            {
              id: 530,
              sourceValueId: 530,
              name: "Mujer",
              attributeId: 142,
              attributeName: "Genero",
            },
          ],
        },
      ],
    };

    const forMan = getSelectedVisualDefinitions(
      { ...sessionWithGender, visualDefinitions: [legacy, man] },
      { ...session.selectedValueIds, "142": [531] },
      "uniforme",
    );
    const forWoman = getSelectedVisualDefinitions(
      { ...sessionWithGender, visualDefinitions: [legacy, man] },
      { ...session.selectedValueIds, "142": [530] },
      "uniforme",
    );
    const woman = makeDefinition("bolsillo-mujer", "component", []);
    woman.slot = "lower_pocket";
    woman.activationConditions = [
      {
        attributeId: 142,
        attributeName: "Genero",
        sourceValueIds: [530],
        valueNames: ["Mujer"],
      },
    ];
    const forWomanSpecific = getSelectedVisualDefinitions(
      { ...sessionWithGender, visualDefinitions: [legacy, man, woman] },
      { ...session.selectedValueIds, "142": [530] },
      "uniforme",
    );

    expect(forMan.map((definition) => definition.id)).toEqual(["bolsillo-hombre"]);
    expect(forWoman.map((definition) => definition.id)).toEqual(["bolsillo-heredado"]);
    expect(forWomanSpecific.map((definition) => definition.id)).toEqual([
      "bolsillo-mujer",
    ]);
  });

  it("prioriza la revisión explícita de género sobre una histórica amplia", () => {
    const manV1 = makeDefinition("bolsillo-hombre-v1", "component", []);
    manV1.slot = "lower_pocket";
    // La definición histórica alcanzaba dos plantillas; la revisión nueva se
    // limita a la plantilla de esta línea. Ambas aplican a la plantilla 7 y
    // solo debe quedar la más reciente.
    manV1.binding.productTemplateIds = [6, 7];
    manV1.activationConditions = [
      {
        attributeId: 142,
        attributeName: "Genero",
        sourceValueIds: [531],
        valueNames: ["Hombre"],
      },
    ];

    const bothV2 = makeDefinition("bolsillo-ambos-v2", "component", []);
    bothV2.slot = "lower_pocket";
    bothV2.version = 2;
    bothV2.binding.productTemplateIds = [7];
    bothV2.activationConditions = [
      {
        attributeId: 142,
        attributeName: "Genero",
        sourceValueIds: [530, 531],
        valueNames: ["Mujer", "Hombre"],
      },
    ];

    const sessionWithGender: ConfiguratorSession = {
      ...session,
      attributes: [
        ...session.attributes,
        {
          id: 142,
          name: "Genero",
          displayType: "radio",
          selectionMode: "single",
          variantMode: "no_variant",
          values: [
            { id: 531, sourceValueId: 531, name: "Hombre", attributeId: 142, attributeName: "Genero" },
            { id: 530, sourceValueId: 530, name: "Mujer", attributeId: 142, attributeName: "Genero" },
          ],
        },
      ],
    };

    const forMan = getSelectedVisualDefinitions(
      { ...sessionWithGender, visualDefinitions: [manV1, bothV2] },
      { ...session.selectedValueIds, "142": [531] },
      "uniforme",
    );
    const forWoman = getSelectedVisualDefinitions(
      { ...sessionWithGender, visualDefinitions: [manV1, bothV2] },
      { ...session.selectedValueIds, "142": [530] },
      "uniforme",
    );

    expect(forMan.map((definition) => definition.id)).toEqual(["bolsillo-hombre-v1"]);
    expect(forWoman.map((definition) => definition.id)).toEqual(["bolsillo-ambos-v2"]);
  });

  it("conserva la versión masculina aunque el legado sin género tenga un número mayor", () => {
    const man = makeDefinition("costura-maria-hombre", "component", []);
    man.slot = "lower_pocket";
    man.version = 8;
    man.activationConditions = [
      {
        attributeId: 142,
        attributeName: "Genero",
        sourceValueIds: [531],
        valueNames: ["Hombre"],
      },
    ];
    const legacy = makeDefinition("costura-maria-legado", "component", []);
    legacy.slot = "lower_pocket";
    legacy.version = 15;

    const sessionWithGender: ConfiguratorSession = {
      ...session,
      attributes: [
        ...session.attributes,
        {
          id: 142,
          name: "Genero",
          displayType: "radio",
          selectionMode: "single",
          variantMode: "no_variant",
          values: [
            { id: 531, sourceValueId: 531, name: "Hombre", attributeId: 142, attributeName: "Genero" },
            { id: 530, sourceValueId: 530, name: "Mujer", attributeId: 142, attributeName: "Genero" },
          ],
        },
      ],
    };

    expect(
      getSelectedVisualDefinitions(
        { ...sessionWithGender, visualDefinitions: [legacy, man] },
        { ...session.selectedValueIds, "142": [531] },
        "uniforme",
      ).map((definition) => definition.id),
    ).toEqual(["costura-maria-hombre"]);
    expect(
      getSelectedVisualDefinitions(
        { ...sessionWithGender, visualDefinitions: [legacy, man] },
        { ...session.selectedValueIds, "142": [530] },
        "uniforme",
      ).map((definition) => definition.id),
    ).toEqual(["costura-maria-legado"]);
  });

  it("descarta una revisión histórica duplicada de bolsillo para Hombre", () => {
    const andesV5 = makeDefinition("andes-hombre-v5", "component", []);
    andesV5.slot = "lower_pocket";
    andesV5.seriesId = "series-andes-hombre";
    andesV5.version = 5;
    andesV5.binding.productTemplateIds = [6, 7];

    const andesV9 = makeDefinition("andes-hombre-v9", "component", []);
    andesV9.slot = "lower_pocket";
    andesV9.seriesId = "series-andes-hombre";
    andesV9.version = 9;
    andesV9.binding.productTemplateIds = [7];

    const selected = getSelectedVisualDefinitions(
      {
        ...session,
        productTemplateId: 7,
        visualDefinitions: [andesV5, andesV9],
      },
      session.selectedValueIds,
      "uniforme",
    );

    expect(selected.map((definition) => definition.id)).toEqual([
      "andes-hombre-v9",
    ]);
  });

  it("conserva solo la revisión más nueva de una serie aunque Odoo cambie su referencia", () => {
    const rectangularV5 = makeDefinition("rectangular-hombre-v5", "component", []);
    rectangularV5.slot = "lower_pocket";
    rectangularV5.seriesId = "series-rectangular-hombre";
    rectangularV5.version = 5;

    const rectangularV14 = makeDefinition("rectangular-hombre-v14", "component", []);
    rectangularV14.slot = "lower_pocket";
    rectangularV14.seriesId = "series-rectangular-hombre";
    rectangularV14.version = 14;
    rectangularV14.binding = {
      ...rectangularV14.binding,
      attributeId: 64,
      valueId: 335,
      sourceValueId: 563,
      attributeName: "Modelo bolsillo inferior Hombre",
    };

    const sessionWithTwoPocketReferences: ConfiguratorSession = {
      ...session,
      attributes: [
        ...session.attributes,
        {
          id: 64,
          name: "Modelo bolsillo inferior Hombre",
          displayType: "radio",
          selectionMode: "single",
          variantMode: "no_variant",
          values: [
            {
              id: 335,
              sourceValueId: 563,
              name: "RECTANGULAR",
              attributeId: 64,
              attributeName: "Modelo bolsillo inferior Hombre",
            },
          ],
        },
      ],
    };

    const selected = getSelectedVisualDefinitions(
      {
        ...sessionWithTwoPocketReferences,
        visualDefinitions: [rectangularV5, rectangularV14],
      },
      { ...session.selectedValueIds, "64": [335] },
      "uniforme",
    );

    expect(selected.map((definition) => definition.id)).toEqual([
      "rectangular-hombre-v14",
    ]);
  });

  it("resuelve visibilidad por elemento y toma colores solo de la orden", () => {
    const definition = makeDefinition(
      "878f0d1a-6b95-44c9-b42f-b0b90b9c8466",
      "component",
      [],
    );
    const dataUri = materializeVisualDefinitionSvg(
      definition,
      "#aabbcc",
      [
        { valueId: 501, sourceValueId: 1001, colorHex: "#123456" },
      ],
      { session, selectedValueIds: session.selectedValueIds },
    );
    const svg = decodeURIComponent(dataUri.split(",")[1] ?? "");

    expect(svg).toContain("display:inline");
    expect(svg).toContain("display:none");
    expect(svg).toContain("stroke:#123456");
    expect(svg).toContain('data-vc-linear-trim-texture="cord"');
    expect(svg).toContain("stroke-width:10px!important");
    // El vivo lineal ya no genera la antigua capa blanca punteada.
    expect(svg).not.toContain("stroke-dasharray:5 5!important");
    expect(svg).not.toContain("__VC_TRIM_STROKE_1000__");
    expect(svg).not.toContain("stroke:none");
  });

  it.each(["#007d8a", "#ffffff"])("respeta el ancho y las áreas del V - DIVIDIDO Mujer con %s", async (colorHex) => {
    const scaleX = 1080 / 21590;
    const scaleY = 1350 / 27940;
    const definition: ActiveVisualDefinition = {
      ...makeDefinition("V - DIVIDIDO", "component", []),
      activationConditions: [{
        attributeId: 142, attributeName: "Género", sourceValueIds: [532], valueNames: ["Mujer"],
      }],
      runtimeSvg: `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350" data-vc-runtime-format="2">
        <style><![CDATA[.strCorel { stroke: black; stroke-width: 91.72; } .filNone { fill: none; } .filCorel { fill: #202020; }]]></style>
        <g transform="translate(0 0) scale(${scaleX} ${scaleY}) translate(0 0)">
          <g transform="translate(0 100)"><path id="cogotera" class="filCorel" d="M2000 2400H18000V2800H2000Z" style="stroke:__VC_TRIM_STROKE_628__!important;"/></g>
          <rect id="relleno-cuello" x="2000" y="2650" width="16000" height="600" style="fill:__VC_BASE_COLOR__!important;"/>
          <path id="marca" class="filNone strCorel" d="M2000 4000H18000" style="stroke:__VC_TRIM_FILL_1001__!important;"/>
          <path id="contorno" class="filCorel strCorel" d="M2000 4700H18000V5100H2000Z" style="stroke:__VC_TRIM_STROKE_1001__!important;"/>
          <g stroke-width="120"><path id="division" d="M2000 6500H18000" style="stroke:__VC_TRIM_STROKE_1001__!important;"/></g>
          <path id="sin-grosor" d="M2000 8200H18000" style="stroke:__VC_TRIM_STROKE_1001__!important;"/>
          <polygon id="pieza-izquierda" class="filCorel" points="2500,10000 6800,10000 6800,10400 2500,10400" style="fill:__VC_TRIM_FILL_1001__!important;"/>
          <path id="pieza-derecha" class="filCorel" d="M11000 11500H16000V11900H11000" style="stroke:__VC_TRIM_FILL_1001__!important;"/>
        </g>
      </svg>`,
    };
    const trim = [{ valueId: 1001, colorHex }, { valueId: 628, colorHex }];
    const svg = decodeURIComponent(materializeVisualDefinitionSvg(definition, "#111111", trim).split(",")[1]!);
    const raster = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const rgb = [1, 3, 5].map((offset) => Number.parseInt(colorHex.slice(offset, offset + 2), 16));
    const coloredWidth = (x: number, y: number) =>
      Array.from({ length: 31 }, (_, offset) => y + offset - 15).filter((row) => {
        const pixel = (row * raster.info.width + x) * 4;
        return raster.data[pixel + 3]! >= 230 &&
          rgb.every((channel, index) => Math.abs(raster.data[pixel + index]! - channel) <= 20);
      }).length;

    expect(coloredWidth(400, Math.round(2700 * scaleY))).toBeGreaterThanOrEqual(18);
    expect(coloredWidth(400, Math.round(4000 * scaleY))).toBeCloseTo(4, 0);
    expect(coloredWidth(400, Math.round(6500 * scaleY))).toBeGreaterThanOrEqual(5);
    expect(coloredWidth(400, Math.round(8200 * scaleY))).toBeGreaterThanOrEqual(9);
    expect(coloredWidth(220, Math.round(10200 * scaleY))).toBeGreaterThanOrEqual(18);
    expect(coloredWidth(640, Math.round(11700 * scaleY))).toBeGreaterThanOrEqual(18);
    expect(svg).not.toContain("vector-effect:non-scaling-stroke");
    expect(svg.includes("stroke:#1f2937")).toBe(colorHex === "#ffffff");
    expect(svg).toMatch(/<path data-vc-safe-trim-fill="true"[^>]+id="cogotera"/);
    expect(svg.indexOf('id="cogotera"')).toBeGreaterThan(svg.indexOf('id="relleno-cuello"'));
    expect(svg).not.toMatch(/<path data-vc-safe-trim-fill="true"[^>]+id="contorno"/);
    expect(svg).toMatch(/<polygon data-vc-safe-trim-fill="true"[^>]+id="pieza-izquierda"/);
    expect(svg).toMatch(/<path data-vc-safe-trim-fill="true"[^>]+id="pieza-derecha"/);

    const otherNeck = { ...definition, binding: { ...definition.binding, sourceValueId: 563 } };
    const man = {
      ...definition,
      activationConditions: [{ attributeId: 142, attributeName: "Género", sourceValueIds: [531], valueNames: ["Hombre"] }],
    };
    for (const control of [otherNeck, man]) {
      const legacy = decodeURIComponent(materializeVisualDefinitionSvg(control, "#111111", trim).split(",")[1]!);
      expect(legacy).toContain("stroke-width:10px!important;");
      expect(legacy).not.toContain('data-vc-safe-trim-fill="true"');
    }
  });

  it("oculta cada borde grueso del V dividido Mujer hasta seleccionar su sección", async () => {
    const definition: ActiveVisualDefinition = {
      ...makeDefinition("V - DIVIDIDO", "component", []),
      activationConditions: [{
        attributeId: 142, attributeName: "Género", sourceValueIds: [532], valueNames: ["Mujer"],
      }],
      runtimeSvg: `<svg xmlns="http://www.w3.org/2000/svg" width="140" height="100" viewBox="0 0 140 100" data-vc-runtime-format="2" data-vc-render-mode="replace-base">
        <style>.fil0 { fill: black; }</style>
        <rect width="140" height="100" style="fill:__VC_BASE_COLOR__!important;"/>
        <path d="M20 20H120" stroke-width="6" style="stroke:__VC_TRIM_STROKE_628__!important;"/>
        <path d="M20 30L70 80L120 30" fill="none" stroke="black" stroke-width="2"/>
        <polygon class="fil0" points="24,40 35,40 60,65 49,65" style="stroke:__VC_TRIM_STROKE_1979__!important;"/>
        <polygon class="fil0" points="116,40 105,40 80,65 91,65" style="fill:__VC_TRIM_STROKE_1980__!important;"/>
      </svg>`,
    };

    async function renderPixels(sections: { valueId: number; colorHex: string }[]) {
      const svg = decodeURIComponent(materializeVisualDefinitionSvg(definition, "#cccccc", sections).split(",")[1]!);
      const raster = await sharp(Buffer.from(svg)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      return (x: number, y: number) => {
        const offset = (y * raster.info.width + x) * raster.info.channels;
        return Array.from(raster.data.subarray(offset, offset + 3));
      };
    }

    const baseColor = [204, 204, 204];
    const noTrim = await renderPixels([]);
    expect(noTrim(38, 52)).toEqual(baseColor);
    expect(noTrim(102, 52)).toEqual(baseColor);
    expect(noTrim(50, 60)).toEqual([0, 0, 0]);

    const cogotera = { valueId: 628, colorHex: "#204779" };
    const backNeckOnly = await renderPixels([cogotera]);
    expect(backNeckOnly(70, 20)).toEqual([32, 71, 121]);
    expect(backNeckOnly(38, 52)).toEqual(baseColor);
    expect(backNeckOnly(102, 52)).toEqual(baseColor);

    const lower = await renderPixels([cogotera, { valueId: 1979, colorHex: "#007d8a" }]);
    expect(lower(38, 52)).toEqual([0, 125, 138]);
    expect(lower(102, 52)).toEqual(baseColor);

    const upper = await renderPixels([{ valueId: 1980, colorHex: "#ffffff" }]);
    expect(upper(38, 52)).toEqual(baseColor);
    expect(upper(102, 52)).toEqual([255, 255, 255]);
  });

  it("oculta solo el vivo condicionado y conserva el cuello cuando no coincide", () => {
    const definition = makeDefinition(
      "dd18d909-b725-4a49-a251-2ab0c8465b20",
      "component",
      [],
    );
    definition.runtimeSvg = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <path data-vc-element="left" d="M10 10 L30 30" style="display:__VC_VISIBILITY_0__;fill:none;stroke:#111827;" />
        <path data-vc-element="right" d="M70 10 L90 30" style="display:__VC_VISIBILITY_1__;fill:none;stroke:#111827;" />
      </svg>
    `;
    definition.selectedElementIds = ["left", "right"];
    definition.elementPaints = {
      left: {
        mode: "preserve",
        visibilityConditions: [],
      },
      right: {
        mode: "trim_fill",
        trimSourceValueId: 1000,
        visibilityConditions: [
          {
            attributeId: 90,
            attributeName: "Seccion de vivo",
            sourceValueIds: [1000],
            valueNames: ["Cuello alto"],
          },
        ],
      },
    };

    const svg = decodeURIComponent(
      materializeVisualDefinitionSvg(
        definition,
        "#aabbcc",
        [],
        { session, selectedValueIds: session.selectedValueIds },
      ).split(",")[1] ?? "",
    );

    // El contorno del cuello permanece aun cuando el vivo no aplica.
    expect(svg).toContain("display:inline");
    // El vivo condicionado no deja un relleno visible cuando no se selecciona.
    expect(svg).toContain("display:none");
    expect(svg).toContain("fill:none");
  });

  it("trata condiciones repetidas del mismo atributo como alternativas OR", () => {
    const definition = makeDefinition(
      "878f0d1a-6b95-44c9-b42f-b0b90b9c8466",
      "component",
      [],
    );
    definition.selectedElementIds = ["auxiliary-left"];
    definition.elementPaints = {
      "auxiliary-left": {
        mode: "trim_stroke",
        trimSourceValueId: 1001,
        visibilityConditions: [
          {
            attributeId: 90,
            attributeName: "Seccion de vivo",
            sourceValueIds: [1000],
            valueNames: ["Cuello"],
          },
          {
            attributeId: 90,
            attributeName: "Seccion de vivo",
            sourceValueIds: [1001],
            valueNames: ["Cogotera"],
          },
        ],
      },
    };
    definition.runtimeSvg =
      '<svg><path style="display:__VC_VISIBILITY_0__;stroke:__VC_TRIM_STROKE_1001__!important;"/></svg>';

    const svg = decodeURIComponent(
      materializeVisualDefinitionSvg(
        definition,
        "#aabbcc",
        [{ valueId: 501, sourceValueId: 1001, colorHex: "#123456" }],
        { session, selectedValueIds: session.selectedValueIds },
      ).split(",")[1] ?? "",
    );

    expect(svg).toContain("display:inline");
    expect(svg).not.toContain("display:none");
  });

  it("aplica grosor y textura solo a Vivo, linea", () => {
    const definition = makeDefinition(
      "878f0d1a-6b95-44c9-b42f-b0b90b9c8466",
      "component",
      [],
    );
    definition.selectedElementIds = ["linear", "filled"];
    definition.elementPaints = {
      linear: {
        mode: "trim_stroke",
        trimSourceValueId: 1001,
        visibilityConditions: [],
      },
      filled: {
        mode: "trim_fill",
        trimSourceValueId: 1000,
        visibilityConditions: [],
      },
    };
    definition.runtimeSvg =
      '<svg><path id="linear" style="display:__VC_VISIBILITY_0__;fill:none;stroke:__VC_TRIM_STROKE_1001__!important;"></path><path id="filled" style="display:__VC_VISIBILITY_1__;fill:__VC_TRIM_FILL_1000__!important;"></path></svg>';

    const svg = decodeURIComponent(
      materializeVisualDefinitionSvg(
        definition,
        "#aabbcc",
        [
          { valueId: 501, sourceValueId: 1001, colorHex: "#123456" },
          { valueId: 502, sourceValueId: 1000, colorHex: "#654321" },
        ],
        { session, selectedValueIds: session.selectedValueIds },
      ).split(",")[1] ?? "",
    );

    expect(svg.match(/data-vc-linear-trim-texture="cord"/g)).toHaveLength(1);
    expect(svg).toContain("stroke:#123456!important");
    expect(svg).toContain("fill:#654321!important");
    expect(svg).not.toContain("stroke:#654321");
  });

  it("conserva el vivo lineal blanco con una arista de contraste", () => {
    const definition = makeDefinition(
      "linear-white-contrast",
      "component",
      [],
    );
    definition.selectedElementIds = ["linear", "filled"];
    definition.elementPaints = {
      linear: {
        mode: "trim_stroke",
        trimSourceValueId: 1001,
        visibilityConditions: [],
      },
      filled: {
        mode: "trim_fill",
        trimSourceValueId: 1000,
        visibilityConditions: [],
      },
    };
    definition.runtimeSvg =
      '<svg><path id="linear" style="display:__VC_VISIBILITY_0__;fill:none;stroke:__VC_TRIM_STROKE_1001__!important;"/><path id="filled" style="display:__VC_VISIBILITY_1__;fill:__VC_TRIM_FILL_1000__!important;"/></svg>';

    const svg = decodeURIComponent(
      materializeVisualDefinitionSvg(
        definition,
        "#dce80a",
        [
          { valueId: 501, sourceValueId: 1001, colorHex: "#F0F0F0" },
          { valueId: 502, sourceValueId: 1000, colorHex: "#F0F0F0" },
        ],
        { session, selectedValueIds: session.selectedValueIds },
      ).split(",")[1] ?? "",
    );

    expect(svg).toContain("stroke:#1f2937!important");
    expect(svg).toContain("stroke:#F0F0F0!important");
    expect(svg).toContain("stroke-width:14px!important");
    // El relleno no es un vivo lineal: conserva el blanco sin arista añadida.
    expect(svg.match(/stroke:#1f2937!important/g)).toHaveLength(1);
  });

  it("texturiza los vivos lineales exportados como poligonos angostos", () => {
    const definition = makeDefinition(
      "878f0d1a-6b95-44c9-b42f-b0b90b9c8466",
      "component",
      [],
    );
    definition.selectedElementIds = ["linear-polygon"];
    definition.elementPaints = {
      "linear-polygon": {
        mode: "trim_stroke",
        trimSourceValueId: 1001,
        visibilityConditions: [],
      },
    };
    definition.runtimeSvg =
      '<svg viewBox="0 0 1080 1350"><polygon points="0,0 100,100 95,105 -5,5" style="display:__VC_VISIBILITY_0__;fill:__VC_TRIM_STROKE_1001__!important;"></polygon></svg>';

    const svg = decodeURIComponent(
      materializeVisualDefinitionSvg(definition, "#aabbcc", [
        { valueId: 501, sourceValueId: 1001, colorHex: "#123456" },
      ]).split(",")[1] ?? "",
    );

    expect(svg).toContain('data-vc-linear-trim-texture="woven"');
    expect(svg).toContain("fill:#123456!important");
    expect(svg).toContain("stroke:#123456!important");
    expect(svg).toContain("stroke-width:7px!important");
    expect(svg).not.toContain("#003f59");
    // El vivo poligonal aprobado es sólido: sin entramado ni puntada blanca.
    expect(svg).not.toContain("fill:url(#vc-linear-trim-weave)!important");
    expect(svg).not.toContain('data-vc-linear-trim-stitch="true"');
    expect(svg).not.toContain('pathLength="100"');
    expect(svg).not.toContain("stroke-dasharray:1 2!important");
  });

  it("conserva en negro los vectores de cuello sin vivo seleccionado", () => {
    const definition = makeDefinition(
      "878f0d1a-6b95-44c9-b42f-b0b90b9c8466",
      "component",
      [],
    );
    definition.slot = "neck";
    definition.selectedElementIds = ["vc-element-1", "vc-element-2"];
    definition.elementPaints = {
      "vc-element-1": { mode: "preserve", visibilityConditions: [] },
      "vc-element-2": {
        mode: "trim_stroke",
        trimSourceValueId: 1967,
        visibilityConditions: [],
      },
    };
    definition.runtimeSvg = `<svg viewBox="0 0 1080 1350">
      <path data-vc-replaces-base-silhouette="true" d="${"M0 0 ".repeat(180)}" />
      <polygon points="10,10 90,90 88,92 8,12"
        style="fill:__VC_TRIM_STROKE_1967__!important;" />
    </svg>`;

    const svg = decodeURIComponent(
      materializeVisualDefinitionSvg(definition, "#f5c400", []).split(",")[1] ?? "",
    );

    expect(svg).toContain("fill:#111827!important");
    expect(svg).not.toContain("__VC_TRIM_STROKE_1967__");
  });

  it("mantiene gruesos los vectores seleccionados del cuello sin afectar otros componentes", () => {
    const neckDefinition = makeDefinition(
      "878f0d1a-6b95-44c9-b42f-b0b90b9c8466",
      "component",
      [],
    );
    const neckSvg = decodeURIComponent(
      materializeVisualDefinitionSvg(
        neckDefinition,
        "#aabbcc",
        [],
      ).split(",")[1] ?? "",
    );
    const pocketSvg = decodeURIComponent(
      materializeVisualDefinitionSvg(
        { ...neckDefinition, slot: "lower_pocket" },
        "#aabbcc",
        [],
      ).split(",")[1] ?? "",
    );

    expect(neckSvg.match(/stroke-width:3px!important/g)).toHaveLength(2);
    expect(neckSvg).toContain("vector-effect:non-scaling-stroke");
    expect(pocketSvg).not.toContain("stroke-width:3px!important");
  });

  it("conserva el bolsillo original cuando la linea no resuelve el color de vivo", () => {
    const definition: ActiveVisualDefinition = {
      ...makeDefinition(
        "878f0d1a-6b95-44c9-b42f-b0b90b9c8466",
        "component",
        [],
      ),
      slot: "lower_pocket",
      selectedElementIds: ["left-pocket", "right-pocket", "auxiliary-line"],
      elementPaints: {
        "left-pocket": {
          mode: "trim_stroke",
          trimSourceValueId: 633,
          visibilityConditions: [],
        },
        "right-pocket": {
          mode: "trim_stroke",
          trimSourceValueId: 633,
          visibilityConditions: [],
        },
        "auxiliary-line": {
          mode: "trim_fill",
          trimSourceValueId: 634,
          visibilityConditions: [],
        },
      },
      runtimeSvg: `
        <svg>
          <style>.st1{fill:none;stroke:#000}</style>
          <polyline class="st1" style="stroke:__VC_TRIM_STROKE_633__!important;" />
          <polyline class="st1" style="stroke:__VC_TRIM_STROKE_633__!important;" />
          <line class="st1" style="fill:__VC_TRIM_FILL_634__!important;" />
        </svg>
      `,
    };
    const svgWithoutTrim = decodeURIComponent(
      materializeVisualDefinitionSvg(definition, "#aabbcc", []).split(",")[1] ?? "",
    );
    const svgWithTrim = decodeURIComponent(
      materializeVisualDefinitionSvg(
        definition,
        "#aabbcc",
        [
          { valueId: 633, sourceValueId: 633, colorHex: "#123456" },
          { valueId: 634, sourceValueId: 634, colorHex: "#654321" },
        ],
      ).split(",")[1] ?? "",
    );

    expect(svgWithoutTrim).toContain(".st1{fill:none;stroke:#000}");
    expect(svgWithoutTrim).not.toContain("stroke:none");
    expect(svgWithoutTrim).not.toMatch(/__VC_[A-Z0-9_]+__/);
    expect(svgWithTrim.match(/stroke:#123456/g)).toHaveLength(2);
    expect(svgWithTrim).toContain("stroke:#654321");
    expect(svgWithTrim).not.toContain("fill:#654321");
  });

  it("oculta el relleno original cuando una seccion de vivo no tiene color", () => {
    const definition: ActiveVisualDefinition = {
      ...makeDefinition(
        "878f0d1a-6b95-44c9-b42f-b0b90b9c8466",
        "component",
        [],
      ),
      selectedElementIds: ["neck-background"],
      elementPaints: {
        "neck-background": {
          mode: "trim_fill",
          trimSourceValueId: 1967,
          visibilityConditions: [],
        },
      },
      runtimeSvg:
        '<svg><path id="neck-background" fill="#ffffff" style="fill:__VC_TRIM_FILL_1967__!important;" /></svg>',
    };

    const svgWithoutTrim = decodeURIComponent(
      materializeVisualDefinitionSvg(definition, "#ffc400", []).split(",")[1] ??
        "",
    );

    expect(svgWithoutTrim).toContain('fill="#ffffff"');
    expect(svgWithoutTrim).toContain("fill:none!important");
    expect(svgWithoutTrim).not.toMatch(/__VC_[A-Z0-9_]+__/);
  });

  it("no rellena un contorno Corel declarado con fill:none", () => {
    const definition: ActiveVisualDefinition = {
      ...makeDefinition("contorno-corel", "component", []),
      selectedElementIds: ["contorno"],
      elementPaints: {
        contorno: {
          mode: "trim_fill",
          trimSourceValueId: 635,
          visibilityConditions: [],
        },
      },
      runtimeSvg: `
        <svg data-vc-render-mode="overlay">
          <style>.fil1 { fill:none; stroke:#000; }</style>
          <path class="fil1" d="M0 0 H100 V100 H0 Z"
            style="fill:__VC_TRIM_FILL_635__!important;" />
        </svg>
      `,
    };

    const svg = decodeURIComponent(
      materializeVisualDefinitionSvg(definition, "#aabbcc", [
        { valueId: 635, sourceValueId: 635, colorHex: "#18a9d3" },
      ]).split(",")[1] ?? "",
    );

    expect(svg).toContain("stroke:#18a9d3!important;");
    expect(svg).not.toContain("fill:#18a9d3!important;");
  });

  it("trata un vivo blanco marcado como fill en un path abierto como vivo lineal", () => {
    // Algunos SVG del catálogo histórico marcaron el contorno del cuello y
    // los bolsillos como trim_fill aunque el path está abierto. Debe entrar
    // por la ruta lineal para que blanco conserve centro blanco y arista de
    // contraste, en vez de fundirse con el color base de la blusa.
    const definition: ActiveVisualDefinition = {
      ...makeDefinition("cuello-blanco-lineal", "component", []),
      slot: "neck",
      selectedElementIds: ["vivo"],
      elementPaints: {
        vivo: {
          mode: "trim_fill",
          trimSourceValueId: 635,
          visibilityConditions: [],
        },
      },
      runtimeSvg: `
        <svg data-vc-render-mode="overlay">
          <path d="M0 0 L100 100" style="fill:__VC_TRIM_FILL_635__!important;" />
        </svg>
      `,
    };

    const svg = decodeURIComponent(
      materializeVisualDefinitionSvg(definition, "#19312e", [
        { valueId: 635, sourceValueId: 635, colorHex: "#ffffff" },
      ]).split(",")[1] ?? "",
    );

    expect(svg).toContain("stroke:#ffffff!important;");
    expect(svg).toContain("stroke-width:10px!important;");
    expect(svg).not.toContain("__VC_TRIM_FILL_635__");
  });

  it("no extiende una sección específica a tokens genéricos de otra zona", () => {
    // Compartir familia o color no autoriza pintar una sección no elegida.
    const definition: ActiveVisualDefinition = {
      ...makeDefinition("vivos-especificos", "component", []),
      slot: "neck",
      selectedElementIds: ["cuello", "bolsillos"],
      elementPaints: {
        cuello: {
          mode: "trim_stroke",
          trimSourceValueId: 1978,
          visibilityConditions: [],
        },
        bolsillos: {
          mode: "trim_stroke",
          trimSourceValueId: 419,
          visibilityConditions: [],
        },
      },
      runtimeSvg: `
        <svg data-vc-render-mode="overlay">
          <path d="M0 0 L100 100" style="stroke:__VC_TRIM_STROKE_1978__!important;" />
          <path d="M0 20 L100 20" style="stroke:__VC_TRIM_STROKE_419__!important;" />
        </svg>
      `,
    };

    const svg = decodeURIComponent(
      materializeVisualDefinitionSvg(definition, "#dfe600", [
        {
          valueId: 1970,
          sourceValueId: 1970,
          key: "cuello v completo interior izquierdo",
          colorHex: "#ffffff",
        },
        {
          valueId: 2087,
          sourceValueId: 2087,
          key: "bolsillos inferiores completa",
          colorHex: "#ffffff",
        },
      ]).split(",")[1] ?? "",
    );

    expect(svg).not.toContain("#ffffff");
    expect(svg).not.toContain("__VC_TRIM_STROKE_1978__");
    expect(svg).not.toContain("__VC_TRIM_STROKE_419__");
  });

  it("conserva un vivo blanco con identidad dinámica seleccionada explícitamente", () => {
    // Los IDs dinámicos son válidos si la selección coincide exactamente.
    const definition: ActiveVisualDefinition = {
      ...makeDefinition("vivos-blancos-dinamicos", "component", []),
      slot: "neck",
      selectedElementIds: ["cuello", "bolsillos"],
      elementPaints: {
        cuello: {
          mode: "trim_stroke",
          trimSourceValueId: 98001,
          visibilityConditions: [],
        },
        bolsillos: {
          mode: "trim_fill",
          trimSourceValueId: 98002,
          visibilityConditions: [],
        },
      },
      runtimeSvg: `
        <svg data-vc-runtime-format="2">
          <path d="M0 0 L100 100" style="stroke:__VC_TRIM_STROKE_98001__!important;" />
          <path data-vc-safe-trim-fill="true" d="M0 0 H100 V100 H0 Z" style="fill:__VC_TRIM_FILL_98002__!important;" />
        </svg>
      `,
    };

    const svg = decodeURIComponent(
      materializeVisualDefinitionSvg(definition, "#10a7cf", [
        { valueId: 7001, sourceValueId: 98001, colorHex: "#ffffff" },
        { valueId: 7002, sourceValueId: 98002, colorHex: "#ffffff" },
      ]).split(",")[1] ?? "",
    );

    expect(svg).toContain("stroke:#ffffff!important;");
    expect(svg).toContain("fill:#ffffff!important;");
    expect(svg).not.toContain("#10a7cf!important");
  });

  it("conserva el relleno de un SVG legado aunque Corel declare fill:none", () => {
    // Esta es la forma almacenada por los modelos anteriores al cambio de
    // rellenos seguros. Antes se renderizaba como relleno; convertirla en
    // línea pinta solo el borde y cambia el diseño aprobado.
    const definition: ActiveVisualDefinition = {
      ...makeDefinition("relleno-legado", "component", []),
      slot: "neck",
      selectedElementIds: ["cuello"],
      elementPaints: {
        cuello: {
          mode: "trim_fill",
          trimSourceValueId: 635,
          visibilityConditions: [],
        },
      },
      runtimeSvg: `
        <svg>
          <style>.fil1 { fill:none; stroke:#000; }</style>
          <path class="fil1" d="M0 0 H100 V100 H0 Z"
            style="fill:__VC_TRIM_FILL_635__!important;" />
        </svg>
      `,
    };

    const svg = decodeURIComponent(
      materializeVisualDefinitionSvg(definition, "#aabbcc", [
        { valueId: 635, sourceValueId: 635, colorHex: "#18a9d3" },
      ]).split(",")[1] ?? "",
    );

    expect(svg).toContain("fill:#18a9d3!important;");
    expect(svg).not.toContain("stroke:#18a9d3!important;");
  });

  it("pinta con el color base un área segura de cuello sin vivo seleccionado", () => {
    // Simula una pieza cerrada separada por el editor desde un SVG de Corel.
    const definition: ActiveVisualDefinition = {
      ...makeDefinition("cuello-relleno-seguro", "component", []),
      selectedElementIds: ["cuello"],
      elementPaints: {
        cuello: {
          mode: "trim_fill",
          trimSourceValueId: 635,
          visibilityConditions: [],
        },
      },
      runtimeSvg: `
        <svg><path data-vc-safe-trim-fill="true" d="M0 0 H100 V100 H0 Z"
          style="fill:__VC_TRIM_FILL_635__!important;" /></svg>
      `,
    };

    const svg = decodeURIComponent(
      materializeVisualDefinitionSvg(definition, "#aabbcc", []).split(",")[1] ??
        "",
    );

    expect(svg).toContain("fill:#aabbcc!important;");
  });

  it("reconoce el ID fuente estable y no depende del PTAV representativo", () => {
    const definition = makeDefinition(
      "878f0d1a-6b95-44c9-b42f-b0b90b9c8466",
      "component",
      [],
    );
    const selected = getSelectedVisualDefinitions(
      { ...session, visualDefinitions: [definition] },
      {
        ...session.selectedValueIds,
        "63": [562],
      },
      "uniforme",
    );

    expect(selected.map((candidate) => candidate.id)).toEqual([
      definition.id,
    ]);
  });
});

it("does not activate a different source option just because the historical PTAV collides", () => {
  const definition=makeDefinition("collision","component",[]);
  definition.binding.sourceValueId=555;
  const selected={...session,visualDefinitions:[definition]};
  expect(getSelectedVisualDefinitions(selected,session.selectedValueIds,"uniforme")).toEqual([]);
});
it("prefers live PTAV selection over an unrelated equal source ID", () => {
  const definition=makeDefinition("source-collision","component",[]);
  const selected={...session,attributes:session.attributes.map(a=>a.id===63?{...a,values:[...a.values,{...a.values[0]!,id:9999,sourceValueId:334}]}:a),visualDefinitions:[definition]};
  definition.binding.sourceValueId=334;
  expect(getSelectedVisualDefinitions(selected,session.selectedValueIds,"uniforme")).toEqual([]);
});


describe("aislamiento de vivos reportados en producción", () => {
  const definition: ActiveVisualDefinition = {
    ...makeDefinition("zonas-independientes", "component", []),
    slot: "neck",
    runtimeSvg: `<svg data-vc-runtime-format="2" data-vc-render-mode="overlay">
      <path id="cogotera" d="M0 0L100 0" style="stroke:__VC_TRIM_STROKE_628__;"/>
      <path id="cuello-completo" data-vc-safe-trim-fill="true" d="M0 0H100V40H0Z" style="fill:__VC_TRIM_FILL_1978__;"/>
      <path id="interno" d="M0 0L20 40" style="stroke:__VC_TRIM_STROKE_631__;"/>
      <path id="bolsillo" d="M0 50L100 50" style="stroke:__VC_TRIM_STROKE_643__;"/>
    </svg>`,
  };

  it.each([631, 643])("seleccionar solamente %i no pinta cogotera ni cuello completo", (sourceValueId) => {
    const svg = decodeURIComponent(materializeVisualDefinitionSvg(definition, "#e3e600", [
      { valueId: 9000, sourceValueId, colorHex: "#10a7cf" },
    ]).split(",")[1] ?? "");
    const selected = sourceValueId === 631 ? "interno" : "bolsillo";
    for (const id of ["cogotera", "cuello-completo", "interno", "bolsillo"]) {
      const element = svg.match(new RegExp(`<path[^>]*id="${id}"[^>]*>`))?.[0];
      expect(element).toBeDefined();
      if (id === selected) expect(element).toContain("#10a7cf");
      else expect(element).not.toContain("#10a7cf");
    }
  });

  it("un PTAV que coincide con el PAV de otra zona no sustituye su identidad fuente", () => {
    const svg = decodeURIComponent(materializeVisualDefinitionSvg(definition, "#e3e600", [
      { valueId: 628, sourceValueId: 643, colorHex: "#10a7cf" },
    ]).split(",")[1] ?? "");
    expect(svg.match(/<path[^>]*id="cogotera"[^>]*>/)?.[0]).not.toContain("#10a7cf");
    expect(svg.match(/<path[^>]*id="bolsillo"[^>]*>/)?.[0]).toContain("#10a7cf");
  });
});
