import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildConfiguratorStateDescription } from "./configurator-state-metadata.js";
import {
  getConfiguratorSession,
  visualProfile,
  uniformSizeExclusions,
  sessionVisualScope,
  applyFirstOptionDefaults,
  resolvePinnedVisualDefinitionIds,
  resolveOdooOptionImageSrc,
  resolveSelectedIdsForAttributeValues,
  toOdooImageDataUri,
} from "./get-configurator-session.js";

it.each([
  [1351, "Medicina Básicas"], [1352, "Enfermería Básicas"],
  [1353, "Enfermería Prácticas"], [1354, "Enfermería Salas de Cirugía"],
  [1355, "Fisioterapia Básicas"], [1356, "Fisioterapia Prácticas"],
  [1357, "Bacteriología Prácticas"],
] as const)("comparte el catálogo solo con la plantilla correspondiente %i", (id, program) => {
  const name = "Uniforme Uniboyacá de " + program;
  expect(visualProfile(name, id)).toEqual({manifest: "uniforme", catalogId: 7});
  expect(visualProfile(name, 1329).catalogId).toBe(1329);
  expect(visualProfile("Chaqueta", id).catalogId).toBe(id);
});

it("reconoce Medicina Uniboyacá solo en su plantilla", () => {
  const name = "Uniforme Uniboyacá de Medicina Prácticas";
  expect(visualProfile(name, 8)).toEqual({manifest: "uniforme", catalogId: 7});
  expect(visualProfile(name, 9).catalogId).toBe(9);
  expect(visualProfile("Bata", 8)).toEqual({manifest: "bata", catalogId: 8});
  const original = [5, 7];
  expect(sessionVisualScope(original, 7, 8)).toEqual([5, 7, 8]);
  expect(original).toEqual([5, 7]);
  expect(sessionVisualScope([5], 7, 8)).toEqual([5]);
  expect(sessionVisualScope([5, 7], 7, 7)).toEqual([5, 7]);
});

describe("resolvePinnedVisualDefinitionIds", () => {
  it("usa el catalogo actual para adjuntos antiguos de lineas editables", () => {
    expect(
      resolvePinnedVisualDefinitionIds({
        hasAttachment: true,
        canEdit: true,
        visualDefinitionVersionIds: undefined,
      }),
    ).toBeUndefined();
  });

  it("preserva las fijaciones visuales solo en lineas historicas bloqueadas", () => {
    expect(
      resolvePinnedVisualDefinitionIds({
        hasAttachment: true,
        canEdit: false,
        visualDefinitionVersionIds: undefined,
      }),
    ).toEqual([]);
    expect(
      resolvePinnedVisualDefinitionIds({
        hasAttachment: true,
        canEdit: true,
        visualDefinitionVersionIds: [],
      }),
    ).toBeUndefined();
    expect(
      resolvePinnedVisualDefinitionIds({
        hasAttachment: true,
        canEdit: true,
        visualDefinitionVersionIds: ["definition-v1"],
      }),
    ).toBeUndefined();
    expect(
      resolvePinnedVisualDefinitionIds({
        hasAttachment: true,
        canEdit: false,
        visualDefinitionVersionIds: ["definition-v1"],
      }),
    ).toEqual(["definition-v1"]);
  });
});

const mocks = vi.hoisted(() => ({
  odooRead: vi.fn(),
  odooSearchRead: vi.fn(),
}));

vi.mock("../lib/odoo-client.js", () => ({
  odooRead: mocks.odooRead,
  odooSearchRead: mocks.odooSearchRead,
}));

describe("resolveSelectedIdsForAttributeValues", () => {
  const colorValues = [
    { id: 100, name: "110601 - Blanco" },
    { id: 200, name: "150341 - Verde Olivo Claro" },
  ];

  it("prioriza el valor guardado explicitamente en la linea sobre el valor del producto", () => {
    expect(
      resolveSelectedIdsForAttributeValues(
        colorValues,
        new Set([200]),
        new Set([100]),
      ),
    ).toEqual([200]);
  });

  it("usa el valor del producto cuando la linea no tiene seleccion explicita", () => {
    expect(
      resolveSelectedIdsForAttributeValues(
        colorValues,
        new Set(),
        new Set([100]),
      ),
    ).toEqual([100]);
  });

  it("acepta IDs PAV de Odoo como respaldo y devuelve los IDs PTAV de la app", () => {
    expect(
      resolveSelectedIdsForAttributeValues(
        [
          { id: 100, sourceValueId: 1_000 },
          { id: 200, sourceValueId: 2_000 },
        ],
        new Set([2_000]),
        new Set(),
        "source",
      ),
    ).toEqual([200]);
  });

  it("no interpreta un PTAV obsoleto como PAV de otro modelo", () => {
    expect(resolveSelectedIdsForAttributeValues(
      [{ id: 100, sourceValueId: 200 }, { id: 300, sourceValueId: 400 }],
      new Set([200]), new Set([300]),
    )).toEqual([300]);
  });

  it("el formato PAV explicito tampoco se confunde con un PTAV homonimo", () => {
    expect(resolveSelectedIdsForAttributeValues(
      [{ id: 200, sourceValueId: 400 }, { id: 300, sourceValueId: 200 }],
      new Set([200]), new Set(), "source",
    )).toEqual([300]);
  });
});

describe("toOdooImageDataUri", () => {
  it("convierte imagenes binarias de Odoo en data URIs renderizables por el navegador", () => {
    expect(toOdooImageDataUri("iVBORw0KGgoAAAANSUhEUg")).toBe(
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg",
    );
    expect(toOdooImageDataUri("/9j/4AAQSkZJRg")).toBe(
      "data:image/jpeg;base64,/9j/4AAQSkZJRg",
    );
  });
});

describe("resolveOdooOptionImageSrc", () => {
  it("usa la imagen de Odoo solo cuando el atributo o valor es tipo imagen", () => {
    expect(
      resolveOdooOptionImageSrc({
        attributeDisplayType: "image",
        ptavImage: "iVBORw0KGgoAAAANSUhEUg",
      }),
    ).toBe("data:image/png;base64,iVBORw0KGgoAAAANSUhEUg");

    expect(
      resolveOdooOptionImageSrc({
        attributeDisplayType: "radio",
        ptavImage: "iVBORw0KGgoAAAANSUhEUg",
      }),
    ).toBeUndefined();
  });

  it("prefiere la imagen del PTAV y cae a la imagen del valor si hace falta", () => {
    expect(
      resolveOdooOptionImageSrc({
        ptavDisplayType: "image",
        ptavImage: "/9j/ptav",
        valueImage: "iVBORw0KGvalue",
      }),
    ).toBe("data:image/jpeg;base64,/9j/ptav");

    expect(
      resolveOdooOptionImageSrc({
        valueDisplayType: "image",
        ptavImage: false,
        valueImage: "iVBORw0KGvalue",
      }),
    ).toBe("data:image/png;base64,iVBORw0KGvalue");
  });
});

describe("getConfiguratorSession", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("usa solo la linea, variante y valores personalizados de Odoo", async () => {
    mocks.odooRead.mockImplementation(async (_env, model: string) => {
      if (model === "sale.order.line") {
        return [
          {
            id: 170,
            order_id: [68, "S00068"],
            product_id: [700, "Uniforme"],
            product_template_attribute_value_ids: [],
            product_no_variant_attribute_value_ids: [9102, 9401],
            product_custom_attribute_value_ids: [501],
            x_product_design_image: "png-base64",
            x_studio_imagen_adjunta: "iVBORw0KGgoAAAANSUhEUg",
            x_studio_detalles_adicionales: "Bolsillo de pecho izquierdo",
          },
        ];
      }

      if (model === "product.attribute.custom.value") {
        return [
          {
            id: 501,
            custom_product_template_attribute_value_id: [9301, "Si"],
            custom_value: "ODOO ACTUAL",
          },
        ];
      }

      if (model === "sale.order") {
        return [{ id: 68, name: "S00068", state: "draft" }];
      }

      if (model === "product.product") {
        return [
          {
            id: 700,
            display_name: "Uniforme",
            product_tmpl_id: [7, "Uniforme"],
            product_template_attribute_value_ids: [],
          },
        ];
      }

      if (model === "product.attribute") {
        return [
          { id: 90, name: "Color", display_type: "color", create_variant: "always" },
          {
            id: 91,
            name: "Color de vivo",
            display_type: "color",
            create_variant: "no_variant",
          },
          {
            id: 92,
            name: "Seccion de vivo",
            display_type: "multi",
            create_variant: "no_variant",
          },
          {
            id: 93,
            name: "Texto en pecho derecho",
            display_type: "radio",
            create_variant: "no_variant",
          },
          { id: 94, name: "Logo", display_type: "multi", create_variant: "no_variant" },
        ];
      }

      if (model === "product.attribute.value") {
        return [
          { id: 19001, name: "Verde", html_color: "#96a36f" },
          { id: 19101, name: "Rosa", html_color: "#f4c7cc" },
          { id: 19102, name: "Amarillo", html_color: "#ffff00" },
          { id: 19103, name: "Azul", html_color: "#0000ff" },
          { id: 19201, name: "Cogotera" },
          { id: 19301, name: "Si", is_custom: true },
          { id: 19401, name: "Bolsillo de pecho izquierdo" },
        ];
      }

      return [];
    });
    mocks.odooSearchRead.mockImplementation(async (_env, model: string) => {
      if (model === "product.template.attribute.value") {
        return [
          {
            id: 9001,
            name: "Verde",
            attribute_id: [90, "Color"],
            product_attribute_value_id: [19001, "Verde"],
            product_tmpl_id: [7, "Uniforme"],
            ptav_active: true,
          },
          {
            id: 9101,
            name: "Rosa",
            sequence: 30,
            attribute_id: [91, "Color de vivo"],
            product_attribute_value_id: [19101, "Rosa"],
            product_tmpl_id: [7, "Uniforme"],
            ptav_active: true,
          },
          {
            id: 9102,
            name: "Amarillo",
            sequence: 20,
            attribute_id: [91, "Color de vivo"],
            product_attribute_value_id: [19102, "Amarillo"],
            product_tmpl_id: [7, "Uniforme"],
            ptav_active: true,
          },
          {
            id: 9103,
            name: "Azul",
            sequence: 10,
            attribute_id: [91, "Color de vivo"],
            product_attribute_value_id: [19103, "Azul"],
            product_tmpl_id: [7, "Uniforme"],
            ptav_active: true,
          },
          {
            id: 9201,
            name: "Cogotera",
            attribute_id: [92, "Seccion de vivo"],
            product_attribute_value_id: [19201, "Cogotera"],
            product_tmpl_id: [7, "Uniforme"],
            ptav_active: true,
          },
          {
            id: 9301,
            name: "Si",
            attribute_id: [93, "Texto en pecho derecho"],
            product_attribute_value_id: [19301, "Si"],
            product_tmpl_id: [7, "Uniforme"],
            ptav_active: true,
            is_custom: true,
          },
          {
            id: 9401,
            name: "Bolsillo de pecho izquierdo",
            attribute_id: [94, "Logo"],
            product_attribute_value_id: [19401, "Bolsillo de pecho izquierdo"],
            product_tmpl_id: [7, "Uniforme"],
            ptav_active: true,
          },
        ];
      }

      if (model === "product.template.attribute.line") {
        return [
          { id: 1, attribute_id: [90, "Color"], sequence: 1 },
          { id: 2, attribute_id: [91, "Color de vivo"], sequence: 2 },
          { id: 3, attribute_id: [92, "Seccion de vivo"], sequence: 3 },
          { id: 4, attribute_id: [93, "Texto en pecho derecho"], sequence: 4 },
          { id: 5, attribute_id: [94, "Logo"], sequence: 5 },
        ];
      }

      if (model === "ir.attachment") {
        return [
          {
            id: 55,
            name: "design-v4-sale-line-170-design-pantalon.png",
            create_date: "2026-07-07 10:00:01",
          },
          {
            id: 54,
            name: "design-v4-sale-line-170-design.png",
            create_date: "2026-07-07 10:00:00",
            description: buildConfiguratorStateDescription({
              selectedValueIds: {
                "90": [9001],
                "91": [9101],
                "92": [9201],
                "93": [9301],
              },
              customValuesByValueId: {
                "9301": "LA ROCA",
              },
            }),
          },
        ];
      }

      return [];
    });

    const session = await getConfiguratorSession({} as never, 170);

    expect(session.productTemplateId).toBe(7);
    expect(session.selectedValueIds).toEqual({
      // Odoo has no current color on this line. Do not recover an attachment's
      // former color or silently choose the first available catalogue color.
      "90": [],
      "91": [9102],
      "92": [],
      "93": [9301],
      "94": [9401],
    });
    expect(session.customValuesByValueId).toEqual({
      "9301": "ODOO ACTUAL",
    });
    expect(
      session.attributes
        .find((attribute) => attribute.id === 91)
        ?.values.map((value) => value.id),
    ).toEqual([9103, 9102, 9101]);
    expect(
      session.attributes
        .find((attribute) => attribute.id === 91)
        ?.values.map((value) => value.sourceValueId),
    ).toEqual([19103, 19102, 19101]);
    expect(session.attributes.map((attribute) => attribute.id)).toEqual([
      90,
      91,
      92,
      93,
      94,
    ]);
    expect(session.status.version).toBe(4);
    expect(session.existingLogoAttachments).toEqual([
      {
        placementValueId: 9401,
        placementLabel: "Bolsillo de pecho izquierdo",
        filename: "logo-heredado-9401.png",
        mimeType: "image/png",
        dataBase64: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg",
      },
    ]);
  });
});


describe("persistencia de bolsillo inferior", () => {
  const attributes = [{
    id: 154, name: "Modelo bolsillo inferior", selectionMode: "single",
    displayType: "radio", variantMode: "no_variant",
    values: [
      { id: 1213, name: "SIN SELECCIÓN", attributeId: 154, attributeName: "Modelo bolsillo inferior" },
      { id: 1214, name: "Ninguno", attributeId: 154, attributeName: "Modelo bolsillo inferior" },
    ],
  }] as Parameters<typeof applyFirstOptionDefaults>[0];

  it("conserva Ninguno guardado expresamente en la línea", () => {
    expect(applyFirstOptionDefaults(attributes, { "154": [1214] }, [], new Set([1214])))
      .toEqual({ "154": [1214] });
  });

  it("mantiene la selección inicial pendiente cuando Ninguno solo viene del producto", () => {
    expect(applyFirstOptionDefaults(attributes, { "154": [1214] }, []))
      .toEqual({ "154": [1213] });
  });
});

describe("elecciones comerciales pendientes", () => {
  const attributes = ["Color", "Talla de blusa", "Talla pantalón", "Modelo de cuello", "Modelo bolsillo inferior", "Tipo bota", "Largo bota", "Ancho bota"]
    .map((name, index) => ({
      id: index + 1, name, selectionMode: "single", displayType: "radio", variantMode: "no_variant",
      values: [{ id: 100 + index, name: "Primera opcion real", attributeId: index + 1, attributeName: name }],
    })) as Parameters<typeof applyFirstOptionDefaults>[0];

  it("no escoge automaticamente colores, tallas, modelos ni medidas ausentes", () => {
    expect(applyFirstOptionDefaults(attributes, {}, [])).toEqual({});
  });

  it("elige Personalizado para una bota pendiente, si es compatible con Odoo", () => {
    const boot = { ...attributes[5]!, id: 160, values: [
      { id: 1246, sourceValueId: 723, name: "Original", attributeId: 160, attributeName: "Tipo bota" },
      { id: 1247, sourceValueId: 724, name: "Personalizado", attributeId: 160, attributeName: "Tipo bota" },
      { id: 3301, name: "Sin selección", attributeId: 160, attributeName: "Tipo bota" },
    ] };
    expect(applyFirstOptionDefaults([boot], {}, [])).toEqual({ "160": [1247] });
    expect(applyFirstOptionDefaults([boot], { "160": [3301] }, [])).toEqual({ "160": [1247] });
    expect(applyFirstOptionDefaults([boot], { "160": [1246] }, [])).toEqual({ "160": [1246] });
    expect(applyFirstOptionDefaults([boot], { "142": [3000] }, [{ sourceValueId: 3000, excludedValueId: 1247 }]))
      .toEqual({ "142": [3000] });
  });

  it("reconoce los IDs comerciales aunque Odoo cambie sus etiquetas", () => {
    const renamed = [798, 143, 163, 145, 154, 160, 161, 162, 63, 70].map((id) => ({
      ...attributes[0]!, id, name: "Etiqueta modificada",
      values: [{ ...attributes[0]!.values[0]!, id: id * 100, attributeId: id, attributeName: "Etiqueta modificada" }],
    }));
    expect(applyFirstOptionDefaults(renamed, {}, [])).toEqual({});
  });

  it("conserva las elecciones reales que ya estaban guardadas", () => {
    const saved = Object.fromEntries(attributes.map((attribute) => [String(attribute.id), [attribute.values[0]!.id]]));
    expect(applyFirstOptionDefaults(attributes, saved, [], new Set(Object.values(saved).flat())))
      .toEqual(saved);
  });
});

it.each([
  [1360,"Blusa UniBoyacá Medicina Prácticas","blusa-antifluido-t180"],
  [1361,"Pantalón UniBoyacá Medicina Prácticas","pantalon"],
  [1362,"Blusa UniBoyacá Enfermería Básicas","blusa-antifluido-t180"],
  [1363,"Pantalón UniBoyacá Enfermería Básicas","pantalon"],
  [1364,"Blusa UniBoyacá Enfermería Prácticas","blusa-antifluido-t180"],
  [1365,"Pantalón UniBoyacá Enfermería Prácticas","pantalon"],
  [1366,"Blusa UniBoyacá Enfermería Salas de Cirugía","blusa-antifluido-t180"],
  [1367,"Pantalón UniBoyacá Enfermería Salas de Cirugía","pantalon"],
  [1368,"Blusa UniBoyacá Fisioterapia Básicas","blusa-antifluido-t180"],
  [1369,"Pantalón UniBoyacá Fisioterapia Básicas","pantalon"],
  [1370,"Blusa UniBoyacá Fisioterapia Prácticas","blusa-antifluido-t180"],
  [1371,"Pantalón UniBoyacá Fisioterapia Prácticas","pantalon"],
] as const)("selecciona la base individual de UniBoyacá %i sin cambiar de ficha", (id, name, manifest) => {
  const set = visualProfile("Uniforme Uniboyacá de Medicina Prácticas", 8);
  expect(visualProfile(name, id)).toEqual({ manifest, catalogId: set.catalogId });
  expect(sessionVisualScope([7], set.catalogId, id)).toEqual([7, id]);
  expect(sessionVisualScope([5], set.catalogId, id)).toEqual([5]);
  expect(visualProfile(name, 7).manifest).not.toBe(manifest);
  expect(visualProfile("Otro producto", id).manifest).toBe("otro-producto");
});

const sizeMatrix = [
  {id: 142, values: [{id: 1, name: "Mujer"}, {id: 2, name: "Hombre"}]},
  {id: 143, values: [{id: 3, name: "M sin tallar"}, {id: 4, name: "M tallado"}, {id: 5, name: "Sin definir"}]},
  {id: 163, values: [{id: 6, name: "M sin tallar"}]},
];
it.each([8, 1352, 1353, 1354, 1355, 1356])("respeta tallas por género sin restringir pantalón %i", id => {
  expect(uniformSizeExclusions(id, sizeMatrix)).toEqual([
    {sourceValueId: 1, excludedValueId: 3},
    {sourceValueId: 2, excludedValueId: 4},
  ]);
});
it.each([7, 1351, 1357, 1358, 1360])("no añade restricciones fuera del lote %i", id => {
  expect(uniformSizeExclusions(id, sizeMatrix)).toEqual([]);
});
